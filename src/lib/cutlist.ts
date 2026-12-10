import { holesNote, holesOn, holesSignature } from "./holes";
import { resolveCuts, type MemberCut } from "./joints";
import type { MemberDraft, ProfileLite } from "./types";

export interface Position {
  no: number;
  profile: ProfileLite;
  /** Length to cut, mm: at the longest edge, so for a mitered piece the outer edge. */
  lengthMm: number;
  /** Length at the shortest (inner) edge, mm; equals `lengthMm` for square ends. */
  shortMm: number;
  /** Saw angle from square at each end, degrees, larger first: [0, 0] for square ends, [45, 45] for a frame side. */
  angles: [number, number];
  /** What the slanted ends are: miters, slanted butt cuts against another piece's side, or both. */
  cutKind: "gerung" | "kosi rez" | "rez";
  quantity: number;
  labels: string[];
  weightKg: number;
  /** What to drill in each piece, "2 × Ø9 (50 · 220 mm)"; empty for a piece without holes. */
  holes: string;
  /** Holes in each piece. */
  holeCount: number;
}

const angle = (deg: number) => Math.round(deg * 10) / 10;

function cutKind(c: MemberCut): Position["cutKind"] {
  const ends = [c.a, c.b].filter((e) => e.angle > 0.05);
  const miter = ends.some((e) => e.partner !== null);
  const fit = ends.some((e) => e.host !== null);
  return miter && !fit ? "gerung" : fit && !miter ? "kosi rez" : "rez";
}

/** Groups identical pieces (same profile, length, end cuts and holes) into numbered positions, like a shop cut list. */
export function buildPositions(members: MemberDraft[], profiles: ProfileLite[]) {
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const cuts = resolveCuts(members, byCode);
  const map = new Map<string, Omit<Position, "no">>();
  const memberPos: number[] = [];
  const keys: string[] = [];

  members.forEach((m, i) => {
    const profile = byCode.get(m.profileCode);
    if (!profile) return;
    const cut = cuts[i];
    const len = Math.round(cut.longMm);
    const shortMm = Math.round(cut.shortMm);
    const angles = [angle(cut.a.angle), angle(cut.b.angle)].sort((x, y) => y - x) as [number, number];
    // Steel weight follows the centreline: what a miter adds on the outside it takes from the inside.
    const kg = (cut.centreMm / 1000) * profile.weightKgPerM;
    const kind = cutKind(cut);
    const holes = holesOn(m, cut.centreMm);
    const key = `${m.profileCode}|${len}|${shortMm}|${angles.join("/")}|${kind}|${holesSignature(holes, cut.centreMm)}`;
    keys.push(key);
    const existing = map.get(key);
    if (existing) {
      existing.quantity++;
      existing.weightKg += kg;
      if (!existing.labels.includes(m.label)) existing.labels.push(m.label);
    } else {
      map.set(key, { profile, lengthMm: len, shortMm, angles, cutKind: kind, quantity: 1, labels: [m.label], weightKg: kg, holes: holesNote(holes, cut.centreMm), holeCount: holes.length });
    }
  });

  const ordered = [...map.entries()].sort(
    ([, a], [, b]) => b.profile.widthMm * b.profile.heightMm - a.profile.widthMm * a.profile.heightMm || b.lengthMm - a.lengthMm,
  );
  const numberOf = new Map(ordered.map(([key], i) => [key, i + 1]));
  for (const key of keys) memberPos.push(numberOf.get(key)!);

  const positions: Position[] = ordered.map(([, p], i) => ({ ...p, no: i + 1 }));
  return { positions, memberPos };
}

export interface StockPiece {
  lengthMm: number;
  /** Cut-list position the piece belongs to. */
  no: number;
}

export interface StockPlan {
  profile: ProfileLite;
  totalLengthMm: number;
  bars: StockPiece[][];
  barsNeeded: number;
  /** Pieces longer than a stock bar; they must be spliced. */
  oversize: number[];
  utilization: number;
}

/**
 * Picking a position (on the cut list or a numbered balloon): its pieces become the selection, or
 * with `additive` (Ctrl/Shift) the position is added, or removed when all its pieces are picked.
 */
export function pickPosition(memberPos: number[], selected: number[], pos: number, additive: boolean): number[] {
  const pieces = memberPos.flatMap((p, i) => (p === pos ? [i] : []));
  if (!additive) return pieces;
  const sel = new Set(selected);
  const all = pieces.every((i) => sel.has(i));
  return all ? selected.filter((i) => !pieces.includes(i)) : [...selected, ...pieces.filter((i) => !sel.has(i))];
}

/** First-fit decreasing: how many stock bars to buy per profile, accounting for saw kerf. */
export function planStock(positions: Position[], kerfMm: number): StockPlan[] {
  const byProfile = new Map<string, { profile: ProfileLite; pieces: StockPiece[] }>();
  for (const pos of positions) {
    const entry = byProfile.get(pos.profile.code) ?? { profile: pos.profile, pieces: [] };
    for (let i = 0; i < pos.quantity; i++) entry.pieces.push({ lengthMm: pos.lengthMm, no: pos.no });
    byProfile.set(pos.profile.code, entry);
  }

  return [...byProfile.values()].map(({ profile, pieces }) => {
    const stock = profile.stockLengthMm;
    const sorted = [...pieces].sort((a, b) => b.lengthMm - a.lengthMm);
    const bars: StockPiece[][] = [];
    const free: number[] = [];
    const oversize: number[] = [];
    let extraBars = 0;

    for (const piece of sorted) {
      if (piece.lengthMm > stock) {
        oversize.push(piece.lengthMm);
        extraBars += Math.ceil(piece.lengthMm / stock);
        continue;
      }
      const need = piece.lengthMm + kerfMm;
      const idx = free.findIndex((f) => f >= piece.lengthMm);
      if (idx >= 0) {
        bars[idx].push(piece);
        free[idx] -= need;
      } else {
        bars.push([piece]);
        free.push(stock - need);
      }
    }

    const totalLengthMm = pieces.reduce((s, p) => s + p.lengthMm, 0);
    const barsNeeded = bars.length + extraBars;
    return {
      profile,
      totalLengthMm,
      bars,
      barsNeeded,
      oversize,
      utilization: barsNeeded ? totalLengthMm / (barsNeeded * stock) : 0,
    };
  });
}
