use std::collections::BTreeMap;
use std::path::Path;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use futures_util::StreamExt;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions, SqliteRow};
use sqlx::{Column, Either, Executor, Row, TypeInfo, ValueRef};

use crate::drivers::{
    bytes_to_hex_preview, might_return_rows, preview_sql, split_sql_statements, DatabaseDriver,
    MAX_QUERY_ROWS,
};
use crate::models::{
    BatchQueryResponse, ColumnInfo, ConnectionProfile, ConnectionTestResult, DatabaseInfo, DbKind,
    ForeignKeyInfo, IndexInfo, QueryColumn, QueryResultSet, RoutineInfo, SchemaInfo, SequenceInfo,
    StatementExecutionSummary, TableInfo, ViewInfo,
};

pub struct SqliteDriver {
    pool: SqlitePool,
    db_path: String,
}

impl SqliteDriver {
    pub async fn connect(profile: &ConnectionProfile) -> Result<Self, String> {
        let raw_path = profile.host.trim();
        let target = if raw_path.is_empty() {
            profile
                .initial_database
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("")
        } else {
            raw_path
        };

        if target.is_empty() {
            return Err("SQLite database file path is required (or use :memory:)".to_string());
        }

        let timeout = Duration::from_secs(profile.connect_timeout_secs.max(3) as u64);

        let pool = if target.eq_ignore_ascii_case(":memory:") {
            SqlitePoolOptions::new()
                .max_connections(1)
                .acquire_timeout(timeout)
                .connect("sqlite::memory:")
                .await
                .map_err(|e| format!("Failed to open in-memory SQLite database: {e}"))?
        } else {
            let opts = SqliteConnectOptions::new()
                .filename(target)
                .create_if_missing(true);
            SqlitePoolOptions::new()
                .max_connections(1)
                .acquire_timeout(timeout)
                .connect_with(opts)
                .await
                .map_err(|e| format!("Failed to open SQLite database '{target}': {e}"))?
        };

        Ok(Self {
            pool,
            db_path: target.to_string(),
        })
    }

    fn db_ident(database: &str) -> String {
        let name = database.trim();
        let effective = if name.is_empty() { "main" } else { name };
        DbKind::Sqlite.quote_identifier(effective)
    }

    fn master_table(database: &str) -> String {
        let name = database.trim();
        if name.eq_ignore_ascii_case("temp") {
            "sqlite_temp_master".to_string()
        } else {
            format!("{}.sqlite_master", Self::db_ident(name))
        }
    }

    async fn run_single_on_conn(
        conn: &mut sqlx::SqliteConnection,
        sql: &str,
    ) -> Result<QueryResultSet, String> {
        let start = Instant::now();
        let mut columns: Vec<QueryColumn> = Vec::new();
        let mut rows: Vec<Vec<serde_json::Value>> = Vec::new();
        let mut affected_rows: u64 = 0;
        let mut truncated = false;

        {
            let mut stream = conn.fetch_many(sql);
            while let Some(item) = stream.next().await {
                match item {
                    Ok(Either::Left(res)) => {
                        affected_rows = affected_rows.saturating_add(res.rows_affected());
                    }
                    Ok(Either::Right(row)) => {
                        if columns.is_empty() {
                            columns = row
                                .columns()
                                .iter()
                                .map(|c| QueryColumn {
                                    name: c.name().to_string(),
                                    data_type: c.type_info().name().to_string(),
                                })
                                .collect();
                        }
                        if rows.len() < MAX_QUERY_ROWS {
                            let mut decoded = Vec::with_capacity(row.columns().len());
                            for idx in 0..row.columns().len() {
                                decoded.push(decode_sqlite_cell(&row, idx));
                            }
                            rows.push(decoded);
                        } else {
                            truncated = true;
                        }
                    }
                    Err(e) => return Err(format!("Query execution error: {e}")),
                }
            }
        }

        if columns.is_empty() && rows.is_empty() && might_return_rows(sql) {
            if let Ok(desc) = conn.describe(sql).await {
                columns = desc
                    .columns()
                    .iter()
                    .map(|c| QueryColumn {
                        name: c.name().to_string(),
                        data_type: c.type_info().name().to_string(),
                    })
                    .collect();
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
            affected_rows,
            execution_ms: start.elapsed().as_millis() as u64,
            truncated,
            warning,
        })
    }
}

