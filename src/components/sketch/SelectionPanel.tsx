"use client";

import { tr } from "@/lib/i18n";
import { type ReactNode, useState } from "react";
import { NumberField } from "@/components/workspace/NumberField";
import { ProfileSelect } from "@/components/workspace/ProfileSelect";
import { distance } from "@/lib/geometry";
import { number, plural, toUnit } from "@/lib/format";
import { MAX_LABEL } from "@/lib/limits";
import { MAX_JOINT_PIECES, cornersAmong, cutSummary, makeButt, makeButts, makeMiter, makeMiters, resolveCuts, type Corner } from "@/lib/joints";
import { LEAN_NONE, LEAN_TITLE, buttNote, canLean, leanSelection } from "./jointMenu";
import { MeasureRows } from "@/components/viewer3d/MeasureRows";
import { canTurn, lieWord, setLength, type End } from "@/lib/sketch/ops";
import { angleOf, formatPoint, project, round1, type ViewDef } from "@/lib/sketch/views";
import { sectionPicture } from "@/lib/sketch/section2d";
import { pathTitle } from "@/lib/assembly";
import type { MemberDraft, ProfileLite } from "@/lib/types";

interface Props {
  members: MemberDraft[];
  selected: number[];
  profiles: ProfileLite[];
  byCode: Map<string, ProfileLite>;
  editing: boolean;
  onChange: (members: MemberDraft[], mergeKey?: string) => void;
  onDelete: () => void;
  /** Opens the menu of everything that can be done with the selection, at a point of the window. */
  onMenu?: (at: { x: number; y: number }) => void;
  /** Opens the holes window for the selection. */
  onHoles?: () => void;
  /** Opens the hardware window for the selection. */
  onFittings?: () => void;
  /** In 3D, the pieces measured with nothing selected: the whole model, or the open assembly. The 2D drawing has its measures on it. */
  scope?: number[];
  /** In 2D, the view the bar's angle is read in, and how to turn it there about the end that stays. */
  turn?: { view: ViewDef; by: (index: number, deg: number, anchor: End) => void };
  /** What else can be done with the selection, before the button that deletes it. */
  tools?: ReactNode;
  /** How to use the view, shown while nothing is selected. */
  help?: ReactNode;
}

