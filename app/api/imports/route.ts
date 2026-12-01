import { rosterRpc } from "@/lib/roster-rpc";
import { specFor } from "@/lib/sheet-import";

/** M46 (owner, Release 3 part 2): Check (nothing kept) or Import a sheet of rooms, equipment, tasks or readings. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const spec = specFor(String(b.kind ?? ""));
  if (!spec) return Response.json({ error: "Choose rooms, equipment, tasks or readings." }, { status: 400 });
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 501) : [];
  return rosterRpc("import_sheet", { p_facility_id: String(b.facility_id ?? ""), p_kind: spec.kind, p_rows: rows, p_apply: b.apply === true }, "The sheet could not be imported.");
}
