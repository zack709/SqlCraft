import { useMemo, useState } from "react";
import {
  Eye,
  Loader2,
  Save,
  Wand2,
  X,
} from "lucide-react";
import { buildCreateViewSql } from "../lib/sql-builder";
import { formatSql } from "../lib/sql-formatter";
import {
  makeScopeKey,
  useWorkbenchStore,
  type WorkspaceTab,
} from "../store/workbenchStore";
import type { CellValue, DbKind } from "../types/database";
import { MonacoSqlEditor } from "./MonacoSqlEditor";

type ViewDesignTab = Extract<WorkspaceTab, { kind: "view-design" }>;
type ViewSubTab = "definition" | "sql-preview";

interface ViewDesignerProps {
  tab: ViewDesignTab;
}

function formatCell(val: CellValue | undefined): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

export function ViewDesigner({ tab }: ViewDesignerProps) {
  const {
    tablesByScope,
    viewsByScope,
    routinesByScope,
    getProfileById,
    updateViewDesignSql,
    saveViewDesignTab,
    previewViewDesignTab,
    language,
    theme,
  } = useWorkbenchStore();

  const isEn = language === "en";
  const isDark = theme === "dark";
  const profile = getProfileById(tab.profileId);
  const kind: DbKind = profile?.dbKind ?? "mysql";

  const [subTab, setSubTab] = useState<ViewSubTab>("definition");
  const [showPreviewPane, setShowPreviewPane] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveModal, setSaveModal] = useState<{
    name: string;
    error: string | null;
  } | null>(null);

  const scopeKey = makeScopeKey(tab.profileId, tab.database, tab.schema ?? null);
  const completionTables = useMemo(
    () =>
      (tablesByScope[scopeKey] ?? []).map((t) => ({
        name: t.name,
        comment: t.comment,
      })),
    [tablesByScope, scopeKey]
  );
  const completionViews = useMemo(
    () => (viewsByScope[scopeKey] ?? []).map((v) => v.name),
    [viewsByScope, scopeKey]
  );
  const completionRoutines = useMemo(
    () => (routinesByScope[scopeKey] ?? []).map((r) => r.name),
    [routinesByScope, scopeKey]
  );

  const fullCreateSql = useMemo(() => {
    const effectiveName = tab.viewName.trim() || (isEn ? "untitled_view" : "new_view");
    return buildCreateViewSql({
      kind,
      database: tab.database,
      schema: tab.schema,
      viewName: effectiveName,
      selectSql: tab.definitionSql,
    });
  }, [kind, tab.database, tab.schema, tab.viewName, tab.definitionSql, isEn]);

  const handleBeautify = () => {
    if (!tab.definitionSql.trim()) return;
    const formatted = formatSql(tab.definitionSql, kind);
    updateViewDesignSql(tab.id, formatted);
  };

  const handlePreview = async () => {
    setShowPreviewPane(true);
    await previewViewDesignTab(tab.id);
  };

  const executeSave = async (targetName: string) => {
    const trimmed = targetName.trim();
    if (!trimmed) {
      setSaveModal((prev) =>
        prev
          ? {
              ...prev,
              error: isEn ? "Please enter a view name." : "請輸入檢視名稱。",
            }
          : null
      );
      return;
    }
    if (!tab.definitionSql.trim()) {
      const msg = isEn
        ? "Please enter a SELECT statement for the view definition."
        : "請先輸入檢視定義的 SELECT 語句。";
      setSaveError(msg);
      setSaveModal(null);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await saveViewDesignTab(tab.id, trimmed);
      setSaveModal(null);
    } catch (err) {
      const msg = String(err);
      if (saveModal) {
        setSaveModal((prev) => (prev ? { ...prev, error: msg } : null));
      } else {
        setSaveError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = () => {
    if (!tab.definitionSql.trim()) {
      setSaveError(
        isEn
          ? "Please enter a SELECT statement for the view definition."
          : "請先輸入檢視定義的 SELECT 語句。"
      );
      return;
    }
    if (tab.isNew || !tab.viewName.trim()) {
      setSaveModal({ name: tab.viewName || "", error: null });
    } else {
      void executeSave(tab.viewName);
    }
  };

  const previewResult = tab.previewResult;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white text-[11px]">
      {/* Navicat-style View Designer Toolbar: Save | Preview | Beautify SQL */}
      <div className="flex h-[32px] items-center gap-1 border-b border-[#dcdfe6] bg-[#f8f9fb] px-2.5 select-none">
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveClick}
          className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium hover:bg-[#e2e8f0] disabled:opacity-50 whitespace-nowrap"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
          ) : (
            <Save className="h-3.5 w-3.5 text-[#38bdf8]" />
          )}
          <span>{isEn ? "Save" : "儲存"}</span>
        </button>

        <div className="mx-1 h-4 w-[1px] bg-[#cbd5e1]" />

        <button
          type="button"
          disabled={tab.previewLoading || !tab.definitionSql.trim()}
          onClick={() => void handlePreview()}
          className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium hover:bg-[#e2e8f0] disabled:opacity-45 whitespace-nowrap"
        >
          {tab.previewLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0ea5e9]" />
          ) : (
            <Eye className="h-3.5 w-3.5 text-[#0ea5e9]" />
          )}
          <span>{isEn ? "Preview" : "預覽"}</span>
        </button>

        <div className="mx-1 h-4 w-[1px] bg-[#cbd5e1]" />

        <button
          type="button"
          disabled={!tab.definitionSql.trim()}
          onClick={handleBeautify}
          className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium hover:bg-[#e2e8f0] disabled:opacity-45 whitespace-nowrap"
        >
          <Wand2 className="h-3.5 w-3.5 text-[#38bdf8]" />
          <span>{isEn ? "Beautify SQL" : "美化 SQL"}</span>
        </button>

        {tab.viewName && (
          <span className="ml-auto font-mono text-[10px] text-[#64748b] truncate">
            {tab.database}
            {tab.schema ? `.${tab.schema}` : ""}.{tab.viewName}
          </span>
        )}
      </div>

      {/* Sub-Tabs: Definition | SQL Preview */}
      <div className="flex items-center gap-0.5 border-b border-[#d4d8e0] bg-[#f1f3f6] px-2 pt-1 select-none">
        {(
          [
            { id: "definition", label: isEn ? "Definition" : "定義" },
            { id: "sql-preview", label: isEn ? "SQL Preview" : "SQL 預覽" },
          ] as { id: ViewSubTab; label: string }[]
        ).map((item) => {
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`rounded-t px-3 py-1 text-[11px] font-medium transition whitespace-nowrap ${
                active
                  ? "border border-b-white border-[#d4d8e0] bg-white text-[#1d4ed8] -mb-[1px]"
                  : "text-[#475569] hover:bg-white/60"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {saveError && (
        <div className="flex items-center justify-between border-b border-[#fecaca] bg-[#fef2f2] px-3 py-1.5 font-mono text-[10px] text-[#991b1b]">
          <span className="break-all">{saveError}</span>
          <button type="button" onClick={() => setSaveError(null)} className="ml-2 shrink-0">
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Main Editor / SQL Preview Body */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
          {subTab === "definition" ? (
            <MonacoSqlEditor
              value={tab.definitionSql}
              dbKind={kind}
              tables={completionTables}
              views={completionViews}
              routines={completionRoutines}
              onChange={(val) => {
                setSaveError(null);
                updateViewDesignSql(tab.id, val);
              }}
              onRunAll={() => void handlePreview()}
              onRunSelection={() => void handlePreview()}
              onFormat={handleBeautify}
            />
          ) : (
            <div className="h-full overflow-auto bg-[#0f172a] p-4 font-mono text-xs text-[#e2e8f0]">
              <pre className="whitespace-pre-wrap">
                {fullCreateSql ||
                  (isEn
                    ? "-- Enter a SELECT statement in Definition tab to preview CREATE VIEW SQL."
                    : "-- 請先在「定義」分頁輸入 SELECT 語句以預覽 CREATE VIEW SQL。")}
              </pre>
            </div>
          )}
        </div>

        {/* Bottom Preview Result Grid */}
        {showPreviewPane && (
          <div className="flex h-[42%] min-h-[160px] flex-col border-t-2 border-[#cbd5e1] bg-white">
            <div className="flex h-[26px] items-center justify-between border-b border-[#e2e8f0] bg-[#f8f9fb] px-2.5 text-[10px]">
              <div className="flex items-center gap-2 font-semibold">
                <Eye className="h-3 w-3 text-[#0ea5e9]" />
                <span>{isEn ? "Preview Result" : "預覽結果"}</span>
                {previewResult && !tab.previewLoading && !tab.previewError && (
                  <span className="font-normal text-[#64748b]">
                    {isEn
                      ? `${previewResult.rows.length} rows (${previewResult.executionMs} ms)`
                      : `共 ${previewResult.rows.length} 筆（${previewResult.executionMs} ms）`}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewPane(false)}
                className="rounded p-0.5 opacity-70 hover:bg-black/10 hover:opacity-100"
                title={isEn ? "Close Preview" : "關閉預覽"}
              >
                <X className="h-3 w-3" />
              </button>
            </div>

            {tab.previewLoading ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-[#64748b]">
                <Loader2 className="h-4 w-4 animate-spin text-[#0ea5e9]" />
                <span>{isEn ? "Running preview query..." : "正在執行預覽查詢..."}</span>
              </div>
            ) : tab.previewError ? (
              <div className="m-3 overflow-auto rounded border border-[#fecaca] bg-[#fef2f2] p-3 font-mono text-[11px] text-[#991b1b] break-all">
                {tab.previewError}
              </div>
            ) : previewResult ? (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-left font-mono text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#f4f6f9] text-[#334155]">
                    <tr className="border-b border-[#d4d8e0]">
                      <th className="w-10 border-r border-[#e2e8f0] px-2 py-1 text-center text-[10px] text-[#94a3b8]">
                        #
                      </th>
                      {previewResult.columns.map((col, idx) => (
                        <th
                          key={`${col.name}-${idx}`}
                          className="border-r border-[#e2e8f0] px-2 py-1 font-medium whitespace-nowrap"
                        >
                          <span>{col.name}</span>
                          {col.dataType && (
                            <span className="ml-1.5 text-[9px] font-normal text-[#94a3b8]">
                              {col.dataType}
                            </span>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewResult.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={previewResult.columns.length + 1}
                          className="px-3 py-4 text-center italic text-[#94a3b8]"
                        >
                          {isEn ? "Query returned 0 rows." : "查詢結果為 0 筆資料。"}
                        </td>
                      </tr>
                    ) : (
                      previewResult.rows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={`border-b border-[#f1f5f9] ${
                            isDark ? "hover:bg-white/5" : "hover:bg-[#f8fafc]"
                          }`}
                        >
                          <td className="border-r border-[#f1f5f9] bg-[#f8fafc] px-2 py-1 text-center text-[10px] text-[#94a3b8]">
                            {rIdx + 1}
                          </td>
                          {row.map((cell, cIdx) => {
                            const isNull = cell === null || cell === undefined;
                            return (
                              <td
                                key={cIdx}
                                className={`max-w-[320px] truncate border-r border-[#f1f5f9] px-2 py-1 ${
                                  isNull ? "italic text-[#94a3b8]" : ""
                                }`}
                                title={formatCell(cell)}
                              >
                                {formatCell(cell)}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Save View Name Dialog */}
      {saveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeSave(saveModal.name);
            }}
            className="w-full max-w-sm rounded-lg border border-[#cbd5e1] bg-white shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#e2e8f0] px-4 py-2.5 font-semibold">
              <span className="flex items-center gap-2">
                <Save className="h-4 w-4 text-[#2563eb]" />
                {isEn ? "Save View" : "儲存檢視"}
              </span>
              <button
                type="button"
                onClick={() => setSaveModal(null)}
                className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 p-4">
              <label className="block text-[11px] font-medium">
                {isEn ? "View Name" : "檢視名稱"}
              </label>
              <input
                autoFocus
                type="text"
                value={saveModal.name}
                onChange={(e) =>
                  setSaveModal((prev) =>
                    prev ? { ...prev, name: e.target.value, error: null } : null
                  )
                }
                placeholder={isEn ? "e.g. v_active_users" : "例如：v_active_users"}
                className="h-8 w-full rounded border border-[#cbd5e1] bg-white px-2.5 font-mono text-xs outline-none focus:border-[#2563eb]"
              />
              {saveModal.error && (
                <div className="rounded border border-[#fecaca] bg-[#fef2f2] px-2.5 py-2 font-mono text-[11px] text-[#991b1b] break-all">
                  {saveModal.error}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e8f0] px-4 py-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setSaveModal(null)}
                className="rounded border border-[#cbd5e1] px-3 py-1.5 hover:bg-black/5 disabled:opacity-50"
              >
                {isEn ? "Cancel" : "取消"}
              </button>
              <button
                type="submit"
                disabled={saving || !saveModal.name.trim()}
                className="flex items-center gap-1.5 rounded bg-[#2563eb] px-3.5 py-1.5 font-medium text-white hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{isEn ? "Save" : "儲存"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