#[async_trait]
impl DatabaseDriver for SqliteDriver {
    fn db_kind(&self) -> DbKind {
        DbKind::Sqlite
    }

    async fn test_connection(&self) -> Result<ConnectionTestResult, String> {
        let start = Instant::now();
        let row = sqlx::query("SELECT sqlite_version() AS ver")
            .fetch_one(&self.pool)
            .await
            .map_err(|e| format!("SQLite ping failed: {e}"))?;

        let version: String = row.try_get("ver").unwrap_or_else(|_| "unknown".to_string());
        Ok(ConnectionTestResult {
            success: true,
            db_kind: DbKind::Sqlite,
            server_version: Some(format!("SQLite {version}")),
            latency_ms: start.elapsed().as_millis() as u64,
            message: format!("Connected successfully (SQLite {version} · {})", self.db_path),
        })
    }

    async fn list_databases(&self) -> Result<Vec<DatabaseInfo>, String> {
        let rows = sqlx::query("PRAGMA database_list")
            .fetch_all(&self.pool)
            .await
            .map_err(|e| format!("Failed to list SQLite databases: {e}"))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let name: String = r.try_get("name").unwrap_or_else(|_| "main".to_string());
            let file: String = r.try_get("file").unwrap_or_default();
            let size_bytes = if !file.is_empty() {
                std::fs::metadata(Path::new(&file))
                    .ok()
                    .map(|m| m.len() as i64)
            } else {
                None
            };
            list.push(DatabaseInfo {
                name,
                charset: Some("UTF-8".to_string()),
                collation: None,
                owner: None,
                size_bytes,
            });
        }

