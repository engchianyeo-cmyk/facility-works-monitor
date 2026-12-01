/**
 * UAT 18 Nov 2026 ("Is there a room to store morphine?"): Ollie also looks in the facility's own equipment and area
 * lists for places, using everyday words a pharma warehouse team would use. Pure helpers; the route does the lookup.
 */
const GENERIC = new Set([
  "the", "a", "an", "i", "my", "is", "are", "to", "of", "in", "on", "it", "do", "does", "how", "can", "what", "and", "for", "this",
  "be", "not", "there", "where", "which", "any", "some", "we", "our", "us", "have", "has", "room", "rooms", "store", "storing",
  "storage", "stored", "keep", "kept", "put", "place", "space", "facility", "facilities", "find", "show", "me", "please", "located",
  "location", "locate", "near", "nearest", "who", "when", "should", "could", "would", "with", "at", "or", "if", "need", "want",
  "shows", "showing", "shown", "drawings", "plan", "plans", "layout", "floor", "level", "storey", "map", "see",
]);

/** Everyday words → the words the facility lists use. */
const SYNONYMS: Array<{ words: string[]; search: string[]; note?: string }> = [
  {
    words: ["morphine", "opioid", "opioids", "narcotic", "narcotics", "fentanyl", "codeine", "oxycodone", "pethidine", "ketamine", "methadone", "cd", "cds", "controlled", "scheduled", "poison", "poisons"],
    search: ["controlled drug", "vault"],
    note: "Controlled drugs are kept only in the Controlled Drugs Vault, under the facility's licence and its controlled-drug procedures (access list, register, two-person checks). Ask the Facility Manager or the Responsible Person before storing anything there.",
  },
  { words: ["vaccine", "vaccines", "insulin", "biologic", "biologics", "fridge", "refrigerated", "chilled", "cold"], search: ["cold room", "2-8", "chill"] },
  { words: ["frozen", "freezer", "freeze"], search: ["freezer", "frozen"] },
  { words: ["flammable", "dangerous", "hazardous", "dg", "chemical", "chemicals", "solvent", "solvents", "alcohol"], search: ["dangerous goods", "flammable", "dg"] },
  { words: ["quarantine", "rejected", "recall", "recalled", "returns", "returned"], search: ["quarantine", "return", "reject"] },
  { words: ["elevator", "elevators", "lift", "lifts"], search: ["lift"] },
  { words: ["toilet", "toilets", "washroom", "restroom", "bathroom"], search: ["toilet", "wash"] },
  { words: ["aed", "defibrillator", "firstaid"], search: ["first aid", "defibrillator"] },
  { words: ["eyewash", "shower"], search: ["eyewash", "shower"] },
  { words: ["generator", "genset"], search: ["generator"] },
  { words: ["dock", "docks", "loading", "unloading", "truck"], search: ["dock", "loading"] },
];

function tokens(query: string): string[] {
  return query.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(Boolean);
}

/** App words that never mean a place ("work order" must not find the "Workshop" or a "network" UPS). */
const APP_WORDS = new Set(["work", "order", "orders", "new", "need", "you", "guide", "through", "help", "step", "steps", "how", "next", "now",
  "start", "begin", "first", "time", "app", "fmworks", "ollie", "technician", "approver", "supervisor", "approve", "submit", "drawing", "photo", "quotation", "page"]);
/** Only a question about a place, or one using a place word Ollie knows (morphine, vaccine, lift…), searches the facility. */
const PLACE_INTENT = /\b(where|which room|room|rooms|store|storage|keep|kept|located|location|locate|find|is there|are there|area|vault|nearest)\b/i;

/** The words to look for in equipment names, locations and areas (at most 6, safe for a database pattern). */
export function placeTerms(query: string): string[] {
  const raw = tokens(query.replace(/first aid/gi, "firstaid"));
  const known = raw.some((word) => SYNONYMS.some((entry) => entry.words.includes(word)));
  if (!known && !PLACE_INTENT.test(query)) return [];
  const out: string[] = [];
  for (const word of raw) {
    const group = SYNONYMS.find((entry) => entry.words.includes(word));
    if (group) out.push(...group.search);
    else if (word.length > 2 && !GENERIC.has(word) && !APP_WORDS.has(word)) out.push(word);
  }
  return [...new Set(out.map((term) => term.replace(/[^a-z0-9 -]/g, "").trim()).filter((term) => term.length > 1))].slice(0, 6);
}

/** A safety note for some kinds of question (for example controlled drugs), shown with the places found. */
export function placeNote(query: string): string | null {
  const raw = tokens(query);
  return SYNONYMS.find((entry) => entry.note && entry.words.some((word) => raw.includes(word)))?.note ?? null;
}

export type PlaceDrawing = { id: string; code: string; title: string; revision: string | null };
export type FoundPlace = { facility: string; location: string; equipment: string[]; drawing?: PlaceDrawing | null };
export type FoundArea = { facility: string; code: string; name: string; drawing?: PlaceDrawing | null };

type Floor = { storey: number | null; mezzanine: boolean; roof: boolean };

function floorOf(text: string): Floor {
  const t = text.toLowerCase();
  const n = t.match(/level\s*(\d+)|(\d+)\s*(?:st|nd|rd|th)?\s*stor(?:e)?y|l(\d+)\b/);
  return { storey: n ? Number(n[1] ?? n[2] ?? n[3]) : null, mezzanine: /mezz/.test(t), roof: /\broof\b/.test(t) };
}

/** The floor of a room from its code: 1-13 / 1.13 = 1st storey, M1-13 = 1st storey mezzanine, R-01 = roof. */
export function floorFromCode(code: string | null | undefined): Floor | null {
  const c = (code ?? "").trim().toUpperCase();
  if (/^R[-.]?\d/.test(c)) return { storey: null, mezzanine: false, roof: true };
  const m = c.match(/^(M)?(\d+)[-.]\d+/);
  return m ? { storey: Number(m[2]), mezzanine: Boolean(m[1]), roof: false } : null;
}

/**
 * UAT 1 Dec 2026 (owner: "Ollie is not even able to advise which drawing shows the location of the Main LV Switch Room &
 * Substation"): the layout plan that shows a room — the area's own drawing if one is set, else the plan of its floor
 * (from the area's level, or the room number such as 1.13 = 1st storey). Sections, elevations and views are skipped.
 */
export function drawingForPlace(hint: { reference?: string | null; level?: string | null; code?: string | null; text?: string | null }, drawings: PlaceDrawing[]): PlaceDrawing | null {
  if (hint.reference) {
    const own = drawings.find((d) => d.code.toLowerCase() === hint.reference!.trim().toLowerCase());
    if (own) return own;
  }
  const fromCode = floorFromCode(hint.code) ?? floorFromCode((hint.text ?? "").match(/^\s*([A-Z]?\d+[.-]\d+|R[-.]?\d+)/i)?.[1]);
  const fromLevel = hint.level ? floorOf(hint.level) : null;
  const want = fromLevel && (fromLevel.storey !== null || fromLevel.roof) ? { ...fromLevel, mezzanine: fromLevel.mezzanine || Boolean(fromCode?.mezzanine) } : fromCode;
  if (!want) return null;
  const plans = drawings.filter((d) => !/section|elevation|perspective|detail|schematic|3d/i.test(d.title));
  if (want.roof) return plans.find((d) => floorOf(d.title).roof) ?? null;
  return plans.find((d) => { const f = floorOf(`${d.title}`); return f.storey === want.storey && f.mezzanine === want.mezzanine && !f.roof; }) ?? null;
}
