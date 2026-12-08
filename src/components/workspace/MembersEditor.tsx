"use client";

import { useState } from "react";
import { faceSize, memberLength } from "@/lib/geometry";
import { number } from "@/lib/format";
import type { MemberDraft, ProfileLite, Vec3 } from "@/lib/types";
import { NumberField } from "./NumberField";
import { ProfileSelect } from "./ProfileSelect";

const AXES = ["X", "Y", "Z"] as const;

export function MembersEditor({
  members,
  profiles,
  onChange,
  readOnly,
  selected,
  onSelect,
}: {
  members: MemberDraft[];
  profiles: ProfileLite[];
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  readOnly: boolean;
  selected: number[];
  onSelect: (sel: number[]) => void;
}) {
  const defaultCode = profiles.find((p) => p.code === "KV-40x40x1.8")?.code ?? profiles[0]?.code ?? "";
  const [frame, setFrame] = useState({ w: 1000, h: 1000, profile: defaultCode, x: 0, y: 0, z: 0 });
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  const selSet = new Set(selected);

  const update = (i: number, patch: Partial<MemberDraft>, key?: string) => onChange(members.map((m, j) => (j === i ? { ...m, ...patch } : m)), key);
  const setCoord = (i: number, end: "a" | "b", axis: number, v: number) => {
    const p = [...members[i][end]] as Vec3;
    p[axis] = v;
    update(i, { [end]: p }, `row${i}:${end}${axis}`);
  };

  function addBar() {
    const last = members[members.length - 1];
    onChange([
      ...members,
      last
        ? { ...last, label: "Nova šipka", a: [...last.a] as Vec3, b: [...last.b] as Vec3 }
        : { group: "Delovi", label: "Nova šipka", profileCode: defaultCode, a: [0, 0, 0], b: [1000, 0, 0] },
    ]);
    onSelect([members.length]);
  }

  function addFrame() {
    const p = profiles.find((x) => x.code === frame.profile);
    if (!p) return;
    const f = faceSize(p);
    const { w, h, x, y, z } = frame;
    const group = `Ram ${w}×${h}`;
    onChange([
      ...members,
      { group, label: "Levi stub", profileCode: p.code, a: [x + f / 2, y, z], b: [x + f / 2, y + h, z] },
      { group, label: "Desni stub", profileCode: p.code, a: [x + w - f / 2, y, z], b: [x + w - f / 2, y + h, z] },
      { group, label: "Donja prečka", profileCode: p.code, a: [x + f, y + f / 2, z], b: [x + w - f, y + f / 2, z] },
      { group, label: "Gornja prečka", profileCode: p.code, a: [x + f, y + h - f / 2, z], b: [x + w - f, y + h - f / 2, z] },
    ]);
    onSelect([0, 1, 2, 3].map((k) => members.length + k));
  }

  const rowClass = (i: number) => `${selSet.has(i) ? "bg-spark-500/10" : "hover:bg-steel-850"} cursor-pointer`;
  const coord = (v: number) => number(Math.round(v * 10) / 10);

  return (
    <section className="card">
      <h2 className="card-title">Tabela delova</h2>
      <p className="mb-4 text-xs text-steel-400">
        Svaki deo je ravna šipka zadata krajnjim tačkama A i B (osa profila, u mm): X – širina, Y – visina, Z – dubina.
        {readOnly
          ? " Klik na red ga označava na crtežu. Za izmene klikni „Uredi crtež“ iznad."
          : " Izmene ovde se odmah vide na crtežu i ulaze u isto Sačuvaj / Otkaži."}
      </p>

      {!readOnly && (
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-lg bg-steel-850 p-3 sm:grid-cols-4 lg:grid-cols-7">
          <div className="col-span-2 text-xs font-semibold text-steel-300 sm:col-span-4 lg:col-span-7">Brzo dodavanje pravougaonog rama</div>
          <div>
            <label className="label">Širina</label>
            <NumberField value={frame.w} min={50} max={20000} unit="mm" onChange={(w) => setFrame({ ...frame, w })} />
          </div>
          <div>
            <label className="label">Visina</label>
            <NumberField value={frame.h} min={50} max={20000} unit="mm" onChange={(h) => setFrame({ ...frame, h })} />
          </div>
          <div className="col-span-2">
            <label className="label">Profil</label>
            <ProfileSelect profiles={profiles} value={frame.profile} onChange={(profile) => setFrame({ ...frame, profile })} />
          </div>
          <div>
            <label className="label">Početak X</label>
            <NumberField value={frame.x} onChange={(x) => setFrame({ ...frame, x })} />
          </div>
          <div>
            <label className="label">Početak Z</label>
            <NumberField value={frame.z} onChange={(z) => setFrame({ ...frame, z })} />
          </div>
          <div className="flex items-end">
            <button className="btn btn-ghost w-full" onClick={addFrame}>
              + Ram
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className={`table-base ${readOnly ? "min-w-[900px]" : "min-w-[1250px]"}`}>
          <thead>
            <tr>
              <th className="w-36">Grupa</th>
              <th className="w-40">Naziv</th>
              <th className="w-56">Profil</th>
              {AXES.map((a) => (
                <th key={`a${a}`} className="w-24">
                  A·{a}
                </th>
              ))}
              {AXES.map((a) => (
                <th key={`b${a}`} className="w-24">
                  B·{a}
                </th>
              ))}
              <th className="text-right">Dužina</th>
              {!readOnly && <th className="w-14" />}
            </tr>
          </thead>
          <tbody>
            {members.map((m, i) =>
              readOnly ? (
                <tr key={i} className={rowClass(i)} onClick={() => onSelect([i])}>
                  <td className="text-steel-300">{m.group}</td>
                  <td>{m.label}</td>
                  <td className="text-steel-300">{byCode.get(m.profileCode)?.name ?? m.profileCode}</td>
                  {(["a", "b"] as const).flatMap((end) =>
                    [0, 1, 2].map((axis) => (
                      <td key={`${end}${axis}`} className="font-mono text-xs tabular-nums text-steel-300">
                        {coord(m[end][axis])}
                      </td>
                    )),
                  )}
                  <td className="text-right font-mono tabular-nums">{number(memberLength(m))}</td>
                </tr>
              ) : (
                <tr key={i} className={selSet.has(i) ? "bg-spark-500/10" : ""} onFocusCapture={() => !selSet.has(i) && onSelect([i])}>
                  <td>
                    <input className="input" value={m.group} onChange={(e) => update(i, { group: e.target.value }, `row${i}:group`)} />
                  </td>
                  <td>
                    <input className="input" value={m.label} onChange={(e) => update(i, { label: e.target.value }, `row${i}:label`)} />
                  </td>
                  <td>
                    <ProfileSelect profiles={profiles} value={m.profileCode} onChange={(profileCode) => update(i, { profileCode })} />
                  </td>
                  {(["a", "b"] as const).flatMap((end) =>
                    [0, 1, 2].map((axis) => (
                      <td key={`${end}${axis}`}>
                        <NumberField value={m[end][axis]} onChange={(v) => setCoord(i, end, axis, v)} />
                      </td>
                    )),
                  )}
                  <td className="text-right font-mono tabular-nums">{number(memberLength(m))}</td>
                  <td className="whitespace-nowrap">
                    <button
                      className="mr-2 text-steel-400 hover:text-spark-300"
                      title="Dupliraj"
                      onClick={() => onChange([...members.slice(0, i + 1), { ...m, a: [...m.a] as Vec3, b: [...m.b] as Vec3 }, ...members.slice(i + 1)])}
                    >
                      ⧉
                    </button>
                    <button
                      className="text-steel-500 hover:text-red-400"
                      title="Ukloni"
                      onClick={() => {
                        onChange(members.filter((_, j) => j !== i));
                        onSelect([]);
                      }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {!readOnly && (
        <button className="btn btn-ghost mt-3" onClick={addBar}>
          + Dodaj šipku
        </button>
      )}
    </section>
  );
}
