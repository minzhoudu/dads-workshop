import { useState } from "react";
import { AddPieceDialog } from "@/components/sketch/AddPieceDialog";
import type { MenuItem } from "@/components/sketch/ContextMenu";
import { FillDialog, type FillField } from "@/components/sketch/FillDialog";
import { GroupDialog } from "@/components/sketch/GroupDialog";
import { PlateEditor } from "@/components/sketch/PlateEditor";
import { showMessage } from "@/components/ui/dialogs";
import { outOf, plateAssembly, within } from "@/lib/assembly";
import { endsTo, type EndTo } from "@/lib/joints";
import { barsOf, nextPanelLabel, PANEL_MATERIALS, panelCentre, placeOf, planFill, type FillPlan } from "@/lib/panels";
import { addCopies, platesWith } from "@/lib/parts";
import { setClipboard } from "@/lib/sketch/clipboard";
import { NEW_GROUP, touchedGroup } from "@/lib/sketch/draw";
import { nextBarLabel } from "@/lib/sketch/labels";
import { canTurn } from "@/lib/sketch/ops";
import { barEndPlaces, type PlatePlace } from "@/lib/sketch/platePlaces";
import type { ViewDef } from "@/lib/sketch/views";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { boxOf, centreShift, distributeShifts, gapsAround, inMiddle, mirrorAcross, mirrorBeside, shifted, type Axis, type Sign } from "@/lib/viewer3d/arrange";

/** The axes as the menus name them. */
const ALONG = ["levo–desno ↔", "gore–dole ↕", "napred–nazad ⤢"] as const;
const BESIDE: { axis: Axis; sign: Sign; label: string }[] = [
  { axis: 0, sign: 1, label: "Desno od izabranog →" },
  { axis: 0, sign: -1, label: "Levo od izabranog ←" },
  { axis: 1, sign: 1, label: "Iznad izabranog ↑" },
  { axis: 1, sign: -1, label: "Ispod izabranog ↓" },
  { axis: 2, sign: 1, label: "Ispred izabranog" },
  { axis: 2, sign: -1, label: "Iza izabranog" },
];
const AXES3 = [0, 1, 2] as const;

interface Args {
  members: MemberDraft[];
  panels: PanelDraft[];
  byCode: Map<string, ProfileLite>;
  profiles: ProfileLite[];
  open: string | null;
  /** The piece can't be changed now (it stands outside the open assembly). */
  isLocked: (i: number) => boolean;
  selected: number[];
  onSelect: (indices: number[]) => void;
  onSelectPlate: (k: number | null) => void;
  apply: (members: MemberDraft[]) => void;
  applyDrawing: (members: MemberDraft[], panels: PanelDraft[], mergeKey?: string, onDone?: () => void) => void;
  /** Called when a dialog closes, to give the focus back to the view. */
  onDone: () => void;
}

/**
 * The changes of the 3D and the 2D view that are not a tool of their own: filling a frame with a plate, plates
 * on bar ends, bar ends and turned profiles, groups, laying pieces out evenly and mirrored, and a
 * piece typed in. Gives the menu entries for them and the dialogs they open.
 */
