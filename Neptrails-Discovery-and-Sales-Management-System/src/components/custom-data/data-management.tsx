"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { LoadingSkeleton, PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { announceDeletionUndo, type DeletionApiResponse } from "@/components/deletion/deletion-undo";
import { getErrorMessage, inputClassName, primaryButtonClassName, requestJson, secondaryButtonClassName } from "@/components/discovery/management-shared";
import { FIELD_TYPES } from "@/server/custom-data/validation";
import { readViewState, useHydrated, useRememberedScroll, writeViewState } from "@/lib/view-state";

type Table = { id: string; name: string; slug: string; description: string | null; isActive: boolean };
type Field = { id: string; key: string; label: string; fieldType: string; isRequired: boolean; isUnique: boolean; isSearchable: boolean; isFilterable: boolean; isVisible: boolean; defaultValue: unknown; configuration: { options?: string[] } | null };
type RecordRow = { id: string; data: Record<string, unknown>; createdAt: string };
type Relation = { id: string; name: string; sourceTableId: string; targetTableId: string; relationType: string; isActive: boolean };
type ImportPreview = { headers: string[]; validRows: number; invalidRows: number; totalRows: number; errors: Array<{ row: number; message: string }>; preview: Record<string, unknown>[]; previewToken: string };
type Tab = "fields" | "records" | "relations" | "import" | "export";

type DataViewState = {
  selectedId: string | null;
  tab: Tab;
  search: string;
  tablePage: number;
  recordPage: number;
  recordSearch: string;
  recordFilterKey: string;
  recordFilterValue: string;
};

function defaultTab(permissions: readonly string[]): Tab {
  if (permissions.includes("CUSTOM_RECORD_VIEW")) return "records";
  if (permissions.includes("CUSTOM_FIELD_VIEW")) return "fields";
  if (permissions.includes("CUSTOM_RELATION_VIEW")) return "relations";
  if (permissions.includes("IMPORT_DATA") && permissions.includes("CUSTOM_FIELD_VIEW") && permissions.includes("CUSTOM_RECORD_CREATE")) return "import";
  return "export";
}

function parseDataView(value: unknown, fallback: DataViewState, permissions: readonly string[]): DataViewState {
  if (!value || typeof value !== "object") return fallback;
  const saved = value as Record<string, unknown>;
  const tab = saved.tab;
  const allowedTab = tab === "records" ? permissions.includes("CUSTOM_RECORD_VIEW")
    : tab === "fields" ? permissions.includes("CUSTOM_FIELD_VIEW")
    : tab === "relations" ? permissions.includes("CUSTOM_RELATION_VIEW")
    : tab === "import" ? permissions.includes("IMPORT_DATA") && permissions.includes("CUSTOM_FIELD_VIEW") && permissions.includes("CUSTOM_RECORD_CREATE")
    : tab === "export" ? permissions.includes("EXPORT_DATA") && permissions.includes("CUSTOM_FIELD_VIEW") && permissions.includes("CUSTOM_RECORD_VIEW") : false;
  const page = (input: unknown) => typeof input === "number" && Number.isSafeInteger(input) && input >= 1 && input <= 100_000 ? input : 1;
  const shortText = (input: unknown) => typeof input === "string" ? input.slice(0, 500) : "";
  return {
    selectedId: typeof saved.selectedId === "string" && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(saved.selectedId) ? saved.selectedId : null,
    tab: allowedTab ? tab as Tab : fallback.tab,
    search: shortText(saved.search),
    tablePage: page(saved.tablePage),
    recordPage: page(saved.recordPage),
    recordSearch: shortText(saved.recordSearch),
    recordFilterKey: shortText(saved.recordFilterKey),
    recordFilterValue: shortText(saved.recordFilterValue),
  };
}

