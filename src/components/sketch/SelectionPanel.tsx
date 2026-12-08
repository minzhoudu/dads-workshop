"use client";

import { useState } from "react";
import { NumberField } from "@/components/workspace/NumberField";
import { ProfileSelect } from "@/components/workspace/ProfileSelect";
import { distance } from "@/lib/geometry";
import { number } from "@/lib/format";
import { cutSummary, describeCorner, makeButt, makeMiter, resolveCuts, type CornerInfo } from "@/lib/joints";
import { arrayCopies, mirrorCopies, rotate, setAngle, setLength, translate, type End, type ScreenDir } from "@/lib/sketch/ops";
import { angleOf, formatPoint, project, round1, worldDelta, type ViewDef } from "@/lib/sketch/views";
import type { MemberDraft, ProfileLite } from "@/lib/types";

interface Props {
  members: MemberDraft[];
  selected: number[];
  view: ViewDef;
  profiles: ProfileLite[];
  byCode: Map<string, ProfileLite>;
  editing: boolean;
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  onSelect: (sel: number[]) => void;
  onDelete: () => void;
  onDistribute: (axis: "h" | "v") => void;
  /** Copy (true) or move (false) the selection to the opposite side along the view's depth axis. */
  onOpposite: (copy: boolean) => void;
  onNewGroup: () => void;
  depthAxis: string;
}

