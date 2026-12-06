import { useEffect, useMemo, useRef, useState } from "react";
import type * as monaco from "monaco-editor";
import {
  Loader2,
  Play,
  Save,
  Search,
  Square,
  WrapText,
  X,
} from "lucide-react";
import { formatSql } from "../lib/sql-formatter";
import {
  makeScopeKey,
  useWorkbenchStore,
  type WorkspaceTab,
} from "../store/workbenchStore";
import type { CellValue, DbKind } from "../types/database";
import { MonacoSqlEditor } from "./MonacoSqlEditor";

type RoutineDesignTab = Extract<WorkspaceTab, { kind: "routine-design" }>;
type RoutineSubTab = "definition" | "sql-preview";

interface RoutineDesignerProps {
  tab: RoutineDesignTab;
}

function formatCell(val: CellValue | undefined): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

export function RoutineDesigner({ tab }: RoutineDesignerProps) {
  const {
    tablesByScope,
    viewsByScope,
    routinesByScope,
    getProfileById,
    updateRoutineDesignSql,
    saveRoutineDesignTab,
    runRoutineDesignTab,
    cancelRoutineRun,
    language,
    theme,
  } = useWorkbenchStore();

  const isEn = language === "en";
  const isDark = theme === "dark";
  const profile = getProfileById(tab.profileId);
  const kind: DbKind = profile?.dbKind ?? "mysql";

  const editorInstanceRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const [subTab, setSubTab] = useState<RoutineSubTab>("definition");
  const [wordWrap, setWordWrap] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showResultPane, setShowResultPane] = useState(
    Boolean(tab.running || tab.runResult || tab.runError)
  );

  useEffect(() => {
    if (tab.running || tab.runResult || tab.runError) {
      setShowResultPane(true);
    }
  }, [tab.running, tab.runResult, tab.runError]);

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

  const handleSave = async () => {
    if (saving || !tab.definitionSql.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveRoutineDesignTab(tab.id);
    } catch (err) {
      setSaveError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async () => {
    if (tab.running || tab.isNew) return;
    setShowResultPane(true);
    await runRoutineDesignTab(tab.id);
  };

  const handleStop = () => {
    void cancelRoutineRun(tab.id);
  };

  const handleFind = () => {
    if (subTab !== "definition") {
      setSubTab("definition");
      setTimeout(() => {
        editorInstanceRef.current?.focus();
        editorInstanceRef.current?.trigger("toolbar", "actions.find", null);
      }, 40);
      return;
    }
    editorInstanceRef.current?.focus();
    editorInstanceRef.current?.trigger("toolbar", "actions.find", null);
  };

  const handleFormat = () => {
    if (!tab.definitionSql.trim()) return;
    updateRoutineDesignSql(tab.id, formatSql(tab.definitionSql, kind));
  };

  const runResult = tab.runResult;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white text-[11px]">
      {/* Navicat-style Routine Designer Toolbar: Save | Execute | Stop | Find | Word Wrap */}
      <div className="flex h-[32px] items-center gap-1 border-b border-[#dcdfe6] bg-[#f8f9fb] px-2.5 select-none">
        <button
          type="button"
          disabled={saving || !tab.definitionSql.trim()}
          onClick={() => void handleSave()}
          className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium hover:bg-[#e2e8f0] disabled:opacity-45 whitespace-nowrap"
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
          disabled={tab.isNew || tab.running}
          onClick={() => void handleRun()}
          title={
            tab.isNew
              ? isEn
                ? "Save the routine before executing"
                : "請先儲存後再執行"
              : isEn
              ? "Execute Routine"
              : "執行"
          }
          className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium hover:bg-[#e2e8f0] disabled:opacity-40 whitespace-nowrap"
        >
          {tab.running ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0ea5e9]" />
          ) : (
            <Play className="h-3.5 w-3.5 text-[#0ea5e9]" />
          )}
          <span>{isEn ? "Execute" : "執行"}</span>
        </button>

        <button
          type="button"
          disabled={!tab.running}
          onClick={handleStop}
          className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium hover:bg-[#fef2f2] disabled:opacity-40 whitespace-nowrap"
        >
          <Square className="h-3.5 w-3.5 text-[#ef4444]" />
          <span>{isEn ? "Stop" : "停止"}</span>
        </button>

        <div className="mx-1 h-4 w-[1px] bg-[#cbd5e1]" />

        <button
          type="button"
          onClick={handleFind}
          className="flex items-center gap-1.5 rounded px-2.5 py-1 font-medium hover:bg-[#e2e8f0] whitespace-nowrap"
        >
          <Search className="h-3.5 w-3.5 text-[#38bdf8]" />
          <span>{isEn ? "Find" : "尋找"}</span>
        </button>

        <button
          type="button"
          onClick={() => setWordWrap((w) => !w)}
          className={`flex items-center gap-1.5 rounded border px-2.5 py-1 font-medium whitespace-nowrap ${
            wordWrap
              ? "border-[#93c5fd] bg-[#eff6ff] text-[#1d4ed8]"
              : "border-transparent hover:bg-[#e2e8f0]"
          }`}
        >
          <WrapText className="h-3.5 w-3.5 text-[#38bdf8]" />
          <span>{isEn ? "Word Wrap" : "自動換行"}</span>
        </button>
      </div>

      {/* Sub-Tabs: Definition | SQL Preview */}
      <div className="flex items-center gap-0.5 border-b border-[#d4d8e0] bg-[#f1f3f6] px-2 pt-1 select-none">
        {(
          [
            { id: "definition", label: isEn ? "Definition" : "定義" },
            { id: "sql-preview", label: isEn ? "SQL Preview" : "SQL 預覽" },
          ] as { id: RoutineSubTab; label: string }[]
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
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="ml-2 shrink-0"
          >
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
              wordWrap={wordWrap}
              onEditorReady={(ed) => {
                editorInstanceRef.current = ed;
              }}
              onChange={(val) => {
                setSaveError(null);
                updateRoutineDesignSql(tab.id, val);
              }}
              onRunAll={() => void handleSave()}
              onRunSelection={() => void handleSave()}
              onFormat={handleFormat}
            />
          ) : (
            <div className="h-full overflow-auto bg-[#0f172a] p-4 font-mono text-xs text-[#e2e8f0]">
              <pre className="whitespace-pre-wrap">{tab.definitionSql}</pre>
            </div>
          )}
        </div>

        {/* Bottom Execution Result Panel */}
        {showResultPane && (
          <div className="flex h-[38%] min-h-[150px] flex-col border-t-2 border-[#cbd5e1] bg-white">
            <div className="flex h-[26px] items-center justify-between border-b border-[#e2e8f0] bg-[#f8f9fb] px-2.5 text-[10px]">
              <div className="flex items-center gap-2 font-semibold">
                <Play className="h-3 w-3 text-[#0ea5e9]" />
                <span>{isEn ? "Execution Result" : "執行結果"}</span>
                {runResult && !tab.running && !tab.runError && (
                  <span className="font-normal text-[#64748b]">
                    {runResult.columns.length > 0
                      ? isEn
                        ? `${runResult.rows.length} rows (${runResult.executionMs} ms)`
                        : `共 ${runResult.rows.length} 筆（${runResult.executionMs} ms）`
                      : isEn
                      ? `OK — ${runResult.affectedRows} affected (${runResult.executionMs} ms)`
                      : `執行成功 — 影響 ${runResult.affectedRows} 筆（${runResult.executionMs} ms）`}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowResultPane(false)}
                className="rounded p-0.5 opacity-70 hover:bg-black/10 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>

            {tab.running ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-[#64748b]">
                <Loader2 className="h-4 w-4 animate-spin text-[#0ea5e9]" />
                <span>{isEn ? "Executing routine..." : "正在執行常式..."}</span>
              </div>
            ) : tab.runError ? (
              <div className="m-3 overflow-auto rounded border border-[#fecaca] bg-[#fef2f2] p-3 font-mono text-[11px] text-[#991b1b] break-all">
                {tab.runError}
              </div>
            ) : runResult && runResult.columns.length > 0 ? (
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full border-collapse text-left font-mono text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#f4f6f9] text-[#334155]">
                    <tr className="border-b border-[#d4d8e0]">
                      <th className="w-10 border-r border-[#e2e8f0] px-2 py-1 text-center text-[10px] text-[#94a3b8]">
                        #
                      </th>
                      {runResult.columns.map((col, idx) => (
                        <th
                          key={`${col.name}-${idx}`}
                          className="border-r border-[#e2e8f0] px-2 py-1 font-medium whitespace-nowrap"
                        >
                          {col.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {runResult.rows.map((row, rIdx) => (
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
                            >
                              {formatCell(cell)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : runResult ? (
              <div className="p-4 text-[11px] text-[#16a34a]">
                {isEn
                  ? `Routine executed successfully (${runResult.executionMs} ms).`
                  : `常式執行成功（${runResult.executionMs} ms）。`}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
