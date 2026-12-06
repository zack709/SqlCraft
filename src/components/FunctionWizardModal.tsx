import { useState } from "react";
import { ArrowDown, ArrowUp, Minus, Plus, X } from "lucide-react";
import type { AppLanguage } from "../lib/i18n";
import {
  buildCreateRoutineSql,
  type RoutineParamDraft,
} from "../lib/sql-builder";
import type { DbKind } from "../types/database";

const SHOW_WIZARD_STORAGE_KEY = "sqlcraft.showFunctionWizard";

export function shouldShowFunctionWizard(): boolean {
  try {
    const val = localStorage.getItem(SHOW_WIZARD_STORAGE_KEY);
    return val === null ? true : val === "true";
  } catch {
    return true;
  }
}

interface FunctionWizardModalProps {
  dbKind: DbKind;
  database: string;
  schema: string | null;
  language: AppLanguage;
  onFinish: (sql: string, routineName: string, routineType: "PROCEDURE" | "FUNCTION") => void;
  onClose: () => void;
}

const PARAM_TYPES_BY_ENGINE: Record<DbKind, string[]> = {
  mysql: [
    "int",
    "bigint",
    "smallint",
    "tinyint",
    "varchar",
    "char",
    "text",
    "decimal",
    "double",
    "float",
    "boolean",
    "date",
    "datetime",
    "timestamp",
    "json",
    "blob",
  ],
  mariadb: [
    "int",
    "bigint",
    "smallint",
    "tinyint",
    "varchar",
    "char",
    "text",
    "decimal",
    "double",
    "float",
    "boolean",
    "date",
    "datetime",
    "timestamp",
    "json",
    "blob",
  ],
  postgres: [
    "integer",
    "bigint",
    "smallint",
    "varchar",
    "text",
    "numeric",
    "double precision",
    "boolean",
    "uuid",
    "date",
    "timestamp",
    "timestamptz",
    "jsonb",
    "bytea",
  ],
  mssql: [
    "int",
    "bigint",
    "smallint",
    "nvarchar",
    "varchar",
    "decimal",
    "float",
    "bit",
    "uniqueidentifier",
    "date",
    "datetime2",
  ],
  sqlite: ["INTEGER", "TEXT", "REAL", "NUMERIC", "BLOB"],
};

