import { tr } from "@/lib/i18n";
import { END_KINDS, fittingKind } from "./fittings";
import { measure } from "./format";
import { distance } from "./geometry";
import type { CatalogItemLite, MemberDraft } from "./types";

/**
 * Holes and hardware dragged along their bar, in the 3D view and in the 2D drawing alike: where along
 * the bar the pointer puts them, what they catch on, and the bar with them in the new place.
 */

/** A hole or a fitting of a piece, by its index in the piece's list. */
export interface SlideThing {
  kind: "hole" | "fitting";
  k: number;
}

/** A place along the bar, mm from end A, and what it caught on (null when it is free). */
export interface SlideAt {
  at: number;
  label: string | null;
}

/** How near, in px, the pointer has to come to a place to catch on it. */
export const SLIDE_PX = 9;

/** Whether this thing can slide: hardware that sits on an end (a foot, a cap) stays on its end. */
export function canSlide(m: MemberDraft, t: SlideThing, itemOf: (code: string) => Pick<CatalogItemLite, "code" | "name"> | undefined): boolean {
  if (t.kind === "hole") return !!m.holes?.[t.k];
  const f = m.fittings?.[t.k];
  if (!f) return false;
  const item = itemOf(f.code);
  return !item || !END_KINDS.includes(fittingKind(item));
}

/** Where along the bar the thing is now, mm from end A. */
export function slideStart(m: MemberDraft, t: SlideThing): number {
  return (t.kind === "hole" ? m.holes?.[t.k]?.at : m.fittings?.[t.k]?.at) ?? 0;
}

/** How far from the ends it has to stay: a hole keeps its whole width on the bar. */
function margin(m: MemberDraft, t: SlideThing): number {
  return t.kind === "hole" ? (m.holes?.[t.k]?.d ?? 0) / 2 : 0;
}

/** The places on this bar the thing catches on: the ends, the middle, the other holes and hardware, and the places opposite them. */
function places(m: MemberDraft, t: SlideThing): { at: number; label: string }[] {
  const len = distance(m.a, m.b);
  const out = [
    { at: 0, label: tr("kraj A") },
    { at: len, label: tr("kraj B") },
    { at: len / 2, label: tr("sredina") },
  ];
  const others = [
    ...(m.holes ?? []).flatMap((h, k) => (t.kind === "hole" && k === t.k ? [] : [{ at: h.at, word: tr("rupa") }])),
    ...(m.fittings ?? []).flatMap((f, k) => (t.kind === "fitting" && k === t.k ? [] : [{ at: f.at, word: tr("okov") }])),
  ];
  for (const o of others) {
    out.push({ at: o.at, label: tr("u ravni sa: {0}", o.word) });
    // The same distance from the other end: pairs placed alike from both ends.
    if (Math.abs(len - 2 * o.at) > 1) out.push({ at: len - o.at, label: tr("kao {0}, od drugog kraja", o.word) });
  }
  return out;
}

/**
 * Where the thing goes for a place `raw` along the bar (mm from end A): onto the nearest place it
 * catches on within `reachMm`, else to the whole mm; always on the bar.
 */
export function slideAt(m: MemberDraft, t: SlideThing, raw: number, reachMm: number): SlideAt {
  const len = distance(m.a, m.b);
  const edge = Math.min(margin(m, t), len / 2);
  const keep = (at: number) => Math.min(Math.max(at, edge), len - edge);
  let best: SlideAt | null = null;
  let bestGap = reachMm;
  for (const p of places(m, t)) {
    const gap = Math.abs(p.at - raw);
    if (gap <= bestGap) {
      bestGap = gap;
      best = { at: keep(p.at), label: p.label };
    }
  }
  return best ?? { at: keep(Math.round(raw)), label: null };
}

/** The piece with the thing moved to `at`, mm from end A. */
export function slidTo(m: MemberDraft, t: SlideThing, at: number): MemberDraft {
  const v = Math.round(at * 10) / 10;
  if (t.kind === "hole") return { ...m, holes: (m.holes ?? []).map((h, k) => (k === t.k ? { ...h, at: v } : h)) };
  return { ...m, fittings: (m.fittings ?? []).map((f, k) => (k === t.k ? { ...f, at: v } : f)) };
}

/** What a typed measure means while sliding: mm from the end the thing is nearer to. Null when it is no measure or does not fit. */
export function typedSlide(m: MemberDraft, t: SlideThing, now: number, mm: number): { at: number; from: "A" | "B" } | null {
  const len = distance(m.a, m.b);
  if (!Number.isFinite(mm) || mm < 0 || mm > len) return null;
  const fromB = now > len / 2;
  return { at: fromB ? len - mm : mm, from: fromB ? "B" : "A" };
}

/** The live text: how far it is from each end, and what it caught on. */
export function slideText(m: MemberDraft, s: SlideAt): string {
  const len = distance(m.a, m.b);
  return tr("{0} od A · {1} od B{2}", measure(s.at), measure(len - s.at), s.label ? ` · ${s.label}` : "");
}
