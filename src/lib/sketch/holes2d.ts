import { holeAxis, holeCentre, holeSpans, holesOn } from "@/lib/holes";
import { sectionFrame } from "@/lib/joints";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import { project, type P2, type ViewDef } from "./views";

export interface HoleMarks {
  /** Holes the view looks into: a circle as wide as the hole; `k` is the hole's index in the piece. */
  circles: { c: P2; r: number; k: number }[];
  /** Holes seen from the side: the bore's centre line across the walls it goes through. */
  lines: { p: P2; q: P2; k: number }[];
}

/** How a piece's holes are drawn in a view, as a shop drawing shows them. */
export function holeMarks(view: ViewDef, m: MemberDraft, profile: ProfileLite): HoleMarks {
  const out: HoleMarks = { circles: [], lines: [] };
  const f = sectionFrame(m.a, m.b, m);
  if (!f || !m.holes?.length) return out;
  const onBar = new Set(holesOn(m, f.length));
  for (const [k, hole] of m.holes.entries()) {
    if (!onBar.has(hole)) continue;
    const c = holeCentre(m, f, hole);
    const ax = holeAxis(f, { axis: hole.axis, side: 1 });
    if (Math.abs(ax[view.depth]) > 0.7) {
      out.circles.push({ c: project(view, c), r: hole.d / 2, k });
      continue;
    }
    // The centre line runs over the walls drilled, standing out a little past them, as on a drawing.
    const ends = holeSpans(profile, hole).flat();
    if (!ends.length) continue;
    const reach = Math.max(3, hole.d / 2);
    const at = (s: number): P2 => project(view, [0, 1, 2].map((k) => c[k] + ax[k] * s) as Vec3);
    out.lines.push({ p: at(Math.min(...ends) - reach), q: at(Math.max(...ends) + reach), k });
  }
  return out;
}
