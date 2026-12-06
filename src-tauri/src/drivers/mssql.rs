use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::{DateTime, FixedOffset, NaiveDate, NaiveDateTime, NaiveTime};
use futures_util::TryStreamExt;
use rust_decimal::Decimal;
use tiberius::{AuthMethod, Client, ColumnData, Config, EncryptionLevel, QueryItem, Row};
use tokio::net::TcpStream;
use tokio::sync::{Mutex, RwLock};
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

use crate::drivers::{
    bytes_to_hex_preview, preview_sql, split_sql_statements, DatabaseDriver, MAX_QUERY_ROWS,
};
use crate::models::{
    BatchQueryResponse, ColumnInfo, ConnectionProfile, ConnectionTestResult, DatabaseInfo, DbKind,
    ForeignKeyInfo, IndexInfo, QueryColumn, QueryResultSet, RoutineInfo, SchemaInfo, SequenceInfo,
    SslMode, StatementExecutionSummary, TableInfo, ViewInfo,
};

type MssqlClient = Client<Compat<TcpStream>>;

pub struct MssqlDriver {
    profile: ConnectionProfile,
    default_db: String,
    clients: RwLock<HashMap<String, Arc<Mutex<MssqlClient>>>>,
}

impl MssqlDriver {
    pub async fn connect(profile: &ConnectionProfile) -> Result<Self, String> {
        let default_db = profile
            .initial_database
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("master")
            .to_string();

        let client = Self::open_client(profile, &default_db).await?;
        let mut map = HashMap::new();
        map.insert(default_db.clone(), Arc::new(Mutex::new(client)));

        Ok(Self {
            profile: profile.clone(),
            default_db,
            clients: RwLock::new(map),
        })
    }

    async fn open_client(profile: &ConnectionProfile, database: &str) -> Result<MssqlClient, String> {
        let mut config = Config::new();
        config.host(&profile.host);
        config.port(if profile.port == 0 { 1433 } else { profile.port });
        config.database(database);
        config.authentication(AuthMethod::sql_server(
            &profile.username,
            profile.password.as_deref().unwrap_or(""),
        ));

        if !profile.ssl.use_ssl {
            config.encryption(EncryptionLevel::On);
            config.trust_cert();
        } else {
            match profile.ssl.mode {
                SslMode::Disable => {
                    config.encryption(EncryptionLevel::Off);
                    config.trust_cert();
                }
                SslMode::Prefer => {
                    config.encryption(EncryptionLevel::On);
                    config.trust_cert();
                }
                SslMode::Require => {
                    config.encryption(EncryptionLevel::Required);
                    config.trust_cert();
                }
                SslMode::VerifyCa | SslMode::VerifyFull => {
                    config.encryption(EncryptionLevel::Required);
                    if let Some(ca) = profile
                        .ssl
                        .ca_cert_path
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        config.trust_cert_ca(ca);
                    }
                }
            }
        }

        let timeout = Duration::from_secs(profile.connect_timeout_secs.max(3) as u64);
        let tcp = tokio::time::timeout(timeout, TcpStream::connect(config.get_addr()))
            .await
            .map_err(|_| {
                format!(
                    "MS SQL Server TCP connection timed out ({}:{})",
                    profile.host, profile.port
                )
            })?
            .map_err(|e| {
                format!(
                    "MS SQL Server TCP connection failed ({}:{}): {e}",
                    profile.host, profile.port
                )
            })?;
        let _ = tcp.set_nodelay(true);

