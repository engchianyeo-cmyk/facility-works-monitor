/**
 * Release 3 part 2 / M46 (owner, agreed 30 Nov 2026): upload sheets for a facility's rooms, equipment, planned maintenance
 * tasks and Daily round readings — a CSV file (Excel: File › Save As › CSV UTF-8) or cells copied from Excel and pasted.
 * Pure helpers: the sheet kinds, their columns and templates, and the parser.
 */
export type SheetKind = "rooms" | "equipment" | "tasks" | "readings";
export type SheetColumn = { key: string; label: string; required?: boolean; help: string };
export type SheetSpec = { kind: SheetKind; title: string; who: string; columns: SheetColumn[]; example: string[][]; note: string };

export const SHEETS: SheetSpec[] = [
  {
    kind: "rooms", title: "Rooms", who: "Facility Administrator or Super-Administrator",
    columns: [
      { key: "area_code", label: "area_code", required: true, help: "2-20 letters, numbers or dashes, e.g. 1-13 or M1-04 (a dash for the drawing's dot)" },
      { key: "name", label: "name", required: true, help: "Room name as on the drawing" },
      { key: "level", label: "level", help: "Storey, e.g. 1st Storey, 1st Storey mezzanine, Roof" },
    ],
    example: [["1-13", "Main LV Switch Room & Substation", "1st Storey"], ["M1-04", "Warehouse Office & Facility Control", "1st Storey mezzanine"]],
    note: "A room code already on the list is skipped.",
  },
  {
    kind: "equipment", title: "Equipment", who: "Supervisor or Super-Administrator",
    columns: [
      { key: "asset_tag", label: "asset_tag", required: true, help: "Unique tag, e.g. F2-CH-01" },
      { key: "name", label: "name", required: true, help: "e.g. Chiller No. 1" },
      { key: "asset_type", label: "asset_type", required: true, help: "e.g. Chiller, Pump, AHU, Transformer" },
      { key: "criticality", label: "criticality", help: "critical, high, medium (default) or low" },
      { key: "location", label: "location", required: true, help: "Room code and name, e.g. 1.21 Central Plant Room" },
      { key: "manufacturer", label: "manufacturer", help: "" }, { key: "model", label: "model", help: "" }, { key: "serial_number", label: "serial_number", help: "" },
      { key: "description", label: "description", help: "" },
    ],
    example: [["F2-CH-01", "Chiller No. 1", "Chiller", "critical", "1.21 Central Plant Room (chillers, pumps)", "Trane", "RTWD 250", "", ""]],
    note: "An asset tag already in FMWorks is skipped. Start the location with the room number so Ollie and the drawings can place it.",
  },
  {
    kind: "tasks", title: "Planned maintenance tasks", who: "Supervisor or Super-Administrator",
    columns: [
      { key: "asset_tag", label: "asset_tag", required: true, help: "The equipment's tag (it must already be in FMWorks)" },
      { key: "title", label: "title", required: true, help: "e.g. Quarterly service" },
      { key: "scope", label: "scope", help: "What is done (defaults to the title)" },
      { key: "maintenance_type", label: "maintenance_type", help: "preventive (default) or inspection" },
      { key: "interval_value", label: "interval_value", required: true, help: "1 to 365" },
      { key: "interval_unit", label: "interval_unit", required: true, help: "day, week, month or year" },
      { key: "first_due_date", label: "first_due_date", help: "YYYY-MM-DD" },
      { key: "priority", label: "priority", help: "low, medium (default), high or critical" },
      { key: "activate", label: "activate", help: "yes (default) or no to keep it as a Draft" },
    ],
    example: [["F2-CH-01", "Quarterly service", "Clean condenser, check refrigerant, test controls", "preventive", "3", "month", "2027-01-05", "high", "yes"]],
    note: "A task with the same title on the same equipment is skipped.",
  },
  {
    kind: "readings", title: "Daily round readings", who: "Facility Manager, Supervisor or Facility Administrator",
    columns: [
      { key: "check", label: "check", required: true, help: "The check it belongs to, e.g. Chiller 1 (added if new)" },
      { key: "equipment", label: "equipment", help: "Equipment of a new check, e.g. CH-01" },
      { key: "item", label: "item", required: true, help: "e.g. Chilled water supply temperature" },
      { key: "unit", label: "unit", help: "e.g. °C, bar, A (empty for OK / Not OK only)" },
      { key: "min", label: "min", help: "Lowest normal value" }, { key: "max", label: "max", help: "Highest normal value" },
      { key: "guide", label: "guide", help: "How to read it, from the O&M manual" },
    ],
    example: [["Chiller 1", "CH-01", "Chilled water supply temperature", "°C", "6", "8", "Read at the outlet gauge"], ["Chiller 1", "CH-01", "Compressor current", "A", "", "180", "Not above the nameplate RLA"]],
    note: "An item already in that check gets the new range and guide.",
  },
];

export const specFor = (kind: string): SheetSpec | undefined => SHEETS.find((s) => s.kind === kind);

/** A template CSV (header and example rows) to download and fill in. */
export function templateCsv(spec: SheetSpec): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "﻿" + [spec.columns.map((c) => c.label), ...spec.example].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Reads CSV (comma or semicolon) or text pasted from Excel (tabs); quotes, line breaks in quotes and a BOM are handled. */
export function parseSheet(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = firstLine.includes("\t") ? "\t" : (firstLine.split(";").length > firstLine.split(",").length ? ";" : ",");
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows.map((r) => r.map((v) => v.trim()));
}

/** Turns the sheet into rows keyed by column; reports unknown or missing columns and empty required cells. */
export function sheetRows(spec: SheetSpec, table: string[][]): { rows: Array<Record<string, string>>; problems: string[] } {
  const problems: string[] = [];
  if (table.length < 2) return { rows: [], problems: ["The sheet needs a header row and at least one row below it."] };
  const header = table[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  const known = new Set(spec.columns.map((c) => c.key));
  const missing = spec.columns.filter((c) => c.required && !header.includes(c.key)).map((c) => c.key);
  if (missing.length) problems.push(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Download the template for the right headings.`);
  const unknown = header.filter((h) => h && !known.has(h));
  if (unknown.length) problems.push(`Ignored column${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}.`);
  const rows = table.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ""]).filter(([h]) => known.has(h))));
  rows.forEach((r, i) => {
    const empty = spec.columns.filter((c) => c.required && !(r[c.key] ?? "").trim()).map((c) => c.key);
    if (empty.length && !missing.length) problems.push(`Row ${i + 2}: ${empty.join(", ")} empty.`);
  });
  if (rows.length > 500) problems.push("At most 500 rows at a time; split the sheet.");
  return { rows, problems };
}
