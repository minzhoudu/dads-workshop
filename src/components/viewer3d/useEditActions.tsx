import { tr } from "@/lib/i18n";
import { useState } from "react";
import { AddPieceDialog } from "@/components/sketch/AddPieceDialog";
import type { MenuItem } from "@/components/sketch/ContextMenu";
import { FillDialog, type FillField } from "@/components/sketch/FillDialog";
import { PlateEditor } from "@/components/sketch/PlateEditor";
import { RowDialog, type RowDir, type RowSettings } from "@/components/sketch/RowDialog";
import { showMessage } from "@/components/ui/dialogs";
import { plateAssembly, within } from "@/lib/assembly";
import { endsTo, type EndTo } from "@/lib/joints";
import { barsOf, nextPanelLabel, PANEL_MATERIALS, panelCentre, placeOf, planFill, type FillPlan } from "@/lib/panels";
import { addCopies } from "@/lib/parts";
import { nextBarLabel } from "@/lib/sketch/labels";
import { canTurn } from "@/lib/sketch/ops";
import type { PlatePlace } from "@/lib/sketch/platePlaces";
import { worldDelta, type ViewDef } from "@/lib/sketch/views";
import type { MemberDraft, PanelDraft, ProfileLite, Vec3 } from "@/lib/types";
import { copied } from "@/lib/viewer3d/change";
import { boxOf, centreShift, distributeShifts, gapsAround, inMiddle, mirrorAcross, mirrorBeside, shifted, type Axis, type Sign } from "@/lib/viewer3d/arrange";

/** The axes as the menus name them. */
const ALONG = ["levo–desno ↔", "gore–dole ↕", "napred–nazad ⤢"] as const;
const BESIDE: { axis: Axis; sign: Sign; label: string }[] = [
  {
    axis: 0,
    sign: 1,
    get label() {
      return tr("Desno od izabranog →");
    },
  },
  {
    axis: 0,
    sign: -1,
    get label() {
      return tr("Levo od izabranog ←");
    },
  },
  {
    axis: 1,
    sign: 1,
    get label() {
      return tr("Iznad izabranog ↑");
    },
  },
  {
    axis: 1,
    sign: -1,
    get label() {
      return tr("Ispod izabranog ↓");
    },
  },
  {
    axis: 2,
    sign: 1,
    get label() {
      return tr("Ispred izabranog");
    },
  },
  {
    axis: 2,
    sign: -1,
    get label() {
      return tr("Iza izabranog");
    },
  },
];
const AXES3 = [0, 1, 2] as const;

/** The ways a row of copies goes in the 3D view: along the model's axes. */
const MODEL_DIRS: RowDir[] = [
  {
    key: "x+",
    get label() {
      return tr("→ desno");
    },
    d: [1, 0, 0],
  },
  {
    key: "x-",
    get label() {
      return tr("← levo");
    },
    d: [-1, 0, 0],
  },
  {
    key: "y+",
    get label() {
      return tr("↑ gore");
    },
    d: [0, 1, 0],
  },
  {
    key: "y-",
    get label() {
      return tr("↓ dole");
    },
    d: [0, -1, 0],
  },
  {
    key: "z+",
    get label() {
      return tr("napred");
    },
    d: [0, 0, 1],
  },
  {
    key: "z-",
    get label() {
      return tr("nazad");
    },
    d: [0, 0, -1],
  },
];

/** The ways a row of copies goes in a 2D view: across and up the screen. */
function screenDirs(view: ViewDef): RowDir[] {
  const at = (x: number, y: number) => worldDelta(view, [x, y]);
  return [
    { key: "right", label: tr("→ desno"), d: at(1, 0) },
    { key: "left", label: tr("← levo"), d: at(-1, 0) },
    { key: "up", label: tr("↑ gore"), d: at(0, -1) },
    { key: "down", label: tr("↓ dole"), d: at(0, 1) },
  ];
}