export function FunctionWizardModal({
  dbKind,
  database,
  schema,
  language,
  onFinish,
  onClose,
}: FunctionWizardModalProps) {
  const isEn = language === "en";
  const typeChoices = PARAM_TYPES_BY_ENGINE[dbKind] ?? PARAM_TYPES_BY_ENGINE.mysql;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState("");
  const [routineType, setRoutineType] = useState<"PROCEDURE" | "FUNCTION">("PROCEDURE");
  const [returnType, setReturnType] = useState(typeChoices[0] ?? "int");
  const [returnLength, setReturnLength] = useState("");

  const [params, setParams] = useState<RoutineParamDraft[]>([]);
  const [selectedParamId, setSelectedParamId] = useState<string | null>(null);

  const [deterministic, setDeterministic] = useState(false);
  const [dataAccess, setDataAccess] = useState<
    "" | "CONTAINS SQL" | "NO SQL" | "READS SQL DATA" | "MODIFIES SQL DATA"
  >("");
  const [sqlSecurity, setSqlSecurity] = useState<"" | "INVOKER" | "DEFINER">("");
  const [showNextTime, setShowNextTime] = useState<boolean>(() =>
    shouldShowFunctionWizard()
  );

  const handleToggleShowNextTime = (checked: boolean) => {
    setShowNextTime(checked);
    try {
      localStorage.setItem(SHOW_WIZARD_STORAGE_KEY, String(checked));
    } catch {
      // ignore storage errors
    }
  };

  const handleAddParam = () => {
    const id = `param-${Date.now()}-${params.length}`;
    const next: RoutineParamDraft = {
      id,
      name: `param${params.length + 1}`,
      dataType: typeChoices[0] ?? "int",
      length: "",
      mode: routineType === "PROCEDURE" ? "IN" : "",
    };
    setParams((prev) => [...prev, next]);
    setSelectedParamId(id);
  };

  const handleDeleteParam = () => {
    if (!selectedParamId) return;
    setParams((prev) => prev.filter((p) => p.id !== selectedParamId));
    setSelectedParamId(null);
  };

  const handleMoveParam = (dir: -1 | 1) => {
    if (!selectedParamId) return;
    setParams((prev) => {
      const idx = prev.findIndex((p) => p.id === selectedParamId);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleUpdateParam = (id: string, patch: Partial<RoutineParamDraft>) => {
    setParams((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleFinish = () => {
    const sql = buildCreateRoutineSql({
      kind: dbKind,
      database,
      schema,
      name,
      routineType,
      returnType,
      returnLength,
      params,
      deterministic,
      dataAccess,
      sqlSecurity,
    });
    onFinish(sql, name.trim(), routineType);
  };

  const stepHeader =
    step === 1
      ? isEn
        ? "Select the routine type you want to create"
        : "請選取你要建立的常式類型"
      : step === 2
      ? isEn
        ? "Enter the parameters for this routine"
        : "請輸入這個常式的參數"
      : isEn
      ? "Select the options for this routine"
      : "請取擇函式會有的選項";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex h-[500px] w-full max-w-[660px] flex-col rounded-lg border border-[#cbd5e1] bg-white shadow-2xl text-xs">
        {/* Title Bar */}
        <div className="flex h-9 items-center justify-between border-b border-[#e2e8f0] px-3.5 font-semibold">
          <div className="flex items-center gap-2">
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
            <span>{isEn ? "Function Wizard" : "函式精靈"}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Wizard Step Body */}
        <div className="flex min-h-0 flex-1 flex-col px-6 py-5">
          <h2 className="mb-6 text-[16px] font-medium text-[#38bdf8]">
            {stepHeader}
          </h2>

          {/* Step 1: Routine Name & Type */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <label className="w-32 shrink-0 text-[12px]">
                  {isEn ? "Name:" : "名稱:"}
                </label>
                <input
                  autoFocus
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-7 flex-1 max-w-[340px] rounded border border-[#cbd5e1] bg-white px-2.5 font-mono text-xs outline-none focus:border-[#2563eb]"
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex cursor-pointer items-center gap-2.5 text-[12px]">
                  <input
                    type="radio"
                    name="routineType"
                    checked={routineType === "PROCEDURE"}
                    onChange={() => setRoutineType("PROCEDURE")}
                  />
                  <span>{isEn ? "Procedure" : "程序"}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 text-[12px]">
                  <input
                    type="radio"
                    name="routineType"
                    checked={routineType === "FUNCTION"}
                    onChange={() => setRoutineType("FUNCTION")}
                  />
                  <span>{isEn ? "Function" : "函式"}</span>
                </label>
              </div>

              {routineType === "FUNCTION" && (
                <div className="mt-4 flex items-center gap-4 pt-2 border-t border-[#e2e8f0]">
                  <label className="w-32 shrink-0 text-[12px]">
                    {isEn ? "Return Type:" : "回傳類型:"}
                  </label>
                  <select
                    value={returnType}
                    onChange={(e) => setReturnType(e.target.value)}
                    className="h-7 w-44 rounded border border-[#cbd5e1] bg-white px-2 font-mono text-xs outline-none focus:border-[#2563eb]"
                  >
                    {typeChoices.map((tp) => (
                      <option key={tp} value={tp}>
                        {tp}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={returnLength}
                    onChange={(e) => setReturnLength(e.target.value)}
                    placeholder={isEn ? "Length (opt)" : "長度 (選填)"}
                    className="h-7 w-28 rounded border border-[#cbd5e1] bg-white px-2 font-mono text-xs outline-none focus:border-[#2563eb]"
                  />
                </div>
              )}
            </div>
          )}

          {/* Step 2: Parameters Grid */}
          {step === 2 && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="mb-2 text-[12px]">{isEn ? "Parameters:" : "參數:"}</div>
              <div className="min-h-0 flex-1 overflow-auto rounded border border-[#cbd5e1]">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#f4f6f9] text-[#334155]">
                    <tr className="border-b border-[#d4d8e0]">
                      <th className="w-4 border-r border-[#e2e8f0]" />
                      <th className="w-[34%] border-r border-[#e2e8f0] px-2 py-1.5 font-medium">
                        {isEn ? "Name" : "名稱"}
                      </th>
                      <th className="w-[30%] border-r border-[#e2e8f0] px-2 py-1.5 font-medium">
                        {isEn ? "Type" : "類型"}
                      </th>
                      <th className="w-[16%] border-r border-[#e2e8f0] px-2 py-1.5 font-medium">
                        {isEn ? "Length" : "長度"}
                      </th>
                      <th className="w-[20%] px-2 py-1.5 font-medium">
                        {isEn ? "Mode" : "模式"}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {params.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-8 text-center text-[#94a3b8]"
                        >
                          {isEn
                            ? "Click + below to add a parameter"
                            : "點擊下方「+」新增參數"}
                        </td>
                      </tr>
                    ) : (
                      params.map((p) => {
                        const isSel = selectedParamId === p.id;
                        return (
                          <tr
                            key={p.id}
                            onClick={() => setSelectedParamId(p.id)}
                            className={`border-b border-[#f1f5f9] ${
                              isSel ? "bg-[#eff6ff]" : "hover:bg-[#f8fafc]"
                            }`}
                          >
                            <td className="border-r border-[#f1f5f9] text-center">
                              {isSel && (
                                <span className="inline-block h-3.5 w-1 rounded bg-[#f59e0b]" />
                              )}
                            </td>
                            <td className="border-r border-[#f1f5f9] p-0.5">
                              <input
                                type="text"
                                value={p.name}
                                onChange={(e) =>
                                  handleUpdateParam(p.id, { name: e.target.value })
                                }
                                className="h-6 w-full bg-transparent px-1.5 font-mono outline-none focus:bg-white"
                              />
                            </td>
                            <td className="border-r border-[#f1f5f9] p-0.5">
                              <select
                                value={p.dataType}
                                onChange={(e) =>
                                  handleUpdateParam(p.id, { dataType: e.target.value })
                                }
                                className="h-6 w-full bg-transparent px-1 font-mono outline-none focus:bg-white"
                              >
                                {typeChoices.map((tp) => (
                                  <option key={tp} value={tp}>
                                    {tp}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="border-r border-[#f1f5f9] p-0.5">
                              <input
                                type="text"
                                value={p.length}
                                onChange={(e) =>
                                  handleUpdateParam(p.id, { length: e.target.value })
                                }
                                className="h-6 w-full bg-transparent px-1.5 text-right font-mono outline-none focus:bg-white"
                              />
                            </td>
                            <td className="p-0.5">
                              <select
                                value={p.mode}
                                onChange={(e) =>
                                  handleUpdateParam(p.id, {
                                    mode: e.target.value as RoutineParamDraft["mode"],
                                  })
                                }
                                className="h-6 w-full bg-transparent px-1 font-mono outline-none focus:bg-white"
                              >
                                <option value="" />
                                <option value="IN">IN</option>
                                <option value="OUT">OUT</option>
                                <option value="INOUT">INOUT</option>
                              </select>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Parameter Toolbar (+ - Up Down) */}
              <div className="mt-2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleAddParam}
                  title={isEn ? "Add Parameter" : "新增參數"}
                  className="flex h-6 w-7 items-center justify-center rounded border border-[#cbd5e1] bg-white hover:bg-[#eff6ff]"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!selectedParamId}
                  onClick={handleDeleteParam}
                  title={isEn ? "Delete Parameter" : "刪除參數"}
                  className="flex h-6 w-7 items-center justify-center rounded border border-[#cbd5e1] bg-white hover:bg-[#fef2f2] disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!selectedParamId}
                  onClick={() => handleMoveParam(-1)}
                  title={isEn ? "Move Up" : "上移"}
                  className="flex h-6 w-7 items-center justify-center rounded border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] disabled:opacity-40"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!selectedParamId}
                  onClick={() => handleMoveParam(1)}
                  title={isEn ? "Move Down" : "下移"}
                  className="flex h-6 w-7 items-center justify-center rounded border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] disabled:opacity-40"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Options (Deterministic, Data Access, SQL Security) */}
          {step === 3 && (
            <div className="space-y-4">
              <label className="flex cursor-pointer items-center gap-2 text-[12px]">
                <input
                  type="checkbox"
                  checked={deterministic}
                  onChange={(e) => setDeterministic(e.target.checked)}
                />
                <span>{isEn ? "Deterministic" : "具決定性"}</span>
              </label>

              <div className="flex items-center gap-4">
                <label className="w-36 shrink-0 text-[12px]">
                  {isEn ? "Data Access:" : "資料選項:"}
                </label>
                <select
                  value={dataAccess}
                  onChange={(e) =>
                    setDataAccess(
                      e.target.value as
                        | ""
                        | "CONTAINS SQL"
                        | "NO SQL"
                        | "READS SQL DATA"
                        | "MODIFIES SQL DATA"
                    )
                  }
                  className="h-7 w-64 rounded border border-[#cbd5e1] bg-white px-2 font-mono text-xs outline-none focus:border-[#2563eb]"
                >
                  <option value="" />
                  <option value="CONTAINS SQL">CONTAINS SQL</option>
                  <option value="NO SQL">NO SQL</option>
                  <option value="READS SQL DATA">READS SQL DATA</option>
                  <option value="MODIFIES SQL DATA">MODIFIES SQL DATA</option>
                </select>
              </div>

              <div className="flex items-center gap-4">
                <label className="w-36 shrink-0 text-[12px]">
                  {isEn ? "SQL Security:" : "SQL 安全性:"}
                </label>
                <select
                  value={sqlSecurity}
                  onChange={(e) =>
                    setSqlSecurity(e.target.value as "" | "INVOKER" | "DEFINER")
                  }
                  className="h-7 w-64 rounded border border-[#cbd5e1] bg-white px-2 font-mono text-xs outline-none focus:border-[#2563eb]"
                >
                  <option value="" />
                  <option value="INVOKER">INVOKER</option>
                  <option value="DEFINER">DEFINER</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Footer Bar */}
        <div className="flex items-center justify-between border-t border-[#e2e8f0] px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-[11px]">
            <input
              type="checkbox"
              checked={showNextTime}
              onChange={(e) => handleToggleShowNextTime(e.target.checked)}
            />
            <span>{isEn ? "Show wizard next time" : "下次顯示精靈"}</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
              className="min-w-[84px] rounded border border-[#cbd5e1] px-3 py-1.5 hover:bg-black/5 disabled:opacity-40"
            >
              {isEn ? "< Previous" : "< 上一步"}
            </button>
            <button
              type="button"
              disabled={step === 3}
              onClick={() => setStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s))}
              className="min-w-[84px] rounded border border-[#cbd5e1] px-3 py-1.5 hover:bg-black/5 disabled:opacity-40"
            >
              {isEn ? "Next >" : "下一步 >"}
            </button>
            <button
              type="button"
              onClick={handleFinish}
              className="min-w-[84px] rounded border border-[#2563eb] bg-[#2563eb] px-3 py-1.5 font-medium text-white hover:bg-[#1d4ed8]"
            >
              {isEn ? "Finish" : "完成"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[84px] rounded border border-[#cbd5e1] px-3 py-1.5 hover:bg-black/5"
            >
              {isEn ? "Cancel" : "取消"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