        tokio::time::timeout(timeout, Client::connect(config, tcp.compat_write()))
            .await
            .map_err(|_| {
                format!(
                    "MS SQL Server TDS handshake timed out (db '{database}')"
                )
            })?
            .map_err(|e| format!("MS SQL Server connection failed (db '{database}'): {e}"))
    }

    async fn client_for_db(&self, database: Option<&str>) -> Result<Arc<Mutex<MssqlClient>>, String> {
        let target_db = database
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&self.default_db);

        {
            let guard = self.clients.read().await;
            if let Some(client) = guard.get(target_db) {
                return Ok(client.clone());
            }
        }

        let new_client = Arc::new(Mutex::new(
            Self::open_client(&self.profile, target_db).await?,
        ));
        let mut guard = self.clients.write().await;
        let entry = guard
            .entry(target_db.to_string())
            .or_insert_with(|| new_client.clone());
        Ok(entry.clone())
    }

    async fn run_single_on_client(
        client: &mut MssqlClient,
        sql: &str,
    ) -> Result<QueryResultSet, String> {
        let start = Instant::now();
        let trimmed = sql.trim();
        let upper = trimmed.to_ascii_uppercase();

        // For plain DML without OUTPUT clause, use execute() to get accurate affected_rows.
        let is_plain_dml = (upper.starts_with("INSERT ")
            || upper.starts_with("UPDATE ")
            || upper.starts_with("DELETE ")
            || upper.starts_with("MERGE "))
            && !upper.contains(" OUTPUT ");

        if is_plain_dml {
            let res = client
                .execute(trimmed, &[])
                .await
                .map_err(|e| format!("Query execution error: {e}"))?;
            let affected_rows: u64 = res.rows_affected().iter().copied().sum();
            return Ok(QueryResultSet {
                columns: Vec::new(),
                rows: Vec::new(),
                affected_rows,
                execution_ms: start.elapsed().as_millis() as u64,
                truncated: false,
                warning: None,
            });
        }

        let mut columns: Vec<QueryColumn> = Vec::new();
        let mut rows: Vec<Vec<serde_json::Value>> = Vec::new();
        let mut truncated = false;

        {
            let mut stream = client
                .simple_query(trimmed)
                .await
                .map_err(|e| format!("Query execution error: {e}"))?;

            while let Some(item) = stream
                .try_next()
                .await
                .map_err(|e| format!("Query stream error: {e}"))?
            {
                match item {
                    QueryItem::Metadata(meta) => {
                        if columns.is_empty() && !meta.columns().is_empty() {
                            columns = meta
                                .columns()
                                .iter()
                                .map(|c| QueryColumn {
                                    name: c.name().to_string(),
                                    data_type: format!("{:?}", c.column_type()),
                                })
                                .collect();
                        }
                    }
                    QueryItem::Row(row) => {
                        if columns.is_empty() {
                            columns = row
                                .columns()
                                .iter()
                                .map(|c| QueryColumn {
                                    name: c.name().to_string(),
                                    data_type: format!("{:?}", c.column_type()),
                                })
                                .collect();
                        }
                        if rows.len() < MAX_QUERY_ROWS {
                            let mut decoded = Vec::with_capacity(row.columns().len());
                            for (idx, (_, col_data)) in row.cells().enumerate() {
                                decoded.push(decode_mssql_cell(&row, idx, col_data));
                            }
                            rows.push(decoded);
                        } else {
                            truncated = true;
                        }
                    }
                }
            }
        }

        let warning = if truncated {
            Some(format!(
                "Result truncated at {MAX_QUERY_ROWS} rows to preserve UI responsiveness."
            ))
        } else {
            None
        };

        Ok(QueryResultSet {
            columns,
            rows,
            affected_rows: 0,
            execution_ms: start.elapsed().as_millis() as u64,
            truncated,
            warning,
        })
    }
}

#[async_trait]
impl DatabaseDriver for MssqlDriver {
    fn db_kind(&self) -> DbKind {
        DbKind::Mssql
    }

    async fn test_connection(&self) -> Result<ConnectionTestResult, String> {
        let start = Instant::now();
        let client_arc = self.client_for_db(None).await?;
        let mut client = client_arc.lock().await;

        let row = client
            .simple_query("SELECT CAST(@@VERSION AS NVARCHAR(4000)) AS ver")
            .await
            .map_err(|e| format!("MS SQL Server ping failed: {e}"))?
            .into_row()
            .await
            .map_err(|e| format!("MS SQL Server ping read failed: {e}"))?;

        let raw_version = row
            .and_then(|r| r.try_get::<&str, _>("ver").ok().flatten().map(str::to_string))
            .unwrap_or_else(|| "SQL Server".to_string());
        let first_line = raw_version
            .lines()
            .next()
            .unwrap_or(&raw_version)
            .trim()
            .to_string();

        Ok(ConnectionTestResult {
            success: true,
            db_kind: DbKind::Mssql,
            server_version: Some(first_line.clone()),
            latency_ms: start.elapsed().as_millis() as u64,
            message: format!("Connected successfully ({first_line})"),
        })
    }