interface Args {
  members: MemberDraft[];
  panels: PanelDraft[];
  byCode: Map<string, ProfileLite>;
  profiles: ProfileLite[];
  open: string | null;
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
export function useEditActions({ members, panels, byCode, profiles, open, selected, onSelect, onSelectPlate, apply, applyDrawing, onDone }: Args) {
  const [fillFor, setFillFor] = useState<{ plan: FillPlan; count: number; edit?: number; fromClick?: boolean; fields?: FillField[] } | null>(null);
  /** The sheet-metal part editor: plate `edit`, or a new one at one of `places`. */
  const [plateFor, setPlateFor] = useState<{ initial: PanelDraft; edit?: number; places?: PlatePlace[] } | null>(null);
  const [addFrom, setAddFrom] = useState<{ at: Vec3; seen?: ViewDef } | null>(null);
  /** The row-of-copies dialog for pieces `sel`, with the ways the view offers. */
  const [rowFor, setRowFor] = useState<{ sel: number[]; dirs: RowDir[] } | null>(null);
  /** What the row dialog was last filled in with, offered again. */
  const [lastRow, setLastRow] = useState<RowSettings>({ count: 4, spacing: 120, dir: "" });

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

  /** The fill dialog again for plate `k`, for the bars it lies on. */
  function editFill(k: number) {
    const p = panels[k];
    if (!p) return;
    const bars = barsOf(members, byCode, p);
    const plan = bars.length >= 2 ? planFill(members, byCode, bars, panelCentre(p)) : null;
    if (!plan || "error" in plan) {
      void showMessage({
        title: tr("Ploča se ne može menjati"),
        message: tr("Ne nalazim šipke na kojima ploča leži{0}. Ukloni je i ponovo je stavi alatom Ploča (klik unutar rama).", plan ? ` (${plan.error})` : ""),
      });
      return;
    }
    setFillFor({ plan, count: bars.length, edit: k });
  }

  const editShape = (k: number) => panels[k] && setPlateFor({ initial: panels[k], edit: k });

  /** A new sheet-metal part at one of `places`. */
  function newPlate(places: PlatePlace[]) {
    if (places.length)
      setPlateFor({ initial: { group: "", label: nextPanelLabel(panels), material: "LIM_3_1250x2500", ...places[0].frame(200, 200) }, places });
  }

  const setMaterial = (k: number, material: string) =>
    applyDrawing(
      members,
      panels.map((q, j) => (j === k ? { ...q, material } : q)),
    );

  function plateMenu(k: number): MenuItem[] {
    const p = panels[k];
    return [
      ...(p.cut
        ? []
        : [
            {
              label: tr("Izmeni…"),
              title: tr("Gde stoji (preko šipki ili u otvoru), sa koje strane, uvlačenje ivica i materijal"),
              onClick: () => editFill(k),
            },
          ]),
      { label: p.cut ? tr("Izmeni oblik i rupe…") : tr("Oblik i rupe…"), title: tr("Mere, materijal, zaobljeni uglovi i rupe"), onClick: () => editShape(k) },
      {
        label: tr("Materijal"),
        items: PANEL_MATERIALS.map((mat) => ({ label: `${mat.code === p.material ? "✓ " : ""}${mat.label}`, onClick: () => setMaterial(k, mat.code) })),
      },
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
        title: tr("Nema šta da se menja"),
        message: r.skipped
          ? tr("Izabrane šipke se sastaju u uglovima ili su u gerungu; tu izaberi obe šipke, pa desnim klikom izaberi spoj (gerung ili sučeono).")
          : to === "face"
            ? tr("Krajevi izabranih šipki već staju uz ivicu, ili ne ulaze u drugu šipku.")
            : tr("Krajevi izabranih šipki su već tu, ili ne ulaze u drugu šipku."),
      });
  }

  function barMenu(sel: number[]): MenuItem[] {
    const n = sel.length;
    return [
      {
        label: n > 1 ? tr("Okreni profil 90° ({0})", n) : tr("Okreni profil 90°"),
        disabled: !sel.some((i) => canTurn(byCode.get(members[i].profileCode))),
        title: tr("Pravougaona cev se okreće oko svoje ose: uspravna postaje položena i obrnuto"),
        onClick: () => turnProfiles(sel),
      },
      {
        label: n > 1 ? tr("Krajevi šipki ({0})", n) : tr("Krajevi šipke"),
        items: [
          {
            label: tr("Do ivice šipke"),
            title: tr("Kraj staje uz bližu stranu šipke u koju ulazi; tačna mera za sečenje"),
            onClick: () => moveEnds(sel, "face"),
          },
          { label: tr("Do sredine šipke"), title: tr("Kraj na osi šipke u koju ulazi (mera od sredine do sredine)"), onClick: () => moveEnds(sel, "centre") },
          { label: tr("Kroz, do spoljne ivice"), title: tr("Kraj prolazi kroz šipku do njene dalje strane"), onClick: () => moveEnds(sel, "outer") },
        ],
      },
    ];
  }

  // ---- laying out ----

  function addMirrored(r: { pieces: MemberDraft[]; plates: PanelDraft[] } | null) {
    if (!r) return;
    const next = addCopies(members, panels, r.pieces, r.plates, [0, 0, 0], open);
    applyDrawing(next.members, next.panels, undefined, () => onSelect(next.added));
  }

  /** Asks for a row of copies of pieces `sel`: in a 2D view `seen` the ways go across and up its screen. */
  function startRow(sel: number[], seen?: ViewDef) {
    if (sel.length) setRowFor({ sel, dirs: seen ? screenDirs(seen) : MODEL_DIRS });
  }