        if list.is_empty() {
            list.push(DatabaseInfo {
                name: "main".to_string(),
                charset: Some("UTF-8".to_string()),
                collation: None,
                owner: None,
                size_bytes: None,
            });
        }
        Ok(list)
    }

    async fn list_schemas(&self, _database: &str) -> Result<Vec<SchemaInfo>, String> {
        // SQLite uses a 2-level Database -> Objects hierarchy without sub-schemas.
        Ok(Vec::new())
    }

    async fn list_tables(
        &self,
        database: &str,
        _schema: Option<&str>,
    ) -> Result<Vec<TableInfo>, String> {
        let master = Self::master_table(database);
        let sql = format!(
            "SELECT name FROM {master} WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        );
        let rows = sqlx::query(&sql)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| format!("Failed to list SQLite tables: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| TableInfo {
                database: database.to_string(),
                schema: None,
                name: r.try_get("name").unwrap_or_default(),
                rows_estimate: None,
                data_length_bytes: None,
                engine: Some("SQLite".to_string()),
                tablespace: None,
                owner: None,
                modified_at: None,
                comment: None,
            })
            .collect())
    }

    async fn list_views(
        &self,
        database: &str,
        _schema: Option<&str>,
    ) -> Result<Vec<ViewInfo>, String> {
        let master = Self::master_table(database);
        let sql = format!("SELECT name FROM {master} WHERE type = 'view' ORDER BY name");
        let rows = sqlx::query(&sql)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| format!("Failed to list SQLite views: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| ViewInfo {
                database: database.to_string(),
                schema: None,
                name: r.try_get("name").unwrap_or_default(),
                owner: None,
                is_updatable: Some(false),
                comment: None,
            })
            .collect())
    }

    async fn list_columns(
        &self,
        database: &str,
        _schema: Option<&str>,
        table: &str,
    ) -> Result<Vec<ColumnInfo>, String> {
        let db_q = Self::db_ident(database);
        let tbl_q = DbKind::Sqlite.quote_identifier(table);

        // Fetch table DDL to detect AUTOINCREMENT
        let master = Self::master_table(database);
        let ddl_sql = format!("SELECT sql FROM {master} WHERE type IN ('table', 'view') AND name = ?");
        let table_ddl: String = sqlx::query(&ddl_sql)
            .bind(table)
            .fetch_optional(&self.pool)
            .await
            .ok()
            .flatten()
            .and_then(|r| r.try_get::<Option<String>, _>("sql").ok().flatten())
            .unwrap_or_default();
        let ddl_upper = table_ddl.to_ascii_uppercase();
        let has_autoincrement = ddl_upper.contains("AUTOINCREMENT");

        let pragma_sql = format!("PRAGMA {db_q}.table_info({tbl_q})");
        let rows = sqlx::query(&pragma_sql)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| format!("Failed to list SQLite columns: {e}"))?;

        Ok(rows
            .into_iter()
            .map(|r| {
                let cid: i32 = r.try_get("cid").unwrap_or(0);
                let name: String = r.try_get("name").unwrap_or_default();
                let col_type: String = r.try_get("type").unwrap_or_default();
                let notnull: i32 = r.try_get("notnull").unwrap_or(0);
                let dflt_value: Option<String> = r.try_get("dflt_value").ok().flatten();
                let pk: i32 = r.try_get("pk").unwrap_or(0);

                let base_type = col_type
                    .split('(')
                    .next()
                    .unwrap_or(&col_type)
                    .trim()
                    .to_string();
                let is_pk = pk > 0;
                let is_auto = is_pk
                    && has_autoincrement
                    && base_type.eq_ignore_ascii_case("INTEGER");

                ColumnInfo {
                    name,
                    ordinal_position: cid + 1,
                    data_type: if base_type.is_empty() {
                        "TEXT".to_string()
                    } else {
                        base_type
                    },
                    column_type: if col_type.is_empty() {
                        "TEXT".to_string()
                    } else {
                        col_type
                    },
                    nullable: notnull == 0 && !is_pk,
                    default_value: dflt_value,
                    is_primary_key: is_pk,
                    is_auto_increment: is_auto,
                    character_set: None,
                    collation: None,
                    comment: None,
                }
            })
            .collect())
    }

    async fn list_indexes(
        &self,
        database: &str,
        _schema: Option<&str>,
        table: &str,
    ) -> Result<Vec<IndexInfo>, String> {
        let db_q = Self::db_ident(database);
        let tbl_q = DbKind::Sqlite.quote_identifier(table);
        let idx_list_sql = format!("PRAGMA {db_q}.index_list({tbl_q})");

        let rows = sqlx::query(&idx_list_sql)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| format!("Failed to list SQLite indexes: {e}"))?;

        let mut indexes = Vec::with_capacity(rows.len());
        for r in rows {
            let name: String = r.try_get("name").unwrap_or_default();
            let unique: i32 = r.try_get("unique").unwrap_or(0);
            let origin: String = r.try_get("origin").unwrap_or_default();

            let idx_q = DbKind::Sqlite.quote_identifier(&name);
            let info_sql = format!("PRAGMA {db_q}.index_info({idx_q})");
            let col_rows = sqlx::query(&info_sql)
                .fetch_all(&self.pool)
                .await
                .unwrap_or_default();

            let columns: Vec<String> = col_rows
                .into_iter()
                .filter_map(|cr| cr.try_get::<Option<String>, _>("name").ok().flatten())
                .collect();

            indexes.push(IndexInfo {
                name,
                columns,
                is_unique: unique != 0,
                is_primary: origin == "pk",
                index_type: Some("BTREE".to_string()),
                comment: None,
            });
        }

        Ok(indexes)
    }

    async fn list_foreign_keys(
        &self,
        database: &str,
        _schema: Option<&str>,
        table: &str,
    ) -> Result<Vec<ForeignKeyInfo>, String> {
        let db_q = Self::db_ident(database);
        let tbl_q = DbKind::Sqlite.quote_identifier(table);
        let sql = format!("PRAGMA {db_q}.foreign_key_list({tbl_q})");

        let rows = sqlx::query(&sql)
            .fetch_all(&self.pool)
            .await
            .map_err(|e| format!("Failed to list SQLite foreign keys: {e}"))?;

        let mut grouped: BTreeMap<i32, ForeignKeyInfo> = BTreeMap::new();
        for r in rows {
            let id: i32 = r.try_get("id").unwrap_or(0);
            let ref_table: String = r.try_get("table").unwrap_or_default();
            let from_col: String = r.try_get("from").unwrap_or_default();
            let to_col: String = r.try_get("to").unwrap_or_default();
            let on_update: Option<String> = r.try_get("on_update").ok().flatten();
            let on_delete: Option<String> = r.try_get("on_delete").ok().flatten();

            let entry = grouped.entry(id).or_insert_with(|| ForeignKeyInfo {
                name: format!("fk_{table}_{id}"),
                columns: Vec::new(),
                referenced_schema: None,
                referenced_table: ref_table,
                referenced_columns: Vec::new(),
                on_update,
                on_delete,
            });

            if !from_col.is_empty() {
                entry.columns.push(from_col);
            }
            if !to_col.is_empty() {
                entry.referenced_columns.push(to_col);
            }
        }

        Ok(grouped.into_values().collect())
    }

    async fn list_routines(
        &self,
        _database: &str,
        _schema: Option<&str>,
    ) -> Result<Vec<RoutineInfo>, String> {
        Ok(Vec::new())
    }

    async fn list_sequences(
        &self,
        _database: &str,
        _schema: Option<&str>,
    ) -> Result<Vec<SequenceInfo>, String> {
        Ok(Vec::new())
    }

    async fn get_object_ddl(
        &self,
        database: &str,
        _schema: Option<&str>,
        object_type: &str,
        object_name: &str,
    ) -> Result<String, String> {
        let master = Self::master_table(database);
        let sqlite_type = match object_type.to_ascii_lowercase().as_str() {
            "view" => "view",
            "index" => "index",
            "trigger" => "trigger",
            _ => "table",
        };
        let sql = format!("SELECT sql FROM {master} WHERE type = ? AND name = ?");
        let row = sqlx::query(&sql)
            .bind(sqlite_type)
            .bind(object_name)
            .fetch_optional(&self.pool)
            .await
            .map_err(|e| format!("Failed to fetch SQLite DDL for {object_name}: {e}"))?;

        if let Some(r) = row {
            if let Ok(Some(ddl)) = r.try_get::<Option<String>, _>("sql") {
                return Ok(format!("{ddl};"));
            }
        }

        Err(format!(
            "DDL not found for SQLite {sqlite_type} '{object_name}'"
        ))
    }

    async fn execute_query(
        &self,
        _database: Option<&str>,
        _schema: Option<&str>,
        sql: &str,
    ) -> Result<QueryResultSet, String> {
        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| format!("Failed to acquire SQLite connection: {e}"))?;
        Self::run_single_on_conn(&mut conn, sql).await
    }

    async fn execute_batch(
        &self,
        _database: Option<&str>,
        _schema: Option<&str>,
        sql_batch: &str,
    ) -> Result<BatchQueryResponse, String> {
        let overall = Instant::now();
        let statements = split_sql_statements(sql_batch);
        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| format!("Failed to acquire SQLite connection: {e}"))?;

        let mut summaries = Vec::with_capacity(statements.len());
        for (idx, stmt) in statements.iter().enumerate() {
            let start = Instant::now();
            match Self::run_single_on_conn(&mut conn, stmt).await {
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
        self.pool.close().await;
    }
}

