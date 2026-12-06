import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Columns3,
  Copy,
  Database,
  Edit3,
  FolderOpen,
  KeyRound,
  Layers,
  Loader2,
  Play,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Search,
  Server,
  Terminal,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { getDemoTableMeta } from "../lib/demo-data";
import { t } from "../lib/i18n";
import { tauriApi } from "../lib/tauri-api";
import {
  buildAlterDatabaseSql,
  buildCreateDatabaseSql,
  buildCreateRoutineSql,
  buildDropViewSql,
  defaultSchemaName,
  formatQualifiedTable,
  hasSchemaHierarchy,
} from "../lib/sql-builder";
import {
  makeDbKey,
  makeScopeKey,
  type ObjectCategory,
  useWorkbenchStore,
} from "../store/workbenchStore";
import type { ColumnInfo, ConnectionProfile, DatabaseInfo } from "../types/database";
import { isMacOS } from "../utils/platform";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { DbEngineIcon } from "./DbEngineIcon";
import {
  FunctionWizardModal,
  shouldShowFunctionWizard,
} from "./FunctionWizardModal";

interface ConnectionTreeProps {
  width: number;
}

/** Navicat-style 3-tier Database Cylinder Icon (Green when opened, Gray when closed) */
function NavicatDbCylinderIcon({ opened }: { opened: boolean }) {
  const topColor = opened ? "#34d399" : "#cbd5e1";
  const tier1 = opened ? "#10b981" : "#94a3b8";
  const tier2 = opened ? "#059669" : "#64748b";
  const tier3 = opened ? "#047857" : "#475569";

  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0">
      {/* Bottom tier */}
      <path
        d="M3 12.2v3.1C3 16.8 6.13 18 10 18s7-1.2 7-2.7v-3.1c0 1.5-3.13 2.7-7 2.7s-7-1.2-7-2.7z"
        fill={tier3}
      />
      {/* Middle tier */}
      <path
        d="M3 8.4v3.1c0 1.5 3.13 2.7 7 2.7s7-1.2 7-2.7V8.4c0 1.5-3.13 2.7-7 2.7S3 9.9 3 8.4z"
        fill={tier2}
      />
      {/* Upper tier */}
      <path
        d="M3 4.7v3.1c0 1.5 3.13 2.7 7 2.7s7-1.2 7-2.7V4.7c0 1.5-3.13 2.7-7 2.7S3 6.2 3 4.7z"
        fill={tier1}
      />
      {/* Top cap */}
      <ellipse cx="10" cy="4.7" rx="7" ry="2.5" fill={topColor} />
    </svg>
  );
}

/** Navicat-style Blue Table Grid Icon */
function NavicatTableIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0">
      <rect x="2" y="2" width="16" height="16" rx="2.5" fill="#60a5fa" />
      <path
        d="M2 4.5C2 3.12 3.12 2 4.5 2h11C16.88 2 18 3.12 18 4.5V6H2V4.5z"
        fill="#1d4ed8"
      />
      {/* Grid cells */}
      <rect x="3.5" y="7.5" width="3.6" height="2.4" rx="0.4" fill="#dbeafe" />
      <rect x="8.2" y="7.5" width="3.6" height="2.4" rx="0.4" fill="#bfdbfe" />
      <rect x="12.9" y="7.5" width="3.6" height="2.4" rx="0.4" fill="#93c5fd" />
      <rect x="3.5" y="10.8" width="3.6" height="2.4" rx="0.4" fill="#bfdbfe" />
      <rect x="8.2" y="10.8" width="3.6" height="2.4" rx="0.4" fill="#dbeafe" />
      <rect x="12.9" y="10.8" width="3.6" height="2.4" rx="0.4" fill="#bfdbfe" />
      <rect x="3.5" y="14.1" width="3.6" height="2.4" rx="0.4" fill="#93c5fd" />
      <rect x="8.2" y="14.1" width="3.6" height="2.4" rx="0.4" fill="#bfdbfe" />
      <rect x="12.9" y="14.1" width="3.6" height="2.4" rx="0.4" fill="#dbeafe" />
    </svg>
  );
}

/** Navicat-style View Icon (Blue Grid + Glasses) */
function NavicatViewIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0">
      <rect x="2" y="2" width="15" height="14" rx="2.5" fill="#60a5fa" />
      <path
        d="M2 4.5C2 3.12 3.12 2 4.5 2h10C15.88 2 17 3.12 17 4.5V5.8H2V4.5z"
        fill="#2563eb"
      />
      <rect x="3.5" y="7" width="3.5" height="2.2" rx="0.4" fill="#dbeafe" />
      <rect x="8" y="7" width="3.5" height="2.2" rx="0.4" fill="#bfdbfe" />
      <rect x="3.5" y="10.2" width="3.5" height="2.2" rx="0.4" fill="#bfdbfe" />
      {/* Glasses overlay */}
      <circle cx="9.5" cy="15.2" r="2.8" fill="#1d4ed8" stroke="#eff6ff" strokeWidth="1.1" />
      <circle cx="15.5" cy="15.2" r="2.8" fill="#1d4ed8" stroke="#eff6ff" strokeWidth="1.1" />
      <line x1="12.1" y1="15.2" x2="12.9" y2="15.2" stroke="#eff6ff" strokeWidth="1.2" />
    </svg>
  );
}

/** Navicat-style Function (fx) Icon */
function NavicatFunctionIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0">
      <path
        d="M9.5 3.5c-1.8 0-2.7 1.1-3 2.9L5.8 10H3.8v1.8h1.7l-.7 4.2c-.2 1-.6 1.4-1.4 1.4-.4 0-.7-.1-1-.2l-.3 1.6c.4.2 1 .3 1.6.3 1.9 0 2.9-1.1 3.3-3.1l.7-4.2h2.4V10H8l.6-3.4c.2-1 .6-1.4 1.4-1.4.4 0 .8.1 1.1.2l.3-1.6c-.4-.2-1.1-.3-1.9-.3z"
        fill="#0ea5e9"
      />
      <path
        d="M12.2 11.2l2.1 2.9-2.2 2.9h1.9l1.3-1.8 1.3 1.8h1.9l-2.2-2.9 2.1-2.9h-1.9l-1.2 1.7-1.2-1.7h-1.9z"
        fill="#38bdf8"
      />
    </svg>
  );
}

/** Navicat-style Event (Green Clock) Icon */
function NavicatEventIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0">
      <circle cx="10" cy="10" r="8" fill="#22c55e" />
      <circle cx="10" cy="10" r="6" fill="#f0fdf4" />
      <line
        x1="10"
        y1="10"
        x2="10"
        y2="6.2"
        stroke="#15803d"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="10"
        y1="10"
        x2="6.8"
        y2="10"
        stroke="#15803d"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="10"
        y1="10"
        x2="13.2"
        y2="13.2"
        stroke="#f97316"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Navicat-style Query (Overlapping Orange & Blue Grids) Icon */
function NavicatQueryIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0">
      {/* Back orange grid */}
      <rect x="7" y="2" width="11" height="10" rx="2" fill="#fb923c" />
      <path
        d="M7 4C7 2.9 7.9 2 9 2h7c1.1 0 2 .9 2 2v1.2H7V4z"
        fill="#ea580c"
      />
      {/* Front blue grid */}
      <rect x="2" y="8" width="11" height="10" rx="2" fill="#60a5fa" />
      <path
        d="M2 10c0-1.1.9-2 2-2h7c1.1 0 2 .9 2 2v1.2H2V10z"
        fill="#2563eb"
      />
      <rect x="3.5" y="12.2" width="3.5" height="2" rx="0.3" fill="#dbeafe" />
      <rect x="8" y="12.2" width="3.5" height="2" rx="0.3" fill="#bfdbfe" />
      <rect x="3.5" y="15" width="3.5" height="2" rx="0.3" fill="#bfdbfe" />
      <rect x="8" y="15" width="3.5" height="2" rx="0.3" fill="#dbeafe" />
    </svg>
  );
}