export function SelectionPanel(props: Props) {
  const { selected, editing } = props;

  if (!selected.length) {
    return (
      <div className="mt-3 rounded-lg border border-steel-700 bg-steel-900/80 px-4 py-3 text-xs leading-relaxed text-steel-400">
        {editing ? (
          <>
            <b className="text-steel-200">Klik</b> na deo ga bira (Ctrl + klik dodaje još delova).{" "}
            <b className="text-steel-200">Prevuci pravougaonik</b> preko praznog prostora da izabereš više delova odjednom (bira sve što dodirne; sa Alt
            samo delove koji su ceo unutra). Crtež pomeraš srednjim točkićem ili sa Space + prevlačenje. <b className="text-steel-200">Povuci deo</b> da ga
            pomeriš, a <b className="text-steel-200">povuci narandžasti krug A ili B</b> da mu promeniš dužinu i ugao. Krajevi se sami lepe za krajeve i
            sredine drugih delova. <b className="text-steel-200">Izaberi dve šipke</b> koje se sastaju u uglu (ili ceo ram) da im spoj
            prebaciš u gerung ili sučeono. Pomoću <b className="text-steel-200">✏ Crtaj</b> dodaješ nove šipke: pritisni na početak, drži i vuci, pa pusti na kraju. <b className="text-steel-200">Strelice</b> pomeraju
            izabrane delove za 10 mm (Shift: 1 mm, Ctrl: 100 mm). Kad izabereš deo, <span className="text-pink-300">roze kote</span> pokazuju čist
            razmak do susednih delova, a <span className="text-green-300">zelene</span> znače da su razmaci jednaki. Pri pomeranju deo se sam
            „zalepi“ na jednak razmak. <b className="text-steel-200">📏 Meri</b> meri bilo koje dve tačke. Desni klik nudi raspoređivanje, grupe i
            prebacivanje na suprotnu stranu. Ctrl+Z poništava, Delete briše.
          </>
        ) : (
          <>
            Režim pregleda: ništa se ne može slučajno promeniti. Klikni deo da vidiš njegove mere i razmake do susednih delova, točkićem ili sa
            dva prsta zumiraš. Prevlačenjem pravougaonika biraš više delova odjednom (sve što dodirne; sa Alt samo ceo deo unutra), a crtež
            pomeraš srednjim točkićem ili sa Space + prevlačenje. Na telefonu jedan prst pomera stranu, a dva prsta pomeraju i zumiraju crtež.{" "}
            <b className="text-steel-200">📏 Meri</b> meri bilo koje dve tačke. Za
            izmene klikni <b className="text-steel-200">✎ Uredi crtež</b>.
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-steel-700 bg-steel-900/80 p-4">
      {selected.length === 1 ? <Single {...props} index={selected[0]} /> : <Multi {...props} />}
      {selected.length >= 2 && <Joints {...props} />}
      {editing && <CopyTools {...props} />}
    </div>
  );
}

function Single({ members, index, view, profiles, byCode, editing, onChange }: Props & { index: number }) {
  const [anchor, setAnchor] = useState<End>("a");
  const m = members[index];
  const len = distance(m.a, m.b);
  const cut = resolveCuts(members, byCode)[index];
  const cutText = cutSummary(cut);
  const pa = project(view, m.a);
  const pb = project(view, m.b);
  const flat = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) < 0.5;
  const ang = angleOf(pa, pb);
  const replace = (next: MemberDraft, key?: string) => onChange(members.map((x, j) => (j === index ? next : x)), key);
  const coords = (p: MemberDraft["a"]) => formatPoint(p, (v) => number(round1(v)));

  if (!editing) {
    return (
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        <Info label="Naziv" value={m.label} />
        <Info label="Grupa" value={m.group} />
        <Info label="Profil" value={byCode.get(m.profileCode)?.name ?? m.profileCode} />
        <Info label="Dužina sečenja" value={`${number(Math.round(cut.longMm))} mm`} strong />
        {cutText && <Info label="Krajevi" value={cutText} />}
        <Info label="Ugao u ovom pogledu" value={flat ? "upravan na pogled" : `${number(ang)}°`} />
        <Info label="Početak (A), mm" value={coords(m.a)} mono />
        <Info label="Kraj (B), mm" value={coords(m.b)} mono />
      </dl>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label className="label">Naziv</label>
        <input className="input" value={m.label} onChange={(e) => replace({ ...m, label: e.target.value }, `label${index}`)} />
      </div>
      <div>
        <label className="label">Grupa</label>
        <input className="input" value={m.group} onChange={(e) => replace({ ...m, group: e.target.value }, `group${index}`)} />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Profil</label>
        <ProfileSelect profiles={profiles} value={m.profileCode} onChange={(profileCode) => replace({ ...m, profileCode })} />
      </div>
      <div>
        <label className="label">{cutText ? "Dužina po sredini profila" : "Dužina sečenja"}</label>
        <NumberField value={round1(len)} min={1} max={30000} unit="mm" onChange={(v) => replace(setLength(m, v, anchor), `len${index}`)} />
        {cutText && (
          <div className="mt-1 text-xs text-spark-300">
            Seče se {number(Math.round(cut.longMm))} mm · {cutText}
          </div>
        )}
      </div>
      <div>
        <label className="label">Ugao (0° desno, 90° gore)</label>
        {flat ? (
          <div className="py-1.5 text-xs text-steel-400">Deo je upravan na ovaj pogled.</div>
        ) : (
          <NumberField value={ang} min={-360} max={360} unit="°" onChange={(v) => replace(setAngle(m, view, v, anchor), `ang${index}`)} />
        )}
      </div>
      <div>
        <label className="label">Kraj koji stoji u mestu</label>
        <div className="inline-flex overflow-hidden rounded-md border border-steel-600">
          {(["a", "b"] as const).map((e) => (
            <button
              key={e}
              className={`px-4 py-1.5 text-sm font-semibold ${anchor === e ? "bg-spark-500 text-steel-950" : "bg-steel-800 text-steel-300"}`}
              onClick={() => setAnchor(e)}
            >
              {e.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="label">Okreni oko kraja {anchor.toUpperCase()}</label>
        <div className="flex flex-wrap gap-1">
          {[
            [90, "⟲ 90°"],
            [-90, "⟳ 90°"],
            [45, "⟲ 45°"],
            [-45, "⟳ 45°"],
          ].map(([deg, label]) => (
            <button
              key={label}
              disabled={flat}
              className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs hover:border-steel-400 disabled:opacity-40"
              onClick={() => replace(rotate(m, view, Number(deg), anchor))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="text-xs text-steel-500 sm:col-span-2 lg:col-span-4">
        Početak A: <span className="font-mono">{coords(m.a)}</span> &nbsp;·&nbsp; Kraj B: <span className="font-mono">{coords(m.b)}</span> &nbsp;(mm: ↔ desno, ↕ gore, ⤢ dubina)
      </div>
    </div>
  );
}

function Multi({ members, selected, profiles, byCode, editing, onChange, onNewGroup }: Props) {
  const list = selected.map((i) => members[i]);
  const total = list.reduce((s, m) => s + distance(m.a, m.b), 0);
  const codes = new Set(list.map((m) => m.profileCode));
  const sameCode = codes.size === 1 ? list[0].profileCode : null;
  const groups = new Set(list.map((m) => m.group));
  const sameGroup = groups.size === 1 ? list[0].group : null;

  return (
    <div className="flex flex-wrap items-end gap-4">
      <div>
        <div className="label">Izabrano</div>
        <div className="text-sm font-semibold">
          {selected.length} delova · ukupno {number(Math.round(total))} mm
        </div>
      </div>
      {editing ? (
        <div className="w-64">
          <label className="label">Profil za sve izabrane</label>
          <ProfileSelect
            profiles={profiles}
            value={sameCode ?? ""}
            placeholder="— različiti profili —"
            onChange={(code) => {
              const set = new Set(selected);
              onChange(members.map((m, i) => (set.has(i) ? { ...m, profileCode: code } : m)));
            }}
          />
        </div>
      ) : (
        <div>
          <div className="label">Profil</div>
          <div className="text-sm">{sameCode ? (byCode.get(sameCode)?.name ?? sameCode) : "različiti"}</div>
        </div>
      )}
      <div>
        <div className="label">Grupa</div>
        <div className="flex items-center gap-2 text-sm">
          {sameGroup ?? `${groups.size} različite`}
          {editing && (
            <button className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400" onClick={onNewGroup}>
              Nova grupa…
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function CopyTools({ members, selected, view, byCode, onChange, onSelect, onDelete, onDistribute, onOpposite, depthAxis }: Props) {
  const [count, setCount] = useState(4);
  const [spacing, setSpacing] = useState(120);
  const [dir, setDir] = useState<ScreenDir>("right");
  const list = selected.map((i) => members[i]);
  const group = members[selected[0]]?.group;

  function append(copies: MemberDraft[], keepOriginals: boolean) {
    const start = members.length;
    onChange([...members, ...copies]);
    const added = copies.map((_, k) => start + k);
    onSelect(keepOriginals ? [...selected, ...added] : added);
  }

  const btn = "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400";

  return (
    <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-3 border-t border-steel-700 pt-3">
      <div className="flex flex-wrap gap-1.5">
        <button className={btn} title="Kopija pomerena 100 mm udesno" onClick={() => append(list.map((m) => translate(m, worldDelta(view, [100, 0]))), false)}>
          ⧉ Kopiraj
        </button>
        <button className={btn} title="Kopija u ogledalu, desno od izabranog" onClick={() => append(mirrorCopies(view, list, byCode, "h"), false)}>
          ⇋ Ogledalo levo-desno
        </button>
        <button className={btn} title="Kopija u ogledalu, iznad izabranog" onClick={() => append(mirrorCopies(view, list, byCode, "v"), false)}>
          ⇅ Ogledalo gore-dole
        </button>
        {group && (
          <button className={btn} onClick={() => onSelect(members.flatMap((m, i) => (m.group === group ? [i] : [])))}>
            Izaberi celu grupu „{group}“
          </button>
        )}
        <button
          className={btn}
          title={`Kopija na istom mestu sa suprotne strane predmeta (po pravcu: ${depthAxis}), npr. noga sa leve na desnu stranu stola`}
          onClick={() => onOpposite(true)}
        >
          ⇄ Kopiraj na suprotnu stranu
        </button>
      </div>

      {selected.length >= 3 && (
        <div className="flex flex-wrap gap-1.5">
          <button className={btn} title="Krajnji delovi ostaju, srednji se raspoređuju na jednake razmake" onClick={() => onDistribute("h")}>
            ⇹ Rasporedi ravnomerno ↔
          </button>
          <button className={btn} title="Krajnji delovi ostaju, srednji se raspoređuju na jednake razmake" onClick={() => onDistribute("v")}>
            ⇕ Rasporedi ravnomerno ↕
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-1.5">
        <div className="w-20">
          <label className="label">Još kom.</label>
          <NumberField value={count} min={1} max={200} onChange={setCount} />
        </div>
        <div className="w-28">
          <label className="label">Razmak</label>
          <NumberField value={spacing} min={1} max={20000} unit="mm" onChange={setSpacing} />
        </div>
        <div>
          <label className="label">Pravac</label>
          <select className="input" value={dir} onChange={(e) => setDir(e.target.value as ScreenDir)}>
            <option value="right">→ desno</option>
            <option value="left">← levo</option>
            <option value="up">↑ gore</option>
            <option value="down">↓ dole</option>
          </select>
        </div>
        <button className={btn} title="Npr. letvice ograde: izaberi jednu, pa napravi niz" onClick={() => append(arrayCopies(view, list, count, spacing, dir), true)}>
          Napravi niz
        </button>
      </div>

      <button className="btn btn-danger ml-auto py-1.5 text-xs" onClick={onDelete}>
        Obriši ({selected.length})
      </button>
    </div>
  );
}

/** Pairs of selected pieces that meet in a corner, as many as a frame of a few dozen pieces has. */
const MAX_JOINT_PIECES = 40;

/** Corner joints between the selected pieces: miter or butt, for one corner or every corner at once. */
function Joints({ members, selected, byCode, editing, onChange }: Props) {
  const [error, setError] = useState<{ for: string; text: string } | null>(null);
  if (selected.length > MAX_JOINT_PIECES) return null;
  const key = selected.join(",");

  const corners: { i: number; j: number; info: CornerInfo }[] = [];
  let reason = "";
  for (let p = 0; p < selected.length; p++) {
    for (let q = p + 1; q < selected.length; q++) {
      const info = describeCorner(members, selected[p], selected[q], byCode);
      if ("error" in info) reason = info.error;
      else corners.push({ i: selected[p], j: selected[q], info });
    }
  }
  if (!corners.length) {
    return selected.length === 2 ? <p className="mt-3 border-t border-steel-800 pt-3 text-xs text-steel-500">Spoj: {reason}</p> : null;
  }

  type Corner = (typeof corners)[number];
  const name = (i: number) => members[i].label || `deo ${i + 1}`;
  /** For "all butt": the more upright piece runs through, as stiles do on a gate; otherwise the longer one. */
  const throughOf = (i: number, j: number) => {
    const up = (k: number) => {
      const m = members[k];
      return Math.abs(m.b[1] - m.a[1]) / (distance(m.a, m.b) || 1);
    };
    if (Math.abs(up(i) - up(j)) > 0.01) return up(i) > up(j) ? i : j;
    return distance(members[i].a, members[i].b) >= distance(members[j].a, members[j].b) ? i : j;
  };
  const apply = (list: Corner[], join: (ms: MemberDraft[], c: Corner) => MemberDraft[] | { error: string }) => {
    let next = members;
    for (const c of list) {
      const r = join(next, c);
      if ("error" in r) {
        setError({ for: key, text: `${name(c.i)} + ${name(c.j)}: ${r.error}` });
        return;
      }
      next = r;
    }
    setError(null);
    onChange(next);
  };
  const toMiter = (ms: MemberDraft[], c: Corner) => makeMiter(ms, c.i, c.j, byCode);
  const toButt = (through?: number) => (ms: MemberDraft[], c: Corner) => makeButt(ms, c.i, c.j, through ?? throughOf(c.i, c.j), byCode);
  const square = (c: Corner) => Math.abs(c.info.angle - 90) < 10;
  const btn = (active: boolean) =>
    `rounded-md border px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${active ? "border-spark-500 bg-spark-500/20 text-spark-200" : "border-steel-600 bg-steel-800 text-steel-300 hover:border-steel-400"}`;
  const err = error?.for === key ? error.text : null;

  if (corners.length === 1 && selected.length === 2) {
    const c = corners[0];
    const miterAngle = number(Math.round((90 - c.info.angle / 2) * 10) / 10);
    const now =
      c.info.kind === "miter"
        ? `gerung ${miterAngle}° na oba dela`
        : c.info.kind === "butt" && c.info.through !== null
          ? `sučeono, ${name(c.info.through)} prolazi`
          : "krajevi se ne poklapaju";
    return (
      <div className="mt-3 border-t border-steel-800 pt-3">
        <div className="label">
          Spoj u uglu od {number(Math.round(c.info.angle))}° · sada: {now}
        </div>
        {editing && (
          <div className="flex flex-wrap gap-1.5">
            <button className={btn(c.info.kind === "miter")} onClick={() => apply([c], toMiter)} title="Oba dela se seku pod uglom i sastaju po dijagonali">
              ◸ Gerung {miterAngle}°
            </button>
            {[c.i, c.j].map((t) => (
              <button
                key={t}
                disabled={!square(c)}
                className={btn(c.info.kind === "butt" && c.info.through === t)}
                onClick={() => apply([c], toButt(t))}
                title={square(c) ? "Ravan rez; jedan deo ide do kraja, drugi se naslanja na njega" : "Sučeono samo za ugao od 90°"}
              >
                ┗ Sučeono – {name(t)} prolazi
              </button>
            ))}
          </div>
        )}
        {err && <p className="mt-2 text-xs text-red-400">{err}</p>}
      </div>
    );
  }

  const mitered = corners.filter((c) => c.info.kind === "miter").length;
  return (
    <div className="mt-3 border-t border-steel-800 pt-3">
      <div className="label">
        Uglova između izabranih: {corners.length} · u gerungu {mitered}, sučeono {corners.filter((c) => c.info.kind === "butt").length}
      </div>
      {editing && (
        <div className="flex flex-wrap gap-1.5">
          <button className={btn(mitered === corners.length)} onClick={() => apply(corners, toMiter)}>
            ◸ Svi uglovi u gerung
          </button>
          <button
            disabled={!corners.every(square)}
            className={btn(false)}
            onClick={() => apply(corners, toButt())}
            title={corners.every(square) ? "Uspravni delovi prolaze, ostali se naslanjaju na njih" : "Sučeono samo za uglove od 90°"}
          >
            ┗ Svi uglovi sučeono
          </button>
        </div>
      )}
      {err && <p className="mt-2 text-xs text-red-400">{err}</p>}
    </div>
  );
}

function Info({ label, value, strong, mono }: { label: string; value: string; strong?: boolean; mono?: boolean }) {
  return (
    <div className={mono ? "col-span-2" : ""}>
      <dt className="text-xs text-steel-500">{label}</dt>
      <dd className={`${strong ? "font-semibold text-spark-300" : ""} ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}
