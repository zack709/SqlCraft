import { useState } from "react";
import {
  AlertTriangle,
  Edit3,
  Eye,
  Table2,
  Terminal,
  X,
} from "lucide-react";
import { useWorkbenchStore, type WorkspaceTab } from "../store/workbenchStore";
import { isMacOS } from "../utils/platform";
import { DataViewerGrid } from "./DataViewerGrid";
import { ObjectListPane } from "./ObjectListPane";
import { QueryEditorPane } from "./QueryEditorPane";
import { RoutineDesigner } from "./RoutineDesigner";
import { TableDesigner } from "./TableDesigner";
import { ViewDesigner } from "./ViewDesigner";

function RoutineTabIcon({ routineType }: { routineType: "PROCEDURE" | "FUNCTION" }) {
  if (routineType === "PROCEDURE") {
    return (
      <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-serif italic font-bold text-[11px] leading-none text-[#22c55e]">
        P<sub className="text-[7px] not-italic">x</sub>
      </span>
    );
  }
  return (
    <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center font-serif italic font-bold text-[11px] leading-none text-[#38bdf8]">
      f<sub className="text-[7px] not-italic">x</sub>
    </span>
  );
}

export function WorkspaceTabs() {
  const {
    tabs,
    activeTabId,
    theme,
    language,
    setActiveTab,
    closeTab,
  } = useWorkbenchStore();

  const [pendingCloseTab, setPendingCloseTab] = useState<
    Extract<WorkspaceTab, { kind: "table-design" | "view-design" | "routine-design" }> | null
  >(null);

  const handleRequestCloseTab = (tab: WorkspaceTab) => {
    if (tab.kind === "table-design" && (tab.isNew || tab.hasUnsavedChanges)) {
      setPendingCloseTab(tab);
      return;
    }
    if (
      tab.kind === "view-design" &&
      ((tab.isNew && tab.definitionSql.trim().length > 0) || tab.hasUnsavedChanges)
    ) {
      setPendingCloseTab(tab);
      return;
    }
    if (tab.kind === "routine-design" && (tab.isNew || tab.hasUnsavedChanges)) {
      setPendingCloseTab(tab);
      return;
    }
    closeTab(tab.id);
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  if (!activeTab) return null;

  const isMac = isMacOS();
  const isDark = theme === "dark";

  return (
    <main className={`flex min-w-0 flex-1 flex-col ${isDark ? "bg-[#1e1e20]" : "bg-white"}`}>
      {/* Tab Strip: macOS pill tabs vs Windows/Linux Navicat smart tabs */}
      <div
        className={
          isMac
            ? `flex h-9 items-center gap-1.5 overflow-x-auto border-b px-3 select-none ${
                isDark
                  ? "border-white/10 bg-[#1c1c1e]"
                  : "border-black/10 bg-[#f2f2f7]"
              }`
            : `flex h-[30px] items-end overflow-x-auto border-b-4 border-[#2563eb] px-1.5 select-none ${
                isDark ? "bg-[#1b1b1e]" : "bg-[#eef2f6]"
              }`
        }
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          if (isMac) {
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`group flex max-w-[210px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] transition-all ${
                  isActive
                    ? isDark
                      ? "bg-[#2c2c2e] font-medium text-white shadow-sm ring-1 ring-white/12"
                      : "bg-white font-medium text-[#1d1d1f] shadow-sm ring-1 ring-black/8"
                    : isDark
                    ? "text-[#98989d] hover:bg-white/8 hover:text-white"
                    : "text-[#6e6e73] hover:bg-black/5 hover:text-[#1d1d1f]"
                }`}
              >
                {tab.kind === "objects" && (
                  <Table2
                    className={`h-3 w-3 flex-shrink-0 ${
                      isActive ? (isDark ? "text-[#38bdf8]" : "text-[#007aff]") : ""
                    }`}
                  />
                )}
                {tab.kind === "table-data" && (
                  <Table2
                    className={`h-3 w-3 flex-shrink-0 ${
                      isActive ? (isDark ? "text-[#38bdf8]" : "text-[#007aff]") : ""
                    }`}
                  />
                )}
                {tab.kind === "table-design" && (
                  <Edit3
                    className={`h-3 w-3 flex-shrink-0 ${
                      isActive ? "text-[#f59e0b]" : ""
                    }`}
                  />
                )}
                {tab.kind === "view-design" && (
                  <Eye
                    className={`h-3 w-3 flex-shrink-0 ${
                      isActive ? "text-[#0ea5e9]" : ""
                    }`}
                  />
                )}
                {tab.kind === "routine-design" && (
                  <RoutineTabIcon routineType={tab.routineType} />
                )}
                {tab.kind === "query" && (
                  <Terminal
                    className={`h-3 w-3 flex-shrink-0 ${
                      isActive ? "text-[#10b981]" : ""
                    }`}
                  />
                )}
                <span className="truncate">
                  {tab.kind === "objects"
                    ? language === "en"
                      ? "Objects"
                      : "物件"
                    : tab.kind === "routine-design" && (tab.isNew || tab.hasUnsavedChanges)
                    ? `* ${tab.title}`
                    : tab.title}
                </span>
                {tab.closable && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRequestCloseTab(tab);
                    }}
                    className={`ml-0.5 rounded-full p-0.5 opacity-55 hover:opacity-100 ${
                      isDark ? "hover:bg-white/15" : "hover:bg-black/10"
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          }

          return (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`mr-1 flex h-[24px] max-w-[200px] cursor-pointer items-center gap-1.5 rounded-t px-2.5 text-[11px] transition ${
                isActive
                  ? "bg-[#2563eb] font-medium text-white"
                  : isDark
                  ? "bg-[#27272a] text-[#a1a1aa] hover:bg-[#3f3f46] hover:text-white"
                  : "bg-[#dde3ec] text-[#334155] hover:bg-[#cfd7e3]"
              }`}
            >
              {tab.kind === "objects" && <Table2 className="h-3 w-3 flex-shrink-0" />}
              {tab.kind === "table-data" && <Table2 className="h-3 w-3 flex-shrink-0" />}
              {tab.kind === "table-design" && <Edit3 className="h-3 w-3 flex-shrink-0" />}
              {tab.kind === "view-design" && <Eye className="h-3 w-3 flex-shrink-0" />}
              {tab.kind === "routine-design" && (
                <RoutineTabIcon routineType={tab.routineType} />
              )}
              {tab.kind === "query" && <Terminal className="h-3 w-3 flex-shrink-0" />}
              <span className="truncate">
                {tab.kind === "objects"
                  ? language === "en"
                    ? "Objects"
                    : "物件"
                  : tab.kind === "routine-design" && (tab.isNew || tab.hasUnsavedChanges)
                  ? `* ${tab.title}`
                  : tab.title}
              </span>
              {tab.closable && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRequestCloseTab(tab);
                  }}
                  className={`ml-1 rounded p-0.5 ${
                    isActive ? "hover:bg-white/20" : "hover:bg-black/10"
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* PanelDockHost */}
      <div className="flex min-h-0 flex-1 flex-col">
        {activeTab.kind === "objects" && <ObjectListPane />}

        {activeTab.kind === "table-data" && (
          <DataViewerGrid key={activeTab.id} tab={activeTab} />
        )}

        {activeTab.kind === "table-design" && (
          <TableDesigner key={activeTab.id} tab={activeTab} />
        )}

        {activeTab.kind === "view-design" && (
          <ViewDesigner key={activeTab.id} tab={activeTab} />
        )}

        {activeTab.kind === "routine-design" && (
          <RoutineDesigner key={activeTab.id} tab={activeTab} />
        )}

        {activeTab.kind === "query" && (
          <QueryEditorPane key={activeTab.id} tab={activeTab} />
        )}
      </div>

      {/* Confirm Close Unsaved Table / View Design Modal */}
      {pendingCloseTab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-sm rounded-lg border border-[#cbd5e1] bg-white shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-[#e2e8f0] px-4 py-2.5 font-semibold text-[#d97706]">
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                {language === "en" ? "Unsaved Changes" : "尚未儲存變更"}
              </span>
              <button
                type="button"
                onClick={() => setPendingCloseTab(null)}
                className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="p-4 leading-relaxed">
              {pendingCloseTab.kind === "routine-design"
                ? pendingCloseTab.isNew
                  ? language === "en"
                    ? `New routine "${pendingCloseTab.routineName || pendingCloseTab.title}" has not been saved yet. Discard and close this tab?`
                    : `新常式「${pendingCloseTab.routineName || pendingCloseTab.title}」尚未儲存，確定要關閉並放棄編輯嗎？`
                  : language === "en"
                  ? `Routine "${pendingCloseTab.routineName}" has unsaved changes. Discard and close this tab?`
                  : `常式「${pendingCloseTab.routineName}」尚有未儲存的變更，確定要關閉並放棄變更嗎？`
                : pendingCloseTab.kind === "view-design"
                ? pendingCloseTab.isNew
                  ? language === "en"
                    ? `New view "${pendingCloseTab.viewName || pendingCloseTab.title}" has not been saved yet. Discard and close this tab?`
                    : `新檢視「${pendingCloseTab.viewName || pendingCloseTab.title}」尚未儲存，確定要關閉並放棄編輯嗎？`
                  : language === "en"
                  ? `View "${pendingCloseTab.viewName}" has unsaved changes. Discard and close this tab?`
                  : `檢視「${pendingCloseTab.viewName}」尚有未儲存的變更，確定要關閉並放棄變更嗎？`
                : pendingCloseTab.isNew
                ? language === "en"
                  ? `New table "${pendingCloseTab.tableName || pendingCloseTab.title}" has not been saved yet. Discard and close this tab?`
                  : `新資料表「${pendingCloseTab.tableName || pendingCloseTab.title}」尚未儲存，確定要關閉並放棄編輯嗎？`
                : language === "en"
                ? `Table "${pendingCloseTab.tableName}" has unsaved structure changes. Discard and close this tab?`
                : `資料表「${pendingCloseTab.tableName}」尚有未儲存的結構變更，確定要關閉並放棄變更嗎？`}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#e2e8f0] px-4 py-2.5">
              <button
                type="button"
                onClick={() => setPendingCloseTab(null)}
                className="rounded border border-[#cbd5e1] px-3 py-1.5 hover:bg-black/5"
              >
                {language === "en" ? "Cancel" : "取消"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingCloseTab.id;
                  setPendingCloseTab(null);
                  closeTab(id);
                }}
                className="rounded bg-[#dc2626] px-3.5 py-1.5 font-medium text-white hover:bg-[#b91c1c]"
              >
                {language === "en" ? "Discard & Close" : "放棄並關閉"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