export function DataManagement({ permissions, userId }: { permissions: string[]; userId: string }) {
  const can = (permission: string) => permissions.includes(permission);
  const viewKey = `neptrails:view:${userId}:data`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => {
    const fallback: DataViewState = { selectedId: null, tab: defaultTab(permissions), search: "", tablePage: 1, recordPage: 1, recordSearch: "", recordFilterKey: "", recordFilterValue: "" };
    return readViewState(viewKey, fallback, (value) => parseDataView(value, fallback, permissions));
  });
  const [tables, setTables] = useState<Table[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(rememberedView.selectedId);
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [tab, setTab] = useState<Tab>(rememberedView.tab);
  const [search, setSearch] = useState(rememberedView.search);
  const [tablePage, setTablePage] = useState(rememberedView.tablePage);
  const [tableTotalPages, setTableTotalPages] = useState(0);
  const [fields, setFields] = useState<Field[]>([]);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [relations, setRelations] = useState<Relation[]>([]);
  const [recordPage, setRecordPage] = useState(rememberedView.recordPage);
  const [recordSearch, setRecordSearch] = useState(rememberedView.recordSearch);
  const [recordFilterKey, setRecordFilterKey] = useState(rememberedView.recordFilterKey);
  const [recordFilterValue, setRecordFilterValue] = useState(rememberedView.recordFilterValue);
  const [totalPages, setTotalPages] = useState(0);
  const [editingRecord, setEditingRecord] = useState<RecordRow | null>(null);
  const [editingTable, setEditingTable] = useState(false);
  const [editingField, setEditingField] = useState<Field | null>(null);
  const [recordDraft, setRecordDraft] = useState<Record<string, unknown>>({});
  const [showRecordForm, setShowRecordForm] = useState(false);
  const [csv, setCsv] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [relationValues, setRelationValues] = useState<Array<{ id: string; sourceRecordId: string; targetRecordId: string }>>([]);
  const [selectedRelation, setSelectedRelation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tablesLoading, setTablesLoading] = useState(true);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [selectedLoading, setSelectedLoading] = useState(Boolean(rememberedView.selectedId));
  const [selectedError, setSelectedError] = useState<string | null>(null);
  const [relationValuesLoading, setRelationValuesLoading] = useState(false);
  const [relationValuesError, setRelationValuesError] = useState<string | null>(null);
  const [relationReloadKey, setRelationReloadKey] = useState(0);
  const tablesRequestId = useRef(0);
  const selectedRequestId = useRef(0);

  useEffect(() => {
    if (!hydrated) return;
    writeViewState(viewKey, { selectedId, tab, search, tablePage, recordPage, recordSearch, recordFilterKey, recordFilterValue } satisfies DataViewState);
  }, [hydrated, viewKey, selectedId, tab, search, tablePage, recordPage, recordSearch, recordFilterKey, recordFilterValue]);
  useRememberedScroll(viewKey, hydrated && !tablesLoading && (!selectedId || !selectedLoading));

  const loadTables = useCallback(async () => {
    if (!permissions.includes("CUSTOM_TABLE_VIEW")) return;
    const requestId = ++tablesRequestId.current;
    setTablesLoading(true);
    setTablesError(null);
    try {
      const result = await requestJson<{ tables: Table[]; pagination: { totalPages: number } }>(`/api/custom-tables?search=${encodeURIComponent(search)}&page=${tablePage}`, { cache: "no-store" });
      if (requestId === tablesRequestId.current) {
        setTables(result.tables);
        setTableTotalPages(result.pagination.totalPages);
      }
    } catch (cause) {
      if (requestId === tablesRequestId.current) setTablesError(getErrorMessage(cause, "Could not load Custom Tables."));
      throw cause;
    } finally {
      if (requestId === tablesRequestId.current) setTablesLoading(false);
    }
  }, [permissions, search, tablePage]);

  const loadSelected = useCallback(async () => {
    if (!selectedId) return;
    const requestId = ++selectedRequestId.current;
    setSelectedLoading(true);
    setSelectedError(null);
    const base = `/api/custom-tables/${selectedId}`;
    try {
      const listedTable = tables.find((table) => table.id === selectedId);
      const table = listedTable ?? (await requestJson<{ table: Table }>(base, { cache: "no-store" })).table;
      if (requestId !== selectedRequestId.current) return;
      setSelectedTable(table);
      if (!table.isActive) return;
      const requests = await Promise.all([
        permissions.includes("CUSTOM_FIELD_VIEW") ? requestJson<{ fields: Field[] }>(`${base}/fields`, { cache: "no-store" }) : Promise.resolve({ fields: [] }),
        permissions.includes("CUSTOM_RECORD_VIEW") ? requestJson<{ records: RecordRow[]; pagination: { totalPages: number } }>(`${base}/records?page=${recordPage}&search=${encodeURIComponent(recordSearch)}${recordFilterKey && recordFilterValue ? `&filterKey=${encodeURIComponent(recordFilterKey)}&filterValue=${encodeURIComponent(recordFilterValue)}` : ""}`, { cache: "no-store" }) : Promise.resolve({ records: [], pagination: { totalPages: 0 } }),
        permissions.includes("CUSTOM_RELATION_VIEW") ? requestJson<{ relations: Relation[] }>(`${base}/relations`, { cache: "no-store" }) : Promise.resolve({ relations: [] }),
      ]);
      if (requestId === selectedRequestId.current) {
        setFields(requests[0].fields);
        setRecords(requests[1].records);
        setTotalPages(requests[1].pagination.totalPages);
        setRelations(requests[2].relations);
      }
    } catch (cause) {
      if (requestId === selectedRequestId.current) setSelectedError(getErrorMessage(cause, "Could not load Custom Data."));
      throw cause;
    } finally {
      if (requestId === selectedRequestId.current) setSelectedLoading(false);
    }
  }, [permissions, selectedId, recordPage, recordSearch, recordFilterKey, recordFilterValue, tables]);

  useEffect(() => {
    if (!hydrated) return;
    async function load() { try { await loadTables(); } catch { /* The list shows its own error and retry action. */ } }
    void load();
  }, [hydrated, loadTables]);
  useEffect(() => {
    if (!hydrated) return;
    async function load() { try { await loadSelected(); } catch { /* The selected panel shows its own error and retry action. */ } }
    void load();
  }, [hydrated, loadSelected]);
  useEffect(() => {
    if (!hydrated || !selectedRelation || !selectedId || !permissions.includes("CUSTOM_RELATION_VIEW")) return;
    const controller = new AbortController();
    void requestJson<{ values: typeof relationValues }>(`/api/custom-tables/${selectedId}/relations/${selectedRelation}/values`, { cache: "no-store", signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setRelationValues(result.values); })
      .catch((cause) => { if (!controller.signal.aborted) setRelationValuesError(getErrorMessage(cause, "Could not load relation links.")); })
      .finally(() => { if (!controller.signal.aborted) setRelationValuesLoading(false); });
    return () => controller.abort();
  }, [hydrated, selectedRelation, selectedId, permissions, relationReloadKey]);

  function selectTable(id: string | null) {
    selectedRequestId.current += 1;
    setSelectedId(id);
    setSelectedTable(tables.find((table) => table.id === id) ?? null);
    setSelectedLoading(Boolean(id));
    setSelectedError(null);
    setFields([]);
    setRecords([]);
    setRelations([]);
    setTotalPages(0);
    setSelectedRelation(null);
    setRelationValues([]);
    setRelationValuesLoading(false);
    setRelationValuesError(null);
    setRecordPage(1);
    setRecordSearch("");
    setRecordFilterKey("");
    setRecordFilterValue("");
    setPreview(null);
  }

  function selectRelation(id: string) {
    setSelectedRelation(id);
    setRelationValues([]);
    setRelationValuesLoading(true);
    setRelationValuesError(null);
    if (selectedRelation === id) setRelationReloadKey((value) => value + 1);
  }

  function reloadRelation() {
    setRelationValuesLoading(true);
    setRelationValuesError(null);
    setRelationReloadKey((value) => value + 1);
  }

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true); setError(null); setNotice(null);
    try { await action(); setNotice(success); }
    catch (cause) { setError(getErrorMessage(cause, "The request failed.")); }
    finally { setBusy(false); }
  }

  async function submitTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(async () => {
      const response = await requestJson<{ table: Table }>("/api/custom-tables", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: values.get("name"), slug: values.get("slug"), description: values.get("description") }) });
      setSearch(""); setTablePage(1); await loadTables(); selectTable(response.table.id); form.reset();
    }, "Custom Table created.");
  }

  async function submitField(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedId) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const fieldType = String(values.get("fieldType"));
    const options = String(values.get("options") || "").split("\n").map((value) => value.trim()).filter(Boolean);
    await run(async () => {
      await requestJson(`/api/custom-tables/${selectedId}/fields`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: values.get("key"), label: values.get("label"), fieldType, isRequired: values.get("required") === "on", isUnique: values.get("unique") === "on", isVisible: true, configuration: ["SELECT", "MULTI_SELECT"].includes(fieldType) ? { options } : {} }) });
      await loadSelected(); form.reset();
    }, "Custom Field created. Existing record values were not changed.");
  }

  async function submitTableEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedId) return;
    const values = new FormData(event.currentTarget);
    await run(async () => {
      await requestJson(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: values.get("name"), description: values.get("description"), isActive: values.get("active") === "on" }) });
      setEditingTable(false); await loadTables();
    }, "Custom Table metadata updated.");
  }

  async function submitFieldEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedId || !editingField) return;
    const values = new FormData(event.currentTarget);
    const options = String(values.get("options") ?? "").split("\n").map((item) => item.trim()).filter(Boolean);
    await run(async () => {
      await requestJson(`${base}/fields/${editingField.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: values.get("label"), isRequired: values.get("required") === "on", isVisible: values.get("visible") === "on", isSearchable: values.get("searchable") === "on", isFilterable: values.get("filterable") === "on", ...(["SELECT", "MULTI_SELECT"].includes(editingField.fieldType) ? { configuration: { options } } : {}) }) });
      setEditingField(null); await loadSelected();
    }, "Field rules updated for future assignments. Historical values remain stored.");
  }

  async function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selectedId) return;
    const visible = fields.filter((field) => field.isVisible);
    const submitted = Object.fromEntries(visible.flatMap((field) => {
      if (!Object.hasOwn(recordDraft, field.key)) return [];
      const value = recordDraft[field.key] ?? null;
      if (editingRecord && JSON.stringify(value) === JSON.stringify(editingRecord.data[field.key] ?? null)) return [];
      return [[field.key, value]];
    }));
    await run(async () => {
      await requestJson(`/api/custom-tables/${selectedId}/records${editingRecord ? `/${editingRecord.id}` : ""}`, { method: editingRecord ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: submitted }) });
      setShowRecordForm(false); setEditingRecord(null); setRecordDraft({}); await loadSelected();
    }, editingRecord ? "Custom Record updated." : "Custom Record created.");
  }

  async function deleteEntity(path: string, label: string) {
    if (!window.confirm(`Move ${label} to Deleted Items?`)) return;
    await run(async () => {
      const result = await requestJson<DeletionApiResponse>(path, { method: "DELETE" });
      announceDeletionUndo({ deletionRecordId: result.deletion.deletionRecordId, label: result.deletion.displayName, undoUntil: result.deletion.undoUntil });
      const deletedTable = selectedId && path === `/api/custom-tables/${selectedId}`;
      if (deletedTable) selectTable(null);
      await loadTables();
      if (!deletedTable) await loadSelected();
      if (selectedRelation && path === `${base}/relations/${selectedRelation}`) setSelectedRelation(null);
      if (selectedRelation && path.includes(`/relations/${selectedRelation}/values/`)) reloadRelation();
    }, `${label} moved to Deleted Items. Undo is available for 10 seconds.`);
  }

  async function readFile(file: File | undefined) {
    setPreview(null); setHeaders([]); setMapping({});
    if (!file) { setCsv(""); return; }
    if (file.size > 2_000_000) { setError("CSV must be 2 MB or smaller."); return; }
    const contents = await file.text();
    setCsv(contents);
    await run(async () => {
      const result = await requestJson<{ headers: string[] }>(`/api/custom-tables/${selectedId}/import/headers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv: contents }) });
      setHeaders(result.headers);
      setMapping(Object.fromEntries(result.headers.map((header) => [header, fields.some((field) => field.key === header) ? header : null])));
    }, "CSV headers detected. Review the field mapping before previewing.");
  }

  async function importAction(mode: "preview" | "confirm") {
    if (!selectedId) return;
    await run(async () => {
      const result = await requestJson<ImportPreview & { imported?: number }>(`/api/custom-tables/${selectedId}/import/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv, mapping, ...(mode === "confirm" ? { previewToken: preview?.previewToken } : {}) }) });
      if (mode === "preview") setPreview(result);
      else { setPreview(null); setCsv(""); setHeaders([]); setMapping({}); await loadSelected(); }
    }, mode === "preview" ? "Preview is ready. Confirm only if the rows and mapping are correct." : "Import completed atomically.");
  }

  const selected = tables.find((table) => table.id === selectedId) ?? (selectedTable?.id === selectedId ? selectedTable : null);
  const base = selectedId ? `/api/custom-tables/${selectedId}` : "";

  if (!hydrated) return <PageLoadingSkeleton label="Restoring Data Management view…" />;

  return <PageContainer>
    <PageHeader eyebrow="Data" title="Data Management" description="Manage logical custom datasets stored as metadata and validated records." />
    {error ? <p role="alert" className="mt-5 rounded-lg bg-red-50 dark:bg-red-950 p-3 text-sm text-red-800 dark:text-red-300">{error}</p> : null}
    {notice ? <p role="status" className="mt-5 rounded-lg bg-emerald-50 dark:bg-emerald-950 p-3 text-sm text-emerald-900 dark:text-emerald-200">{notice}</p> : null}
    {!can("CUSTOM_TABLE_VIEW") ? <p className="mt-6 text-slate-600 dark:text-slate-400">Custom Table view permission is required to browse datasets.</p> : <div className="mt-6 grid gap-6 xl:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="space-y-4">
        <section aria-busy={tablesLoading} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h2 className="font-semibold">Custom Tables</h2>
          <label className="block text-sm">Search<input className={inputClassName} onChange={(event) => { setSearch(event.target.value); setTablePage(1); }} value={search} /></label>
          {tablesError ? <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-300" role="alert">{tablesError}<button className="ml-3 font-semibold underline" onClick={() => void loadTables().catch(() => {})} type="button">Retry</button></div> : null}
          <div className="mt-3 space-y-1">{tablesLoading ? <LoadingSkeleton label="Loading Custom Tables…" rows={3} /> : tables.length ? tables.map((table) => <button className={`block w-full rounded-lg px-3 py-2 text-left text-sm ${selectedId === table.id ? "bg-emerald-100 dark:bg-emerald-950 font-semibold text-emerald-900 dark:text-emerald-200" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`} key={table.id} onClick={() => selectTable(table.id)} type="button">{table.name}{!table.isActive ? " (inactive)" : ""}</button>) : tablesError ? null : <p className="text-sm text-slate-500 dark:text-slate-400">No custom tables yet.</p>}</div>
          <div className="mt-3 flex items-center justify-between gap-2 text-xs"><button disabled={tablesLoading || tablePage <= 1} onClick={() => setTablePage(tablePage - 1)} type="button">Previous</button><span>{tablePage} / {Math.max(tableTotalPages, 1)}</span><button disabled={tablesLoading || tablePage >= tableTotalPages} onClick={() => setTablePage(tablePage + 1)} type="button">Next</button></div>
        </section>
        {can("CUSTOM_TABLE_CREATE") ? <form className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4" onSubmit={(event) => void submitTable(event)}><h2 className="font-semibold">Create Custom Table</h2><label className="block text-sm">Name<input className={inputClassName} maxLength={200} name="name" required /></label><label className="block text-sm">Key<input className={inputClassName} maxLength={64} name="slug" pattern="[a-z][a-z0-9_]*" required /></label><label className="block text-sm">Description<textarea className={inputClassName} name="description" rows={2} /></label><button className={primaryButtonClassName} disabled={busy}>Create</button></form> : null}
      </aside>
      <main aria-busy={selectedLoading} className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        {!selected ? selectedId && selectedLoading ? <LoadingSkeleton label="Loading selected Custom Table…" rows={5} /> : selectedError ? <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-300" role="alert">{selectedError}<button className="ml-3 font-semibold underline" onClick={() => void loadSelected().catch(() => {})} type="button">Retry</button></div> : <p className="text-slate-600 dark:text-slate-400">Select a Custom Table to manage its Fields, Records, Relations, Import, and Export.</p> : <>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold text-slate-950 dark:text-slate-100">{selected.name}</h2><p className="text-sm text-slate-500 dark:text-slate-400">Key: {selected.slug} · {selected.isActive ? "Active" : "Inactive"}</p></div><div className="flex gap-2">{can("CUSTOM_TABLE_EDIT") ? <button className={secondaryButtonClassName} onClick={() => setEditingTable(!editingTable)} type="button">Edit Table</button> : null}{can("CUSTOM_TABLE_DELETE") ? <button className={secondaryButtonClassName} onClick={() => void deleteEntity(base, selected.name)} type="button">Delete</button> : null}</div></div>
          {editingTable ? <form className="mt-4 grid gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-4 sm:grid-cols-2" onSubmit={(event) => void submitTableEdit(event)}><label className="text-sm">Name<input className={inputClassName} defaultValue={selected.name} name="name" required /></label><label className="text-sm">Description<textarea className={inputClassName} defaultValue={selected.description ?? ""} name="description" rows={2} /></label><label className="text-sm"><input defaultChecked={selected.isActive} name="active" type="checkbox" /> Active</label><button className={primaryButtonClassName} disabled={busy}>Save Table</button></form> : null}
          {!selected.isActive ? <p className="mt-5 rounded-lg bg-amber-50 dark:bg-amber-950 p-3 text-sm text-amber-900 dark:text-amber-200">This Custom Table is inactive. Enable it to manage Fields, Records, Relations, imports, and exports.</p> : null}
          {selectedLoading ? <LoadingSkeleton className="mt-6" label={`Loading ${selected.name} data…`} rows={5} /> : null}
          {selectedError ? <div className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-300" role="alert">{selectedError}<button className="ml-3 font-semibold underline" onClick={() => void loadSelected().catch(() => {})} type="button">Retry</button></div> : null}
          {selected.isActive && !selectedLoading && !selectedError ? <>
          <nav aria-label="Custom Table sections" className="mt-5 flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">{(["records", "fields", "relations", "import", "export"] as Tab[]).filter((item) => item === "records" ? can("CUSTOM_RECORD_VIEW") : item === "fields" ? can("CUSTOM_FIELD_VIEW") : item === "relations" ? can("CUSTOM_RELATION_VIEW") : item === "import" ? can("IMPORT_DATA") && can("CUSTOM_RECORD_CREATE") && can("CUSTOM_FIELD_VIEW") : can("EXPORT_DATA") && can("CUSTOM_RECORD_VIEW") && can("CUSTOM_FIELD_VIEW")).map((item) => <button aria-current={tab === item ? "page" : undefined} className={`rounded-lg px-3 py-2 text-sm capitalize ${tab === item ? "bg-emerald-700 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"}`} key={item} onClick={() => setTab(item)} type="button">{item}</button>)}</nav>
          {tab === "fields" && can("CUSTOM_FIELD_VIEW") ? <section className="mt-5 space-y-5">
            <p className="text-sm text-slate-600 dark:text-slate-400">Field keys stay fixed. Changing labels or future entry rules does not rewrite existing record data.</p>
            <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Label</th><th>Key</th><th>Type</th><th>Required</th><th>Actions</th></tr></thead><tbody>{fields.map((field) => <tr className="border-t border-slate-100 dark:border-slate-800" key={field.id}><td className="py-2">{field.label}</td><td>{field.key}</td><td>{field.fieldType}</td><td>{field.isRequired ? "Yes" : "No"}</td><td className="space-x-2">{can("CUSTOM_FIELD_EDIT") ? <button className="text-emerald-700 dark:text-emerald-300" onClick={() => setEditingField(field)} type="button">Edit</button> : null}{can("CUSTOM_FIELD_DELETE") ? <button className="text-red-700 dark:text-red-300" onClick={() => void deleteEntity(`${base}/fields/${field.id}`, field.label)} type="button">Delete</button> : null}</td></tr>)}</tbody></table></div>
            {!fields.length ? <p className="text-sm text-slate-500 dark:text-slate-400">No active Fields yet.</p> : null}
            {editingField ? <form className="grid gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-4 sm:grid-cols-2" onSubmit={(event) => void submitFieldEdit(event)}><h3 className="sm:col-span-2 font-semibold">Edit {editingField.key}</h3><label className="text-sm">Label<input className={inputClassName} defaultValue={editingField.label} name="label" required /></label>{["SELECT", "MULTI_SELECT"].includes(editingField.fieldType) ? <label className="text-sm">Options (one per line)<textarea className={inputClassName} defaultValue={editingField.configuration?.options?.join("\n") ?? ""} name="options" rows={4} /></label> : null}<div className="flex flex-wrap gap-4 text-sm sm:col-span-2"><label><input defaultChecked={editingField.isRequired} name="required" type="checkbox" /> Required</label><label><input defaultChecked={editingField.isVisible} name="visible" type="checkbox" /> Visible</label><label><input defaultChecked={editingField.isSearchable} name="searchable" type="checkbox" /> Searchable</label><label><input defaultChecked={editingField.isFilterable} name="filterable" type="checkbox" /> Filterable</label></div><div className="flex gap-2"><button className={primaryButtonClassName} disabled={busy}>Save Field</button><button className={secondaryButtonClassName} onClick={() => setEditingField(null)} type="button">Cancel</button></div></form> : null}
            {can("CUSTOM_FIELD_CREATE") ? <form className="grid gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-4 sm:grid-cols-2" onSubmit={(event) => void submitField(event)}><h3 className="sm:col-span-2 font-semibold">Add Field</h3><label className="text-sm">Label<input className={inputClassName} name="label" required /></label><label className="text-sm">Key<input className={inputClassName} name="key" pattern="[a-z][a-z0-9_]*" required /></label><label className="text-sm">Type<select className={inputClassName} name="fieldType">{FIELD_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label><label className="text-sm">Select options (one per line)<textarea className={inputClassName} name="options" rows={3} /></label><div className="flex gap-5 text-sm"><label><input name="required" type="checkbox" /> Required</label><label><input name="unique" type="checkbox" /> Unique</label></div><button className={primaryButtonClassName} disabled={busy}>Add Field</button></form> : null}</section> : null}
          {tab === "records" && can("CUSTOM_RECORD_VIEW") ? <section className="mt-5 space-y-4"><div className="flex justify-between"><h3 className="font-semibold">Records</h3>{can("CUSTOM_RECORD_CREATE") ? <button className={primaryButtonClassName} onClick={() => { setEditingRecord(null); setRecordDraft({}); setShowRecordForm(true); }} type="button">Add Record</button> : null}</div>{showRecordForm ? <form className="grid gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-4 sm:grid-cols-2" onSubmit={(event) => void saveRecord(event)}><h4 className="sm:col-span-2 font-semibold">{editingRecord ? "Edit Record" : "New Record"}</h4>{fields.filter((field) => field.isVisible).map((field) => <FieldInput field={field} key={field.id} onChange={(value) => setRecordDraft((current) => ({ ...current, [field.key]: value }))} value={recordDraft[field.key]} />)}<div className="flex gap-2 sm:col-span-2"><button className={primaryButtonClassName} disabled={busy}>Save</button><button className={secondaryButtonClassName} onClick={() => setShowRecordForm(false)} type="button">Cancel</button></div></form> : null}<label className="block text-sm">Search searchable Fields<input className={inputClassName} onChange={(event) => { setRecordSearch(event.target.value); setRecordPage(1); }} value={recordSearch} /></label><div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">Filterable Field<select className={inputClassName} onChange={(event) => { setRecordFilterKey(event.target.value); setRecordFilterValue(""); setRecordPage(1); }} value={recordFilterKey}><option value="">No Field filter</option>{fields.filter((field) => field.isFilterable).map((field) => <option key={field.id} value={field.key}>{field.label}</option>)}</select></label><label className="text-sm">Exact value<input className={inputClassName} disabled={!recordFilterKey} onChange={(event) => { setRecordFilterValue(event.target.value); setRecordPage(1); }} value={recordFilterValue} /></label></div><div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead><tr><th className="px-3 py-2">Record ID</th>{fields.filter((field) => field.isVisible).map((field) => <th className="px-3 py-2" key={field.id}>{field.label}</th>)}<th className="px-3 py-2">Actions</th></tr></thead><tbody>{records.map((record) => <tr className="border-t border-slate-100 dark:border-slate-800" key={record.id}><td className="px-3 py-2 font-mono text-xs" title={record.id}>{record.id}</td>{fields.filter((field) => field.isVisible).map((field) => <td className="max-w-48 truncate px-3 py-2" key={field.id}>{display(record.data[field.key])}</td>)}<td className="whitespace-nowrap px-3 py-2">{can("CUSTOM_RECORD_EDIT") ? <button className="mr-3 text-emerald-700 dark:text-emerald-300" onClick={() => { setEditingRecord(record); setRecordDraft(record.data); setShowRecordForm(true); }} type="button">Edit</button> : null}{can("CUSTOM_RECORD_DELETE") ? <button className="text-red-700 dark:text-red-300" onClick={() => void deleteEntity(`${base}/records/${record.id}`, `Record ${record.id.slice(0, 8)}`)} type="button">Delete</button> : null}</td></tr>)}</tbody></table></div>{!records.length ? <p className="text-sm text-slate-500 dark:text-slate-400">No records in this Custom Table.</p> : null}<div className="flex items-center gap-3 text-sm"><button className={secondaryButtonClassName} disabled={recordPage <= 1} onClick={() => setRecordPage(recordPage - 1)} type="button">Previous</button><span>Page {recordPage} of {Math.max(totalPages, 1)}</span><button className={secondaryButtonClassName} disabled={recordPage >= totalPages} onClick={() => setRecordPage(recordPage + 1)} type="button">Next</button></div></section> : null}
          {tab === "relations" && can("CUSTOM_RELATION_VIEW") ? <section className="mt-5 space-y-5"><h3 className="font-semibold">Relations</h3><div className="space-y-2">{relations.map((relation) => <button className="block w-full rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-left text-sm" key={relation.id} onClick={() => selectRelation(relation.id)} type="button">{relation.name} · {relation.relationType} {relation.isActive ? "" : "(inactive)"}</button>)}{!relations.length ? <p className="text-sm text-slate-500 dark:text-slate-400">No relations yet.</p> : null}</div>{can("CUSTOM_RELATION_CREATE") ? <form className="grid gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); void run(async () => { await requestJson(`${base}/relations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: values.get("name"), targetTableId: values.get("targetTableId"), relationType: values.get("relationType") }) }); await loadSelected(); form.reset(); }, "Relation created."); }}><h4 className="sm:col-span-2 font-semibold">Add Relation</h4><label className="text-sm">Name<input className={inputClassName} name="name" required /></label><label className="text-sm">Target Table<select className={inputClassName} name="targetTableId">{tables.filter((table) => table.isActive).map((table) => <option key={table.id} value={table.id}>{table.name}</option>)}</select></label><label className="text-sm">Cardinality<select className={inputClassName} name="relationType"><option>ONE_TO_ONE</option><option>ONE_TO_MANY</option><option>MANY_TO_ONE</option><option>MANY_TO_MANY</option></select></label><button className={primaryButtonClassName} disabled={busy}>Create Relation</button></form> : null}{selectedRelation ? <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4"><h4 className="font-semibold">Relation links</h4><p className="text-xs text-slate-600 dark:text-slate-400">Source and target Records must belong to the configured Custom Tables. Relation links are stored in CustomRelationValue.</p>{relations.find((item) => item.id === selectedRelation) ? <div className="space-y-3"><p className="text-xs text-slate-600 dark:text-slate-400">Source: {tables.find((item) => item.id === relations.find((relation) => relation.id === selectedRelation)?.sourceTableId)?.name ?? relations.find((relation) => relation.id === selectedRelation)?.sourceTableId} · Target: {tables.find((item) => item.id === relations.find((relation) => relation.id === selectedRelation)?.targetTableId)?.name ?? relations.find((relation) => relation.id === selectedRelation)?.targetTableId}</p>{can("CUSTOM_RELATION_EDIT") ? <form className="grid gap-2 sm:grid-cols-2" key={selectedRelation} onSubmit={(event) => { event.preventDefault(); const values = new FormData(event.currentTarget); void run(async () => { await requestJson(`${base}/relations/${selectedRelation}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: values.get("name"), isActive: values.get("active") === "on" }) }); await loadSelected(); }, "Relation updated."); }}><label className="text-sm">Relation name<input className={inputClassName} defaultValue={relations.find((item) => item.id === selectedRelation)?.name} name="name" required /></label><label className="self-end text-sm"><input defaultChecked={relations.find((item) => item.id === selectedRelation)?.isActive} name="active" type="checkbox" /> Active</label><button className={secondaryButtonClassName} disabled={busy}>Save Relation</button></form> : null}{can("CUSTOM_RELATION_DELETE") ? <button className="text-sm text-red-700 dark:text-red-300" onClick={() => void deleteEntity(`${base}/relations/${selectedRelation}`, "Relation")} type="button">Delete Relation</button> : null}</div> : null}{relationValuesLoading ? <LoadingSkeleton label="Loading relation links…" rows={2} /> : relationValuesError ? <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-300" role="alert">{relationValuesError}<button className="ml-3 font-semibold underline" onClick={() => reloadRelation()} type="button">Retry</button></div> : relationValues.map((value) => <div className="flex flex-wrap justify-between gap-2 text-xs" key={value.id}><span>{value.sourceRecordId} → {value.targetRecordId}</span>{can("CUSTOM_RELATION_DELETE") ? <button className="text-red-700 dark:text-red-300" onClick={() => void deleteEntity(`${base}/relations/${selectedRelation}/values/${value.id}`, "Relation link")} type="button">Delete</button> : null}</div>)}{can("CUSTOM_RELATION_CREATE") ? <form className="grid gap-2 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); const form = event.currentTarget; const values = new FormData(form); void run(async () => { await requestJson(`${base}/relations/${selectedRelation}/values`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceRecordId: values.get("sourceRecordId"), targetRecordId: values.get("targetRecordId") }) }); reloadRelation(); form.reset(); }, "Relation link saved."); }}><label className="text-sm">Source Record ID<input className={inputClassName} name="sourceRecordId" required /></label><label className="text-sm">Target Record ID<input className={inputClassName} name="targetRecordId" required /></label><button className={primaryButtonClassName}>Link Records</button></form> : null}</div> : null}</section> : null}
          {tab === "import" && can("IMPORT_DATA") && can("CUSTOM_FIELD_VIEW") && can("CUSTOM_RECORD_CREATE") ? <section className="mt-5 space-y-4"><h3 className="font-semibold">Import CSV</h3><p className="text-sm text-slate-600 dark:text-slate-400">Maximum 2 MB, 1,000 rows, 50 columns. Preview makes no changes. Confirmation revalidates every row and saves all rows together.</p><input accept=".csv,text/csv" aria-label="CSV file" onChange={(event) => void readFile(event.target.files?.[0])} type="file" />{headers.length ? <div className="space-y-2">{headers.map((header) => <label className="flex items-center gap-3 text-sm" key={header}><span className="w-40 truncate">{header}</span><select className={inputClassName} onChange={(event) => { setMapping((current) => ({ ...current, [header]: event.target.value || null })); setPreview(null); }} value={mapping[header] ?? ""}><option value="">Ignore column</option>{fields.map((field) => <option key={field.id} value={field.key}>{field.label} ({field.key})</option>)}</select></label>)}</div> : null}<button className={primaryButtonClassName} disabled={!csv || busy} onClick={() => void importAction("preview")} type="button">Preview Import</button>{preview ? <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-4 text-sm"><p>{preview.validRows} valid rows · {preview.invalidRows} invalid rows</p>{preview.errors.map((item) => <p className="text-red-800 dark:text-red-300" key={item.row}>Row {item.row}: {item.message}</p>)}{preview.preview.length ? <pre className="mt-3 max-h-48 overflow-auto text-xs">{JSON.stringify(preview.preview, null, 2)}</pre> : null}<button className={primaryButtonClassName} disabled={preview.invalidRows > 0 || preview.validRows === 0 || busy} onClick={() => void importAction("confirm")} type="button">Confirm Import</button></div> : null}</section> : null}
          {tab === "export" && can("EXPORT_DATA") && can("CUSTOM_FIELD_VIEW") && can("CUSTOM_RECORD_VIEW") ? <section className="mt-5 space-y-3"><h3 className="font-semibold">Export CSV</h3><p className="text-sm text-slate-600 dark:text-slate-400">Exports active Records and visible active Fields. Headers use stable Field keys. Formula-like values are escaped for spreadsheets.</p><a className={primaryButtonClassName} href={`${base}/export`}>Download CSV</a></section> : null}
          </> : null}
        </>}
      </main>
    </div>}
  </PageContainer>;
}

