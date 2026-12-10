# Changelog

All notable changes to **SqlCraft** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.4] - 2026-12-10

### Added
- **macOS Code Signing & Notarization (`.github/workflows/release.yml`)**: Added Apple code signing and notarization configuration (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`) to the release workflow for signed macOS Universal builds.
- **Documentation (`README.md`, `README.zh-TW.md`)**: Documented MS SQL Server and SQLite support.

### Fixed
- **YAML Site Export & Native File Picker (`commands.rs`, `lib.rs`, `tauri-api.ts`, `export-utils.ts`, `ConnectionModal.tsx`)**: Added a native `save_text_file` Tauri command via `rfd::AsyncFileDialog` so downloading `sqlcraft-sites.yml` (and query exports in Tauri) opens the OS File Picker instead of failing in WKWebView, and added inline/notice completion and error feedback in the YAML export dialog.

## [0.1.3] - 2026-12-06

### Added
- **Database Management in Explorer (`ConnectionTree.tsx`, `sql-builder.ts`, `workbenchStore.ts`)**: Added `Add`, `Edit`, and `Delete` database buttons to the sidebar header across all engines (plus `Create/Edit/Delete Database` in context menus), with live SQL preview for MySQL/MariaDB, PostgreSQL, MS SQL Server, and SQLite (`ATTACH` / `DETACH`).
- **Navicat-Style View Designer (`ViewDesigner.tsx`)**: Added a dedicated `view-design` tab opened via `New View...` in the Views context menu or Object List toolbar, featuring `Save`, `Preview` (inline execution result grid), `Beautify SQL`, and `Definition` / `SQL Preview` sub-tabs.
- **Function Wizard & Routine Designer (`FunctionWizardModal.tsx`, `RoutineDesigner.tsx`)**: Added a 3-step `Function Wizard` dialog (Routine Type & Name, Parameters grid, Characteristics/Security options with `Show wizard next time` toggle) and a dedicated `routine-design` tab (`Save`, `Execute`, `Stop`, `Find`, `Word Wrap`, `Definition` / `SQL Preview`), plus context menu actions (`Design`, `New`, `Delete`, `Execute`, `Rename`, `Refresh`).
- **Expandable Table Columns in Tree (`ConnectionTree.tsx`)**: Indented table/view items and added expand/collapse arrows on table nodes to inspect columns, primary keys, and data types directly in the explorer tree.
- **Inline Rename & Shortcuts (`ConnectionTree.tsx`, `workbenchStore.ts`)**: Added Navicat-style inline renaming for Tables, Views (`renameView`), and Routines (`renameRoutine`), triggered via context menu or `F2` (Windows/Linux) / `Enter` (macOS).
- **Safety Confirmations (`ConnectionTree.tsx`, `ObjectListPane.tsx`, `WorkspaceTabs.tsx`)**: Added confirmation dialogs before `DROP TABLE`, `TRUNCATE TABLE`, `DROP VIEW`, `DROP PROCEDURE/FUNCTION`, and when closing unsaved Table, View, or Routine design tabs.

### Changed
- **Close Connection Flow (`ConnectionTree.tsx`, `workbenchStore.ts`)**: Closing a connection now closes its session tab (and opens Site Manager automatically if no session tabs remain).
- **Table Designer Toolbar (`TableDesigner.tsx`)**: Renamed `Save Structure` to `Save` and disabled `Add`, `Delete`, `Table Name`, and field reorder buttons while saving.
- **Explorer Context Menu Cleanup (`ConnectionTree.tsx`)**: Removed connection management items from the explorer blank-area context menu and hid `New Database...` for SQLite connections in context menus.

### Fixed
- **Empty Table Columns & Row Insertion (`mysql.rs`, `postgres.rs`, `sqlite.rs`, `mod.rs`, `workbenchStore.ts`, `DataViewerGrid.tsx`)**: Used `conn.describe(sql)` fallback (`might_return_rows`) in Rust drivers and `tableColumns` fallback in the grid so empty tables always display column headers and allow inserting new rows.
- **Dark Mode Table Designer Focus Input (`src/index.css`)**: Added dark-theme overrides for `.focus:bg-white` and `.border-b-white` so focused cell inputs remain readable in dark mode.
- **False Unsaved State on Tab Switch (`MonacoSqlEditor.tsx`, `WorkspaceTabs.tsx`, `workbenchStore.ts`)**: Added `isSyncingExternalValueRef` guard and `key={activeTab.id}` on tab panes so switching between tabs no longer triggers spurious `hasUnsavedChanges` state.

## [0.1.2] - 2026-11-18

### Added
- **Bilingual README & Screenshots**: Added English and Traditional Chinese UI screenshots (`docs/screenshots/`) and created `README.zh-TW.md` with top-level language switcher links.

### Fixed
- **Full English / Traditional Chinese i18n Coverage (`workbenchStore.ts`, `WorkspaceTabs.tsx`, `App.tsx`)**: Localized the Windows/Linux `Objects` tab title, the entire unified Windows/Linux top menu bar (`File`, `Edit`, `View`, `Connect`, `Tools`, `Settings`), and all remaining `statusMessage`, `Recent Activity` log entries, and dynamic tab titles (`Design`, `New Table`, `Query`).

## [0.1.1] - 2026-11-18

### Added
- **macOS Universal Build & Native OS Styling**: Added macOS native menu (`src-tauri/src/menu.rs`), OS-adaptive UI styling (`src/utils/platform.ts`), custom `SqlCraft` app icon (`src-tauri/icons/`), `ErrorBoundary`, `universal-apple-darwin` bundle configuration, and macOS HiDPI / Retina rendering optimizations (`Info.plist`, `src/index.css`).
- **Dark Theme & Preferences (`SettingsModal.tsx`)**: Added Light / Dark theme switching, SQL editor font size selector, default object view mode, and inspector visibility toggle.
- **Multi-Language Support (`src/lib/i18n.ts`)**: Added Traditional Chinese (`zh-TW`) and English (`en`) UI localization with a language dropdown in Preferences.
- **Redesigned Site Manager & Session Tabs (`ConnectionModal.tsx`, `SessionTabsBar.tsx`)**: Added folder management, YAML import/export (`src/lib/yaml-sites.ts`), database engine dropdown with `DbEngineIcon`, multi-session tabs, and ad-hoc connections (`connect_adhoc_profile`) that connect without auto-saving.
- **SSH Tunnel Auth Methods**: Added support for `Password`, `Public Key`, and `Password & Public Key` (`PasswordAndPrivateKey`) in the SSH Tunnel tab and Rust backend.
- **Windows Portable Mode & `./config/` Storage**: Added `portable` Cargo feature (`--features portable`) and automatic portable detection (`config/`, `.portable`, or `portable.txt` beside `SqlCraft.exe`), storing app preferences in `config/config.json`, encrypted site profiles & saved queries in `config/sqlcraft.db`, and the AES-256-GCM key in `config/master.key`, plus `SqlCraft_<version>_x64-portable.zip` CI packaging in `.github/workflows/release.yml`.

### Changed
- **License**: Switched project license to **Apache License 2.0 + Commons Clause 1.0** (`LICENSE`).
- **Navicat-Style Tree & Connection UX**: Double-clicking a database opens it without auto-expanding tables; category folders (`Tables`, `Views`, etc.) select on single-click and expand on double-click; single-row highlight on folder selection. Clicking Connect closes Site Manager immediately and displays connecting status with a **Cancel Connection** button in the left explorer.
- **UI Cleanup**: Removed Demo preview buttons and tag color swatches from Site Manager.
- **Windows Readability & Unified Menu Bar (`src/index.css`, `src/utils/platform.ts`, `src/App.tsx`, `src-tauri/src/lib.rs`)**: Added `isWindows()` detection with `"Segoe UI"` / `"Microsoft JhengHei"` and enlarged UI font sizes on Windows; scoped native OS menu bar to macOS and merged `編輯` / `檢視` items into the unified Windows/Linux menu bar; added `工具` dropdown menu items (`資料傳輸...` ~ `命令列介面...`); moved Settings beside `Refresh`, enlarged the theme toggle button, and removed the `Tauri 2.0 Native` header badge.
- **Clean Initial Site Manager (`src-tauri/src/storage/mod.rs`, `src/components/ConnectionModal.tsx`, `src/store/workbenchStore.ts`)**: Removed default starter connection profiles and default `Local` folder, removed `:port` labels from the engine dropdown, and fixed empty `appConfig.folders` fallback.
- **CI Workflow**: Upgraded `actions/upload-artifact` to `v6` in `.github/workflows/release.yml` for Node.js 24 runner compatibility.

### Fixed
- **MariaDB Database List (`src-tauri/src/drivers/mysql.rs`)**: Simplified `information_schema.SCHEMATA` query, added `Vec<u8>` decoding, and added `SHOW DATABASES` fallback so MariaDB databases always load properly.
- **Cloud PostgreSQL / MySQL SSL Default (`postgres.rs`, `mysql.rs`)**: Defaulted SSL mode to `Prefer` / `Preferred` when SSL is unchecked to prevent `no encryption` errors on Azure PostgreSQL.
- **SSH Host Input Layout**: Separated SSH Host and Port onto individual rows and fixed `w-full` width conflict.

## [0.1.0] - 2026-11-18

### Added
- **Cross-Platform Tauri 2.0 Architecture & Rust Database Engine (`src-tauri/`)**:
  - Implemented unified `DatabaseDriver` trait and `ConnectionManager` supporting concurrent pools and `CancellationToken` query cancellation.
  - Added `MySqlDriver` (MySQL & MariaDB) and `PostgresDriver` (multi-database `PgPool` cache & `Schema` hierarchy) using `sqlx` + `rustls` SSL/TLS.
  - Added `ProfileStore` backed by local SQLite with `AES-256-GCM` (`CredentialCipher`) encrypted passwords/passphrases and `SavedQuery` CRUD (`list_saved_queries`, `save_query`, `delete_saved_query`).
  - Added `SshTunnelManager` (`ssh -N -L` port forwarding) and `HttpTunnelPacketCodec` binary packet encoder/decoder compatible with Navicat HTTP Tunnel v207/v204.
- **Navicat-Style Workbench Shell & Explorer (`src/`)**:
  - Built multi-pane layout (`src/App.tsx`, `WorkspaceTabs`, `RightInspectorPane`) with resizable splitters, 4-pane status bar, and offline `Demo` mode (`src/lib/demo-data.ts`).
  - Built 6-tab `ConnectionModal` (`General`, `Advanced`, `Databases`, `SSL`, `SSH`, `HTTP`) with color tags and live connection testing.
  - Built dual-hierarchy `ConnectionTree` (2-tier MySQL/MariaDB & 3-tier PostgreSQL) and `ObjectListPane` (List/Grid views, context menus, DDL preview).
- **Virtualized Data Grid & Visual Table Designer**:
  - Added `@tanstack/react-virtual` `DataViewerGrid` with pagination (`100`–`5000`), column resizing/visibility, multi-column sorting, visual `Filter Builder`, inline CRUD Change Set, and single-transaction `Apply Changes` / `Discard`.
  - Added 6-tab `TableDesigner` (`Fields`, `Indexes`, `Foreign Keys`, `Triggers`, `Options`, `SQL Preview`) and `src/lib/sql-builder.ts` for `CREATE TABLE` and `ALTER TABLE`.
- **Offline Monaco SQL Editor & Export Wizard**:
  - Integrated locally bundled `monaco-editor` (`MonacoSqlEditor.tsx`) with MySQL/MariaDB vs. PostgreSQL dialect switching, Schema-aware autocomplete, `Ctrl+Enter` run selection/current statement, and `Ctrl+Shift+F` SQL formatting (`src/lib/sql-formatter.ts`).
  - Upgraded `QueryEditorPane` with `Result 1..N` multi-result tabs, `Message` summary, `Explain` plan analysis (`ALL` / `Seq Scan` warnings), and Saved Queries integration.
  - Added `ExportModal` and `src/lib/export-utils.ts` for exporting table grids or query results to **CSV**, **JSON**, and **SQL `INSERT`**.
- **Cross-Platform Packaging, CI/CD & Documentation**:
  - Configured Vite `manualChunks` (`vite.config.ts`), Tauri bundle metadata (`src-tauri/tauri.conf.json`), and GitHub Actions multi-OS release workflow (`.github/workflows/release.yml`) for Windows, Linux, and macOS.
  - Added `README.md`, `CHANGELOG.md`, `LICENSE` (Apache-2.0), `docs/navicat-ui-spec.md`, and `docs/parity-verification-report.md`.
