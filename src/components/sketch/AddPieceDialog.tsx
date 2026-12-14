"use client";

import { useState } from "react";
import { NumberField } from "@/components/workspace/NumberField";
import { ProfileSelect } from "@/components/workspace/ProfileSelect";
import { distance } from "@/lib/geometry";
import { number } from "@/lib/format";
import { AXIS_ARROWS, formatPoint, pointAt, round1, roundVec, VIEWS, type P2 } from "@/lib/sketch/views";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";

const ANGLES: [number, string][] = [
  [0, "→"],
  [90, "↑"],
  [180, "←"],
  [270, "↓"],
  [45, "↗"],
  [135, "↖"],
];

/** Dialog for adding one piece by typing its values: start point plus length and angle, or both end points. */
export function AddPieceDialog({
  start,
  profiles,
  defaultProfile,
  defaultGroup,
  nextLabel,
  onAdd,
  onClose,
}: {
  /** Where end A starts, to be changed in the dialog. */
  start: Vec3;
  profiles: ProfileLite[];
  defaultProfile: string;
  defaultGroup: string;
  nextLabel: string;
  onAdd: (m: MemberDraft) => void;
  onClose: () => void;
}) {
  const startA = roundVec(start);
  const [view, setView] = useState(VIEWS[0]);
  const [label, setLabel] = useState(nextLabel);
  const [group, setGroup] = useState(defaultGroup);
  const [profileCode, setProfileCode] = useState(defaultProfile);
  const [mode, setMode] = useState<"polar" | "coords">("polar");
  const [a, setA] = useState<Vec3>(startA);
  const [length, setLength] = useState(1000);
  const [angle, setAngle] = useState(0);
  const [b, setB] = useState<Vec3>(() => endFrom(startA, 1000, 0));

  /** End point from start, length and angle, in the plane seen from the chosen side. */
  function endFrom(from: Vec3, len: number, deg: number): Vec3 {
    const s: P2 = [from[view.u], view.flipV ? -from[view.v] : from[view.v]];
    const t = (deg * Math.PI) / 180;
    return roundVec(pointAt(view, [s[0] + len * Math.cos(t), s[1] - len * Math.sin(t)], from[view.depth]));
  }

  const end = mode === "polar" ? endFrom(a, length, angle) : b;
  const realLength = distance(a, end);
  const valid = realLength >= 1 && !!profileCode;

  function switchMode(next: "polar" | "coords") {
    if (next === "coords") setB(endFrom(a, length, angle));
    setMode(next);
  }

  function submit() {
    if (!valid) return;
    onAdd({ group: group.trim() || "Delovi", label: label.trim() || nextLabel, profileCode, a: roundVec(a), b: roundVec(end) });
  }

  const setCoord = (which: "a" | "b", axis: number, v: number) => {
    const set = which === "a" ? setA : setB;
    set((p) => {
      const out = [...p] as Vec3;
      out[axis] = v;
      return out;
    });
  };

  const fmt = (p: Vec3) => formatPoint(p, (v) => number(round1(v)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
        if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "SELECT") submit();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Dodaj deo" className="card max-h-[90vh] w-full max-w-xl overflow-y-auto shadow-2xl">
        <h2 className="card-title">Dodaj deo</h2>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Naziv</label>
            <input className="input" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div>
            <label className="label">Grupa</label>
            <input className="input" value={group} onChange={(e) => setGroup(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Profil</label>
            <ProfileSelect profiles={profiles} value={profileCode} onChange={setProfileCode} />
          </div>
        </div>

        <div className="mt-4 inline-flex overflow-hidden rounded-md border border-steel-600">
          {(
            [
              ["polar", "Početak, dužina i ugao"],
              ["coords", "Koordinate krajeva"],
            ] as const
          ).map(([key, text]) => (
            <button
              key={key}
              className={`px-3 py-1.5 text-xs font-semibold ${mode === key ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
              onClick={() => switchMode(key)}
            >
              {text}
            </button>
          ))}
        </div>

        <div className="mt-3">
          <div className="label">Početak šipke (A), mm: ↔ desno · ↕ gore · ⤢ dubina</div>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((axis) => (
              <NumberField key={axis} value={a[axis]} unit={AXIS_ARROWS[axis]} onChange={(v) => setCoord("a", axis, v)} />
            ))}
          </div>
        </div>

        {mode === "polar" ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Dužina sečenja</label>
              <NumberField value={length} min={1} max={30000} unit="mm" onChange={setLength} />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="label">Ugao (0° desno, 90° gore)</label>
                <select className="mb-1 rounded bg-steel-800 px-1 py-0.5 text-[11px] text-steel-200" aria-label="Gledano" value={view.key} onChange={(e) => setView(VIEWS.find((v) => v.key === e.target.value) ?? VIEWS[0])}>
                  {VIEWS.map((v) => (
                    <option key={v.key} value={v.key}>
                      gledano {v.short.toLowerCase()}
                    </option>
                  ))}
                </select>
              </div>
              <NumberField value={angle} min={-360} max={360} unit="°" onChange={setAngle} />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {ANGLES.map(([deg, arrow]) => (
                  <button
                    key={deg}
                    title={`${deg}°`}
                    className={`h-7 w-8 rounded-md border text-sm ${angle === deg ? "border-spark-500 bg-spark-500/20 text-spark-200" : "border-steel-600 bg-steel-800 text-steel-300 hover:border-steel-400"}`}
                    onClick={() => setAngle(deg)}
                  >
                    {arrow}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <div className="label">Kraj šipke (B), mm: ↔ desno · ↕ gore · ⤢ dubina</div>
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((axis) => (
                <NumberField key={axis} value={b[axis]} unit={AXIS_ARROWS[axis]} onChange={(v) => setCoord("b", axis, v)} />
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 rounded-md bg-steel-850 px-3 py-2 text-xs text-steel-300">
          Kraj B: <span className="font-mono">{fmt(end)}</span>
          <br />
          Dužina sečenja: <b className="text-spark-300">{number(Math.round(realLength))} mm</b>
          {!valid && <span className="ml-2 text-red-400">Krajevi A i B moraju biti različiti.</span>}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>
            Otkaži
          </button>
          <button className="btn btn-primary" disabled={!valid} onClick={submit}>
            Dodaj
          </button>
        </div>
      </div>
    </div>
  );
}
