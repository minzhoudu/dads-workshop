import { tr } from "@/lib/i18n";
import { sectionContours } from "@/lib/holes";
import { isSlanted, sectionFrame, type MemberCut } from "@/lib/joints";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import { project, type P2, type ViewDef } from "./views";

type Pt = [number, number];

/** How a bar's section shows in a view, besides its outline. */
export interface SectionMarks {
  /** Seen end-on: the real section (an L, a U, a ring) as an SVG path, to draw with fill-rule evenodd. */
  endOn?: string;
  /**
   * Seen from the side, for open sections (angle, U channel): the edges along the bar inside the
   * outline, solid where seen and dashed where hidden, so the way the legs point shows.
   */
  lines: { p: P2; q: P2; hidden: boolean }[];
}

const OPEN_KINDS = new Set(["angle", "u_channel"]);
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The direction toward the person looking at the view (screen right × screen up). */
function towardViewer(view: ViewDef): Vec3 {
  const right: Vec3 = [0, 0, 0];
  right[view.u] = 1;
  const up: Vec3 = [0, 0, 0];
  up[view.v] = view.flipV ? 1 : -1;
  return cross3(right, up);
}

/** Whether the segments p1–p2 and q1–q2 cross (touching at an end counts). */
function crosses(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const o = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = o(q1, q2, p1);
  const d2 = o(q1, q2, p2);
  const d3 = o(p1, p2, q1);
  const d4 = o(p1, p2, q2);
  return d1 * d2 <= 0 && d3 * d4 <= 0 && !(d1 === 0 && d2 === 0);
}

export function sectionMarks(view: ViewDef, m: MemberDraft, profile: ProfileLite, cut?: MemberCut): SectionMarks {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return { lines: [] };
  const at = (base: Vec3, x: number, y: number): Vec3 => [
    base[0] + f.ex[0] * x + f.ey[0] * y,
    base[1] + f.ex[1] * x + f.ey[1] * y,
    base[2] + f.ex[2] * x + f.ey[2] * y,
  ];
  const contours = sectionContours(profile);

  if (Math.abs(f.dir[view.depth]) > 0.9) {
    const d = contours
      .map(
        (poly) =>
          `M${poly
            .map(([x, y]) =>
              project(view, at(m.a, x, y))
                .map((c) => Math.round(c * 100) / 100)
                .join(","),
            )
            .join("L")}Z`,
      )
      .join("");
    return { endOn: d, lines: [] };
  }
  if (!OPEN_KINDS.has(profile.kind) || (cut && isSlanted(cut))) return { lines: [] };

  const a2 = project(view, m.a);
  const b2 = project(view, m.b);
  const len = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
  if (len < 0.5) return { lines: [] };
  const n2: P2 = [-(b2[1] - a2[1]) / len, (b2[0] - a2[0]) / len];
  const T = towardViewer(view);
  const dv: Pt = [dot3(T, f.ex), dot3(T, f.ey)];
  if (Math.hypot(dv[0], dv[1]) < 1e-6) return { lines: [] };

  const poly = contours[0] as Pt[];
  const n = poly.length;
  const area = poly.reduce((s, p, k) => s + p[0] * poly[(k + 1) % n][1] - poly[(k + 1) % n][0] * p[1], 0);
  const sign = area > 0 ? 1 : -1;
  // A face (edge k → k+1) faces the viewer when its outward normal points their way.
  const faceSeen = (k: number) => {
    const p = poly[k];
    const q = poly[(k + 1) % n];
    const nx = (q[1] - p[1]) * sign;
    const ny = -(q[0] - p[0]) * sign;
    return nx * dv[0] + ny * dv[1] > 1e-9;
  };
  const far = 10 * Math.max(profile.widthMm, profile.heightMm, 1);
  const unit = Math.hypot(dv[0], dv[1]);
  const ray: Pt = [dv[0] / unit, dv[1] / unit];

  const across = (x: number, y: number) => {
    const p = project(view, at(m.a, x, y));
    return (p[0] - a2[0]) * n2[0] + (p[1] - a2[1]) * n2[1];
  };
  const offsets = poly.map(([x, y]) => across(x, y));
  const lo = Math.min(...offsets);
  const hi = Math.max(...offsets);
  const byOffset = new Map<number, boolean>();
  poly.forEach((p, k) => {
    const off = offsets[k];
    // The outline already draws the two outer edges.
    if (off - lo < 0.3 || hi - off < 0.3) return;
    const prev = (k + n - 1) % n;
    const seen = faceSeen(prev) || faceSeen(k);
    const start: Pt = [p[0] + ray[0] * 0.01, p[1] + ray[1] * 0.01];
    const end: Pt = [p[0] + ray[0] * far, p[1] + ray[1] * far];
    const blocked = poly.some((q, j) => j !== k && j !== prev && crosses(start, end, q, poly[(j + 1) % n]));
    const hidden = !seen || blocked;
    const key = Math.round(off * 10) / 10;
    byOffset.set(key, (byOffset.get(key) ?? true) && hidden);
  });
  return {
    lines: [...byOffset].map(([off, hidden]) => ({
      p: [a2[0] + n2[0] * off, a2[1] + n2[1] * off],
      q: [b2[0] + n2[0] * off, b2[1] + n2[1] * off],
      hidden,
    })),
  };
}

/**
 * The section as seen looking along the bar, for the small picture next to "Nagib": from above for an
 * upright bar, else from end A. Points in screen terms (x right, y down) and the words for the
 * picture's up and right.
 */
export function sectionPicture(m: MemberDraft, profile: ProfileLite): { contours: Pt[][]; from: string; up: string; right: string } | null {
  const f = sectionFrame(m.a, m.b, m);
  if (!f) return null;
  const upright = Math.abs(f.dir[1]) > 0.9;
  // Looking along `fwd`, with `up` the screen's up; right = fwd × up.
  const fwd: Vec3 = upright ? [0, -1, 0] : f.dir;
  let up: Vec3;
  if (upright) up = [0, 0, -1];
  else {
    const k = f.dir[1];
    const u: Vec3 = [-k * f.dir[0], 1 - k * f.dir[1], -k * f.dir[2]];
    const l = Math.hypot(...u);
    up = l < 1e-6 ? [0, 0, -1] : [u[0] / l, u[1] / l, u[2] / l];
  }
  const right = cross3(fwd, up);
  const word = (v: Vec3) => {
    const i = [0, 1, 2].reduce((b, j) => (Math.abs(v[j]) > Math.abs(v[b]) ? j : b), 0);
    const pos = v[i] > 0;
    return i === 0 ? (pos ? "desno" : "levo") : i === 1 ? (pos ? "gore" : "dole") : pos ? tr("napred") : tr("nazad");
  };
  const contours = sectionContours(profile).map((poly) =>
    poly.map(([x, y]): Pt => {
      const w: Vec3 = [f.ex[0] * x + f.ey[0] * y, f.ex[1] * x + f.ey[1] * y, f.ex[2] * x + f.ey[2] * y];
      return [dot3(w, right), -dot3(w, up)];
    }),
  );
  return { contours, from: upright ? tr("gledano odozgo") : tr("gledano od kraja A"), up: word(up), right: word(right) };
}
