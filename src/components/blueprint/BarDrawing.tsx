import { tr } from "@/lib/i18n";
import { measure, short, toUnit } from "@/lib/format";
import { directionWord, endWord } from "@/lib/holes";
import type { MemberCut } from "@/lib/joints";
import { barSides, type BarSide } from "@/lib/sketch/drawingScope";
import type { CatalogItemLite, MemberDraft, ProfileLite } from "@/lib/types";
import { DimH, DimV, SCREEN_DIMS } from "./dims";

const SIDE_TITLES: Record<string, string> = {
  get gore() {
    return tr("Gornja strana");
  },
  get dole() {
    return tr("Donja strana");
  },
  get levo() {
    return tr("Leva strana");
  },
  get desno() {
    return tr("Desna strana");
  },
  get spreda() {
    return tr("Prednja strana");
  },
  get pozadi() {
    return tr("Zadnja strana");
  },
};

/** The drawn length of the bar at most this many times its width: a long bar is shown shortened. */
const LONGEST = 16;

const r1 = (v: number) => Math.round(v * 10) / 10;

/** One piece of the cut list on its own, as it lies on the bench: every side it is drilled from, measured from end A. */
export function BarDrawing({ m, profile, cut, catalog }: { m: MemberDraft; profile: ProfileLite; cut: MemberCut; catalog: Map<string, CatalogItemLite> }) {
  const sides = barSides(m, profile, cut);
  return (
    <div className="space-y-4">
      {sides.map((s) => (
        <Side key={`${s.axis}${s.side}`} s={s} m={m} cut={cut} catalog={catalog} />
      ))}
    </div>
  );
}