function FieldInput({ field, value, onChange }: { field: Field; value: unknown; onChange: (value: unknown) => void }) {
  const common = { className: inputClassName, id: field.id };
  const label = <span className="text-sm font-medium">{field.label}{field.isRequired ? " *" : ""}</span>;
  if (field.fieldType === "BOOLEAN") return <label className="block text-sm">{label}<input checked={value === true} className="ml-3" onChange={(event) => onChange(event.target.checked)} type="checkbox" /></label>;
  if (field.fieldType === "SELECT") return <label className="block text-sm">{label}<select {...common} onChange={(event) => onChange(event.target.value || null)} value={typeof value === "string" ? value : ""}><option value="">Select…</option>{field.configuration?.options?.map((option) => <option key={option}>{option}</option>)}</select></label>;
  if (field.fieldType === "MULTI_SELECT") return <label className="block text-sm">{label}<select {...common} multiple onChange={(event) => onChange(Array.from(event.target.selectedOptions, (option) => option.value))} value={Array.isArray(value) ? value as string[] : []}>{field.configuration?.options?.map((option) => <option key={option}>{option}</option>)}</select></label>;
  if (field.fieldType === "LONG_TEXT") return <label className="block text-sm">{label}<textarea {...common} onChange={(event) => onChange(event.target.value || null)} rows={3} value={typeof value === "string" ? value : ""} /></label>;
  const type = field.fieldType === "INTEGER" || field.fieldType === "DECIMAL" ? "number" : field.fieldType === "DATE" ? "date" : field.fieldType === "DATETIME" ? "datetime-local" : field.fieldType === "EMAIL" ? "email" : field.fieldType === "URL" ? "url" : field.fieldType === "PHONE" ? "tel" : "text";
  const textValue = typeof value === "string" ? field.fieldType === "DATETIME" ? localDateTime(value) : value : typeof value === "number" ? String(value) : "";
  return <label className="block text-sm">{label}<input {...common} onChange={(event) => onChange(type === "number" ? event.target.value === "" ? null : Number(event.target.value) : type === "datetime-local" ? event.target.value ? new Date(event.target.value).toISOString() : null : event.target.value || null)} step={field.fieldType === "INTEGER" ? "1" : field.fieldType === "DECIMAL" ? "any" : undefined} type={type} value={textValue} /></label>;
}

function display(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

function localDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