    async fn list_databases(&self) -> Result<Vec<DatabaseInfo>, String> {
        let client_arc = self.client_for_db(None).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .simple_query(
                r#"
                SELECT
                    d.name AS name,
                    d.collation_name AS collation,
                    SUSER_SNAME(d.owner_sid) AS owner
                FROM sys.databases d
                WHERE d.state = 0
                ORDER BY d.name
                "#,
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server databases: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server databases: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| DatabaseInfo {
                name: get_str(&r, "name"),
                charset: None,
                collation: get_opt_str(&r, "collation"),
                owner: get_opt_str(&r, "owner"),
                size_bytes: None,
            })
            .collect())
    }

    async fn list_schemas(&self, database: &str) -> Result<Vec<SchemaInfo>, String> {
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .simple_query(
                r#"
                SELECT
                    s.name AS name,
                    USER_NAME(s.principal_id) AS owner
                FROM sys.schemas s
                WHERE s.name NOT IN (
                    'sys', 'INFORMATION_SCHEMA', 'guest',
                    'db_owner', 'db_accessadmin', 'db_securityadmin',
                    'db_ddladmin', 'db_backupoperator', 'db_datareader',
                    'db_datawriter', 'db_denydatareader', 'db_denydatawriter'
                )
                ORDER BY CASE WHEN s.name = 'dbo' THEN 0 ELSE 1 END, s.name
                "#,
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server schemas: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server schemas: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| SchemaInfo {
                database: database.to_string(),
                name: get_str(&r, "name"),
                owner: get_opt_str(&r, "owner"),
            })
            .collect())
    }

    async fn list_tables(
        &self,
        database: &str,
        schema: Option<&str>,
    ) -> Result<Vec<TableInfo>, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .query(
                r#"
                SELECT
                    t.name AS name,
                    USER_NAME(COALESCE(t.principal_id, s.principal_id)) AS owner,
                    CAST(ISNULL(SUM(CASE WHEN p.index_id IN (0, 1) THEN p.rows ELSE 0 END), 0) AS BIGINT) AS rows_estimate,
                    CAST(ISNULL(SUM(a.total_pages) * 8192, 0) AS BIGINT) AS data_length_bytes,
                    CONVERT(NVARCHAR(30), t.modify_date, 120) AS modified_at,
                    CAST(ep.value AS NVARCHAR(4000)) AS comment
                FROM sys.tables t
                INNER JOIN sys.schemas s ON s.schema_id = t.schema_id
                LEFT JOIN sys.partitions p ON p.object_id = t.object_id
                LEFT JOIN sys.allocation_units a ON a.container_id = p.partition_id
                LEFT JOIN sys.extended_properties ep
                    ON ep.major_id = t.object_id AND ep.minor_id = 0 AND ep.name = 'MS_Description'
                WHERE s.name = @P1 AND t.is_ms_shipped = 0
                GROUP BY t.name, t.principal_id, s.principal_id, t.modify_date, ep.value
                ORDER BY t.name
                "#,
                &[&schema_name],
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server tables: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server tables: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| TableInfo {
                database: database.to_string(),
                schema: Some(schema_name.to_string()),
                name: get_str(&r, "name"),
                rows_estimate: r.try_get::<i64, _>("rows_estimate").ok().flatten(),
                data_length_bytes: r.try_get::<i64, _>("data_length_bytes").ok().flatten(),
                engine: Some("SQL Server".to_string()),
                tablespace: None,
                owner: get_opt_str(&r, "owner"),
                modified_at: get_opt_str(&r, "modified_at"),
                comment: get_opt_str(&r, "comment"),
            })
            .collect())
    }

    async fn list_views(
        &self,
        database: &str,
        schema: Option<&str>,
    ) -> Result<Vec<ViewInfo>, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .query(
                r#"
                SELECT
                    v.name AS name,
                    USER_NAME(COALESCE(v.principal_id, s.principal_id)) AS owner,
                    CAST(ep.value AS NVARCHAR(4000)) AS comment
                FROM sys.views v
                INNER JOIN sys.schemas s ON s.schema_id = v.schema_id
                LEFT JOIN sys.extended_properties ep
                    ON ep.major_id = v.object_id AND ep.minor_id = 0 AND ep.name = 'MS_Description'
                WHERE s.name = @P1 AND v.is_ms_shipped = 0
                ORDER BY v.name
                "#,
                &[&schema_name],
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server views: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server views: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| ViewInfo {
                database: database.to_string(),
                schema: Some(schema_name.to_string()),
                name: get_str(&r, "name"),
                owner: get_opt_str(&r, "owner"),
                is_updatable: Some(false),
                comment: get_opt_str(&r, "comment"),
            })
            .collect())
    }

    async fn list_columns(
        &self,
        database: &str,
        schema: Option<&str>,
        table: &str,
    ) -> Result<Vec<ColumnInfo>, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .query(
                r#"
                SELECT
                    c.name AS name,
                    CAST(c.column_id AS INT) AS ordinal_position,
                    ty.name AS data_type,
                    CASE
                        WHEN ty.name IN ('nvarchar', 'nchar') THEN
                            ty.name + '(' + CASE WHEN c.max_length = -1 THEN 'MAX' ELSE CAST(c.max_length / 2 AS VARCHAR(10)) END + ')'
                        WHEN ty.name IN ('varchar', 'char', 'varbinary', 'binary') THEN
                            ty.name + '(' + CASE WHEN c.max_length = -1 THEN 'MAX' ELSE CAST(c.max_length AS VARCHAR(10)) END + ')'
                        WHEN ty.name IN ('decimal', 'numeric') THEN
                            ty.name + '(' + CAST(c.precision AS VARCHAR(10)) + ',' + CAST(c.scale AS VARCHAR(10)) + ')'
                        ELSE ty.name
                    END AS column_type,
                    c.is_nullable AS is_nullable,
                    dc.definition AS default_value,
                    CAST(CASE WHEN pk.column_id IS NOT NULL THEN 1 ELSE 0 END AS BIT) AS is_primary_key,
                    c.is_identity AS is_auto_increment,
                    c.collation_name AS collation,
                    CAST(ep.value AS NVARCHAR(4000)) AS comment
                FROM sys.columns c
                INNER JOIN sys.objects o ON o.object_id = c.object_id
                INNER JOIN sys.schemas s ON s.schema_id = o.schema_id
                INNER JOIN sys.types ty ON ty.user_type_id = c.user_type_id
                LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id
                LEFT JOIN (
                    SELECT ic.object_id, ic.column_id
                    FROM sys.indexes i
                    INNER JOIN sys.index_columns ic
                        ON ic.object_id = i.object_id AND ic.index_id = i.index_id
                    WHERE i.is_primary_key = 1
                ) pk ON pk.object_id = c.object_id AND pk.column_id = c.column_id
                LEFT JOIN sys.extended_properties ep
                    ON ep.major_id = c.object_id AND ep.minor_id = c.column_id AND ep.name = 'MS_Description'
                WHERE s.name = @P1 AND o.name = @P2 AND o.type IN ('U', 'V')
                ORDER BY c.column_id
                "#,
                &[&schema_name, &table],
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server columns: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server columns: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| ColumnInfo {
                name: get_str(&r, "name"),
                ordinal_position: r.try_get::<i32, _>("ordinal_position").ok().flatten().unwrap_or(0),
                data_type: get_str(&r, "data_type"),
                column_type: get_str(&r, "column_type"),
                nullable: r.try_get::<bool, _>("is_nullable").ok().flatten().unwrap_or(true),
                default_value: get_opt_str(&r, "default_value"),
                is_primary_key: r.try_get::<bool, _>("is_primary_key").ok().flatten().unwrap_or(false),
                is_auto_increment: r.try_get::<bool, _>("is_auto_increment").ok().flatten().unwrap_or(false),
                character_set: None,
                collation: get_opt_str(&r, "collation"),
                comment: get_opt_str(&r, "comment"),
            })
            .collect())
    }

    async fn list_indexes(
        &self,
        database: &str,
        schema: Option<&str>,
        table: &str,
    ) -> Result<Vec<IndexInfo>, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .query(
                r#"
                SELECT
                    i.name AS index_name,
                    c.name AS column_name,
                    i.is_unique AS is_unique,
                    i.is_primary_key AS is_primary,
                    i.type_desc AS index_type
                FROM sys.indexes i
                INNER JOIN sys.index_columns ic
                    ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
                INNER JOIN sys.columns c
                    ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                INNER JOIN sys.tables t ON t.object_id = i.object_id
                INNER JOIN sys.schemas s ON s.schema_id = t.schema_id
                WHERE s.name = @P1 AND t.name = @P2 AND i.name IS NOT NULL
                ORDER BY i.is_primary_key DESC, i.name, ic.key_ordinal
                "#,
                &[&schema_name, &table],
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server indexes: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server indexes: {e}"))?;

        let mut grouped: BTreeMap<String, IndexInfo> = BTreeMap::new();
        for r in rows {
            let name = get_str(&r, "index_name");
            let col = get_str(&r, "column_name");
            let is_unique = r.try_get::<bool, _>("is_unique").ok().flatten().unwrap_or(false);
            let is_primary = r.try_get::<bool, _>("is_primary").ok().flatten().unwrap_or(false);
            let index_type = get_opt_str(&r, "index_type");

            let entry = grouped.entry(name.clone()).or_insert_with(|| IndexInfo {
                name,
                columns: Vec::new(),
                is_unique,
                is_primary,
                index_type,
                comment: None,
            });
            if !col.is_empty() {
                entry.columns.push(col);
            }
        }

        Ok(grouped.into_values().collect())
    }

    async fn list_foreign_keys(
        &self,
        database: &str,
        schema: Option<&str>,
        table: &str,
    ) -> Result<Vec<ForeignKeyInfo>, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .query(
                r#"
                SELECT
                    fk.name AS constraint_name,
                    pc.name AS column_name,
                    rs.name AS referenced_schema,
                    rt.name AS referenced_table,
                    rc.name AS referenced_column,
                    REPLACE(fk.update_referential_action_desc, '_', ' ') AS on_update,
                    REPLACE(fk.delete_referential_action_desc, '_', ' ') AS on_delete
                FROM sys.foreign_keys fk
                INNER JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
                INNER JOIN sys.tables pt ON pt.object_id = fk.parent_object_id
                INNER JOIN sys.schemas ps ON ps.schema_id = pt.schema_id
                INNER JOIN sys.columns pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id
                INNER JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id
                INNER JOIN sys.schemas rs ON rs.schema_id = rt.schema_id
                INNER JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id
                WHERE ps.name = @P1 AND pt.name = @P2
                ORDER BY fk.name, fkc.constraint_column_id
                "#,
                &[&schema_name, &table],
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server foreign keys: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server foreign keys: {e}"))?;

        let mut grouped: BTreeMap<String, ForeignKeyInfo> = BTreeMap::new();
        for r in rows {
            let name = get_str(&r, "constraint_name");
            let col = get_str(&r, "column_name");
            let ref_schema = get_opt_str(&r, "referenced_schema");
            let ref_table = get_str(&r, "referenced_table");
            let ref_col = get_str(&r, "referenced_column");
            let on_update = get_opt_str(&r, "on_update");
            let on_delete = get_opt_str(&r, "on_delete");

            let entry = grouped.entry(name.clone()).or_insert_with(|| ForeignKeyInfo {
                name,
                columns: Vec::new(),
                referenced_schema: ref_schema,
                referenced_table: ref_table,
                referenced_columns: Vec::new(),
                on_update,
                on_delete,
            });
            if !col.is_empty() {
                entry.columns.push(col);
            }
            if !ref_col.is_empty() {
                entry.referenced_columns.push(ref_col);
            }
        }

        Ok(grouped.into_values().collect())
    }

    async fn list_routines(
        &self,
        database: &str,
        schema: Option<&str>,
    ) -> Result<Vec<RoutineInfo>, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .query(
                r#"
                SELECT
                    ROUTINE_NAME AS name,
                    ROUTINE_TYPE AS routine_type,
                    DATA_TYPE AS return_type
                FROM INFORMATION_SCHEMA.ROUTINES
                WHERE ROUTINE_SCHEMA = @P1
                ORDER BY ROUTINE_TYPE, ROUTINE_NAME
                "#,
                &[&schema_name],
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server routines: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server routines: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| RoutineInfo {
                database: database.to_string(),
                schema: Some(schema_name.to_string()),
                name: get_str(&r, "name"),
                routine_type: get_str(&r, "routine_type"),
                return_type: get_opt_str(&r, "return_type"),
                definer: None,
                comment: None,
            })
            .collect())
    }

    async fn list_sequences(
        &self,
        database: &str,
        schema: Option<&str>,
    ) -> Result<Vec<SequenceInfo>, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let client_arc = self.client_for_db(Some(database)).await?;
        let mut client = client_arc.lock().await;

        let rows = client
            .query(
                r#"
                SELECT
                    seq.name AS name,
                    ty.name AS data_type,
                    CAST(seq.current_value AS BIGINT) AS last_value
                FROM sys.sequences seq
                INNER JOIN sys.schemas s ON s.schema_id = seq.schema_id
                INNER JOIN sys.types ty ON ty.user_type_id = seq.user_type_id
                WHERE s.name = @P1
                ORDER BY seq.name
                "#,
                &[&schema_name],
            )
            .await
            .map_err(|e| format!("Failed to list MS SQL Server sequences: {e}"))?
            .into_first_result()
            .await
            .map_err(|e| format!("Failed to read MS SQL Server sequences: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| SequenceInfo {
                database: database.to_string(),
                schema: schema_name.to_string(),
                name: get_str(&r, "name"),
                data_type: get_opt_str(&r, "data_type"),
                last_value: r.try_get::<i64, _>("last_value").ok().flatten(),
            })
            .collect())
    }

    async fn get_object_ddl(
        &self,
        database: &str,
        schema: Option<&str>,
        object_type: &str,
        object_name: &str,
    ) -> Result<String, String> {
        let schema_name = schema.filter(|s| !s.trim().is_empty()).unwrap_or("dbo");
        let q_schema = DbKind::Mssql.quote_identifier(schema_name);
        let q_name = DbKind::Mssql.quote_identifier(object_name);

        match object_type.to_ascii_lowercase().as_str() {
            "view" | "procedure" | "function" | "routine" => {
                let full_name = format!("{q_schema}.{q_name}");
                let client_arc = self.client_for_db(Some(database)).await?;
                let mut client = client_arc.lock().await;
                let row = client
                    .query(
                        "SELECT OBJECT_DEFINITION(OBJECT_ID(@P1)) AS def",
                        &[&full_name],
                    )
                    .await
                    .map_err(|e| format!("Failed to fetch MS SQL Server DDL: {e}"))?
                    .into_row()
                    .await
                    .map_err(|e| format!("Failed to read MS SQL Server DDL: {e}"))?;

                let def = row
                    .and_then(|r| get_opt_str(&r, "def"))
                    .unwrap_or_else(|| format!("-- Definition not available for {full_name}"));
                Ok(def)
            }
            "sequence" => Ok(format!(
                "CREATE SEQUENCE {q_schema}.{q_name}\n  AS BIGINT\n  START WITH 1\n  INCREMENT BY 1;"
            )),
            _ => {
                let cols = self.list_columns(database, Some(schema_name), object_name).await?;
                let indexes = self.list_indexes(database, Some(schema_name), object_name).await?;
                let fks = self.list_foreign_keys(database, Some(schema_name), object_name).await?;

                let mut lines: Vec<String> = Vec::new();
                let mut pk_cols: Vec<String> = Vec::new();
                for col in &cols {
                    let mut def = format!(
                        "  {} {}",
                        DbKind::Mssql.quote_identifier(&col.name),
                        col.column_type
                    );
                    if col.is_auto_increment {
                        def.push_str(" IDENTITY(1,1)");
                    }
                    if !col.nullable {
                        def.push_str(" NOT NULL");
                    } else {
                        def.push_str(" NULL");
                    }
                    if let Some(ref dflt) = col.default_value {
                        def.push_str(&format!(" DEFAULT {dflt}"));
                    }
                    lines.push(def);
                    if col.is_primary_key {
                        pk_cols.push(DbKind::Mssql.quote_identifier(&col.name));
                    }
                }
                if !pk_cols.is_empty() {
                    lines.push(format!("  PRIMARY KEY ({})", pk_cols.join(", ")));
                }
                for fk in &fks {
                    let src = fk
                        .columns
                        .iter()
                        .map(|c| DbKind::Mssql.quote_identifier(c))
                        .collect::<Vec<_>>()
                        .join(", ");
                    let ref_tbl = match fk.referenced_schema.as_deref() {
                        Some(rs) => format!(
                            "{}.{}",
                            DbKind::Mssql.quote_identifier(rs),
                            DbKind::Mssql.quote_identifier(&fk.referenced_table)
                        ),
                        None => DbKind::Mssql.quote_identifier(&fk.referenced_table),
                    };
                    let ref_cols = fk
                        .referenced_columns
                        .iter()
                        .map(|c| DbKind::Mssql.quote_identifier(c))
                        .collect::<Vec<_>>()
                        .join(", ");
                    let mut fk_line = format!(
                        "  CONSTRAINT {} FOREIGN KEY ({src}) REFERENCES {ref_tbl} ({ref_cols})",
                        DbKind::Mssql.quote_identifier(&fk.name)
                    );
                    if let Some(ref on_del) = fk.on_delete {
                        if on_del != "NO ACTION" {
                            fk_line.push_str(&format!(" ON DELETE {on_del}"));
                        }
                    }
                    if let Some(ref on_upd) = fk.on_update {
                        if on_upd != "NO ACTION" {
                            fk_line.push_str(&format!(" ON UPDATE {on_upd}"));
                        }
                    }
                    lines.push(fk_line);
                }

                let mut ddl = format!("CREATE TABLE {q_schema}.{q_name} (\n{}\n);", lines.join(",\n"));

                for idx in indexes.into_iter().filter(|i| !i.is_primary) {
                    let uniq = if idx.is_unique { "UNIQUE " } else { "" };
                    let idx_cols = idx
                        .columns
                        .iter()
                        .map(|c| DbKind::Mssql.quote_identifier(c))
                        .collect::<Vec<_>>()
                        .join(", ");
                    ddl.push_str(&format!(
                        "\n\nCREATE {uniq}INDEX {} ON {q_schema}.{q_name} ({idx_cols});",
                        DbKind::Mssql.quote_identifier(&idx.name)
                    ));
                }

                Ok(ddl)
            }
        }
    }

    async fn execute_query(
        &self,
        database: Option<&str>,
        _schema: Option<&str>,
        sql: &str,
    ) -> Result<QueryResultSet, String> {
        let client_arc = self.client_for_db(database).await?;
        let mut client = client_arc.lock().await;
        Self::run_single_on_client(&mut client, sql).await
    }

    async fn execute_batch(
        &self,
        database: Option<&str>,
        _schema: Option<&str>,
        sql_batch: &str,
    ) -> Result<BatchQueryResponse, String> {
        let overall = Instant::now();
        let statements = split_tsql_statements(sql_batch);
        let client_arc = self.client_for_db(database).await?;
        let mut client = client_arc.lock().await;

        let mut summaries = Vec::with_capacity(statements.len());
        for (idx, stmt) in statements.iter().enumerate() {
            let start = Instant::now();
            match Self::run_single_on_client(&mut client, stmt).await {
                Ok(rs) => {
                    let affected = rs.affected_rows;
                    let ms = rs.execution_ms;
                    summaries.push(StatementExecutionSummary {
                        index: idx,
                        sql_preview: preview_sql(stmt),
                        success: true,
                        affected_rows: affected,
                        execution_ms: ms,
                        error: None,
                        result_set: Some(rs),
                    });
                }
                Err(err) => {
                    summaries.push(StatementExecutionSummary {
                        index: idx,
                        sql_preview: preview_sql(stmt),
                        success: false,
                        affected_rows: 0,
                        execution_ms: start.elapsed().as_millis() as u64,
                        error: Some(err),
                        result_set: None,
                    });
                    break;
                }
            }
        }

        Ok(BatchQueryResponse {
            statements: summaries,
            total_execution_ms: overall.elapsed().as_millis() as u64,
        })
    }

    async fn close(&self) {
        let mut guard = self.clients.write().await;
        guard.clear();
    }
}

