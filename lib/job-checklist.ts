/** M44 (owner, 1 Dec 2026): the job checklist of a planned maintenance task, recorded on each of its Work Orders. */
export type ChecklistItem = {
  id: string; requirement_id: string; position: number; section: string | null; label: string;
  reading_unit: string | null; reading_min: number | null; reading_max: number | null; guide: string | null; active: boolean;
};
export type ChecklistResult = { item_id: string; ok: boolean; reading: number | null; note: string | null; recorded_by: string; recorded_at: string };

export function normalText(item: Pick<ChecklistItem, "reading_unit" | "reading_min" | "reading_max">): string | null {
  const unit = item.reading_unit ? ` ${item.reading_unit}` : "";
  if (item.reading_min != null && item.reading_max != null) return `${item.reading_min} – ${item.reading_max}${unit}`;
  if (item.reading_min != null) return `${item.reading_min}${unit} or more`;
  if (item.reading_max != null) return `not above ${item.reading_max}${unit}`;
  return null;
}

export function outOfRange(item: Pick<ChecklistItem, "reading_min" | "reading_max">, reading: number | null | undefined): boolean {
  if (reading == null || Number.isNaN(reading)) return false;
  return (item.reading_min != null && reading < Number(item.reading_min)) || (item.reading_max != null && reading > Number(item.reading_max));
}

export function sections(items: ChecklistItem[]): Array<{ title: string; items: ChecklistItem[] }> {
  const out: Array<{ title: string; items: ChecklistItem[] }> = [];
  for (const item of [...items].sort((a, b) => a.position - b.position)) {
    const title = item.section ?? "Checks";
    const last = out.at(-1);
    if (last && last.title === title) last.items.push(item); else out.push({ title, items: [item] });
  }
  return out;
}

/** Items still to record (0 when there is no checklist). */
export function missingCount(items: ChecklistItem[], results: ChecklistResult[]): number {
  const done = new Set(results.map((r) => r.item_id));
  return items.filter((item) => item.active && !done.has(item.id)).length;
}