fn decode_sqlite_cell(row: &SqliteRow, idx: usize) -> serde_json::Value {
    let raw = match row.try_get_raw(idx) {
        Ok(r) => r,
        Err(_) => return serde_json::Value::Null,
    };
    if raw.is_null() {
        return serde_json::Value::Null;
    }

    let type_name = raw.type_info().name().to_ascii_uppercase();
    match type_name.as_str() {
        "BOOLEAN" | "BOOL" => row
            .try_get::<bool, _>(idx)
            .map(serde_json::Value::Bool)
            .unwrap_or(serde_json::Value::Null),
        "INTEGER" | "INT" | "INT4" | "INT8" | "BIGINT" => {
            if let Ok(v) = row.try_get::<i64, _>(idx) {
                serde_json::json!(v)
            } else if let Ok(v) = row.try_get::<String, _>(idx) {
                serde_json::Value::String(v)
            } else {
                serde_json::Value::Null
            }
        }
        "REAL" | "FLOAT" | "DOUBLE" | "NUMERIC" => {
            if let Ok(v) = row.try_get::<f64, _>(idx) {
                serde_json::json!(v)
            } else if let Ok(v) = row.try_get::<String, _>(idx) {
                serde_json::Value::String(v)
            } else {
                serde_json::Value::Null
            }
        }
        "BLOB" => {
            if let Ok(bytes) = row.try_get::<Vec<u8>, _>(idx) {
                serde_json::Value::String(bytes_to_hex_preview(&bytes))
            } else {
                serde_json::Value::Null
            }
        }
        _ => {
            // SQLite has dynamic typing per cell, so fallback cleanly across types.
            if let Ok(v) = row.try_get::<String, _>(idx) {
                serde_json::Value::String(v)
            } else if let Ok(v) = row.try_get::<i64, _>(idx) {
                serde_json::json!(v)
            } else if let Ok(v) = row.try_get::<f64, _>(idx) {
                serde_json::json!(v)
            } else if let Ok(bytes) = row.try_get::<Vec<u8>, _>(idx) {
                serde_json::Value::String(bytes_to_hex_preview(&bytes))
            } else {
                serde_json::Value::Null
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{HttpTunnelConfig, SshTunnelConfig, SslConfig};

    fn memory_profile() -> ConnectionProfile {
        let now = chrono::Utc::now().to_rfc3339();
        ConnectionProfile {
            id: "test-sqlite".to_string(),
            name: "In-Memory SQLite".to_string(),
            group_name: None,
            db_kind: DbKind::Sqlite,
            host: ":memory:".to_string(),
            port: 0,
            initial_database: None,
            username: String::new(),
            password: None,
            save_password: false,
            color: None,
            encoding: Some("UTF-8".to_string()),
            keepalive_secs: 60,
            connect_timeout_secs: 10,
            auto_connect: false,
            ssl: SslConfig::default(),
            ssh: SshTunnelConfig::default(),
            http_tunnel: HttpTunnelConfig::default(),
            created_at: now.clone(),
            updated_at: now,
        }
    }

    #[tokio::test]
    async fn sqlite_driver_end_to_end_metadata_and_query() {
        let drv = SqliteDriver::connect(&memory_profile()).await.unwrap();
        let ping = drv.test_connection().await.unwrap();
        assert!(ping.success);
        assert_eq!(ping.db_kind, DbKind::Sqlite);

        let dbs = drv.list_databases().await.unwrap();
        assert!(dbs.iter().any(|d| d.name == "main"));

        let batch = drv
            .execute_batch(
                Some("main"),
                None,
                r#"
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    email TEXT NOT NULL UNIQUE,
                    score REAL DEFAULT 0.0
                );
                INSERT INTO users (email, score) VALUES ('alice@example.com', 98.5);
                CREATE VIEW active_users AS SELECT id, email FROM users;
                "#,
            )
            .await
            .unwrap();
        assert_eq!(batch.statements.len(), 3);
        assert!(batch.statements.iter().all(|s| s.success));

        let tables = drv.list_tables("main", None).await.unwrap();
        assert_eq!(tables.len(), 1);
        assert_eq!(tables[0].name, "users");

        let views = drv.list_views("main", None).await.unwrap();
        assert_eq!(views.len(), 1);
        assert_eq!(views[0].name, "active_users");

        let cols = drv.list_columns("main", None, "users").await.unwrap();
        assert_eq!(cols.len(), 3);
        assert!(cols[0].is_primary_key);
        assert!(cols[0].is_auto_increment);

        let ddl = drv.get_object_ddl("main", None, "table", "users").await.unwrap();
        assert!(ddl.contains("CREATE TABLE users"));

        let rs = drv
            .execute_query(Some("main"), None, "SELECT id, email, score FROM users")
            .await
            .unwrap();
        assert_eq!(rs.columns.len(), 3);
        assert_eq!(rs.rows.len(), 1);
        assert_eq!(rs.rows[0][1], serde_json::json!("alice@example.com"));

        // Empty table SELECT should still return column metadata
        drv.execute_query(
            Some("main"),
            None,
            "CREATE TABLE empty_items (id INTEGER PRIMARY KEY, title TEXT NOT NULL)",
        )
        .await
        .unwrap();
        let empty_rs = drv
            .execute_query(Some("main"), None, "SELECT * FROM empty_items LIMIT 100 OFFSET 0")
            .await
            .unwrap();
        assert_eq!(empty_rs.rows.len(), 0);
        assert_eq!(empty_rs.columns.len(), 2);
        assert_eq!(empty_rs.columns[0].name, "id");
        assert_eq!(empty_rs.columns[1].name, "title");

        drv.close().await;
    }
}