fn get_str(row: &Row, col: &str) -> String {
    row.try_get::<&str, _>(col)
        .ok()
        .flatten()
        .unwrap_or_default()
        .to_string()
}

fn get_opt_str(row: &Row, col: &str) -> Option<String> {
    row.try_get::<&str, _>(col)
        .ok()
        .flatten()
        .map(str::to_string)
}

fn decode_mssql_cell(row: &Row, idx: usize, col_data: &ColumnData<'_>) -> serde_json::Value {
    match col_data {
        ColumnData::U8(v) => v.map(|x| serde_json::json!(x)).unwrap_or(serde_json::Value::Null),
        ColumnData::I16(v) => v.map(|x| serde_json::json!(x)).unwrap_or(serde_json::Value::Null),
        ColumnData::I32(v) => v.map(|x| serde_json::json!(x)).unwrap_or(serde_json::Value::Null),
        ColumnData::I64(v) => v.map(|x| serde_json::json!(x)).unwrap_or(serde_json::Value::Null),
        ColumnData::F32(v) => v.map(|x| serde_json::json!(x)).unwrap_or(serde_json::Value::Null),
        ColumnData::F64(v) => v.map(|x| serde_json::json!(x)).unwrap_or(serde_json::Value::Null),
        ColumnData::Bit(v) => v.map(serde_json::Value::Bool).unwrap_or(serde_json::Value::Null),
        ColumnData::String(v) => v
            .as_ref()
            .map(|s| serde_json::Value::String(s.to_string()))
            .unwrap_or(serde_json::Value::Null),
        ColumnData::Guid(v) => v
            .map(|g| serde_json::Value::String(g.to_string()))
            .unwrap_or(serde_json::Value::Null),
        ColumnData::Binary(v) => v
            .as_ref()
            .map(|b| serde_json::Value::String(bytes_to_hex_preview(b)))
            .unwrap_or(serde_json::Value::Null),
        ColumnData::Xml(v) => v
            .as_ref()
            .map(|x| serde_json::Value::String(x.to_string()))
            .unwrap_or(serde_json::Value::Null),
        ColumnData::Numeric(v) => {
            if v.is_none() {
                serde_json::Value::Null
            } else {
                row.try_get::<Decimal, usize>(idx)
                    .ok()
                    .flatten()
                    .map(|d| serde_json::Value::String(d.to_string()))
                    .unwrap_or(serde_json::Value::Null)
            }
        }
        ColumnData::Date(v) => {
            if v.is_none() {
                serde_json::Value::Null
            } else {
                row.try_get::<NaiveDate, usize>(idx)
                    .ok()
                    .flatten()
                    .map(|d| serde_json::Value::String(d.to_string()))
                    .unwrap_or(serde_json::Value::Null)
            }
        }
        ColumnData::Time(v) => {
            if v.is_none() {
                serde_json::Value::Null
            } else {
                row.try_get::<NaiveTime, usize>(idx)
                    .ok()
                    .flatten()
                    .map(|t| serde_json::Value::String(t.to_string()))
                    .unwrap_or(serde_json::Value::Null)
            }
        }
        ColumnData::DateTime(v) => {
            if v.is_none() {
                serde_json::Value::Null
            } else {
                row.try_get::<NaiveDateTime, usize>(idx)
                    .ok()
                    .flatten()
                    .map(|dt| serde_json::Value::String(dt.format("%Y-%m-%d %H:%M:%S%.f").to_string()))
                    .unwrap_or(serde_json::Value::Null)
            }
        }
        ColumnData::SmallDateTime(v) => {
            if v.is_none() {
                serde_json::Value::Null
            } else {
                row.try_get::<NaiveDateTime, usize>(idx)
                    .ok()
                    .flatten()
                    .map(|dt| serde_json::Value::String(dt.format("%Y-%m-%d %H:%M:%S").to_string()))
                    .unwrap_or(serde_json::Value::Null)
            }
        }
        ColumnData::DateTime2(v) => {
            if v.is_none() {
                serde_json::Value::Null
            } else {
                row.try_get::<NaiveDateTime, usize>(idx)
                    .ok()
                    .flatten()
                    .map(|dt| serde_json::Value::String(dt.format("%Y-%m-%d %H:%M:%S%.f").to_string()))
                    .unwrap_or(serde_json::Value::Null)
            }
        }
        ColumnData::DateTimeOffset(v) => {
            if v.is_none() {
                serde_json::Value::Null
            } else {
                row.try_get::<DateTime<FixedOffset>, usize>(idx)
                    .ok()
                    .flatten()
                    .map(|dt| serde_json::Value::String(dt.to_rfc3339()))
                    .unwrap_or(serde_json::Value::Null)
            }
        }
    }
}