function Side({ s, m, cut, catalog }: { s: BarSide; m: MemberDraft; cut: MemberCut; catalog: Map<string, CatalogItemLite> }) {
  const L = cut.centreMm;
  const W = s.width;
  const drawn = Math.min(L, W * LONGEST);
  const x = (at: number) => (at / L) * drawn;
  const fs = drawn * 0.018;
  const gap = fs * 2.4;
  const top = -W / 2;
  const corners = [
    [-s.ends.a[0], top],
    [drawn + s.ends.b[0], top],
    [drawn + s.ends.b[1], -top],
    [-s.ends.a[1], -top],
  ];
  const left = Math.min(...corners.map((p) => p[0]));
  const right = Math.max(...corners.map((p) => p[0]));
  // Each measure from end A once, with what is there.
  const at = [...new Set(s.holes.map((h) => r1(h.at)))].sort((a, b) => a - b);
  const chain = [0, ...at, L].filter((v, i, all) => i === 0 || v - all[i - 1] > 0.5);
  // Upright labels take a line each; where they would meet, they are moved on and led to their hole.
  const labelX: number[] = [];
  for (const v of at) labelX.push(Math.max(x(v), labelX.length ? labelX[labelX.length - 1] + fs * 1.25 : -Infinity));
  const says = at.map((v) =>
    [
      ...new Set(
        s.holes
          .filter((h) => r1(h.at) === v)
          .map((h) =>
            tr(
              "Ø{0}{1}{2}",
              measure(h.d),
              h.through ? ` ${tr("skroz")}` : "",
              Math.abs(h.y) > 0.05 ? tr(", {0} {1} ose", measure(Math.abs(h.y)), h.y > 0 ? tr("iznad") : tr("ispod")) : "",
            ),
          ),
      ),
    ].join(", "),
  );
  // The letters are about 0.6 of their height wide.
  const tall = Math.max(0, ...at.map((v, i) => (measure(v).length + 1 + says[i].length) * fs * 0.64));
  const yChain = top - gap * 0.9;
  const yFrom = -top + fs * 1.2;
  const yLong = yFrom + tall + gap * 0.6;
  const box = [
    Math.min(left, 0) - gap * 2.2,
    yChain - fs * 1.6,
    right - Math.min(left, 0) + gap * 3.4 + Math.max(0, (labelX.at(-1) ?? 0) - right),
    yLong + fs * 1.6 - (yChain - fs * 1.6),
  ];
  const angles = [cut.a.angle, cut.b.angle].map((a) => (a > 0.05 ? `${short(a)}°` : ""));
  const fits = s.fittings.map((f) => tr("{0} na {1} mm", catalog.get(f.code)?.name ?? f.code, measure(f.at)));
  return (
    <figure className="blueprint overflow-hidden rounded-lg">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 border-b border-sky-200/15 px-3 py-1.5 text-xs tracking-widest text-sky-100/80 uppercase">
        <span>{SIDE_TITLES[directionWord(s.n)]}</span>
        <span className="text-sky-100/50">
          {tr("levo je kraj A ({0}) · mere u mm{1}", endWord(m, "a"), drawn < L ? ` ${tr("· dužina je skraćena na crtežu")}` : "")}
        </span>
      </figcaption>
      <svg viewBox={box.join(" ")} className="block h-auto w-full" style={{ maxHeight: 420 }}>
        <polygon
          points={corners.map((p) => p.join(",")).join(" ")}
          fill="rgba(186,230,253,0.10)"
          stroke="#e0f2fe"
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={left - fs}
          y1={0}
          x2={right + fs}
          y2={0}
          stroke="#7dd3fc"
          strokeOpacity={0.5}
          strokeWidth={1}
          strokeDasharray="12 4 2 4"
          vectorEffect="non-scaling-stroke"
        />
        {s.fittings.map((f, i) => (
          <rect
            key={i}
            x={x(f.at) - W * 0.18}
            y={-W * 0.3}
            width={W * 0.36}
            height={W * 0.6}
            fill="rgba(255,209,102,0.18)"
            stroke="#ffd166"
            strokeWidth={1}
            strokeDasharray="4 2"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {s.holes.map((h, i) => (
          <g key={i}>
            <circle
              cx={x(h.at)}
              cy={-h.y}
              r={h.d / 2}
              fill={h.far ? "none" : "#0b2f55"}
              stroke="#e0f2fe"
              strokeWidth={1.2}
              strokeDasharray={h.far ? "3 2" : undefined}
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={x(h.at)}
              y1={-h.y - h.d * 0.8}
              x2={x(h.at)}
              y2={-top}
              stroke="#7dd3fc"
              strokeOpacity={0.6}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}
        {chain.length > 2 &&
          chain
            .slice(1)
            .map((v, i) => <DimH key={i} x1={x(chain[i])} x2={x(v)} y={yChain} fs={fs * 0.85} label={measure(v - chain[i])} light colors={SCREEN_DIMS} />)}
        {at.map((v, i) => {
          const ty = yFrom + fs * 0.9;
          return (
            <g key={v}>
              <line
                x1={x(v)}
                y1={-top}
                x2={labelX[i]}
                y2={ty - fs * 0.5}
                stroke="#7dd3fc"
                strokeOpacity={0.6}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={labelX[i]}
                y={ty}
                fontSize={fs * 0.95}
                fill="#f0f9ff"
                textAnchor="start"
                dominantBaseline="central"
                transform={`rotate(90 ${labelX[i]} ${ty})`}
              >
                <tspan fontWeight={700}>{measure(v)}</tspan>
                <tspan fill="#7dd3fc"> {says[i]}</tspan>
              </text>
            </g>
          );
        })}
        <DimH
          x1={left}
          x2={right}
          y={yLong}
          fs={fs}
          label={`${toUnit(cut.longMm)}${cut.shortMm < cut.longMm - 0.5 ? ` ${tr("(unutra {0})", toUnit(cut.shortMm))}` : ""}`}
          colors={SCREEN_DIMS}
        />
        <DimV y1={top} y2={-top} x={left - gap * 0.7} fs={fs} label={measure(W)} colors={SCREEN_DIMS} />
        {angles[0] && (
          <text x={Math.max(corners[0][0], corners[3][0]) + fs * 0.6} y={fs * 1.2} fontSize={fs} fill="#ffd166">
            {angles[0]}
          </text>
        )}
        {angles[1] && (
          <text x={Math.min(corners[1][0], corners[2][0]) - fs * 0.6} y={fs * 1.2} fontSize={fs} fill="#ffd166" textAnchor="end">
            {angles[1]}
          </text>
        )}
      </svg>
      {(s.holes.length > 0 || fits.length > 0) && (
        <p className="border-t border-sky-200/15 px-3 py-1.5 text-xs text-sky-100/70">
          {s.holes.length > 0 && `${tr("Ispod su mere od kraja A, iznad razmaci.")} `}
          {s.holes.some((h) => h.far) && `${tr("Isprekidan krug: rupa izlazi sa druge strane.")} `}
          {fits.length > 0 && tr("Okov: {0}.", fits.join(", "))}
        </p>
      )}
    </figure>
  );
}
