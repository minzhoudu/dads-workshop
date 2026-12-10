"use client";

import { sectionContours } from "@/lib/holes";
import { sectionFrame } from "@/lib/joints";
import { holeMarks } from "@/lib/sketch/holes2d";
import { boundsOf, outline } from "@/lib/sketch/ops";
import { project, type ViewDef } from "@/lib/sketch/views";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";

/** A small drawing of a part's pieces in one view, scaled to fit. */
export function PartPreview({
  members,
  view,
  byCode,
  className = "",
}: {
  members: MemberDraft[];
  view: ViewDef;
  byCode: Map<string, ProfileLite>;
  className?: string;
}) {
  if (!members.length) return null;
  const b = boundsOf(view, members, byCode);
  const w = Math.max(b.maxX - b.minX, 1);
  const h = Math.max(b.maxY - b.minY, 1);
  const pad = Math.max(w, h) * 0.08 + 5;
  const stroke = Math.max(w, h) / 250;
  return (
    <svg
      className={className}
      viewBox={`${b.minX - pad} ${b.minY - pad} ${w + 2 * pad} ${h + 2 * pad}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Izgled dela"
    >
      {members.map((m, k) => {
        const p = byCode.get(m.profileCode);
        if (!p) {
          const a = project(view, m.a);
          const e = project(view, m.b);
          return <line key={k} x1={a[0]} y1={a[1]} x2={e[0]} y2={e[1]} stroke="#f87171" strokeWidth={stroke * 3} />;
        }
        const marks = holeMarks(view, m, p);
        const holes = (
          <>
            {marks.circles.map((c, j) => (
              <circle key={`c${j}`} cx={c.c[0]} cy={c.c[1]} r={c.r} fill="#0a0d10" stroke="#7cc4ff" strokeWidth={stroke / 2} />
            ))}
            {marks.lines.map((l, j) => (
              <line key={`l${j}`} x1={l.p[0]} y1={l.p[1]} x2={l.q[0]} y2={l.q[1]} stroke="#7cc4ff" strokeWidth={stroke} strokeDasharray={`${stroke * 4} ${stroke * 2}`} />
            ))}
          </>
        );
        const f = sectionFrame(m.a, m.b, m);
        if (f && Math.abs(f.dir[view.depth]) > 0.9) {
          // Seen end-on, the piece shows its real section: an angle as an L, a tube as a ring.
          const d = sectionContours(p)
            .map((poly) => {
              const pts = poly.map(([x, y]) => project(view, [0, 1, 2].map((i) => m.a[i] + f.ex[i] * x + f.ey[i] * y) as Vec3));
              return `M${pts.map((q) => q.join(",")).join("L")}Z`;
            })
            .join("");
          return (
            <g key={k}>
              <path d={d} fillRule="evenodd" fill="#9aa6b2" fillOpacity={0.55} stroke="#cfd8e1" strokeWidth={stroke} />
              {holes}
            </g>
          );
        }
        const pts = outline(view, m, p);
        return (
          <g key={k}>
            <polygon points={pts.map((q) => q.join(",")).join(" ")} fill="#9aa6b2" fillOpacity={0.35} stroke="#cfd8e1" strokeWidth={stroke} />
            {holes}
          </g>
        );
      })}
    </svg>
  );
}
