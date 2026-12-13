/** Owner, 13 Dec 2026 (F2-83): one Not OK line on the Not OK list. */
export type NotOkRow = {
  source: "Daily round" | "Weekly checks" | "Job checklist";
  record: string;
  recordHref: string;
  at: string;
  what: string;
  reading: string | null;
  note: string | null;
  by: string;
  faultId: string | null;
  faultNumber?: string;
  faultStatus?: string;
  jobStatus?: string | null;
};

const FINISHED = new Set(["closed", "cancelled", "reviewed"]);

/** "no-fault": a round or weekly Not OK with no fault Work Order; "open": its fault Work Order is not finished yet. */
export function notOkFilter(rows: NotOkRow[], show: "all" | "no-fault" | "open"): NotOkRow[] {
  if (show === "no-fault") return rows.filter((r) => r.source !== "Job checklist" && !r.faultId);
  if (show === "open") return rows.filter((r) => Boolean(r.faultId) && !FINISHED.has(r.faultStatus ?? ""));
  return [...rows];
}
