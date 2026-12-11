import { MAX_JOINT_PIECES, buttCutAngle, cornersAmong, isSquareCorner, leanOn, makeButt, makeButts, makeMiter, makeMiters, type Corner } from "@/lib/joints";
import { showMessage } from "@/components/ui/dialogs";
import type { MemberDraft, ProfileLite } from "@/lib/types";
import type { MenuItem } from "./ContextMenu";

/**
 * "Nasloni na šipku ispod" for the drawing, the 3D view and the selection panel: leans the selected
 * bars on the bars under them, hands the change to `apply`, and says which bars had nothing to lean on.
 */
export function leanSelection(members: MemberDraft[], sel: number[], byCode: Map<string, ProfileLite>, apply: (next: MemberDraft[]) => void) {
  if (!sel.length) return;
  const r = leanOn(members, sel, byCode);
  if (r.done) apply(r.members);
  if (r.missing)
    void showMessage({
      title: r.done ? "Neke šipke nisu naslonjene" : "Nema šipke ispod",
      message:
        (r.done ? `Naslonjeno ${r.done}, a ${r.missing} nema ` : "Ispod izabrane šipke nema ") +
        "druge šipke preko koje prelazi (najviše 30 cm ispod nje). Šipka se naslanja na šipku koju poprečno prelazi, kao podrožnica na rog; okrugle cevi se ne naginju.",
    });
}

/** Whether any of the selected bars has a bar under it to lean on (else the entry is greyed out). */
export function canLean(members: MemberDraft[], sel: number[], byCode: Map<string, ProfileLite>): boolean {
  return sel.length > 0 && leanOn(members, sel, byCode).done > 0;
}

/** The tip when there is nothing to lean on. */
export const LEAN_NONE = "Ispod nema šipke koju ova poprečno prelazi (najviše 30 cm ispod nje), pa nema na šta da se nasloni";

/** The tip for the button and menu entry. */
export const LEAN_TITLE =
  "Šipka se okrene oko svoje ose pod istim nagibom kao šipka koju poprečno prelazi ispod sebe i spusti tako da cela strana nalegne na nju (podrožnica na kosom rogu)";

export type JointResult = MemberDraft[] | { error: string; pair?: [number, number] };

/**
 * Corner joints between the selected pieces as a context-menu submenu, for the drawing and the 3D
 * view alike: "Spoj" for two pieces, "Spojevi" for a frame. Nothing when no two of them meet.
 * `run` gets the changed pieces, or an error to show.
 */
export function jointMenuItems(members: MemberDraft[], sel: number[], byCode: Map<string, ProfileLite>, run: (r: JointResult) => void): MenuItem[] {
  const n = sel.length;
  if (n < 2 || n > MAX_JOINT_PIECES) return [];
  const { corners } = cornersAmong(members, sel, byCode);
  if (!corners.length) return [];
  const name = (i: number) => members[i].label || `deo ${i + 1}`;
  const teeNote = "Spoj u obliku slova T: jedna šipka prolazi, pa ide samo sučeono";
  if (corners.length === 1 && n === 2) {
    const c = corners[0];
    const through = c.info.tee !== null ? [c.info.tee] : [c.i, c.j];
    return [
      {
        label: "Spoj",
        items: [
          {
            label: "◸ Gerung",
            disabled: c.info.tee !== null,
            title: c.info.tee !== null ? teeNote : undefined,
            onClick: () => run(makeMiter(members, c.i, c.j, byCode)),
          },
          ...through.map((t) => ({
            label: `┗ Sučeono – ${name(t)} prolazi${buttNote(c)}`,
            title: isSquareCorner(c) ? undefined : `${name(t === c.i ? c.j : c.i)} se seče koso i staje ravno uz ${name(t)}`,
            onClick: () => run(makeButt(members, c.i, c.j, t, byCode)),
          })),
        ],
      },
    ];
  }
  const corner = corners.filter((c) => c.info.tee === null);
  const pairs = corner.map((c): [number, number] => [c.i, c.j]);
  return [
    {
      label: `Spojevi (${corners.length} ${corners.length === 1 ? "ugao" : corners.length < 5 ? "ugla" : "uglova"})`,
      items: [
        {
          label: "◸ Svi uglovi u gerung",
          disabled: !pairs.length,
          title: pairs.length
            ? `Gde se sastaju tri dela (npr. ugao stola), u gerung idu dva vodoravna, a treći se ravno naslanja ispod njih${pairs.length < corners.length ? ". Spojevi u obliku slova T ostaju kakvi jesu." : ""}`
            : teeNote,
          onClick: () => run(makeMiters(members, pairs, byCode)),
        },
        {
          label: "┗ Svi uglovi sučeono",
          title: "Šipka koja prolazi ostaje cela (inače uspravna), ostale staju uz nju; pod kosim uglom se seku koso",
          onClick: () => run(makeButts(members, corners, byCode)),
        },
      ],
    },
  ];
}

/** For a butt joint that is not square: the saw angle the stopping piece gets, e.g. " (kosi rez 45°)". */
export function buttNote(c: Corner): string {
  return isSquareCorner(c) ? "" : ` (kosi rez ${buttCutAngle(c).toLocaleString("sr-RS")}°)`;
}

/** The text for a failed joint, naming the two pieces when known. */
export function jointError(members: MemberDraft[], r: { error: string; pair?: [number, number] }): string {
  const name = (i: number) => members[i]?.label || `deo ${i + 1}`;
  return r.pair ? `${name(r.pair[0])} + ${name(r.pair[1])}: ${r.error}` : r.error;
}