/** The panel under the 3D view and the 2D drawing: what is selected, its measures, joints, holes and hardware. */
export function SelectionPanel(props: Props) {
  const { members, selected, editing } = props;
  const holes = selected.reduce((sum, i) => sum + (members[i]?.holes?.length ?? 0), 0);
  const fittings = selected.reduce((sum, i) => sum + (members[i]?.fittings?.length ?? 0), 0);

  const measures = props.scope && (
    <MeasureRows members={members} selected={selected} byCode={props.byCode} editing={editing} scope={props.scope} onChange={props.onChange} />
  );

  if (!selected.length) {
    return (
      <div className="rounded-lg border border-steel-700 bg-steel-900/80 px-4 py-3 text-xs leading-relaxed text-steel-400">
        {measures}
        {props.help ?? (
          <p className={members.length ? "mt-2.5" : ""}>
            <b className="text-steel-200">{tr("Klik")}</b> {tr("bira deo ili ceo sklop,")} <b className="text-steel-200">{tr("dupli klik")}</b>{" "}
            {tr("ulazi dublje: u sklop, pa na jednu stranu šipke.")} <b className="text-steel-200">{tr("Ctrl + klik")}</b> {tr("dodaje još delova, a")}{" "}
            <b className="text-steel-200">{tr("Shift + prevlačenje")}</b> {tr("(ili alat Okvir) bira sve što pravougaonik dodirne.")}{" "}
            <b className="text-steel-200">{tr("Desni klik")}</b> {tr("nudi sve što se sa delom može.")}
            {!editing && (
              <>
                {" "}
                {tr("Za izmene klikni")} <b className="text-steel-200">{tr("✎ Uredi")}</b>.
              </>
            )}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-steel-700 bg-steel-900/80 p-4">
      {selected.length === 1 ? <Single {...props} index={selected[0]} /> : <Multi {...props} />}
      {measures && <div className="mt-4 border-t border-steel-800 pt-3">{measures}</div>}
      {selected.length >= 2 && <Joints {...props} />}
      <CountLine
        title={tr("Rupe")}
        text={
          holes ? `${holes} ${plural(holes, "rupa", "rupe", "rupa")}` : selected.length === 1 ? tr("Ovaj deo nema rupa.") : tr("Izabrani delovi nemaju rupa.")
        }
        count={holes}
        open={editing ? props.onHoles : undefined}
        button={tr("Rupe…")}
      />
      <CountLine
        title={tr("Okov")}
        text={
          fittings
            ? `${fittings} ${plural(fittings, "komad", "komada", "komada")}`
            : selected.length === 1
              ? tr("Na ovom delu nema okova.")
              : tr("Na izabranim delovima nema okova.")
        }
        count={fittings}
        open={editing ? props.onFittings : undefined}
        button={tr("Okov…")}
      />
      {(props.onMenu || editing) && (
        <div className={`mt-4 flex flex-wrap border-t border-steel-700 pt-3 ${props.tools ? "items-end gap-x-5 gap-y-3" : "items-center gap-2"}`}>
          {props.onMenu && (
            <button
              className="btn btn-ghost py-1.5 text-xs"
              title={tr("Isto što i desni klik na deo")}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                props.onMenu?.({ x: r.left, y: r.top });
              }}
            >
              {tr("☰ Sve radnje…")}
            </button>
          )}
          {props.tools}
          {editing && (
            <button className="btn btn-danger ml-auto py-1.5 text-xs" onClick={props.onDelete}>
              {tr("Obriši ({0})", selected.length)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Holes or hardware under the selection: how many, and the button that opens their window (while editing). */
function CountLine({ title, text, count, open, button }: { title: string; text: string; count: number; open?: () => void; button: string }) {
  if (!count && !open) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-steel-700 pt-3">
      <div className="text-xs font-bold uppercase tracking-wide text-spark-400">{title}</div>
      <div className="text-xs text-steel-400">{text}</div>
      {open && (
        <button className="rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1 text-xs font-semibold hover:border-steel-400" onClick={open}>
          {count ? button : `+ ${button}`}
        </button>
      )}
    </div>
  );
}

/** Whether the section can lean about its axis: anything but a round tube or bar. */
function canRoll(profile: ProfileLite | undefined): boolean {
  return !!profile && profile.kind !== "round_tube" && profile.kind !== "round_bar";
}

/** The piece with its section leaning `deg` degrees; 0 drops the field. */
function withRoll(m: MemberDraft, deg: number): MemberDraft {
  const next: MemberDraft = { ...m, roll: deg };
  if (!deg) delete next.roll;
  return next;
}

function Single({ members, index, profiles, byCode, editing, onChange, turn }: Props & { index: number }) {
  const [anchor, setAnchor] = useState<End>("a");
  const m = members[index];
  const len = distance(m.a, m.b);
  const cut = resolveCuts(members, byCode)[index];
  const cutText = cutSummary(cut);
  const replace = (next: MemberDraft, key?: string) =>
    onChange(
      members.map((x, j) => (j === index ? next : x)),
      key,
    );
  const coords = (p: MemberDraft["a"]) => formatPoint(p, (v) => toUnit(v));
  const turnable = canTurn(byCode.get(m.profileCode));
  const rollable = canRoll(byCode.get(m.profileCode));
  const pa = turn && project(turn.view, m.a);
  const pb = turn && project(turn.view, m.b);
  /** The bar's angle in the 2D view; null when it is seen end-on. */
  const angle = pa && pb && Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) >= 0.5 ? angleOf(pa, pb) : null;

  if (!editing) {
    return (
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        <Info label={tr("Naziv")} value={m.label} />
        <Info label={tr("Sklop")} value={m.assembly ? pathTitle(m.assembly) : tr("samostalan deo")} />
        <Info label={tr("Profil")} value={byCode.get(m.profileCode)?.name ?? m.profileCode} />
        {(turnable || (rollable && !!m.roll)) && <Info label={tr("Profil stoji")} value={lieWord(m)} />}
        <Info label={tr("Dužina sečenja")} value={tr("{0} mm", toUnit(cut.longMm))} strong />
        {cutText && <Info label={tr("Krajevi")} value={cutText} />}
        {turn && <Info label={tr("Ugao u ovom pogledu")} value={angle === null ? tr("upravan na pogled") : `${number(angle, angle % 1 ? 1 : 0)}°`} />}
        <Info label={tr("Početak (A), mm")} value={coords(m.a)} mono />
        <Info label={tr("Kraj (B), mm")} value={coords(m.b)} mono />
      </dl>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="block">
        <span className="label">{tr("Naziv")}</span>
        <input className="input" maxLength={MAX_LABEL} value={m.label} onChange={(e) => replace({ ...m, label: e.target.value }, `label${index}`)} />
      </label>
      <div>
        <div className="label">{tr("Sklop")}</div>
        <div className="py-2 text-sm text-steel-300">{m.assembly ? pathTitle(m.assembly) : tr("samostalan deo")}</div>
      </div>
      <div className="sm:col-span-2">
        <label className="block">
          <span className="label">{tr("Profil")}</span>
          <ProfileSelect profiles={profiles} value={m.profileCode} onChange={(profileCode) => replace({ ...m, profileCode })} />
        </label>
        {rollable && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-steel-300">
            {turnable && (
              <>
                {tr("Stoji: {0}", lieWord(m))}
                <button
                  className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400"
                  onClick={() => replace({ ...m, turned: !m.turned })}
                  title={tr("Okreće cev oko njene ose: uspravna postaje položena i obrnuto. Osa i dužina ostaju iste.")}
                >
                  {tr("⤾ Okreni profil 90°")}
                </button>
              </>
            )}
            <span className="flex items-center gap-1.5" title={tr("Nagib profila oko njegove ose, u stepenima (podrožnica nagnuta kao krov)")}>
              {tr("Nagib")}
              <span className="w-24">
                <NumberField
                  label={tr("Nagib profila")}
                  value={m.roll ?? 0}
                  min={-180}
                  max={180}
                  unit="°"
                  onChange={(v) => replace(withRoll(m, v), `roll${index}`)}
                />
              </span>
            </span>
            <button
              className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => leanSelection(members, [index], byCode, onChange)}
              disabled={!canLean(members, [index], byCode)}
              title={canLean(members, [index], byCode) ? tr(LEAN_TITLE) : tr(LEAN_NONE)}
            >
              {tr("⟋ Nasloni na šipku ispod")}
            </button>
            <SectionThumb m={m} profile={byCode.get(m.profileCode)} />
          </div>
        )}
      </div>
      <div>
        <label className="label">{cutText ? tr("Dužina po sredini profila") : tr("Dužina sečenja")}</label>
        <NumberField
          key={index}
          late
          label={tr("Dužina")}
          value={round1(len)}
          min={1}
          max={30000}
          unit="mm"
          onChange={(v) => replace(setLength(m, v, anchor), `len${index}`)}
        />
        {cutText && <div className="mt-1 text-xs text-spark-300">{tr("Seče se {0} mm · {1}", toUnit(cut.longMm), cutText)}</div>}
      </div>
      {turn && (
        <div>
          <span className="label">{tr("Ugao (0° desno, 90° gore)")}</span>
          {angle === null ? (
            <div className="py-1.5 text-xs text-steel-400">{tr("Deo je upravan na ovaj pogled.")}</div>
          ) : (
            <NumberField
              key={`${index}${turn.view.key}`}
              late
              label={tr("Ugao")}
              value={angle}
              min={-360}
              max={360}
              unit="°"
              onChange={(v) => turn.by(index, v - angle, anchor)}
            />
          )}
        </div>
      )}
      <div>
        <label className="label">{tr("Kraj koji stoji u mestu")}</label>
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
      {turn && (
        <div>
          <span className="label">{tr("Okreni oko kraja {0}", anchor.toUpperCase())}</span>
          <div className="flex flex-wrap gap-1">
            {[90, -90, 45, -45].map((deg) => (
              <button
                key={deg}
                disabled={angle === null}
                className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs hover:border-steel-400 disabled:opacity-40"
                onClick={() => turn.by(index, deg, anchor)}
              >
                {deg > 0 ? "⟲" : "⟳"} {Math.abs(deg)}°
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="text-xs text-steel-500 sm:col-span-2 lg:col-span-4">
        {tr("Početak A:")} <span className="font-mono">{coords(m.a)}</span> {tr("·  Kraj B:")} <span className="font-mono">{coords(m.b)}</span>{" "}
        {tr("(mm: ↔ desno, ↕ gore, ⤢ dubina)")}
      </div>
    </div>
  );
}

/** Which end of each chosen piece stays put when they all get one length. */
type Keep = "top" | "bottom" | End;
const KEEP_WORDS: Record<Keep, string> = {
  get top() {
    return tr("gornji kraj");
  },
  get bottom() {
    return tr("donji kraj");
  },
  get a() {
    return tr("kraj A");
  },
  get b() {
    return tr("kraj B");
  },
};

/** The end of `m` that stays: by height, or A for a piece that lies level. */
function keptEnd(m: MemberDraft, keep: Keep): End {
  if (keep === "a" || keep === "b") return keep;
  if (Math.abs(m.a[1] - m.b[1]) < 1) return "a";
  return m.a[1] > m.b[1] === (keep === "top") ? "a" : "b";
}

function Multi({ members, selected, profiles, byCode, editing, onChange }: Props) {
  const list = selected.map((i) => members[i]);
  const [keep, setKeep] = useState<Keep>("top");
  const lengths = list.map((m) => round1(distance(m.a, m.b)));
  const sameLength = lengths.every((l) => l === lengths[0]);
  const total = list.reduce((s, m) => s + distance(m.a, m.b), 0);
  const codes = new Set(list.map((m) => m.profileCode));
  const sameCode = codes.size === 1 ? list[0].profileCode : null;
  const turnable = selected.filter((i) => canTurn(byCode.get(members[i].profileCode)));
  const lies = new Set(turnable.map((i) => lieWord(members[i])));
  const rollable = selected.filter((i) => canRoll(byCode.get(members[i].profileCode)));

  return (
    <div className="flex flex-wrap items-end gap-4">
      <div>
        <div className="label">{tr("Izabrano")}</div>
        <div className="text-sm font-semibold">{tr("{0} delova · ukupno {1} mm", selected.length, toUnit(total))}</div>
      </div>
      {editing ? (
        <label className="block w-64">
          <span className="label">{tr("Profil za sve izabrane")}</span>
          <ProfileSelect
            profiles={profiles}
            value={sameCode ?? ""}
            placeholder={tr("— različiti profili —")}
            onChange={(code) => {
              const set = new Set(selected);
              onChange(members.map((m, i) => (set.has(i) ? { ...m, profileCode: code } : m)));
            }}
          />
        </label>
      ) : (
        <div>
          <div className="label">{tr("Profil")}</div>
          <div className="text-sm">{sameCode ? (byCode.get(sameCode)?.name ?? sameCode) : tr("različiti")}</div>
        </div>
      )}
      {editing && (
        <div className="flex items-end gap-2">
          <label className="block w-36">
            <span className="label">{tr("Dužina za sve")}</span>
            <NumberField
              key={selected.join(",")}
              late
              label={tr("Dužina za sve izabrane")}
              value={lengths[0]}
              mixed={!sameLength}
              min={1}
              max={30000}
              unit="mm"
              onChange={(v) => {
                const set = new Set(selected);
                onChange(members.map((m, i) => (set.has(i) ? setLength(m, v, keptEnd(m, keep)) : m)));
              }}
            />
          </label>
          <label className="block">
            <span className="label">{tr("U mestu stoji")}</span>
            <select
              className="input"
              value={keep}
              onChange={(e) => setKeep(e.target.value as Keep)}
              title={tr("Koji kraj svake izabrane šipke ostaje gde jeste; pomera se drugi. Kod vodoravnih šipki „gornji“ i „donji“ znače kraj A.")}
            >
              {(Object.keys(KEEP_WORDS) as Keep[]).map((k) => (
                <option key={k} value={k}>
                  {KEEP_WORDS[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {turnable.length > 0 && (
        <div>
          <div className="label">{tr("Profil stoji")}</div>
          <div className="flex items-center gap-2 text-sm">
            {lies.size === 1 ? [...lies][0] : tr("različito")}
            {editing && (
              <button
                className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400"
                onClick={() => {
                  const set = new Set(turnable);
                  onChange(members.map((m, i) => (set.has(i) ? { ...m, turned: !m.turned } : m)));
                }}
                title={tr("Svaka izabrana pravougaona cev se okreće oko svoje ose: uspravna postaje položena i obrnuto")}
              >
                {tr("⤾ Okreni profil 90°{0}", turnable.length > 1 ? ` (${turnable.length})` : "")}
              </button>
            )}
          </div>
        </div>
      )}
      {editing && rollable.length > 0 && (
        <div>
          <div className="label">{tr("Nagib profila")}</div>
          <button
            className="rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400 disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => leanSelection(members, rollable, byCode, onChange)}
            disabled={!canLean(members, rollable, byCode)}
            title={canLean(members, rollable, byCode) ? tr(LEAN_TITLE) : tr(LEAN_NONE)}
          >
            {tr("⟋ Nasloni na šipku ispod{0}", rollable.length > 1 ? ` (${rollable.length})` : "")}
          </button>
        </div>
      )}
    </div>
  );
}

/** Corner joints between the selected pieces: miter or butt, for one corner or every corner at once. */
function Joints({ members, selected, byCode, editing, onChange }: Props) {
  const [error, setError] = useState<{ for: string; text: string } | null>(null);
  if (selected.length > MAX_JOINT_PIECES) return null;
  const key = selected.join(",");

  const { corners, reason } = cornersAmong(members, selected, byCode);
  if (!corners.length) {
    return selected.length === 2 ? <p className="mt-3 border-t border-steel-800 pt-3 text-xs text-steel-500">{tr("Spoj: {0}", reason)}</p> : null;
  }

  const name = (i: number) => members[i].label || tr("deo {0}", i + 1);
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
  const toButt = (through: number) => (ms: MemberDraft[], c: Corner) => makeButt(ms, c.i, c.j, through, byCode);
  const applyAll = (r: MemberDraft[] | { error: string; pair: [number, number] }) => {
    if ("error" in r) setError({ for: key, text: `${name(r.pair[0])} + ${name(r.pair[1])}: ${r.error}` });
    else {
      setError(null);
      onChange(r);
    }
  };
  const btn = (active: boolean) =>
    `rounded-md border px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${active ? "border-spark-500 bg-spark-500/20 text-spark-200" : "border-steel-600 bg-steel-800 text-steel-300 hover:border-steel-400"}`;
  const err = error?.for === key ? error.text : null;

  if (corners.length === 1 && selected.length === 2) {
    const c = corners[0];
    const miterAngle = number(Math.round((90 - c.info.angle / 2) * 10) / 10);
    const tee = c.info.tee;
    const now =
      c.info.kind === "miter"
        ? tr("gerung {0}° na oba dela", miterAngle)
        : c.info.kind === "butt" && c.info.through !== null
          ? tr("sučeono, {0} prolazi{1}", name(c.info.through), buttNote(c))
          : tee !== null
            ? tr("{0} ulazi u {1}", name(tee === c.i ? c.j : c.i), name(tee))
            : tr("krajevi se ne poklapaju");
    return (
      <div className="mt-3 border-t border-steel-800 pt-3">
        <div className="label">{tr("Spoj u uglu od {0}° · sada: {1}", number(Math.round(c.info.angle)), now)}</div>
        {editing && (
          <div className="flex flex-wrap gap-1.5">
            {tee === null && (
              <button
                className={btn(c.info.kind === "miter")}
                onClick={() => apply([c], toMiter)}
                title={tr("Oba dela se seku pod uglom i sastaju po dijagonali")}
              >
                {tr("◸ Gerung {0}°", miterAngle)}
              </button>
            )}
            {(tee !== null ? [tee] : [c.i, c.j]).map((t) => (
              <button
                key={t}
                className={btn(c.info.kind === "butt" && c.info.through === t)}
                onClick={() => apply([c], toButt(t))}
                title={
                  buttNote(c)
                    ? tr("{0} se seče koso i staje ravno uz {1}", name(t === c.i ? c.j : c.i), name(t))
                    : tr("Ravan rez; jedan deo ide do kraja, drugi se naslanja na njega")
                }
              >
                {tr("┗ Sučeono – {0} prolazi{1}", name(t), buttNote(c))}
              </button>
            ))}
          </div>
        )}
        {err && <p className="mt-2 text-xs text-red-400">{err}</p>}
      </div>
    );
  }

  const mitered = corners.filter((c) => c.info.kind === "miter").length;
  const cornerPairs = corners.filter((c) => c.info.tee === null).map((c): [number, number] => [c.i, c.j]);
  return (
    <div className="mt-3 border-t border-steel-800 pt-3">
      <div className="label">
        {tr("Uglova između izabranih: {0} · u gerungu {1}, sučeono {2}", corners.length, mitered, corners.filter((c) => c.info.kind === "butt").length)}
      </div>
      {editing && (
        <div className="flex flex-wrap gap-1.5">
          <button
            className={btn(mitered === corners.length)}
            disabled={!cornerPairs.length}
            onClick={() => applyAll(makeMiters(members, cornerPairs, byCode))}
            title={
              cornerPairs.length
                ? tr("Gde se sastaju tri dela (npr. ugao stola), u gerung idu dva vodoravna, a treći se ravno naslanja ispod njih")
                : tr("Spoj u obliku slova T: jedna šipka prolazi, pa ide samo sučeono")
            }
          >
            {tr("◸ Svi uglovi u gerung")}
          </button>
          <button
            className={btn(false)}
            onClick={() => applyAll(makeButts(members, corners, byCode))}
            title={tr("Šipka koja prolazi ostaje cela (inače uspravna), ostale staju uz nju; pod kosim uglom se seku koso")}
          >
            {tr("┗ Svi uglovi sučeono")}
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

/** The section as it lies now, looking along the bar: changes as the tilt ("Nagib") changes. */
function SectionThumb({ m, profile }: { m: MemberDraft; profile: ProfileLite | undefined }) {
  const pic = profile ? sectionPicture(m, profile) : null;
  if (!pic) return null;
  const r = Math.max(...pic.contours.flat().map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))), 1) * 1.25;
  const d = pic.contours.map((poly) => `M${poly.map((p) => p.map((c) => Math.round(c * 100) / 100).join(",")).join("L")}Z`).join("");
  return (
    <span className="flex items-center gap-1.5" title={tr("Presek {0}: gore je {1}, desno je {2}", pic.from, pic.up, pic.right)}>
      <svg
        viewBox={`${-r} ${-r} ${2 * r} ${2 * r}`}
        className="h-12 w-12 rounded bg-steel-950 ring-1 ring-steel-700"
        role="img"
        aria-label={tr("Presek profila")}
      >
        <line x1={0} y1={-r} x2={0} y2={r} stroke="#334155" strokeWidth={r / 60} />
        <line x1={-r} y1={0} x2={r} y2={0} stroke="#334155" strokeWidth={r / 60} />
        <path d={d} fillRule="evenodd" fill="rgba(255,138,61,0.55)" stroke="#ff8a3d" strokeWidth={r / 40} />
      </svg>
      <span className="leading-tight text-[11px] text-steel-400">
        {pic.from}
        <br />↑ {pic.up} · → {pic.right}
      </span>
    </span>
  );
}
