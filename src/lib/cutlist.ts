import { memberLength } from "./geometry";
import type { MemberDraft, ProfileLite } from "./types";

export interface Position {
  no: number;
  profile: ProfileLite;
  lengthMm: number;
  quantity: number;
  labels: string[];
  weightKg: number;
}

/** Groups identical pieces (same profile and length) into numbered positions, like a shop cut list. */
export function buildPositions(members: MemberDraft[], profiles: ProfileLite[]) {
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const map = new Map<string, Omit<Position, "no">>();
  const memberPos: number[] = [];
  const keys: string[] = [];

  for (const m of members) {
    const profile = byCode.get(m.profileCode);
    if (!profile) continue;
    const len = memberLength(m);
    const key = `${m.profileCode}|${len}`;
    keys.push(key);
    const existing = map.get(key);
    if (existing) {
      existing.quantity++;
      existing.weightKg += (len / 1000) * profile.weightKgPerM;
      if (!existing.labels.includes(m.label)) existing.labels.push(m.label);
    } else {
      map.set(key, {
        profile,
        lengthMm: len,
        quantity: 1,
        labels: [m.label],
        weightKg: (len / 1000) * profile.weightKgPerM,
      });
    }
  }

  const ordered = [...map.entries()].sort(
    ([, a], [, b]) => b.profile.widthMm * b.profile.heightMm - a.profile.widthMm * a.profile.heightMm || b.lengthMm - a.lengthMm,
  );
  const numberOf = new Map(ordered.map(([key], i) => [key, i + 1]));
  for (const key of keys) memberPos.push(numberOf.get(key)!);

  const positions: Position[] = ordered.map(([, p], i) => ({ ...p, no: i + 1 }));
  return { positions, memberPos };
}

export interface StockPlan {
  profile: ProfileLite;
  totalLengthMm: number;
  bars: number[][];
  barsNeeded: number;
  /** Pieces longer than a stock bar; they must be spliced. */
  oversize: number[];
  utilization: number;
}

/** First-fit decreasing: how many stock bars to buy per profile, accounting for saw kerf. */
export function planStock(positions: Position[], kerfMm: number): StockPlan[] {
  const byProfile = new Map<string, { profile: ProfileLite; pieces: number[] }>();
  for (const pos of positions) {
    const entry = byProfile.get(pos.profile.code) ?? { profile: pos.profile, pieces: [] };
    for (let i = 0; i < pos.quantity; i++) entry.pieces.push(pos.lengthMm);
    byProfile.set(pos.profile.code, entry);
  }

  return [...byProfile.values()].map(({ profile, pieces }) => {
    const stock = profile.stockLengthMm;
    const sorted = [...pieces].sort((a, b) => b - a);
    const bars: number[][] = [];
    const free: number[] = [];
    const oversize: number[] = [];
    let extraBars = 0;

    for (const piece of sorted) {
      if (piece > stock) {
        oversize.push(piece);
        extraBars += Math.ceil(piece / stock);
        continue;
      }
      const need = piece + kerfMm;
      const idx = free.findIndex((f) => f >= piece);
      if (idx >= 0) {
        bars[idx].push(piece);
        free[idx] -= need;
      } else {
        bars.push([piece]);
        free.push(stock - need);
      }
    }

    const totalLengthMm = pieces.reduce((s, p) => s + p, 0);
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
