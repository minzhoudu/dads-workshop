import { MAX_JOINT_PIECES, cornersAmong, isSquareCorner, makeButt, makeButts, makeMiter, makeMiters } from "@/lib/joints";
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
  const notSquare = "Sučeono samo za ugao od 90°";
  if (corners.length === 1 && n === 2) {
    const c = corners[0];
    return [
      {
        label: "Spoj",
        items: [
          { label: "◸ Gerung", onClick: () => run(makeMiter(members, c.i, c.j, byCode)) },
          ...[c.i, c.j].map((t) => ({
            label: `┗ Sučeono – ${name(t)} prolazi`,
            disabled: !isSquareCorner(c),
            title: isSquareCorner(c) ? undefined : notSquare,
            onClick: () => run(makeButt(members, c.i, c.j, t, byCode)),
          })),
        ],
      },
    ];
  }
  const pairs = corners.map((c): [number, number] => [c.i, c.j]);
  const square = corners.every(isSquareCorner);
  return [
    {
      label: `Spojevi (${corners.length} ${corners.length === 1 ? "ugao" : corners.length < 5 ? "ugla" : "uglova"})`,
      items: [
        {
          label: "◸ Svi uglovi u gerung",
          title: "Gde se sastaju tri dela (npr. ugao stola), u gerung idu dva vodoravna, a treći se ravno naslanja ispod njih",
          onClick: () => run(makeMiters(members, pairs, byCode)),
        },
        {
          label: "┗ Svi uglovi sučeono",
          disabled: !square,
          title: square ? "Uspravni delovi prolaze, ostali se naslanjaju na njih" : notSquare,
          onClick: () => run(makeButts(members, corners, byCode)),
        },
      ],
    },
  ];
}

/** The text for a failed joint, naming the two pieces when known. */
export function jointError(members: MemberDraft[], r: { error: string; pair?: [number, number] }): string {
  const name = (i: number) => members[i]?.label || `deo ${i + 1}`;
  return r.pair ? `${name(r.pair[0])} + ${name(r.pair[1])}: ${r.error}` : r.error;
}
