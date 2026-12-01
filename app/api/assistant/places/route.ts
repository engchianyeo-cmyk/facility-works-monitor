import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { drawingForPlace, placeNote, placeTerms, type FoundArea, type FoundPlace, type PlaceDrawing } from "@/lib/help/places";

/** Ollie: places in the facilities this person can see (row security decides), from equipment locations and areas. */
export async function GET(request: Request) {
  const identity = await getCurrentIdentity();
  if (!identity) return NextResponse.json({ places: [], areas: [], note: null }, { status: 401 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 200);
  const terms = placeTerms(query);
  if (!terms.length) return NextResponse.json({ places: [], areas: [], note: null });
  const supabase = await createClient();
  const assetFilter = terms.flatMap((term) => [`name.ilike.%${term}%`, `location.ilike.%${term}%`]).join(",");
  const areaFilter = terms.flatMap((term) => [`name.ilike.%${term}%`, `area_code.ilike.%${term}%`]).join(",");
  const [{ data: assets }, { data: areas }] = await Promise.all([
    supabase.from("assets").select("name,location,facility_id").neq("lifecycle_status", "decommissioned").or(assetFilter).limit(40),
    supabase.from("facility_areas").select("area_code,name,facility_id,level,drawing_reference").eq("active", true).or(areaFilter).limit(10),
  ]);
  const facilityIds = [...new Set([...(assets ?? []), ...(areas ?? [])].map((row) => (row as { facility_id: string | null }).facility_id).filter(Boolean))] as string[];
  const { data: sites } = facilityIds.length ? await supabase.from("sites").select("id,name").in("id", facilityIds) : { data: [] as Array<{ id: string; name: string }> };
  const siteName = new Map((sites ?? []).map((site) => [site.id, site.name]));
  // UAT 1 Dec 2026: which layout plan shows each place (the facility's own drawings; row security decides).
  const [{ data: drawingRows }, { data: allAreas }] = facilityIds.length ? await Promise.all([
    supabase.from("facility_drawings").select("id,code,title,revision,facility_id").eq("active", true).in("facility_id", facilityIds).order("code"),
    supabase.from("facility_areas").select("area_code,name,facility_id,level,drawing_reference").eq("active", true).in("facility_id", facilityIds).limit(500),
  ]) : [{ data: [] }, { data: [] }];
  const drawingsOf = (facilityId: string) => ((drawingRows ?? []) as Array<PlaceDrawing & { facility_id: string }>).filter((d) => d.facility_id === facilityId)
    .map(({ id, code, title, revision }) => ({ id, code, title, revision }));
  type AreaRow = { area_code: string; name: string; facility_id: string; level: string | null; drawing_reference: string | null };
  const areaForLocation = (facilityId: string, location: string) => ((allAreas ?? []) as AreaRow[]).find((a) => a.facility_id === facilityId
    && (location.toLowerCase().includes(a.name.toLowerCase()) || location.replace(".", "-").toUpperCase().startsWith(`${a.area_code.toUpperCase()} `)));
  // Group by location; a location whose own name matches comes first (it is the place asked about).
  const byLocation = new Map<string, FoundPlace & { score: number }>();
  for (const asset of (assets ?? []) as Array<{ name: string; location: string; facility_id: string }>) {
    const equipment: string[] = [];
    const key = `${asset.facility_id}|${asset.location}`;
    const area = areaForLocation(asset.facility_id, asset.location);
    const entry = byLocation.get(key) ?? { facility: siteName.get(asset.facility_id) ?? "", location: asset.location, equipment, score: 0,
      drawing: drawingForPlace({ reference: area?.drawing_reference, level: area?.level, code: area?.area_code, text: asset.location }, drawingsOf(asset.facility_id)) };
    entry.equipment.push(asset.name);
    entry.score = Math.max(entry.score, terms.some((term) => asset.location.toLowerCase().includes(term)) ? 2 : 1);
    byLocation.set(key, entry);
  }
  const places = [...byLocation.values()].sort((a, b) => b.score - a.score).slice(0, 5)
    .map(({ facility, location, equipment, drawing }) => ({ facility, location, equipment: equipment.slice(0, 3), drawing: drawing ?? null }));
  const foundAreas: FoundArea[] = ((areas ?? []) as AreaRow[]).map((area) => ({ facility: siteName.get(area.facility_id) ?? "", code: area.area_code, name: area.name,
    drawing: drawingForPlace({ reference: area.drawing_reference, level: area.level, code: area.area_code }, drawingsOf(area.facility_id)) }));
  return NextResponse.json({ places, areas: foundAreas, note: places.length || foundAreas.length ? placeNote(query) : null });
}
