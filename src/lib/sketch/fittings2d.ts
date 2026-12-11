import { fittingSolids, solidCorners } from "@/lib/fittings";
import type { CatalogItemLite, MemberDraft, ProfileLite } from "@/lib/types";
import { project, type P2, type ViewDef } from "./views";

/** The outline a set of points covers: their convex hull, counter-clockwise (monotone chain). */
function hull(points: P2[]): P2[] {
  const pts = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (pts.length < 3) return pts;
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * How a piece's hardware is drawn in a view: the outline of each solid of each fitting (a round one by
 * its box; small bits like screw heads left out), with the fitting's index in `m.fittings`.
 */
export function fittingMarks(
  view: ViewDef,
  m: MemberDraft,
  profile: ProfileLite | undefined,
  itemOf?: (code: string) => CatalogItemLite | undefined,
): { fit: number; points: P2[] }[] {
  if (!m.fittings?.length) return [];
  return m.fittings.flatMap((x, k) =>
    fittingSolids(m, x, profile, itemOf?.(x.code))
      .filter((s) => !s.detail)
      .map((s) => ({ fit: k, points: hull(solidCorners(s).map((c) => project(view, c))) })),
  );
}