  /** `count` more copies of pieces `sel` with the plates on them, each `spacing` mm further along `d`; all of them stay selected. */
  function makeRow(sel: number[], { count, spacing }: RowSettings, d: Vec3) {
    const step: Vec3 = [d[0] * spacing, d[1] * spacing, d[2] * spacing];
    const r = copied({ members, panels }, byCode, { members: sel, plate: null }, { kind: "shift", d: step }, { n: count, divide: false }, open);
    if ("error" in r) void showMessage({ title: tr("Kopije nisu napravljene"), message: r.error });
    else applyDrawing(r.members, r.panels, undefined, () => onSelect([...sel, ...r.target.members]));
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

  /** Laying out and copying the selection; `seen` is the 2D view the menu is opened in, for the ways a row goes. */
  function arrangeMenu(sel: number[], seen?: ViewDef): MenuItem[] {
    const gaps = gapsAround(members, sel, byCode);
    const spread = AXES3.map((axis) => distributeShifts(members, sel, byCode, axis, open));
    const centre = AXES3.map((axis) => centreShift(gaps, axis));
    const move = (axis: Axis, d: number) => apply(shifted(members, new Map(sel.map((i) => [i, [0, 1, 2].map((k) => (k === axis ? d : 0)) as Vec3]))));
    const across = AXES3.filter((axis) => !inMiddle(members, sel, axis, open));
    return [
      {
        label: tr("Raspored"),
        items: [
          ...AXES3.map((axis) => ({
            label: tr("Jednaki razmaci {0}", ALONG[axis]),
            disabled: !spread[axis],
            title: tr("Za bar tri izabrana dela ili sklopa: krajnji ostaju, srednji se raspoređuju na jednake razmake"),
            onClick: () => apply(shifted(members, spread[axis]!)),
          })),
          "separator",
          ...AXES3.map((axis) => ({
            label: tr("Na sredinu između suseda {0}", ALONG[axis]),
            disabled: !centre[axis],
            onClick: () => move(axis, centre[axis]!),
          })),
        ],
      },
      {
        label: tr("Kopije i nizovi"),
        items: [
          { label: tr("Niz kopija…"), title: tr("Npr. letvice ograde: koliko još komada, na kom razmaku i u kom pravcu"), onClick: () => startRow(sel, seen) },
          "separator",
          ...BESIDE.map((b) => ({
            label: tr("Ogledalo {0}", b.label.toLowerCase()),
            title: tr("Kopija u ogledalu tik uz izabrano"),
            onClick: () => addMirrored(mirrorBeside({ members, panels }, sel, byCode, b.axis, b.sign, open)),
          })),
          ...(across.length
            ? ([
                "separator",
                ...across.map((axis) => ({
                  label: tr("Kopiraj na drugu stranu {0}", ALONG[axis]),
                  title: tr("Na isto mesto sa druge strane celog modela, npr. noga sa leve na desnu stranu"),
                  onClick: () => addMirrored(mirrorAcross({ members, panels }, sel, axis, open)),
                })),
                ...across.map((axis) => ({ label: tr("Prebaci na drugu stranu {0}", ALONG[axis]), onClick: () => toOtherSide(sel, axis) })),
              ] satisfies MenuItem[])
            : []),
        ],
      },
    ];
  }

  /** A piece typed in by its measures, from the end of the selected one, or beside the model. */
  function addTyped() {
    if (selected.length === 1) return setAddFrom({ at: members[selected[0]].b });
    const box = boxOf(
      members,
      members.flatMap((m, i) => (open === null || within(m.assembly, open) ? [i] : [])),
      byCode,
    );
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
          editing={
            fillFor.edit !== undefined
              ? { place: placeOf(panels[fillFor.edit]), material: panels[fillFor.edit].material, inset: panels[fillFor.edit].inset ?? 0 }
              : undefined
          }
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
      {rowFor && (
        <RowDialog
          pieces={rowFor.sel.length}
          dirs={rowFor.dirs}
          initial={lastRow}
          onClose={() => close(setRowFor)}
          onSubmit={(s) => {
            const way = rowFor.dirs.find((d) => d.key === s.dir) ?? rowFor.dirs[0];
            setLastRow(s);
            close(setRowFor);
            if (way) makeRow(rowFor.sel, s, way.d);
          }}
        />
      )}
      {addFrom && (
        <AddPieceDialog
          start={addFrom.at}
          from={addFrom.seen}
          profiles={profiles}
          defaultProfile={members[selected[0]]?.profileCode ?? members[members.length - 1]?.profileCode ?? profiles[0]?.code ?? ""}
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

  return {
    barMenu,
    arrangeMenu,
    startRow,
    plateMenu,
    editFill,
    editShape,
    setMaterial,
    newPlate,
    addTyped,
    addAt: (at: Vec3, seen: ViewDef) => setAddFrom({ at, seen }),
    dialogs,
  };
}
