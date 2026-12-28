"use client";

import { key, tr } from "@/lib/i18n";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { NumberField } from "@/components/workspace/NumberField";
import { ProfileSelect } from "@/components/workspace/ProfileSelect";
import { distance } from "@/lib/geometry";
import { toUnit } from "@/lib/format";
import { MAX_COORD, MAX_LABEL } from "@/lib/limits";
import { AXIS_ARROWS, formatPoint, pointAt, roundVec, VIEWS, type P2, type ViewDef } from "@/lib/sketch/views";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";

const AXIS_WORDS = [key("desno"), key("gore"), key("dubina")];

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
  from = VIEWS[0],
  profiles,
  defaultProfile,
  nextLabel,
  onAdd,
  onClose,
}: {
  /** Where end A starts, to be changed in the dialog. */
  start: Vec3;
  /** The side the angle is seen from at first. */
  from?: ViewDef;
  profiles: ProfileLite[];
  defaultProfile: string;
  nextLabel: string;
  onAdd: (m: MemberDraft) => void;
  onClose: () => void;
}) {
  const startA = roundVec(start);
  const [view, setView] = useState(from);
  const [label, setLabel] = useState(nextLabel);
  const [profileCode, setProfileCode] = useState(defaultProfile);
  const [mode, setMode] = useState<"polar" | "coords">("polar");
  const [a, setA] = useState<Vec3>(startA);
  const [length, setLength] = useState(1000);
  const [angle, setAngle] = useState(0);
  const [b, setB] = useState<Vec3>(() => endFrom(startA, 1000, 0));

  /** End point from start, length and angle, in the plane seen from the chosen side. */
  function endFrom(p: Vec3, len: number, deg: number): Vec3 {
    const s: P2 = [p[view.u], view.flipV ? -p[view.v] : p[view.v]];
    const t = (deg * Math.PI) / 180;
    return roundVec(pointAt(view, [s[0] + len * Math.cos(t), s[1] - len * Math.sin(t)], p[view.depth]));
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
    onAdd({ group: "", label: label.trim() || nextLabel, profileCode, a: roundVec(a), b: roundVec(end) });
  }

  const setCoord = (which: "a" | "b", axis: number, v: number) => {
    const set = which === "a" ? setA : setB;
    set((p) => {
      const out = [...p] as Vec3;
      out[axis] = v;
      return out;
    });
  };

  const fmt = (p: Vec3) => formatPoint(p, (v) => toUnit(v));

  return (
    <Modal label={tr("Dodaj šipku po merama")} className="max-w-xl" onClose={onClose} onSubmit={submit}>
      <h2 className="card-title">{tr("Dodaj šipku po merama")}</h2>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="label">{tr("Naziv")}</span>
          <input className="input" autoFocus maxLength={MAX_LABEL} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">{tr("Profil")}</span>
          <ProfileSelect profiles={profiles} value={profileCode} onChange={setProfileCode} />
        </label>
      </div>

      <div className="mt-4 inline-flex overflow-hidden rounded-md border border-steel-600">
        {(
          [
            ["polar", tr("Početak, dužina i ugao")],
            ["coords", tr("Koordinate krajeva")],
          ] as const
        ).map(([key, text]) => (
          <button
            type="button"
            key={key}
            className={`px-3 py-1.5 text-xs font-semibold ${mode === key ? "bg-steel-600 text-steel-100" : "bg-steel-800 text-steel-400 hover:text-steel-200"}`}
            onClick={() => switchMode(key)}
          >
            {text}
          </button>
        ))}
      </div>

      <div className="mt-3">
        <div className="label">{tr("Početak šipke (A), mm: ↔ desno · ↕ gore · ⤢ dubina")}</div>
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((axis) => (
            <NumberField
              key={axis}
              label={tr("Početak, {0}", tr(AXIS_WORDS[axis]))}
              min={-MAX_COORD}
              max={MAX_COORD}
              value={a[axis]}
              unit={AXIS_ARROWS[axis]}
              onChange={(v) => setCoord("a", axis, v)}
            />
          ))}
        </div>
      </div>

      {mode === "polar" ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">{tr("Dužina sečenja")}</span>
            <NumberField value={length} min={1} max={30000} unit="mm" onChange={setLength} />
          </label>
          <div>
            <label className="flex items-center justify-between gap-2">
              <span className="label">{tr("Ugao (0° desno, 90° gore)")}</span>
              <select
                className="mb-1 rounded bg-steel-800 px-1 py-0.5 text-[11px] text-steel-200"
                aria-label={tr("Gledano")}
                value={view.key}
                onChange={(e) => setView(VIEWS.find((v) => v.key === e.target.value) ?? VIEWS[0])}
              >
                {VIEWS.map((v) => (
                  <option key={v.key} value={v.key}>
                    {tr("gledano {0}", v.short.toLowerCase())}
                  </option>
                ))}
              </select>
            </label>
            <NumberField value={angle} min={-360} max={360} unit="°" onChange={setAngle} />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {ANGLES.map(([deg, arrow]) => (
                <button
                  type="button"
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
          <div className="label">{tr("Kraj šipke (B), mm: ↔ desno · ↕ gore · ⤢ dubina")}</div>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((axis) => (
              <NumberField
                key={axis}
                label={tr("Kraj, {0}", tr(AXIS_WORDS[axis]))}
                min={-MAX_COORD}
                max={MAX_COORD}
                value={b[axis]}
                unit={AXIS_ARROWS[axis]}
                onChange={(v) => setCoord("b", axis, v)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 rounded-md bg-steel-850 px-3 py-2 text-xs text-steel-300">
        {tr("Kraj B:")} <span className="font-mono">{fmt(end)}</span>
        <br />
        {tr("Dužina sečenja:")} <b className="text-spark-300">{tr("{0} mm", toUnit(realLength))}</b>
        {!valid && <span className="ml-2 text-red-400">{tr("Krajevi A i B moraju biti različiti.")}</span>}
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {tr("Otkaži")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={!valid}>
          {tr("Dodaj")}
        </button>
      </div>
    </Modal>
  );
}