/// Split T-SQL scripts by standalone `GO` batch separators first, then by semicolons
/// when a batch does not contain procedural `BEGIN ... END` blocks.
fn split_tsql_statements(sql: &str) -> Vec<String> {
    let mut go_batches: Vec<String> = Vec::new();
    let mut current: Vec<&str> = Vec::new();

    for line in sql.lines() {
        if line.trim().eq_ignore_ascii_case("GO") {
            let joined = current.join("\n").trim().to_string();
            if !joined.is_empty() {
                go_batches.push(joined);
            }
            current.clear();
        } else {
            current.push(line);
        }
    }
    let tail = current.join("\n").trim().to_string();
    if !tail.is_empty() {
        go_batches.push(tail);
    }

    let mut out = Vec::new();
    for batch in go_batches {
        let upper = batch.to_ascii_uppercase();
        if upper.contains("CREATE PROCEDURE")
            || upper.contains("ALTER PROCEDURE")
            || upper.contains("CREATE FUNCTION")
            || upper.contains("ALTER FUNCTION")
            || upper.contains("CREATE TRIGGER")
            || upper.contains("ALTER TRIGGER")
        {
            out.push(batch);
        } else {
            out.extend(split_sql_statements(&batch));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_tsql_go_batches_and_semicolons() {
        let script = r#"
            SELECT 1;
            SELECT 2;
            GO
            CREATE PROCEDURE dbo.hello AS
            BEGIN
                SELECT 'hi';
            END
            GO
            SELECT 3
        "#;
        let parts = split_tsql_statements(script);
        assert_eq!(parts.len(), 4);
        assert_eq!(parts[0], "SELECT 1");
        assert_eq!(parts[1], "SELECT 2");
        assert!(parts[2].starts_with("CREATE PROCEDURE"));
        assert_eq!(parts[3], "SELECT 3");
    }
}