export function ConnectionTree({ width }: ConnectionTreeProps) {
  const {
    sessionTabs,
    activeSessionTabId,
    openedDatabases,
    connectionStates,
    connectionErrors,
    databasesByProfile,
    schemasByDb,
    tablesByScope,
    viewsByScope,
    routinesByScope,
    sequencesByScope,
    savedQueries,
    loadingNodes,
    expandedNodes,
    selectedScope,
    treeFilter,
    theme,
    language,
    setTreeFilter,
    openConnectionModal,
    connectProfile,
    disconnectProfile,
    deleteProfile,
    closeSessionTab,
    cancelConnection,
    loadDatabases,
    loadSchemas,
    loadScopeObjects,
    openDatabase,
    closeDatabase,
    createDatabase,
    alterDatabase,
    dropDatabase,
    setNodeExpanded,
    toggleNodeExpanded,
    selectScope,
    selectObject,
    openTableDataTab,
    openTableDesignTab,
    openNewTableDesignTab,
    openNewViewDesignTab,
    openNewRoutineDesignTab,
    openRoutineDesignTab,
    openQueryTab,
    openSavedQueryTab,
    deleteSavedQuery,
    dropTable,
    truncateTable,
    renameTable,
    renameView,
    dropRoutine,
    renameRoutine,
    appendLog,
  } = useWorkbenchStore();

  const asideRef = useRef<HTMLElement>(null);

  const [menuState, setMenuState] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);
  const [focusedNodeKey, setFocusedNodeKey] = useState<string | null>(null);
  const [tableColumnsCache, setTableColumnsCache] = useState<
    Record<string, { columns: ColumnInfo[]; loading: boolean }>
  >({});

  // Database Create / Edit Modal state
  const [dbModal, setDbModal] = useState<{
    mode: "create" | "edit";
    profile: ConnectionProfile;
    originalName: string;
    name: string;
    charset: string;
    collation: string;
    filePath: string;
    submitting: boolean;
    error: string | null;
  } | null>(null);

  // Function Wizard Modal state
  const [funcWizard, setFuncWizard] = useState<{
    profile: ConnectionProfile;
    database: string;
    schema: string | null;
  } | null>(null);

  // Inline Rename state (Tables / Views / Routines)
  const [inlineRename, setInlineRename] = useState<{
    profile: ConnectionProfile;
    database: string;
    schema: string | null;
    category: "tables" | "views" | "routines";
    oldName: string;
    draftName: string;
    routineType?: "PROCEDURE" | "FUNCTION";
    submitting?: boolean;
  } | null>(null);

  // Confirmation Modal state (Drop Database / Delete Connection / Drop or Truncate Table / Drop View / Drop Routine)
  const [confirmModal, setConfirmModal] = useState<
    | {
        kind: "drop-db";
        profile: ConnectionProfile;
        dbName: string;
        submitting: boolean;
        error: string | null;
      }
    | {
        kind: "delete-conn";
        profile: ConnectionProfile;
        submitting: boolean;
        error: string | null;
      }
    | {
        kind: "drop-table" | "truncate-table" | "drop-view";
        profile: ConnectionProfile;
        database: string;
        schema: string | null;
        tableName: string;
        submitting: boolean;
        error: string | null;
      }
    | {
        kind: "drop-routine";
        profile: ConnectionProfile;
        database: string;
        schema: string | null;
        routineName: string;
        routineType: "PROCEDURE" | "FUNCTION";
        submitting: boolean;
        error: string | null;
      }
    | null
  >(null);

  const isMac = isMacOS();
  const isDark = theme === "dark";
  const filterLower = treeFilter.trim().toLowerCase();

  // Active Site Session
  const activeSession =
    sessionTabs.find((s) => s.id === activeSessionTabId) ?? sessionTabs[0] ?? null;
  const activeProfile =
    useWorkbenchStore.getState().getProfileById(activeSession?.profileId) ??
    useWorkbenchStore.getState().getProfileById(selectedScope?.profileId) ??
    null;

  const isSiteConnected =
    activeProfile != null &&
    (connectionStates[activeProfile.id] === "connected" ||
      connectionStates[activeProfile.id] === "demo");

  const commitInlineRename = async () => {
    if (!inlineRename || inlineRename.submitting) return;
    const nextName = inlineRename.draftName.trim();
    if (!nextName || nextName === inlineRename.oldName) {
      setInlineRename(null);
      return;
    }

    const current = inlineRename;
    setInlineRename({ ...current, submitting: true });
    try {
      if (current.category === "tables") {
        await renameTable(
          current.profile.id,
          current.database,
          current.schema,
          current.oldName,
          nextName
        );
      } else if (current.category === "views") {
        await renameView(
          current.profile.id,
          current.database,
          current.schema,
          current.oldName,
          nextName
        );
      } else if (current.category === "routines") {
        await renameRoutine(
          current.profile.id,
          current.database,
          current.schema,
          current.oldName,
          nextName,
          current.routineType ?? "PROCEDURE"
        );
      }
      void selectObject(
        current.profile.id,
        current.database,
        current.schema,
        current.category,
        nextName
      );
      setInlineRename(null);
    } catch (err) {
      appendLog({
        level: "error",
        profileName: current.profile.name,
        message:
          language === "en"
            ? `Rename failed: ${String(err)}`
            : `重新命名失敗：${String(err)}`,
      });
      setInlineRename(null);
    }
  };

  // Global keyboard shortcut: Windows/Linux F2, macOS Enter to inline-rename selected Table / View / Function
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (inlineRename || menuState || dbModal || confirmModal || funcWizard) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const isTrigger = isMac
        ? e.key === "Enter" &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.shiftKey &&
          (asideRef.current?.contains(document.activeElement) ||
            document.activeElement === document.body)
        : e.key === "F2" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;

      if (!isTrigger) return;
      if (!activeProfile || !selectedScope?.objectName || !selectedScope.database) return;
      if (selectedScope.profileId !== activeProfile.id) return;
      if (
        selectedScope.category !== "tables" &&
        selectedScope.category !== "views" &&
        selectedScope.category !== "routines"
      ) {
        return;
      }

      e.preventDefault();
      const sKey = makeScopeKey(
        activeProfile.id,
        selectedScope.database,
        selectedScope.schema ?? null
      );
      let routineType: "PROCEDURE" | "FUNCTION" | undefined;
      if (selectedScope.category === "routines") {
        const found = (routinesByScope[sKey] ?? []).find(
          (r) => r.name === selectedScope.objectName
        );
        routineType =
          found?.routineType?.toUpperCase() === "FUNCTION"
            ? "FUNCTION"
            : "PROCEDURE";
      }

      setInlineRename({
        profile: activeProfile,
        database: selectedScope.database,
        schema: selectedScope.schema ?? null,
        category: selectedScope.category,
        oldName: selectedScope.objectName,
        draftName: selectedScope.objectName,
        routineType,
      });
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isMac,
    activeProfile,
    selectedScope,
    routinesByScope,
    inlineRename,
    menuState,
    dbModal,
    confirmModal,
    funcWizard,
  ]);

  const handleDoubleClickDatabase = async (
    profile: ConnectionProfile,
    dbName: string
  ) => {
    const dbKey = makeDbKey(profile.id, dbName);
    const isOpened = !!openedDatabases[dbKey];
    const nodeKey = `db:${dbKey}`;

    if (!isOpened) {
      await openDatabase(profile.id, dbName);
      return;
    }

    toggleNodeExpanded(nodeKey);
  };

  const handleSingleClickDatabase = (profile: ConnectionProfile, dbName: string) => {
    const dbKey = makeDbKey(profile.id, dbName);
    setFocusedNodeKey(`db:${dbKey}`);
    const isOpened = !!openedDatabases[dbKey];
    if (isOpened) {
      void selectScope({
        profileId: profile.id,
        database: dbName,
        schema: defaultSchemaName(profile.dbKind),
        category: selectedScope?.category ?? "tables",
        objectName: null,
      });
    } else {
      useWorkbenchStore.setState({
        selectedScope: {
          profileId: profile.id,
          database: dbName,
          schema: null,
          category: "tables",
          objectName: null,
        },
      });
    }
  };

  const handleToggleSchema = async (
    profile: ConnectionProfile,
    dbName: string,
    schemaName: string
  ) => {
    const sKey = makeScopeKey(profile.id, dbName, schemaName);
    const nodeKey = `schema:${sKey}`;
    setFocusedNodeKey(nodeKey);
    const next = !expandedNodes[nodeKey];
    setNodeExpanded(nodeKey, next);

    if (next && !tablesByScope[sKey]) {
      await loadScopeObjects(profile.id, dbName, schemaName);
    }
    await selectScope({
      profileId: profile.id,
      database: dbName,
      schema: schemaName,
      category: "tables",
    });
  };

  const handleToggleTableNode = async (
    profile: ConnectionProfile,
    database: string,
    schema: string | null,
    tableName: string
  ) => {
    const scopeKey = makeScopeKey(profile.id, database, schema);
    const tblNodeKey = `tbl:${scopeKey}:${tableName}`;
    const nextExpanded = !expandedNodes[tblNodeKey];
    setNodeExpanded(tblNodeKey, nextExpanded);

    if (nextExpanded && !tableColumnsCache[tblNodeKey]) {
      setTableColumnsCache((prev) => ({
        ...prev,
        [tblNodeKey]: { columns: [], loading: true },
      }));
      try {
        const isDemo = connectionStates[profile.id] === "demo";
        const cols = isDemo
          ? getDemoTableMeta(profile.dbKind, database, schema, tableName)?.columns ?? []
          : await tauriApi.listColumns(profile.id, database, schema, tableName);
        setTableColumnsCache((prev) => ({
          ...prev,
          [tblNodeKey]: { columns: cols, loading: false },
        }));
      } catch {
        setTableColumnsCache((prev) => ({
          ...prev,
          [tblNodeKey]: { columns: [], loading: false },
        }));
      }
    }
  };

  const renderCategoryChildren = (
    profile: ConnectionProfile,
    database: string,
    schema: string | null,
    baseIndent: number
  ) => {
    const scopeKey = makeScopeKey(profile.id, database, schema);
    const tables = tablesByScope[scopeKey] ?? [];
    const views = viewsByScope[scopeKey] ?? [];
    const routines = routinesByScope[scopeKey] ?? [];
    const sequences = sequencesByScope[scopeKey] ?? [];

    const scopeSavedQueries = savedQueries.filter(
      (q) =>
        q.profileId === profile.id &&
        (!q.databaseName || q.databaseName === database) &&
        (!schema || !q.schemaName || q.schemaName === schema)
    );

    const categories: {
      id: ObjectCategory;
      label: string;
      count: number;
      icon: React.ReactNode;
      itemIcon: React.ReactNode;
      items: string[];
    }[] = [
      {
        id: "tables",
        label: t(language, "tables"),
        count: tables.length,
        icon: <NavicatTableIcon />,
        itemIcon: <NavicatTableIcon />,
        items: tables.map((t) => t.name),
      },
      {
        id: "views",
        label: t(language, "views"),
        count: views.length,
        icon: <NavicatViewIcon />,
        itemIcon: <NavicatViewIcon />,
        items: views.map((v) => v.name),
      },
      {
        id: "routines",
        label: t(language, "routines"),
        count: routines.length,
        icon: <NavicatFunctionIcon />,
        itemIcon: <NavicatFunctionIcon />,
        items: routines.map((r) => r.name),
      },
      {
        id: "events",
        label: t(language, "events"),
        count: 0,
        icon: <NavicatEventIcon />,
        itemIcon: <NavicatEventIcon />,
        items: [],
      },
      {
        id: "queries",
        label: t(language, "queries"),
        count: scopeSavedQueries.length,
        icon: <NavicatQueryIcon />,
        itemIcon: <NavicatQueryIcon />,
        items: scopeSavedQueries.map((q) => q.title),
      },
    ];

    if (hasSchemaHierarchy(profile.dbKind) && sequences.length > 0) {
      categories.splice(4, 0, {
        id: "sequences",
        label: t(language, "sequences"),
        count: sequences.length,
        icon: <NavicatEventIcon />,
        itemIcon: <NavicatEventIcon />,
        items: sequences.map((s) => s.name),
      });
    }

    return categories.map((cat) => {
      const catNodeKey = `cat:${scopeKey}:${cat.id}`;
      const isCatExpanded = !!expandedNodes[catNodeKey];
      const isSelected =
        focusedNodeKey === catNodeKey && !selectedScope?.objectName;

      const filteredItems = filterLower
        ? cat.items.filter((name) => name.toLowerCase().includes(filterLower))
        : cat.items;

      return (
        <div key={catNodeKey}>
          <div
            onClick={() => {
              setFocusedNodeKey(catNodeKey);
              void selectScope({
                profileId: profile.id,
                database,
                schema,
                category: cat.id,
                objectName: null,
              });
            }}
            onDoubleClick={() => toggleNodeExpanded(catNodeKey)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (cat.id === "tables") {
                setMenuState({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    {
                      id: "new-table",
                      label: language === "en" ? "New Table..." : "新增資料表...",
                      icon: <Plus className="h-3.5 w-3.5 text-[#2563eb]" />,
                      onClick: () => openNewTableDesignTab(profile.id, database, schema),
                    },
                    {
                      id: "refresh-tables",
                      label: t(language, "refresh"),
                      icon: <RefreshCw className="h-3.5 w-3.5" />,
                      onClick: () => void loadScopeObjects(profile.id, database, schema),
                    },
                  ],
                });
              } else if (cat.id === "views") {
                setMenuState({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    {
                      id: "new-view",
                      label: language === "en" ? "New View..." : "新增檢視...",
                      icon: <Plus className="h-3.5 w-3.5 text-[#2563eb]" />,
                      onClick: () => openNewViewDesignTab(profile.id, database, schema),
                    },
                    {
                      id: "refresh-views",
                      label: t(language, "refresh"),
                      icon: <RefreshCw className="h-3.5 w-3.5" />,
                      onClick: () => void loadScopeObjects(profile.id, database, schema),
                    },
                  ],
                });
              } else if (cat.id === "routines") {
                setMenuState({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    {
                      id: "new-routine",
                      label: language === "en" ? "New Function..." : "新增函式...",
                      icon: <Plus className="h-3.5 w-3.5 text-[#0ea5e9]" />,
                      onClick: () => {
                        if (shouldShowFunctionWizard()) {
                          setFuncWizard({ profile, database, schema });
                        } else {
                          const sql = buildCreateRoutineSql({
                            kind: profile.dbKind,
                            database,
                            schema,
                            name: "",
                            routineType: "PROCEDURE",
                            returnType: "int",
                            returnLength: "",
                            params: [],
                            deterministic: false,
                            dataAccess: "",
                            sqlSecurity: "",
                          });
                          openNewRoutineDesignTab(profile.id, database, schema, {
                            routineName: "",
                            routineType: "PROCEDURE",
                            definitionSql: sql,
                          });
                        }
                      },
                    },
                    {
                      id: "refresh-routines",
                      label: t(language, "refresh"),
                      icon: <RefreshCw className="h-3.5 w-3.5" />,
                      onClick: () => void loadScopeObjects(profile.id, database, schema),
                    },
                  ],
                });
              } else if (cat.id === "queries") {
                setMenuState({
                  x: e.clientX,
                  y: e.clientY,
                  items: [
                    {
                      id: "new-q",
                      label: language === "en" ? "New Query..." : "新增查詢...",
                      icon: <Terminal className="h-3.5 w-3.5 text-[#10b981]" />,
                      onClick: () => openQueryTab(profile.id, database, schema),
                    },
                  ],
                });
              }
            }}
            className={`flex cursor-pointer items-center gap-2 px-1.5 py-1 text-[12px] ${
              isMac ? "rounded-lg" : "rounded"
            } ${
              isSelected
                ? isDark
                  ? "bg-[#2563eb]/35 text-white font-medium"
                  : isMac
                  ? "bg-[#007aff]/14 text-[#0055d4] font-medium"
                  : "bg-[#dbeafe] text-[#1e3a8a] font-medium"
                : isDark
                ? "text-[#e4e4e7] hover:bg-white/8"
                : isMac
                ? "hover:bg-black/5"
                : "hover:bg-[#eef2f7]"
            }`}
            style={{ paddingLeft: baseIndent }}
          >
            <span
              onClick={(e) => {
                e.stopPropagation();
                toggleNodeExpanded(catNodeKey);
              }}
              className="flex shrink-0 items-center"
            >
              {isCatExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-[#64748b]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[#64748b]" />
              )}
            </span>
            {cat.icon}
            <span className="truncate">{cat.label}</span>
            {cat.count > 0 && (
              <span className="ml-auto text-[10px] text-[#94a3b8]">{cat.count}</span>
            )}
          </div>

          {isCatExpanded &&
            filteredItems.map((objName) => {
              const objSelected =
                selectedScope?.profileId === profile.id &&
                selectedScope?.database === database &&
                (selectedScope?.schema || null) === (schema || null) &&
                selectedScope?.category === cat.id &&
                selectedScope?.objectName === objName;

              const isTableNode = cat.id === "tables";
              const tblNodeKey = `tbl:${scopeKey}:${objName}`;
              const isTblExpanded = isTableNode && !!expandedNodes[tblNodeKey];
              const tblCache = tableColumnsCache[tblNodeKey];

              return (
                <div key={`${catNodeKey}:${objName}`}>
                  <div
                    onClick={() =>
                      void selectObject(profile.id, database, schema, cat.id, objName)
                    }
                    onDoubleClick={() => {
                      if (cat.id === "tables" || cat.id === "views") {
                        void openTableDataTab(profile.id, database, schema, objName);
                      } else if (cat.id === "routines") {
                        const found = routines.find((r) => r.name === objName);
                        const rType: "PROCEDURE" | "FUNCTION" =
                          found?.routineType?.toUpperCase() === "FUNCTION"
                            ? "FUNCTION"
                            : "PROCEDURE";
                        void openRoutineDesignTab(profile.id, database, schema, objName, rType);
                      } else if (cat.id === "queries") {
                        const found = scopeSavedQueries.find((q) => q.title === objName);
                        if (found) openSavedQueryTab(found);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void selectObject(profile.id, database, schema, cat.id, objName);

                      if (cat.id === "queries") {
                        const found = scopeSavedQueries.find((q) => q.title === objName);
                        if (found) {
                          setMenuState({
                            x: e.clientX,
                            y: e.clientY,
                            items: [
                              {
                                id: "open-sq",
                                label: language === "en" ? "Open Query" : "開啟查詢",
                                icon: <Terminal className="h-3.5 w-3.5 text-[#059669]" />,
                                onClick: () => openSavedQueryTab(found),
                              },
                              {
                                id: "del-sq",
                                label: language === "en" ? "Delete Query" : "刪除查詢",
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                onClick: () => void deleteSavedQuery(found.id),
                              },
                            ],
                          });
                        }
                        return;
                      }

                      if (cat.id === "routines") {
                        const found = routines.find((r) => r.name === objName);
                        const rType: "PROCEDURE" | "FUNCTION" =
                          found?.routineType?.toUpperCase() === "FUNCTION"
                            ? "FUNCTION"
                            : "PROCEDURE";
                        setMenuState({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            {
                              id: "design-routine",
                              label: language === "en" ? "Design Function" : "設計函式",
                              icon: <Edit3 className="h-3.5 w-3.5 text-[#d97706]" />,
                              onClick: () =>
                                void openRoutineDesignTab(
                                  profile.id,
                                  database,
                                  schema,
                                  objName,
                                  rType
                                ),
                            },
                            {
                              id: "new-routine-item",
                              label: language === "en" ? "New Function" : "新增函式",
                              icon: <Plus className="h-3.5 w-3.5 text-[#0ea5e9]" />,
                              onClick: () => {
                                if (shouldShowFunctionWizard()) {
                                  setFuncWizard({ profile, database, schema });
                                } else {
                                  const sql = buildCreateRoutineSql({
                                    kind: profile.dbKind,
                                    database,
                                    schema,
                                    name: "",
                                    routineType: "PROCEDURE",
                                    returnType: "int",
                                    returnLength: "",
                                    params: [],
                                    deterministic: false,
                                    dataAccess: "",
                                    sqlSecurity: "",
                                  });
                                  openNewRoutineDesignTab(profile.id, database, schema, {
                                    routineName: "",
                                    routineType: "PROCEDURE",
                                    definitionSql: sql,
                                  });
                                }
                              },
                            },
                            {
                              id: "drop-routine",
                              label: language === "en" ? "Delete Function" : "刪除函式",
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              danger: true,
                              onClick: () =>
                                setConfirmModal({
                                  kind: "drop-routine",
                                  profile,
                                  database,
                                  schema,
                                  routineName: objName,
                                  routineType: rType,
                                  submitting: false,
                                  error: null,
                                }),
                            },
                            {
                              id: "run-routine",
                              label: language === "en" ? "Execute Function" : "執行函式",
                              icon: <Play className="h-3.5 w-3.5 text-[#16a34a]" />,
                              onClick: () =>
                                void openRoutineDesignTab(
                                  profile.id,
                                  database,
                                  schema,
                                  objName,
                                  rType,
                                  true
                                ),
                            },
                            { id: "div-r1", divider: true },
                            {
                              id: "rename-routine",
                              label: language === "en" ? "Rename" : "重新命名",
                              icon: <Edit3 className="h-3.5 w-3.5" />,
                              onClick: () =>
                                setInlineRename({
                                  profile,
                                  database,
                                  schema,
                                  category: "routines",
                                  oldName: objName,
                                  draftName: objName,
                                  routineType: rType,
                                }),
                            },
                            { id: "div-r2", divider: true },
                            {
                              id: "refresh-routine-item",
                              label: t(language, "refresh"),
                              icon: <RefreshCw className="h-3.5 w-3.5" />,
                              onClick: () =>
                                void loadScopeObjects(profile.id, database, schema),
                            },
                          ],
                        });
                        return;
                      }

                      if (cat.id === "views") {
                        setMenuState({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            {
                              id: "open-view",
                              label: language === "en" ? "Open View" : "開啟檢視",
                              icon: <NavicatViewIcon />,
                              onClick: () =>
                                void openTableDataTab(profile.id, database, schema, objName),
                            },
                            {
                              id: "new-view-item",
                              label: language === "en" ? "New View..." : "新增檢視...",
                              icon: <Plus className="h-3.5 w-3.5 text-[#2563eb]" />,
                              onClick: () => openNewViewDesignTab(profile.id, database, schema),
                            },
                            { id: "div-v1", divider: true },
                            {
                              id: "rename-view",
                              label: language === "en" ? "Rename" : "重新命名",
                              icon: <Edit3 className="h-3.5 w-3.5" />,
                              onClick: () =>
                                setInlineRename({
                                  profile,
                                  database,
                                  schema,
                                  category: "views",
                                  oldName: objName,
                                  draftName: objName,
                                }),
                            },
                            {
                              id: "copy-view-name",
                              label: language === "en" ? "Copy View Name" : "複製檢視名稱",
                              icon: <Copy className="h-3.5 w-3.5" />,
                              onClick: () => void navigator.clipboard?.writeText(objName),
                            },
                            { id: "div-v2", divider: true },
                            {
                              id: "drop-view",
                              label: language === "en" ? "Drop View" : "刪除檢視 (Drop)",
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              danger: true,
                              onClick: () =>
                                setConfirmModal({
                                  kind: "drop-view",
                                  profile,
                                  database,
                                  schema,
                                  tableName: objName,
                                  submitting: false,
                                  error: null,
                                }),
                            },
                          ],
                        });
                        return;
                      }

                      if (cat.id === "tables") {
                        setMenuState({
                          x: e.clientX,
                          y: e.clientY,
                          items: [
                            {
                              id: "open-table",
                              label: t(language, "openTable"),
                              icon: <NavicatTableIcon />,
                              onClick: () =>
                                void openTableDataTab(profile.id, database, schema, objName),
                            },
                            {
                              id: "design-table",
                              label: t(language, "designTable"),
                              icon: <Edit3 className="h-3.5 w-3.5 text-[#d97706]" />,
                              onClick: () =>
                                void openTableDesignTab(profile.id, database, schema, objName),
                            },
                            {
                              id: "new-table",
                              label: t(language, "newTable"),
                              icon: <Plus className="h-3.5 w-3.5 text-[#2563eb]" />,
                              onClick: () =>
                                openNewTableDesignTab(profile.id, database, schema),
                            },
                            {
                              id: "query-table",
                              label: language === "en" ? "Generate SELECT Query" : "產生 SELECT 查詢",
                              icon: <Play className="h-3.5 w-3.5 text-[#16a34a]" />,
                              onClick: () =>
                                openQueryTab(
                                  profile.id,
                                  database,
                                  schema,
                                  profile.dbKind === "mssql"
                                    ? `SELECT TOP (100) * FROM ${formatQualifiedTable(profile.dbKind, database, schema, objName)};`
                                    : `SELECT * FROM ${formatQualifiedTable(profile.dbKind, database, schema, objName)} LIMIT 100;`
                                ),
                            },
                            { id: "div-t1", divider: true },
                            {
                              id: "rename-table",
                              label: language === "en" ? "Rename" : "重新命名",
                              icon: <Edit3 className="h-3.5 w-3.5" />,
                              onClick: () =>
                                setInlineRename({
                                  profile,
                                  database,
                                  schema,
                                  category: "tables",
                                  oldName: objName,
                                  draftName: objName,
                                }),
                            },
                            {
                              id: "copy-name",
                              label: language === "en" ? "Copy Table Name" : "複製資料表名稱",
                              icon: <Copy className="h-3.5 w-3.5" />,
                              onClick: () => void navigator.clipboard?.writeText(objName),
                            },
                            { id: "div-t2", divider: true },
                            {
                              id: "truncate-table",
                              label: language === "en" ? "Truncate Table" : "清空資料表 (Truncate)",
                              icon: <Trash2 className="h-3.5 w-3.5 text-[#d97706]" />,
                              danger: true,
                              onClick: () =>
                                setConfirmModal({
                                  kind: "truncate-table",
                                  profile,
                                  database,
                                  schema,
                                  tableName: objName,
                                  submitting: false,
                                  error: null,
                                }),
                            },
                            {
                              id: "drop-table",
                              label: language === "en" ? "Drop Table" : "刪除資料表 (Drop)",
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              danger: true,
                              onClick: () =>
                                setConfirmModal({
                                  kind: "drop-table",
                                  profile,
                                  database,
                                  schema,
                                  tableName: objName,
                                  submitting: false,
                                  error: null,
                                }),
                            },
                          ],
                        });
                      }
                    }}
                    className={`flex cursor-pointer items-center gap-1.5 px-1.5 py-1 text-[11px] ${
                      isMac ? "rounded-lg" : "rounded"
                    } ${
                      objSelected
                        ? isDark
                          ? "bg-[#2563eb]/35 text-white font-medium"
                          : isMac
                          ? "bg-[#007aff]/14 text-[#0055d4] font-medium"
                          : "bg-[#dbeafe] text-[#1e3a8a] font-medium"
                        : isDark
                        ? "text-[#d4d4d8] hover:bg-white/8"
                        : isMac
                        ? "hover:bg-black/5"
                        : "hover:bg-[#eef2f7]"
                    }`}
                    style={{ paddingLeft: baseIndent + 22 }}
                  >
                    {isTableNode ? (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleTableNode(profile, database, schema, objName);
                        }}
                        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[#64748b] hover:text-[#3b82f6]"
                      >
                        {tblCache?.loading ? (
                          <Loader2 className="h-3 w-3 animate-spin text-[#2563eb]" />
                        ) : isTblExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </span>
                    ) : (
                      <span className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {cat.itemIcon}
                    {inlineRename &&
                    inlineRename.profile.id === profile.id &&
                    inlineRename.database === database &&
                    (inlineRename.schema || null) === (schema || null) &&
                    inlineRename.category === cat.id &&
                    inlineRename.oldName === objName ? (
                      <input
                        autoFocus
                        type="text"
                        disabled={inlineRename.submitting}
                        value={inlineRename.draftName}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setInlineRename((prev) =>
                            prev ? { ...prev, draftName: e.target.value } : null
                          )
                        }
                        onBlur={() => void commitInlineRename()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void commitInlineRename();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setInlineRename(null);
                          }
                        }}
                        className="h-5 min-w-0 flex-1 rounded-sm border border-[#60a5fa] bg-white px-1 font-mono text-[11px] outline-none"
                      />
                    ) : (
                      <span className="truncate">{objName}</span>
                    )}
                  </div>

                  {isTblExpanded && (
                    <div>
                      {tblCache?.loading ? (
                        <div
                          className="flex items-center gap-1.5 py-1 text-[10px] text-[#94a3b8]"
                          style={{ paddingLeft: baseIndent + 44 }}
                        >
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>{isEn ? "Loading columns..." : "載入欄位中..."}</span>
                        </div>
                      ) : (tblCache?.columns ?? []).length === 0 ? (
                        <div
                          className="py-1 text-[10px] italic text-[#94a3b8]"
                          style={{ paddingLeft: baseIndent + 44 }}
                        >
                          {isEn ? "No columns" : "無欄位"}
                        </div>
                      ) : (
                        (tblCache?.columns ?? []).map((col) => (
                          <div
                            key={`${tblNodeKey}:col:${col.name}`}
                            title={`${col.name} (${col.columnType || col.dataType})${col.nullable ? " NULL" : " NOT NULL"}`}
                            className={`flex items-center gap-1.5 py-0.5 pr-2 text-[10px] ${
                              isDark
                                ? "text-[#a1a1aa] hover:bg-white/5"
                                : "text-[#475569] hover:bg-[#f1f5f9]"
                            }`}
                            style={{ paddingLeft: baseIndent + 44 }}
                          >
                            {col.isPrimaryKey ? (
                              <KeyRound className="h-3 w-3 shrink-0 text-[#f59e0b]" />
                            ) : (
                              <Columns3 className="h-3 w-3 shrink-0 text-[#64748b]" />
                            )}
                            <span className="truncate font-mono">{col.name}</span>
                            <span className="ml-auto shrink-0 font-mono text-[9px] text-[#64748b]">
                              {col.columnType || col.dataType}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      );
    });
  };

  const isEn = language === "en";
  const dbs = activeProfile ? databasesByProfile[activeProfile.id] ?? [] : [];
  const canManageDatabases = activeProfile != null && isSiteConnected;
  const selectedDbInfo: DatabaseInfo | null =
    activeProfile && selectedScope?.profileId === activeProfile.id && selectedScope.database
      ? dbs.find((d) => d.name === selectedScope.database) ?? null
      : null;

  const openCreateDbModal = (profile: ConnectionProfile) => {
    const defaultCharset =
      profile.dbKind === "mysql" || profile.dbKind === "mariadb"
        ? "utf8mb4"
        : profile.dbKind === "postgres"
        ? "UTF8"
        : "";
    const defaultCollation =
      profile.dbKind === "mysql" || profile.dbKind === "mariadb"
        ? "utf8mb4_unicode_ci"
        : "";
    setDbModal({
      mode: "create",
      profile,
      originalName: "",
      name: "",
      charset: defaultCharset,
      collation: defaultCollation,
      filePath: "",
      submitting: false,
      error: null,
    });
  };

  const openEditDbModal = (profile: ConnectionProfile, db: DatabaseInfo) => {
    setDbModal({
      mode: "edit",
      profile,
      originalName: db.name,
      name: db.name,
      charset: db.charset ?? "",
      collation: db.collation ?? "",
      filePath: profile.dbKind === "sqlite" ? profile.host : "",
      submitting: false,
      error: null,
    });
  };

  const openConnectionContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!activeProfile) {
      setMenuState({
        x: e.clientX,
        y: e.clientY,
        items: [
          {
            id: "new-conn",
            label: isEn ? "New Connection..." : "新增連線...",
            icon: <Plus className="h-3.5 w-3.5 text-[#2563eb]" />,
            onClick: () => openConnectionModal(null),
          },
        ],
      });
      return;
    }

    const canCreateDb = isSiteConnected;
    setMenuState({
      x: e.clientX,
      y: e.clientY,
      items: [
        isSiteConnected
          ? {
              id: "close-conn",
              label: isEn ? "Close Connection" : "關閉連線",
              icon: <PowerOff className="h-3.5 w-3.5 text-[#dc2626]" />,
              onClick: () => {
                if (activeSession) {
                  void closeSessionTab(activeSession.id);
                } else {
                  void disconnectProfile(activeProfile.id);
                }
              },
            }
          : {
              id: "open-conn",
              label: isEn ? "Open Connection" : "開啟連線",
              icon: <Power className="h-3.5 w-3.5 text-[#10b981]" />,
              onClick: () => void connectProfile(activeProfile.id),
            },
        { id: "div-conn1", divider: true },
        ...(activeProfile.dbKind !== "sqlite"
          ? [
              {
                id: "new-db",
                label: isEn ? "New Database..." : "新增資料庫...",
                icon: <Database className="h-3.5 w-3.5 text-[#10b981]" />,
                disabled: !canCreateDb,
                onClick: () => openCreateDbModal(activeProfile),
              },
            ]
          : []),
        {
          id: "new-query",
          label: isEn ? "New Query" : "新增查詢",
          icon: <Terminal className="h-3.5 w-3.5 text-[#10b981]" />,
          disabled: !isSiteConnected,
          onClick: () =>
            openQueryTab(
              activeProfile.id,
              selectedDbInfo?.name ?? dbs[0]?.name ?? null,
              null
            ),
        },
        { id: "div-conn2", divider: true },
        {
          id: "refresh-conn",
          label: isEn ? "Refresh" : "重新整理",
          icon: <RefreshCw className="h-3.5 w-3.5" />,
          disabled: !isSiteConnected,
          onClick: () => void loadDatabases(activeProfile.id),
        },
      ],
    });
  };

  const handleSubmitDbModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbModal || dbModal.submitting) return;
    const trimmed = dbModal.name.trim();
    if (!trimmed) {
      setDbModal((prev) =>
        prev
          ? {
              ...prev,
              error: isEn ? "Please enter a database name." : "請輸入資料庫名稱。",
            }
          : null
      );
      return;
    }

    setDbModal((prev) => (prev ? { ...prev, submitting: true, error: null } : null));
    try {
      if (dbModal.mode === "create") {
        await createDatabase(dbModal.profile.id, {
          name: trimmed,
          charset: dbModal.charset || undefined,
          collation: dbModal.collation || undefined,
          filePath: dbModal.filePath || undefined,
        });
      } else {
        await alterDatabase(dbModal.profile.id, {
          name: dbModal.originalName,
          newName: trimmed,
          charset: dbModal.charset || undefined,
          collation: dbModal.collation || undefined,
        });
      }
      setDbModal(null);
    } catch (err) {
      setDbModal((prev) =>
        prev ? { ...prev, submitting: false, error: String(err) } : null
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmModal || confirmModal.submitting) return;
    setConfirmModal((prev) => (prev ? { ...prev, submitting: true, error: null } : null));
    try {
      if (confirmModal.kind === "drop-db") {
        await dropDatabase(confirmModal.profile.id, confirmModal.dbName);
      } else if (confirmModal.kind === "drop-table") {
        await dropTable(
          confirmModal.profile.id,
          confirmModal.database,
          confirmModal.schema,
          confirmModal.tableName
        );
      } else if (confirmModal.kind === "truncate-table") {
        await truncateTable(
          confirmModal.profile.id,
          confirmModal.database,
          confirmModal.schema,
          confirmModal.tableName
        );
      } else if (confirmModal.kind === "drop-view") {
        const isDemo = connectionStates[confirmModal.profile.id] === "demo";
        if (!isDemo) {
          const dropSql = buildDropViewSql(
            confirmModal.profile.dbKind,
            confirmModal.database,
            confirmModal.schema,
            confirmModal.tableName
          );
          await tauriApi.executeQuery(
            confirmModal.profile.id,
            confirmModal.database,
            confirmModal.schema,
            dropSql
          );
        }
        await loadScopeObjects(
          confirmModal.profile.id,
          confirmModal.database,
          confirmModal.schema
        );
      } else if (confirmModal.kind === "drop-routine") {
        await dropRoutine(
          confirmModal.profile.id,
          confirmModal.database,
          confirmModal.schema,
          confirmModal.routineName,
          confirmModal.routineType
        );
      } else {
        const matchingSession = sessionTabs.find(
          (s) => s.profileId === confirmModal.profile.id
        );
        if (matchingSession) {
          await closeSessionTab(matchingSession.id);
        }
        await deleteProfile(confirmModal.profile.id);
      }
      setConfirmModal(null);
    } catch (err) {
      setConfirmModal((prev) =>
        prev ? { ...prev, submitting: false, error: String(err) } : null
      );
    }
  };

  const filteredDbs = filterLower
    ? dbs.filter((db) => {
        if (db.name.toLowerCase().includes(filterLower)) return true;
        const sKey = makeScopeKey(
          activeProfile!.id,
          db.name,
          defaultSchemaName(activeProfile!.dbKind)
        );
        return (tablesByScope[sKey] ?? []).some((t) =>
          t.name.toLowerCase().includes(filterLower)
        );
      })
    : dbs;

  return (
    <aside
      ref={asideRef}
      tabIndex={-1}
      style={{ width }}
      className={`flex flex-shrink-0 flex-col border-r select-none outline-none ${
        isMac
          ? isDark
            ? "border-white/10 bg-[#202023]"
            : "border-black/10 bg-[#f2f2f7]"
          : isDark
          ? "border-[#333336] bg-[#1e1e22]"
          : "border-[#d4d8e0] bg-[#fbfcfd]"
      }`}
    >
      {/* Sidebar Header: Active Site Name & Quick Actions */}
      <div
        onContextMenu={openConnectionContextMenu}
        className={`flex items-center justify-between border-b px-2.5 text-[11px] font-semibold ${
          isMac
            ? isDark
              ? "h-9 border-white/10 text-[#e4e4e7]"
              : "h-9 border-black/10 text-[#3a3a3c]"
            : isDark
            ? "h-[28px] border-[#333336] text-[#e4e4e7]"
            : "h-[28px] border-[#e5e7eb] text-[#374151]"
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {activeProfile && isSiteConnected ? (
            <DbEngineIcon kind={activeProfile.dbKind} size={18} connected />
          ) : (
            <Server className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
          )}
          <span className="truncate">
            {activeProfile && isSiteConnected
              ? activeProfile.name
              : activeProfile
              ? activeProfile.name
              : t(language, "dbExplorer")}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {canManageDatabases && activeProfile && (
            <>
              <button
                type="button"
                onClick={() => openCreateDbModal(activeProfile)}
                title={isEn ? "New Database..." : "新增資料庫..."}
                className={`rounded p-1 opacity-80 hover:text-[#10b981] hover:opacity-100 ${
                  isDark ? "hover:bg-white/10" : "hover:bg-black/10"
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!selectedDbInfo}
                onClick={() => {
                  if (selectedDbInfo) openEditDbModal(activeProfile, selectedDbInfo);
                }}
                title={
                  selectedDbInfo
                    ? isEn
                      ? `Edit Database (${selectedDbInfo.name})`
                      : `編輯資料庫 (${selectedDbInfo.name})`
                    : isEn
                    ? "Select a database to edit"
                    : "請先選取資料庫以編輯"
                }
                className={`rounded p-1 opacity-80 hover:text-[#f59e0b] hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-35 ${
                  isDark ? "hover:bg-white/10" : "hover:bg-black/10"
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!selectedDbInfo}
                onClick={() => {
                  if (selectedDbInfo) {
                    setConfirmModal({
                      kind: "drop-db",
                      profile: activeProfile,
                      dbName: selectedDbInfo.name,
                      submitting: false,
                      error: null,
                    });
                  }
                }}
                title={
                  selectedDbInfo
                    ? isEn
                      ? `Delete Database (${selectedDbInfo.name})`
                      : `刪除資料庫 (${selectedDbInfo.name})`
                    : isEn
                    ? "Select a database to delete"
                    : "請先選取資料庫以刪除"
                }
                className={`rounded p-1 opacity-80 hover:text-[#ef4444] hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-35 ${
                  isDark ? "hover:bg-white/10" : "hover:bg-black/10"
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {activeProfile && isSiteConnected && (
            <button
              type="button"
              onClick={() => void loadDatabases(activeProfile.id)}
              title={t(language, "refresh")}
              className={`rounded p-1 opacity-80 hover:opacity-100 ${
                isDark ? "hover:bg-white/10" : "hover:bg-black/10"
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Tree Body: Databases -> (Double-Click to Open) -> Tables / Views / Functions / Events / Queries */}
      <div
        onContextMenu={openConnectionContextMenu}
        className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5"
      >
        {activeProfile && connectionStates[activeProfile.id] === "connecting" ? (
          <div className="flex h-full flex-col items-center justify-center p-4 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-[#2563eb]" />
            <p
              className={`mt-3 text-xs font-semibold ${
                isDark ? "text-[#f4f4f5]" : "text-[#0f172a]"
              }`}
            >
              {t(language, "connectingTo")} {activeProfile.name}...
            </p>
            <p className="mt-1 text-[11px] text-[#64748b]">
              {t(language, "connectingHint")}
            </p>
            <button
              type="button"
              onClick={() => cancelConnection(activeProfile.id)}
              className={`mt-3.5 inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                isMac ? "rounded-lg" : "rounded"
              } ${
                isDark
                  ? "border-[#3f3f46] bg-[#27272a] text-[#f4f4f5] hover:bg-[#3f3f46]"
                  : "border-[#cbd5e1] bg-white text-[#1f2329] hover:bg-[#f1f5f9]"
              }`}
            >
              <X className="h-3.5 w-3.5 text-[#ef4444]" />
              <span>{t(language, "cancelConnection")}</span>
            </button>
          </div>
        ) : activeProfile && connectionStates[activeProfile.id] === "error" ? (
          <div className="flex h-full flex-col items-center justify-center p-4 text-center">
            <XCircle className="h-7 w-7 text-[#ef4444]" />
            <p className="mt-2.5 text-xs font-semibold text-[#ef4444]">
              {t(language, "connectionFailed")}
            </p>
            {connectionErrors[activeProfile.id] && (
              <p className="mt-1.5 max-h-28 overflow-y-auto break-all rounded border border-[#fecaca]/40 bg-[#ef4444]/10 p-2 text-[10px] font-mono text-[#fca5a5]">
                {connectionErrors[activeProfile.id]}
              </p>
            )}
            <button
              type="button"
              onClick={() => openConnectionModal(activeProfile)}
              className="mt-3 rounded-lg bg-[#2563eb] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#1d4ed8]"
            >
              {t(language, "openSiteManager")}
            </button>
          </div>
        ) : !activeProfile || !isSiteConnected ? (
          <div className="flex h-full flex-col items-center justify-center p-4 text-center">
            <NavicatDbCylinderIcon opened={false} />
            <p className="mt-2 text-[11px] text-[#64748b]">
              {t(language, "notConnectedToSite")}
            </p>
            <button
              type="button"
              onClick={() => openConnectionModal(null)}
              className="mt-2.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#1d4ed8]"
            >
              {t(language, "openSiteManager")}
            </button>
          </div>
        ) : (
          filteredDbs.map((db) => {
            const dbKey = makeDbKey(activeProfile.id, db.name);
            const dbNodeKey = `db:${dbKey}`;
            const isDbOpened = !!openedDatabases[dbKey];
            const isDbExpanded = isDbOpened && (!!expandedNodes[dbNodeKey] || Boolean(filterLower));
            const dbLoading = !!loadingNodes[dbNodeKey] || !!loadingNodes[`scope:${makeScopeKey(activeProfile.id, db.name, null)}`];
            const schemas = schemasByDb[dbKey] ?? [];
            const isDbSelected =
              focusedNodeKey === dbNodeKey && !selectedScope?.objectName;

            return (
              <div key={dbNodeKey} className="mb-0.5">
                <div
                  onClick={() => handleSingleClickDatabase(activeProfile, db.name)}
                  onDoubleClick={() =>
                    void handleDoubleClickDatabase(activeProfile, db.name)
                  }
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleSingleClickDatabase(activeProfile, db.name);
                    setMenuState({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        isDbOpened
                          ? {
                              id: "close-db",
                              label: language === "en" ? "Close Database" : "關閉資料庫 (Close Database)",
                              icon: <PowerOff className="h-3.5 w-3.5 text-[#dc2626]" />,
                              onClick: () => closeDatabase(activeProfile.id, db.name),
                            }
                          : {
                              id: "open-db",
                              label: language === "en" ? "Open Database" : "開啟資料庫 (Open Database)",
                              icon: <FolderOpen className="h-3.5 w-3.5 text-[#10b981]" />,
                              onClick: () =>
                                void openDatabase(activeProfile.id, db.name),
                            },
                        { id: "div-db1", divider: true },
                        ...(activeProfile.dbKind !== "sqlite"
                          ? [
                              {
                                id: "db-new",
                                label: isEn ? "New Database..." : "新增資料庫...",
                                icon: <Plus className="h-3.5 w-3.5 text-[#2563eb]" />,
                                onClick: () => openCreateDbModal(activeProfile),
                              },
                            ]
                          : []),
                        {
                          id: "db-edit",
                          label: isEn ? "Edit Database..." : "編輯資料庫...",
                          icon: <Edit3 className="h-3.5 w-3.5 text-[#d97706]" />,
                          onClick: () => openEditDbModal(activeProfile, db),
                        },
                        {
                          id: "db-drop",
                          label:
                            activeProfile.dbKind === "sqlite"
                              ? isEn
                                ? "Detach Database"
                                : "卸載資料庫 (Detach)"
                              : isEn
                              ? "Delete Database"
                              : "刪除資料庫",
                          icon: <Trash2 className="h-3.5 w-3.5" />,
                          danger: true,
                          disabled:
                            activeProfile.dbKind === "sqlite" &&
                            db.name.toLowerCase() === "main",
                          onClick: () =>
                            setConfirmModal({
                              kind: "drop-db",
                              profile: activeProfile,
                              dbName: db.name,
                              submitting: false,
                              error: null,
                            }),
                        },
                        { id: "div-db2", divider: true },
                        {
                          id: "db-query",
                          label: language === "en" ? "New Query" : "新增查詢 (New Query)",
                          icon: <Terminal className="h-3.5 w-3.5 text-[#10b981]" />,
                          disabled: !isDbOpened,
                          onClick: () =>
                            openQueryTab(activeProfile.id, db.name, null),
                        },
                        {
                          id: "db-refresh",
                          label: language === "en" ? "Refresh" : "重新整理 (Refresh)",
                          icon: <RefreshCw className="h-3.5 w-3.5" />,
                          disabled: !isDbOpened,
                          onClick: () => {
                            if (hasSchemaHierarchy(activeProfile.dbKind)) {
                              void loadSchemas(activeProfile.id, db.name);
                            } else {
                              void loadScopeObjects(activeProfile.id, db.name, null);
                            }
                          },
                        },
                      ],
                    });
                  }}
                  className={`flex cursor-pointer items-center gap-2 px-1.5 py-1.5 text-[12px] ${
                    isMac ? "rounded-lg" : "rounded"
                  } ${
                    isDbSelected
                      ? isDark
                        ? "bg-[#2563eb]/35 text-white font-medium"
                        : isMac
                        ? "bg-[#007aff]/14 text-[#0055d4] font-medium"
                        : "bg-[#dbeafe] text-[#1e3a8a] font-medium"
                      : isDark
                      ? "text-[#f4f4f5] hover:bg-white/8"
                      : isMac
                      ? "hover:bg-black/5"
                      : "hover:bg-[#eef2f7]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDoubleClickDatabase(activeProfile, db.name);
                    }}
                    className="p-0.5 text-[#64748b] hover:text-[#111827]"
                  >
                    {dbLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
                    ) : isDbExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>

                  <NavicatDbCylinderIcon opened={isDbOpened} />

                  <span
                    className={`truncate ${
                      isDbOpened ? "font-semibold" : "opacity-80"
                    }`}
                  >
                    {db.name}
                  </span>
                </div>

                {/* Expanded Database Children (Navicat Tree) */}
                {isDbExpanded &&
                  (hasSchemaHierarchy(activeProfile.dbKind)
                    ? schemas.map((sc) => {
                        const sKey = makeScopeKey(activeProfile.id, db.name, sc.name);
                        const scNodeKey = `schema:${sKey}`;
                        const scExpanded = !!expandedNodes[scNodeKey] || Boolean(filterLower);
                        const scSelected =
                          focusedNodeKey === scNodeKey && !selectedScope?.objectName;

                        return (
                          <div key={scNodeKey}>
                            <div
                              onClick={() =>
                                void handleToggleSchema(activeProfile, db.name, sc.name)
                              }
                              className={`flex cursor-pointer items-center gap-1.5 px-1.5 py-1 text-[11px] ${
                                isMac ? "rounded-lg" : "rounded"
                              } ${
                                scSelected
                                  ? isDark
                                    ? "bg-[#2563eb]/35 text-white font-medium"
                                    : "bg-[#dbeafe] text-[#1e3a8a] font-medium"
                                  : isDark
                                  ? "text-[#d4d4d8] hover:bg-white/8"
                                  : "hover:bg-[#eef2f7]"
                              }`}
                              style={{ paddingLeft: 24 }}
                            >
                              {scExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64748b]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#64748b]" />
                              )}
                              <Layers className="h-3.5 w-3.5 shrink-0 text-[#6366f1]" />
                              <span className="truncate">{sc.name}</span>
                            </div>

                            {scExpanded &&
                              renderCategoryChildren(
                                activeProfile,
                                db.name,
                                sc.name,
                                40
                              )}
                          </div>
                        );
                      })
                    : renderCategoryChildren(activeProfile, db.name, null, 24))}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Search Filter */}
      <div
        className={`flex items-center gap-1.5 border-t px-2 ${
          isMac
            ? isDark
              ? "h-[36px] border-white/10 bg-[#242426]"
              : "h-[36px] border-black/10 bg-[#ececed]"
            : isDark
            ? "h-[30px] border-[#333336] bg-[#202022]"
            : "h-[30px] border-[#d4d8e0] bg-[#f8f9fb]"
        }`}
      >
        <div
          className={`flex flex-1 items-center gap-1.5 border bg-white px-2 ${
            isMac
              ? "h-[24px] rounded-full border-black/10 shadow-2xs"
              : "h-[21px] rounded border-[#cbd5e1]"
          }`}
        >
          <Search className="h-3.5 w-3.5 text-[#9ca3af] flex-shrink-0" />
          <input
            type="text"
            value={treeFilter}
            onChange={(e) => setTreeFilter(e.target.value)}
            placeholder={t(language, "filterDbOrTable")}
            className="w-full bg-transparent text-[11px] outline-none"
          />
          {treeFilter && (
            <button
              type="button"
              onClick={() => setTreeFilter("")}
              className="opacity-65 hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {menuState && (
        <ContextMenu
          x={menuState.x}
          y={menuState.y}
          items={menuState.items}
          onClose={() => setMenuState(null)}
        />
      )}

      {/* Create / Edit Database Modal */}
      {dbModal && (() => {
        const isMysql =
          dbModal.profile.dbKind === "mysql" || dbModal.profile.dbKind === "mariadb";
        const isPg = dbModal.profile.dbKind === "postgres";
        const isMssql = dbModal.profile.dbKind === "mssql";
        const isSqlite = dbModal.profile.dbKind === "sqlite";
        const previewSql =
          dbModal.mode === "create"
            ? buildCreateDatabaseSql({
                kind: dbModal.profile.dbKind,
                name: dbModal.name,
                charset: dbModal.charset,
                collation: dbModal.collation,
                filePath: dbModal.filePath,
              })
            : buildAlterDatabaseSql({
                kind: dbModal.profile.dbKind,
                name: dbModal.originalName,
                newName: dbModal.name,
                charset: dbModal.charset,
                collation: dbModal.collation,
              });

        const mysqlCollationsByCharset: Record<string, string[]> = {
          utf8mb4: [
            "utf8mb4_unicode_ci",
            "utf8mb4_general_ci",
            "utf8mb4_0900_ai_ci",
            "utf8mb4_bin",
          ],
          utf8mb3: ["utf8mb3_unicode_ci", "utf8mb3_general_ci", "utf8mb3_bin"],
          latin1: ["latin1_swedish_ci", "latin1_general_ci", "latin1_bin"],
          ascii: ["ascii_general_ci", "ascii_bin"],
          big5: ["big5_chinese_ci", "big5_bin"],
          gbk: ["gbk_chinese_ci", "gbk_bin"],
        };
        const collationOptions = mysqlCollationsByCharset[dbModal.charset] ?? [];

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
            <form
              onSubmit={(e) => void handleSubmitDbModal(e)}
              className="w-full max-w-md rounded-lg border border-[#cbd5e1] bg-white shadow-2xl text-xs"
            >
              <div className="flex items-center justify-between border-b border-[#e2e8f0] px-4 py-2.5 font-semibold">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-[#10b981]" />
                  <span>
                    {dbModal.mode === "create"
                      ? isEn
                        ? "New Database"
                        : "新增資料庫"
                      : isEn
                      ? `Edit Database (${dbModal.originalName})`
                      : `編輯資料庫 (${dbModal.originalName})`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDbModal(null)}
                  className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-3 p-4">
                <div>
                  <label className="mb-1 block text-[11px] font-medium">
                    {isEn ? "Database Name" : "資料庫名稱"}
                  </label>
                  <input
                    autoFocus={dbModal.mode === "create" || (!isMysql && !isSqlite)}
                    type="text"
                    value={dbModal.name}
                    disabled={dbModal.mode === "edit" && (isMysql || isSqlite)}
                    onChange={(e) =>
                      setDbModal((prev) =>
                        prev ? { ...prev, name: e.target.value, error: null } : null
                      )
                    }
                    placeholder={
                      isSqlite
                        ? isEn
                          ? "e.g. archive"
                          : "例如：archive"
                        : isEn
                        ? "e.g. my_database"
                        : "例如：my_database"
                    }
                    className="h-8 w-full rounded border border-[#cbd5e1] bg-white px-2.5 font-mono text-xs outline-none focus:border-[#2563eb] disabled:opacity-60"
                  />
                  {dbModal.mode === "edit" && isMysql && (
                    <p className="mt-1 text-[10px] text-[#64748b]">
                      {isEn
                        ? "MySQL/MariaDB does not support renaming a database directly; you can update its character set and collation."
                        : "MySQL / MariaDB 不支援直接重新命名資料庫，可於此修改預設字元集與定序。"}
                    </p>
                  )}
                  {dbModal.mode === "edit" && isSqlite && (
                    <div className="mt-2 space-y-2 rounded border border-[#cbd5e1] bg-[#f8fafc] p-2.5 text-[11px]">
                      <p className="text-[#64748b]">
                        {isEn
                          ? "SQLite databases are file-based. To change the database file path or settings, edit the connection profile."
                          : "SQLite 為檔案型資料庫，如需變更檔案路徑或連線設定，請開啟連線設定視窗編輯。"}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const targetProfile = dbModal.profile;
                          setDbModal(null);
                          openConnectionModal(targetProfile);
                        }}
                        className="rounded bg-[#2563eb] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1d4ed8]"
                      >
                        {isEn ? "Edit Connection Settings..." : "編輯連線設定..."}
                      </button>
                    </div>
                  )}
                </div>

                {isSqlite && dbModal.mode === "create" && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">
                      {isEn
                        ? "SQLite File Path (empty = :memory:)"
                        : "SQLite 檔案路徑（留空為 :memory:）"}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={dbModal.filePath}
                        onChange={(e) =>
                          setDbModal((prev) =>
                            prev ? { ...prev, filePath: e.target.value, error: null } : null
                          )
                        }
                        placeholder=":memory:"
                        className="h-8 flex-1 rounded border border-[#cbd5e1] bg-white px-2.5 font-mono text-xs outline-none focus:border-[#2563eb]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const picked = await tauriApi.pickSqliteFile("save");
                            if (picked) {
                              setDbModal((prev) =>
                                prev ? { ...prev, filePath: picked } : null
                              );
                            }
                          } catch {
                            // ignore dialog cancellation
                          }
                        }}
                        className="h-8 shrink-0 rounded border border-[#cbd5e1] px-2.5 text-[11px] hover:bg-black/5"
                      >
                        {isEn ? "Browse..." : "選擇檔案..."}
                      </button>
                    </div>
                  </div>
                )}

                {isMysql && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium">
                        {isEn ? "Character Set" : "字元集 (Character Set)"}
                      </label>
                      <select
                        value={dbModal.charset}
                        onChange={(e) => {
                          const nextCharset = e.target.value;
                          const nextCollations =
                            mysqlCollationsByCharset[nextCharset] ?? [];
                          setDbModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  charset: nextCharset,
                                  collation: nextCollations[0] ?? "",
                                }
                              : null
                          );
                        }}
                        className="h-8 w-full rounded border border-[#cbd5e1] bg-white px-2 font-mono text-xs outline-none focus:border-[#2563eb]"
                      >
                        <option value="">
                          {isEn ? "(Server Default)" : "（伺服器預設）"}
                        </option>
                        <option value="utf8mb4">utf8mb4</option>
                        <option value="utf8mb3">utf8mb3</option>
                        <option value="latin1">latin1</option>
                        <option value="ascii">ascii</option>
                        <option value="big5">big5</option>
                        <option value="gbk">gbk</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-medium">
                        {isEn ? "Collation" : "定序 (Collation)"}
                      </label>
                      <select
                        value={dbModal.collation}
                        onChange={(e) =>
                          setDbModal((prev) =>
                            prev ? { ...prev, collation: e.target.value } : null
                          )
                        }
                        className="h-8 w-full rounded border border-[#cbd5e1] bg-white px-2 font-mono text-xs outline-none focus:border-[#2563eb]"
                      >
                        <option value="">
                          {isEn ? "(Default)" : "（預設）"}
                        </option>
                        {collationOptions.map((col) => (
                          <option key={col} value={col}>
                            {col}
                          </option>
                        ))}
                        {dbModal.collation &&
                          !collationOptions.includes(dbModal.collation) && (
                            <option value={dbModal.collation}>
                              {dbModal.collation}
                            </option>
                          )}
                      </select>
                    </div>
                  </>
                )}

                {isPg && dbModal.mode === "create" && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">
                      {isEn ? "Encoding" : "編碼 (Encoding)"}
                    </label>
                    <select
                      value={dbModal.charset}
                      onChange={(e) =>
                        setDbModal((prev) =>
                          prev ? { ...prev, charset: e.target.value } : null
                        )
                      }
                      className="h-8 w-full rounded border border-[#cbd5e1] bg-white px-2 font-mono text-xs outline-none focus:border-[#2563eb]"
                    >
                      <option value="">
                        {isEn ? "(Server Default)" : "（伺服器預設）"}
                      </option>
                      <option value="UTF8">UTF8</option>
                      <option value="LATIN1">LATIN1</option>
                      <option value="SQL_ASCII">SQL_ASCII</option>
                    </select>
                  </div>
                )}

                {isMssql && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">
                      {isEn ? "Collation (Optional)" : "定序 (選填)"}
                    </label>
                    <input
                      type="text"
                      value={dbModal.collation}
                      onChange={(e) =>
                        setDbModal((prev) =>
                          prev ? { ...prev, collation: e.target.value } : null
                        )
                      }
                      placeholder="SQL_Latin1_General_CP1_CI_AS"
                      className="h-8 w-full rounded border border-[#cbd5e1] bg-white px-2.5 font-mono text-xs outline-none focus:border-[#2563eb]"
                    />
                  </div>
                )}

                <div>
                  <div className="mb-1 text-[10px] font-medium text-[#64748b]">
                    {isEn ? "SQL Preview" : "SQL 預覽"}
                  </div>
                  <pre className="max-h-24 overflow-auto rounded bg-[#0f172a] p-2.5 font-mono text-[11px] text-[#e2e8f0]">
                    {previewSql ||
                      (isEn ? "-- No SQL changes yet" : "-- 尚未產生 SQL 變更")}
                  </pre>
                </div>

                {dbModal.error && (
                  <div className="rounded border border-[#fecaca] bg-[#fef2f2] px-2.5 py-2 font-mono text-[11px] text-[#991b1b] break-all">
                    {dbModal.error}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-[#e2e8f0] px-4 py-2.5">
                <button
                  type="button"
                  disabled={dbModal.submitting}
                  onClick={() => setDbModal(null)}
                  className="rounded border border-[#cbd5e1] px-3 py-1.5 hover:bg-black/5 disabled:opacity-50"
                >
                  {t(language, "cancel")}
                </button>
                <button
                  type="submit"
                  disabled={dbModal.submitting || !previewSql}
                  className="flex items-center gap-1.5 rounded bg-[#2563eb] px-3.5 py-1.5 font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {dbModal.submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {dbModal.mode === "create"
                      ? isEn
                        ? "Create"
                        : "建立"
                      : isEn
                      ? "Save Changes"
                      : "套用變更"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Function Wizard Modal */}
      {funcWizard && (
        <FunctionWizardModal
          dbKind={funcWizard.profile.dbKind}
          database={funcWizard.database}
          schema={funcWizard.schema}
          language={language}
          onClose={() => setFuncWizard(null)}
          onFinish={(sql, routineName, routineType) => {
            openNewRoutineDesignTab(
              funcWizard.profile.id,
              funcWizard.database,
              funcWizard.schema,
              {
                routineName,
                routineType,
                definitionSql: sql,
              }
            );
            setFuncWizard(null);
          }}
        />
      )}

      {/* Delete Database / Connection Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-sm rounded-lg border border-[#cbd5e1] bg-white shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-[#e2e8f0] px-4 py-2.5 font-semibold text-[#dc2626]">
              <div className="flex items-center gap-2">
                <Trash2 className="h-4 w-4" />
                <span>
                  {confirmModal.kind === "drop-db"
                    ? confirmModal.profile.dbKind === "sqlite"
                      ? isEn
                        ? "Detach Database"
                        : "卸載資料庫 (Detach)"
                      : isEn
                      ? "Delete Database"
                      : "刪除資料庫"
                    : confirmModal.kind === "drop-table"
                    ? isEn
                      ? "Drop Table"
                      : "刪除資料表 (DROP TABLE)"
                    : confirmModal.kind === "truncate-table"
                    ? isEn
                      ? "Truncate Table"
                      : "清空資料表 (TRUNCATE TABLE)"
                    : confirmModal.kind === "drop-view"
                    ? isEn
                      ? "Drop View"
                      : "刪除檢視 (DROP VIEW)"
                    : confirmModal.kind === "drop-routine"
                    ? isEn
                      ? "Delete Function"
                      : "刪除函式"
                    : isEn
                    ? "Delete Connection"
                    : "刪除連線"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 p-4">
              <p className="leading-relaxed">
                {confirmModal.kind === "drop-db"
                  ? confirmModal.profile.dbKind === "sqlite"
                    ? isEn
                      ? `Are you sure you want to detach SQLite database "${confirmModal.dbName}" from this connection?`
                      : `確定要從此連線卸載 SQLite 資料庫「${confirmModal.dbName}」嗎？（不會刪除磁碟檔案）`
                    : isEn
                    ? `Are you sure you want to permanently drop database "${confirmModal.dbName}"? This action cannot be undone.`
                    : `確定要永久刪除資料庫「${confirmModal.dbName}」嗎？此操作將清除該資料庫內的所有資料且無法復原。`
                  : confirmModal.kind === "drop-table"
                  ? isEn
                    ? `Are you sure you want to permanently drop table "${confirmModal.tableName}"? Both structure and all data will be lost.`
                    : `確定要永久刪除資料表「${confirmModal.tableName}」嗎？資料表結構與所有資料將會遺失且無法復原。`
                  : confirmModal.kind === "truncate-table"
                  ? isEn
                    ? `Are you sure you want to truncate table "${confirmModal.tableName}"? All rows in this table will be permanently deleted.`
                    : `確定要清空資料表「${confirmModal.tableName}」嗎？此資料表內的所有資料列將會被永久刪除且無法復原。`
                  : confirmModal.kind === "drop-view"
                  ? isEn
                    ? `Are you sure you want to drop view "${confirmModal.tableName}"?`
                    : `確定要刪除檢視「${confirmModal.tableName}」嗎？`
                  : confirmModal.kind === "drop-routine"
                  ? isEn
                    ? `Are you sure you want to permanently drop ${confirmModal.routineType.toLowerCase()} "${confirmModal.routineName}"?`
                    : `確定要永久刪除${confirmModal.routineType === "FUNCTION" ? "函式" : "程序"}「${confirmModal.routineName}」嗎？`
                  : isEn
                  ? `Are you sure you want to delete connection "${confirmModal.profile.name}"?`
                  : `確定要刪除連線設定「${confirmModal.profile.name}」嗎？`}
              </p>
              {confirmModal.error && (
                <div className="rounded border border-[#fecaca] bg-[#fef2f2] px-2.5 py-2 font-mono text-[11px] text-[#991b1b] break-all">
                  {confirmModal.error}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e8f0] px-4 py-2.5">
              <button
                type="button"
                disabled={confirmModal.submitting}
                onClick={() => setConfirmModal(null)}
                className="rounded border border-[#cbd5e1] px-3 py-1.5 hover:bg-black/5 disabled:opacity-50"
              >
                {t(language, "cancel")}
              </button>
              <button
                type="button"
                disabled={confirmModal.submitting}
                onClick={() => void handleConfirmDelete()}
                className="flex items-center gap-1.5 rounded bg-[#dc2626] px-3.5 py-1.5 font-medium text-white hover:bg-[#b91c1c] disabled:opacity-50"
              >
                {confirmModal.submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{t(language, "delete")}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
