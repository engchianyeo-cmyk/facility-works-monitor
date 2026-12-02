"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import ImageLightbox from "@/components/image-lightbox";
import DrawingMarkupEditor from "@/components/work-orders/drawing-markup-editor";
import {
  WORK_ORDER_DRAWINGS,
  WorkOrderDrawing,
} from "@/lib/work-order-drawings";
import { unoptimizedDrawing } from "@/lib/facility-drawings";
import { drawingForPlace } from "@/lib/help/places";

type FacilityArea = {
  area_code: string;
  name: string;
  level: string | null;
  drawing_reference: string | null;
  map_x: number | string | null;
  map_y: number | string | null;
};

type SavedMarkup = { source_reference?: string | null; annotation_type?: string; x_percent?: number | string | null; y_percent?: number | string | null; geometry?: { points?: Array<{ x: number; y: number }> } | null };

type LocationContext = {
  site: string | null;
  location: string | null;
  facility_area: FacilityArea | null;
  asset: { asset_tag: string; name: string } | null;
};

function calibratedCoordinate(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

function configuredDrawing(context: LocationContext | null, drawings: readonly WorkOrderDrawing[]) {
  const reference = context?.facility_area?.drawing_reference?.trim().toUpperCase();
  return reference ? drawings.find((drawing) => drawing.code === reference) ?? null : null;
}

export default function WorkOrderDrawings({ canMutateMarkup = false, drawings = WORK_ORDER_DRAWINGS }: { canMutateMarkup?: boolean; drawings?: readonly WorkOrderDrawing[] }) {
  const params = useParams<{ id?: string }>();
  const workOrderId = typeof params?.id === "string" ? params.id : null;
  const [selectedDrawing, setSelectedDrawing] =
    useState<WorkOrderDrawing | null>(null);
  const [locationContext, setLocationContext] = useState<LocationContext | null>(null);
  const [contextState, setContextState] = useState<"idle" | "loading" | "ready" | "unavailable">("idle");
  const openingButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!workOrderId) return;
    const controller = new AbortController();
    setContextState("loading");

    fetch(`/api/work-orders/${encodeURIComponent(workOrderId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("location context unavailable");
        return response.json() as Promise<{ ok?: boolean; data?: LocationContext }>;
      })
      .then((payload) => {
        if (!payload.data) throw new Error("location context missing");
        setLocationContext(payload.data);
        setContextState("ready");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLocationContext(null);
        setContextState("unavailable");
      });

    return () => controller.abort();
  }, [workOrderId]);

  const locationDrawing = useMemo(() => configuredDrawing(locationContext, drawings), [locationContext, drawings]);
  // D-08: the location must be marked on a layout plan; when no facility area is configured,
  // the user chooses the plan. Default to the plan that already carries this Work Order's markup.
  const [chosenCode, setChosenCode] = useState<string | null>(null);
  const [savedStar, setSavedStar] = useState<{ code: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!workOrderId) return;
    let active = true;
    fetch(`/api/work-orders/${encodeURIComponent(workOrderId)}/release-1`, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((body: { data?: { markups?: SavedMarkup[] } } | null) => {
        const markups = body?.data?.markups ?? [];
        const star = markups.find((m) => m.annotation_type === "marker" && m.source_reference);
        const code = star?.source_reference ?? markups[0]?.source_reference;
        if (active && code) setChosenCode((current) => current ?? code);
        // UAT 2 Dec 2026 (owner: "Why the layout did not indicate the location of work order"): the saved ★ is shown on the layout too.
        if (active && star?.source_reference) {
          const point = star.geometry?.points?.[0];
          const x = calibratedCoordinate(point?.x ?? star.x_percent);
          const y = calibratedCoordinate(point?.y ?? star.y_percent);
          if (x !== null && y !== null) setSavedStar({ code: star.source_reference, x, y });
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [workOrderId]);
  // UAT 1 Dec 2026 (owner): open on the floor plan of the Work Order's room (e.g. 1.13 -> PB-101 Level 1), not the site plan.
  const floorDrawing = useMemo(() => {
    const area = locationContext?.facility_area;
    const found = drawingForPlace(
      { reference: area?.drawing_reference, level: area?.level, code: area?.area_code, text: locationContext?.location ?? area?.name ?? null },
      drawings.map((drawing) => ({ id: drawing.code, code: drawing.code, title: drawing.title, revision: drawing.revision })),
    );
    return found ? drawings.find((drawing) => drawing.code === found.code) ?? null : null;
  }, [locationContext, drawings]);
  const markupDrawing = drawings.find((drawing) => drawing.code === chosenCode) ?? locationDrawing ?? floorDrawing ?? drawings[0] ?? null;
  // UAT 1 Dec 2026 (owner): "Open Drawing" only shows a plan; "Mark the location on this plan" puts it in the editor above.
  const markOn = useCallback((code: string) => {
    setChosenCode(code);
    requestAnimationFrame(() => document.getElementById("markup-layout-plan-box")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, []);
  const mapX = calibratedCoordinate(locationContext?.facility_area?.map_x);
  const mapY = calibratedCoordinate(locationContext?.facility_area?.map_y);
  const marker = locationDrawing && mapX !== null && mapY !== null && locationContext?.facility_area
    ? {
        x: mapX,
        y: mapY,
        label: locationContext.asset
          ? `${locationContext.asset.asset_tag} · ${locationContext.facility_area.area_code} ${locationContext.facility_area.name}`
          : `${locationContext.facility_area.area_code} · ${locationContext.facility_area.name}`,
      }
    : undefined;

  const starDrawing = savedStar ? drawings.find((drawing) => drawing.code === savedStar.code) ?? null : null;
  const starMarker = savedStar ? { x: savedStar.x, y: savedStar.y, label: `Work Order location (★ marked on ${savedStar.code})` } : undefined;
  const markerFor = (code: string) => (savedStar?.code === code ? starMarker : code === locationDrawing?.code ? marker : undefined);

  const closeDrawing = useCallback(() => {
    setSelectedDrawing(null);
    window.requestAnimationFrame(() => openingButtonRef.current?.focus());
  }, []);

  const openDrawing = (drawing: WorkOrderDrawing, button: HTMLButtonElement) => {
    openingButtonRef.current = button;
    setSelectedDrawing(drawing);
  };

  return (
    <section
      aria-labelledby="drawings-documents-heading"
      className="border-t border-neutral-200 pt-6"
    >
      <div>
        <h2
          id="drawings-documents-heading"
          className="text-lg font-semibold text-neutral-900"
        >
          Drawings &amp; Documents
        </h2>
        <p className="mt-1 text-sm font-medium text-neutral-700">
          Facility Drawings
        </p>
        <p className="mt-1 text-sm text-neutral-500">
          Facility reference drawings with Work Order location focus where spatial data is available.
        </p>
      </div>

      {contextState === "ready" && locationContext && (
        <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-black uppercase tracking-widest text-blue-700">Work Order Location</p>
              <p className="mt-1 text-base font-bold text-slate-950">
                {locationContext.facility_area?.name ?? locationContext.location ?? "Location not recorded"}
              </p>
              <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div><dt className="text-slate-500">Building / Block</dt><dd className="font-semibold text-slate-900">{locationContext.site ?? "—"}</dd></div>
                <div><dt className="text-slate-500">Area / Room</dt><dd className="font-semibold text-slate-900">{locationContext.facility_area?.name ?? locationContext.location ?? "—"}</dd></div>
                <div><dt className="text-slate-500">Level / Area Code</dt><dd className="font-semibold text-slate-900">{[locationContext.facility_area?.level, locationContext.facility_area?.area_code].filter(Boolean).join(" · ") || "—"}</dd></div>
                <div><dt className="text-slate-500">Asset</dt><dd className="font-semibold text-slate-900">{locationContext.asset ? `${locationContext.asset.asset_tag} · ${locationContext.asset.name}` : "—"}</dd></div>
                <div><dt className="text-slate-500">Drawing Reference</dt><dd className="font-semibold text-slate-900">{locationDrawing?.code ?? starDrawing?.code ?? locationContext.facility_area?.drawing_reference ?? "—"}</dd></div>
              </dl>
            </div>
            {locationDrawing && (
              <button
                type="button"
                onClick={(event) => openDrawing(locationDrawing, event.currentTarget)}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
              >
                View on Layout
              </button>
            )}
          </div>
          {savedStar && starDrawing && (
            <p className="mt-3 text-sm font-semibold text-blue-900" data-testid="saved-star-note">
              ★ The location is marked on {starDrawing.code} · {starDrawing.title}.{" "}
              <button type="button" onClick={(event) => openDrawing(starDrawing, event.currentTarget)} className="font-bold text-blue-700 underline">Show it on the layout</button>
            </p>
          )}
          {!marker && !savedStar && (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              The location is not marked yet: the Lead Technician marks it below (choose the Layout plan, press ★ Location star, tap the spot, press Save markup). Precise asset position has not yet been configured on this drawing. This is a Facility Configuration gap; an authorised Facility Engineer or Administrator can also place the room on the drawing.
            </p>
          )}
          {marker && (
            <p className="mt-3 text-xs font-semibold text-blue-800">
              The layout will highlight {marker.label} at its saved facility-plan position.
            </p>
          )}
        </div>
      )}

      {workOrderId && markupDrawing && contextState === "ready" && (
        <div className="mt-4">
          <div className="scroll-mt-24 rounded-lg border border-blue-200 bg-white p-3 text-sm" id="markup-layout-plan-box">
            <label className="font-bold text-slate-900" htmlFor="markup-layout-plan">Layout plan (choose the floor where the work is)</label>
            <select id="markup-layout-plan" className="ml-3 rounded border border-slate-300 px-2 py-1" value={markupDrawing.code} onChange={(event) => setChosenCode(event.target.value)}>
              {drawings.map((drawing) => <option key={drawing.code} value={drawing.code}>{drawing.code} · {drawing.title}</option>)}
            </select>
            <p className="mt-2 text-slate-600">Mark where the work is on the layout plan so anyone unfamiliar with the site — for example Finance — can see the location. This is required before the Work Order is submitted (for emergencies, before the review).</p>
          </div>
          <DrawingMarkupEditor
            workOrderId={workOrderId}
            drawing={markupDrawing}
            assetMarker={markupDrawing.code === locationDrawing?.code ? marker : undefined}
            canMutate={canMutateMarkup}
          />
        </div>
      )}

      {contextState === "unavailable" && (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          Work Order spatial context could not be loaded. The shared drawings remain available below.
        </p>
      )}

      {drawings.length === 0 && (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-sm font-medium text-amber-900">
          No drawings have been uploaded for this facility yet, so the location cannot be marked. The Administrator uploads them under Administration › Facilities (choose the facility, then Upload a drawing); until then this Work Order cannot be submitted (the location mark is required).
        </p>
      )}

      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {drawings.map((drawing) => {
          const isLocationDrawing = locationDrawing?.code === drawing.code || savedStar?.code === drawing.code;
          return (
            <li
              key={drawing.code}
              className={`overflow-hidden rounded-xl border bg-white shadow-sm ${isLocationDrawing ? "border-blue-400 ring-2 ring-blue-100" : "border-neutral-200"}`}
            >
              <div className="relative aspect-[3/2] w-full overflow-hidden bg-neutral-100">
                <Image
                  unoptimized={unoptimizedDrawing(drawing.src)}
                  src={drawing.src}
                  alt={drawing.alt}
                  fill
                  sizes="(max-width: 640px) 100vw, 360px"
                  className="object-contain"
                />
                {isLocationDrawing && (
                  <span className="absolute left-3 top-3 rounded-full bg-blue-700 px-2.5 py-1 text-[11px] font-bold text-white shadow">
                    {savedStar?.code === drawing.code ? "★ Work Order location" : "Work Order location"}
                  </span>
                )}
              </div>
              <div className="p-4">
                <p className="text-xs font-semibold tracking-widest text-blue-700">
                  {drawing.code}
                </p>
                <h3 className="mt-1 text-sm font-medium text-neutral-900">
                  {drawing.title}
                </h3>
                <button
                  type="button"
                  onClick={(event) => openDrawing(drawing, event.currentTarget)}
                  aria-label={`Open drawing ${drawing.code}: ${drawing.title}`}
                  className="mt-3 rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-800"
                >
                  {isLocationDrawing ? "View on Layout" : "Open Drawing"}
                </button>
                {workOrderId && canMutateMarkup && contextState === "ready" && (
                  <button
                    type="button"
                    onClick={() => markOn(drawing.code)}
                    className={`ml-2 mt-3 rounded-lg px-3 py-2 text-sm font-semibold ${markupDrawing?.code === drawing.code ? "border border-emerald-300 bg-emerald-50 text-emerald-800" : "bg-blue-700 text-white hover:bg-blue-800"}`}
                  >
                    {markupDrawing?.code === drawing.code ? "✓ Marking on this plan" : "Mark the location on this plan"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {selectedDrawing && (
        <ImageLightbox
          src={selectedDrawing.src}
          alt={selectedDrawing.alt}
          code={selectedDrawing.code}
          title={selectedDrawing.title}
          crop={{
            x: 0,
            y: 0,
            width: selectedDrawing.width,
            height: selectedDrawing.height,
            sourceWidth: selectedDrawing.width,
            sourceHeight: selectedDrawing.height,
          }}
          marker={markerFor(selectedDrawing.code)}
          open
          onClose={closeDrawing}
        />
      )}
    </section>
  );
}
