/**
 * Checks every template for pieces that sink into each other (square ends in a tube, overlaps that
 * are not a miter) and ends that stop just short of a piece. Run:
 *   npx tsx --tsconfig tsconfig.json scripts/audit-templates.ts [name filter] [x = list pieces]
 */
import { runGenerator } from "@/lib/generators";
import { profileSeeds, templateSeeds } from "@/db/seed-data";
import { describeCorner, resolveCuts, sectionFrame } from "@/lib/joints";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
const profiles = profileSeeds.map((p, i) => ({ ...p, id: i, pricePerKg: 1, stockLengthMm: 6000 })) as unknown as ProfileLite[];
const byCode = new Map(profiles.map((p) => [p.code, p]));
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
type Box = { c: Vec3; ax: Vec3[]; h: number[] };
function box(m: MemberDraft): Box | null {
  const p = byCode.get(m.profileCode)!;
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return null;
  const big = Math.max(p.widthMm, p.heightMm) / 2, small = Math.min(p.widthMm, p.heightMm) / 2;
  return { c: [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2], ax: [f.dir, f.ex, f.ey], h: [f.length / 2, big, small] };
}
// SAT: minimal overlap over candidate axes (positive = penetrating)
function pen(A: Box, B: Box): number {
  const axes: Vec3[] = [...A.ax, ...B.ax];
  for (const a of A.ax) for (const b of B.ax) { const c = cross(a, b); const l = Math.hypot(...c); if (l > 1e-6) axes.push([c[0] / l, c[1] / l, c[2] / l]); }
  let min = Infinity;
  for (const L of axes) {
    const ra = A.ax.reduce((s, a, i) => s + Math.abs(dot(a, L)) * A.h[i], 0);
    const rb = B.ax.reduce((s, a, i) => s + Math.abs(dot(a, L)) * B.h[i], 0);
    const d = Math.abs(dot(sub(B.c, A.c), L));
    min = Math.min(min, ra + rb - d);
  }
  return min;
}
// How deep any corner of a piece's cut end sinks into box B (cut ends follow k, as resolveCuts gives).
function endSink(m: MemberDraft, cut: { a: { k: Vec3 }; b: { k: Vec3 } }, B: Box): number {
  const p = byCode.get(m.profileCode)!;
  const f = sectionFrame(m.a, m.b, m)!;
  const big = Math.max(p.widthMm, p.heightMm) / 2, small = Math.min(p.widthMm, p.heightMm) / 2;
  let worst = -Infinity;
  for (const end of ["a", "b"] as const) {
    const k = cut[end].k;
    for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0]]) {
      const s: Vec3 = [f.ex[0] * x * big + f.ey[0] * y * small, f.ex[1] * x * big + f.ey[1] * y * small, f.ex[2] * x * big + f.ey[2] * y * small];
      const reach = dot(k, s) * (end === "a" ? -1 : 1);
      const q: Vec3 = [m[end][0] + s[0] + f.dir[0] * reach, m[end][1] + s[1] + f.dir[1] * reach, m[end][2] + s[2] + f.dir[2] * reach];
      const r = sub(q, B.c);
      const inside = Math.min(...B.ax.map((a, i) => B.h[i] - Math.abs(dot(r, a))));
      worst = Math.max(worst, inside);
    }
  }
  return worst;
}
const only = process.argv[2];
for (const t of templateSeeds) {
  if (only && !t.name.includes(only)) continue;
  const ms = runGenerator(t.generator, t.params, profiles).members;
  const cuts = resolveCuts(ms, byCode);
  const boxes = ms.map(box);
  const lines: string[] = [];
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const A = boxes[i], B = boxes[j];
    if (!A || !B) continue;
    const p = pen(A, B);
    if (p <= 0.6) continue;
    const c = describeCorner(ms, i, j, byCode);
    const kind = "error" in c ? `(${c.error})` : `${c.kind}${c.tee !== null ? " T" : ""}`;
    const slanted = [cuts[i], cuts[j]].some((x) => Math.hypot(...x.a.k) > 1e-6 || Math.hypot(...x.b.k) > 1e-6);
    if (slanted) {
      const d = Math.max(endSink(ms[i], cuts[i], B), endSink(ms[j], cuts[j], A));
      if (d <= 0.6) continue;
      lines.push(`  ${ms[i].label} x ${ms[j].label}: cut end sinks ${d.toFixed(1)} mm, ${kind}`);
      continue;
    }
    if ("error" in c || c.kind !== "miter") lines.push(`  ${ms[i].label} [${ms[i].profileCode}] x ${ms[j].label} [${ms[j].profileCode}]: overlap ${p.toFixed(1)} mm, ${kind}${slanted ? " (slanted cut)" : ""}`);
  }
  // Ends that stop just short of another piece (a gap a welder would have to fill).
  ms.forEach((m, i) => {
    for (const end of ["a", "b"] as const) {
      let best = Infinity, who = "";
      boxes.forEach((B, j) => {
        if (j === i || !B) return;
        const r = sub(m[end], B.c);
        const out = Math.hypot(...B.ax.map((a, k) => Math.max(0, Math.abs(dot(r, a)) - B.h[k])));
        if (out < best) { best = out; who = ms[j].label; }
      });
      const p = byCode.get(m.profileCode)!;
      const touch = Math.max(p.widthMm, p.heightMm) / 2;
      if (best > touch + 1 && best < touch + 40) lines.push(`  GAP ${m.label} end ${end} is ${(best - touch).toFixed(1)} mm short of ${who}`);
    }
  });
  console.log(`${t.name}: ${ms.length} pieces`);
  if (process.argv[3]) ms.forEach((m) => console.log("   ", m.label, m.profileCode, m.a.map(Math.round), m.b.map(Math.round), m.miterA ? "mA" : "", m.miterB ? "mB" : "", m.fitA ? "fA" : "", m.fitB ? "fB" : "", m.turned ? "T" : "", m.roll ? `R${m.roll}` : ""));
  for (const l of [...new Set(lines)].slice(0, 14)) console.log(l);
}