export function useEditActions({ members, panels, byCode, profiles, open, isLocked, selected, onSelect, onSelectPlate, apply, applyDrawing, onDone }: Args) {
  const [fillFor, setFillFor] = useState<{ plan: FillPlan; count: number; edit?: number; fromClick?: boolean; fields?: FillField[] } | null>(null);
  /** The sheet-metal part editor: plate `edit`, or a new one at one of `places`. */
  const [plateFor, setPlateFor] = useState<{ initial: PanelDraft; edit?: number; places?: PlatePlace[] } | null>(null);
  const [groupFor, setGroupFor] = useState<number[] | null>(null);
  const [addFrom, setAddFrom] = useState<{ at: Vec3; seen?: ViewDef } | null>(null);

  const close = (put: (v: null) => void) => {
    put(null);
    onDone();
  };

  // ---- plates ----

  /** Puts a plate in: changed in its place, or a new one in the assembly it is made in or laid on. */
  function putPlate(p: PanelDraft, edit?: number) {
    const assembly = edit === undefined ? plateAssembly(members, p, open) : undefined;
    const next = edit !== undefined ? panels.map((q, j) => (j === edit ? p : q)) : [...panels, assembly ? { ...p, assembly } : p];
    applyDrawing(members, next, undefined, () => {
      onSelect([]);
      onSelectPlate(edit ?? panels.length);
    });
  }

  /** A plate over the bars `indices` or in the opening between them, or why there can't be one. */
  function fill(indices: number[]) {
    const plan = planFill(members, byCode, indices);
    if ("error" in plan) void showMessage({ title: "Polje se ne može ispuniti", message: plan.error });
    else setFillFor({ plan, count: indices.length });
  }

  /** The fill dialog again for plate `k`, for the bars it lies on. */
  function editFill(k: number) {
    const p = panels[k];
    if (!p) return;
    const bars = barsOf(members, byCode, p);
    const plan = bars.length >= 2 ? planFill(members, byCode, bars, panelCentre(p)) : null;
    if (!plan || "error" in plan) {
      void showMessage({
        title: "Ploča se ne može menjati",
        message: `Ne nalazim šipke na kojima ploča leži${plan ? ` (${plan.error})` : ""}. Ukloni je i ponovo ispuni polje.`,
      });
      return;
    }
    setFillFor({ plan, count: bars.length, edit: k });
  }

  const editShape = (k: number) => panels[k] && setPlateFor({ initial: panels[k], edit: k });

  /** A new sheet-metal part at one of `places`. */
  function newPlate(places: PlatePlace[], group: string) {
    if (places.length) setPlateFor({ initial: { group, label: nextPanelLabel(panels), material: "LIM_3_1250x2500", ...places[0].frame(200, 200) }, places });
  }

  const setMaterial = (k: number, material: string) =>
    applyDrawing(
      members,
      panels.map((q, j) => (j === k ? { ...q, material } : q)),
    );

  function plateMenu(k: number): MenuItem[] {
    const p = panels[k];
    return [
      ...(p.cut ? [] : [{ label: "Izmeni…", title: "Gde stoji (preko šipki ili u otvoru), sa koje strane, uvlačenje ivica i materijal", onClick: () => editFill(k) }]),
      { label: p.cut ? "Izmeni oblik i rupe…" : "Oblik i rupe…", title: "Mere, materijal, zaobljeni uglovi i rupe", onClick: () => editShape(k) },
      { label: "Materijal", items: PANEL_MATERIALS.map((mat) => ({ label: `${mat.code === p.material ? "✓ " : ""}${mat.label}`, onClick: () => setMaterial(k, mat.code) })) },
    ];
  }

  // ---- bars ----

  /** Turns the rectangular tubes among `indices` a quarter about their own axis (upright ↔ flat). */
  function turnProfiles(indices: number[]) {
    const set = new Set(indices.filter((i) => canTurn(byCode.get(members[i].profileCode))));
    if (set.size) apply(members.map((m, i) => (set.has(i) ? { ...m, turned: !m.turned } : m)));
  }

  /** Puts the ends of the bars that stop inside another bar on its near face, its centreline or its far face. */
  function moveEnds(indices: number[], to: EndTo) {
    const r = endsTo(members, indices, to, byCode);
    if (r.moved) apply(r.members);
    else
      void showMessage({
        title: "Nema šta da se menja",
        message: r.skipped
          ? "Izabrane šipke se sastaju u uglovima ili su u gerungu; tu izaberi obe šipke, pa desnim klikom izaberi spoj (gerung ili sučeono)."
          : to === "face"
            ? "Krajevi izabranih šipki već staju uz ivicu, ili ne ulaze u drugu šipku."
            : "Krajevi izabranih šipki su već tu, ili ne ulaze u drugu šipku.",
      });
  }

  function barMenu(sel: number[]): MenuItem[] {
    const n = sel.length;
    return [
      {
        label: n > 1 ? `Okreni profil 90° (${n})` : "Okreni profil 90°",
        disabled: !sel.some((i) => canTurn(byCode.get(members[i].profileCode))),
        title: "Pravougaona cev se okreće oko svoje ose: uspravna postaje položena i obrnuto",
        onClick: () => turnProfiles(sel),
      },
      {
        label: n > 1 ? `Krajevi šipki (${n})` : "Krajevi šipke",
        items: [
          { label: "Do ivice šipke", title: "Kraj staje uz bližu stranu šipke u koju ulazi; tačna mera za sečenje", onClick: () => moveEnds(sel, "face") },
          { label: "Do sredine šipke", title: "Kraj na osi šipke u koju ulazi (mera od sredine do sredine)", onClick: () => moveEnds(sel, "centre") },
          { label: "Kroz, do spoljne ivice", title: "Kraj prolazi kroz šipku do njene dalje strane", onClick: () => moveEnds(sel, "outer") },
          ...(n === 1
            ? (["separator", { label: "Limeni deo na kraj šipke…", title: "Ankerska ili završna ploča preko kraja šipke: oblik i rupe po meri", onClick: () => newPlate(barEndPlaces(members[sel[0]]), members[sel[0]].group) }] satisfies MenuItem[])
            : []),
        ],
      },
      ...(n > 1 ? [{ label: "Ispuni polje…", title: "Ploča (lim, drvo, polikarbonat) preko izabranih šipki ili u otvoru između njih", onClick: () => fill(sel) }] : []),
    ];
  }

  // ---- laying out ----

  function addMirrored(r: { pieces: MemberDraft[]; plates: PanelDraft[] } | null) {
    if (!r) return;
    const next = addCopies(members, panels, r.pieces, r.plates, [0, 0, 0], open);
    applyDrawing(next.members, next.panels, undefined, () => onSelect(next.added));
  }

  function toOtherSide(sel: number[], axis: Axis) {
    const r = mirrorAcross({ members, panels }, sel, axis, open);
    const at = new Map(sel.map((i, k) => [i, r.pieces[k]]));
    const plateAt = new Map(r.platesAt.map((k, j) => [k, r.plates[j]]));
    applyDrawing(
      members.map((m, i) => at.get(i) ?? m),
      panels.map((p, k) => plateAt.get(k) ?? p),
    );
  }

  function arrangeMenu(sel: number[]): MenuItem[] {
    const gaps = gapsAround(members, sel, byCode);
    const spread = AXES3.map((axis) => distributeShifts(members, sel, byCode, axis, open));
    const centre = AXES3.map((axis) => centreShift(gaps, axis));
    const move = (axis: Axis, d: number) => apply(shifted(members, new Map(sel.map((i) => [i, [0, 1, 2].map((k) => (k === axis ? d : 0)) as Vec3]))));
    const across = AXES3.filter((axis) => !inMiddle(members, sel, axis, open));
    return [
      {
        label: "Raspored",
        items: [
          ...AXES3.map((axis) => ({
            label: `Jednaki razmaci ${ALONG[axis]}`,
            disabled: !spread[axis],
            title: "Za bar tri izabrana dela ili sklopa: krajnji ostaju, srednji se raspoređuju na jednake razmake",
            onClick: () => apply(shifted(members, spread[axis]!)),
          })),
          "separator",
          ...AXES3.map((axis) => ({
            label: `Na sredinu između suseda ${ALONG[axis]}`,
            disabled: !centre[axis],
            onClick: () => move(axis, centre[axis]!),
          })),
        ],
      },
      {
        label: "Ogledalo",
        items: [
          ...BESIDE.map((b) => ({ label: b.label, title: "Kopija u ogledalu tik uz izabrano", onClick: () => addMirrored(mirrorBeside({ members, panels }, sel, byCode, b.axis, b.sign, open)) })),
          ...(across.length
            ? ([
                "separator",
                ...across.map((axis) => ({ label: `Kopiraj na drugu stranu ${ALONG[axis]}`, title: "Na isto mesto sa druge strane celog modela, npr. noga sa leve na desnu stranu", onClick: () => addMirrored(mirrorAcross({ members, panels }, sel, axis, open)) })),
                ...across.map((axis) => ({ label: `Prebaci na drugu stranu ${ALONG[axis]}`, onClick: () => toOtherSide(sel, axis) })),
              ] satisfies MenuItem[])
            : []),
        ],
      },
    ];
  }

  // ---- groups ----

  const groupNames = [...new Set(members.map((m) => m.group))];
  const groupPieces = (group: string) => members.flatMap((m, i) => (m.group === group && !isLocked(i) ? [i] : []));
  const platesFor = (indices: number[]) => platesWith(members, panels, indices).map((k) => panels[k]);

  function newGroupName() {
    for (let n = groupNames.length + 1; ; n++) if (!groupNames.includes(`Grupa ${n}`)) return `Grupa ${n}`;
  }

  /** The entries for a group; without `editing` only those that change nothing. */
  function groupMenu(sel: number[], group: string, editing: boolean, duplicate: (indices: number[]) => void): MenuItem {
    const n = sel.length;
    return {
      label: `Grupa „${group || "Bez grupe"}“`,
      items: [
        { label: "Izaberi celu grupu", onClick: () => onSelect(groupPieces(group)) },
        {
          label: "Kopiraj celu grupu",
          onClick: () => {
            const all = groupPieces(group);
            setClipboard(
              outOf(all.map((i) => members[i]), open),
              outOf(platesFor(all), open),
            );
          },
        },
        ...(editing
          ? ([
              { label: "Dupliraj celu grupu", onClick: () => duplicate(groupPieces(group)) },
              "separator",
              { label: n > 1 ? `Nova grupa od izabranih (${n})…` : "Nova grupa od izabranog…", onClick: () => setGroupFor(sel) },
            ] satisfies MenuItem[])
          : []),
      ],
    };
  }

  /** A piece typed in by its measures, from the end of the selected one, or beside the model. */
  function addTyped() {
    if (selected.length === 1) return setAddFrom({ at: members[selected[0]].b });
    const box = boxOf(members, members.flatMap((m, i) => (open === null || within(m.assembly, open) ? [i] : [])), byCode);
    setAddFrom({ at: box ? [box.min[0], box.min[1], box.max[2] + 100] : [0, 0, 0] });
  }

  const dialogs = (
    <>
      {fillFor && (
        <FillDialog
          plan={fillFor.plan}
          count={fillFor.count}
          fields={fillFor.fields}
          fromClick={fillFor.fromClick}
          initialLabel={fillFor.edit !== undefined ? panels[fillFor.edit].label : nextPanelLabel(panels)}
          editing={fillFor.edit !== undefined ? { place: placeOf(panels[fillFor.edit]), material: panels[fillFor.edit].material, inset: panels[fillFor.edit].inset ?? 0 } : undefined}
          onClose={() => close(setFillFor)}
          onSubmit={(panel) => {
            const k = fillFor.edit;
            putPlate(k !== undefined ? { ...panel, group: panels[k].group, assembly: panels[k].assembly } : panel, k);
            close(setFillFor);
          }}
        />
      )}
      {plateFor && (
        <PlateEditor
          initial={plateFor.initial}
          places={plateFor.places}
          onSubmit={(panel) => {
            putPlate(panel, plateFor.edit);
            close(setPlateFor);
          }}
          onClose={() => close(setPlateFor)}
        />
      )}
      {groupFor && (
        <GroupDialog
          count={groupFor.length}
          groups={groupNames}
          initial={newGroupName()}
          onClose={() => close(setGroupFor)}
          onSubmit={(group) => {
            const set = new Set(groupFor);
            apply(members.map((m, i) => (set.has(i) ? { ...m, group } : m)));
            close(setGroupFor);
          }}
        />
      )}
      {addFrom && (
        <AddPieceDialog
          start={addFrom.at}
          from={addFrom.seen}
          profiles={profiles}
          defaultProfile={members[selected[0]]?.profileCode ?? members[members.length - 1]?.profileCode ?? profiles[0]?.code ?? ""}
          defaultGroup={touchedGroup(members, byCode, addFrom.at) ?? NEW_GROUP}
          nextLabel={nextBarLabel(members)}
          onClose={() => close(setAddFrom)}
          onAdd={(m) => {
            applyDrawing([...members, open ? { ...m, assembly: open } : m], panels, undefined, () => onSelect([members.length]));
            close(setAddFrom);
          }}
        />
      )}
    </>
  );

  return { barMenu, arrangeMenu, groupMenu, plateMenu, editFill, editShape, setMaterial, newPlate, newGroup: setGroupFor, addTyped, addAt: (at: Vec3, seen: ViewDef) => setAddFrom({ at, seen }), fillWith: setFillFor, dialogs };
}
