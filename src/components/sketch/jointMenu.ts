import { MAX_JOINT_PIECES, buttCutAngle, cornersAmong, isSquareCorner, makeButt, makeButts, makeMiter, makeMiters, type Corner } from "@/lib/joints";
import type { MemberDraft, ProfileLite } from "@/lib/types";
import type { MenuItem } from "./ContextMenu";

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
