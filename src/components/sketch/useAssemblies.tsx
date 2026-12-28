import { key, tr } from "@/lib/i18n";
import { Fragment, useState } from "react";
import { showMessage } from "@/components/ui/dialogs";
import {
  assemblyIndices,
  assemblyNames,
  expandPick,
  freeLink,
  joinAssembly,
  leaveAssembly,
  levels,
  linkOf,
  namesBesides,
  nextIn,
  parentOf,
  pathTitle,
  plateAssembly,
  plateOwner,
  rebase,
  renameAssembly,
  setPlatesAssembly,
  splitAssemblies,
  suggestAssemblyName,
  takenNames,
  titleOf,
  wholeAssemblies,
  within,
} from "@/lib/assembly";
import { linkedPaths, linkTogether, makeUnique, sameShape } from "@/lib/linked";
import { platesWith } from "@/lib/parts";
import type { MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";
import { AssemblyDialog } from "./AssemblyDialog";
import type { MenuItem } from "./ContextMenu";

interface Args {
  members: MemberDraft[];
  panels: PanelDraft[];
  byCode: Map<string, ProfileLite>;
  selected: number[];
  /** The open assembly by its path. */
  open: string | null;
  onOpen: (path: string | null) => void;
  onSelect: (indices: number[]) => void;
  onSelectPlate: (k: number | null) => void;
  editing: boolean;
  /** Plates added to the selection with Ctrl+click. */
  extraPlates: number[];
  clearExtra: () => void;
  onChange: (members: MemberDraft[], panels: PanelDraft[]) => void;
  /** Called when a dialog closes, to give the focus back to the view. */
  onDone: () => void;
}

const LINKED_TITLE = key("Kopije su povezane: izmena jedne menja sve");

/**
 * Everything done with assemblies, for the drawing and the 3D view alike: opening them level by level,
 * joining, renaming, splitting, linking the copies, with the menu entries and the dialogs for it.
 */
export function useAssemblies({
  members,
  panels,
  byCode,
  selected,
  open,
  onOpen,
  onSelect,
  onSelectPlate,
  editing,
  extraPlates,
  clearExtra,
  onChange,
  onDone,
}: Args) {
  const [joinFor, setJoinFor] = useState<number[] | null>(null);
  const [renameFor, setRenameFor] = useState<string | null>(null);
  const drawing = { members, panels };

  function enter(path: string, pick: number[] = []) {
    onOpen(path);
    onSelect(expandPick(members, pick, path));
    onSelectPlate(null);
  }

  /** A double click on piece `i` (or plate `k`): the next assembly around it opens, with what is under the pointer picked. */
  function enterAt(i: number | null, k: number | null = null): boolean {
    const path = nextIn(i !== null ? members[i]?.assembly : k !== null ? panels[k]?.assembly : undefined, open);
    if (!path || !members.some((m) => within(m.assembly, path))) return false;
    enter(path, i !== null ? [i] : []);
    if (i === null && k !== null && !plateOwner(members, panels[k], path)) onSelectPlate(k);
    return true;
  }

  /** Leaves the open assembly for the one around it; the one left stays selected. */
  function exit() {
    if (!open) return;
    onOpen(parentOf(open));
    onSelect(assemblyIndices(members, open));
    onSelectPlate(null);
  }

  /** Selects assembly `path`, opening the one it stands in. */
  function choose(path: string) {
    onOpen(parentOf(path));
    onSelect(assemblyIndices(members, path));
    onSelectPlate(null);
  }

  /** Keeps the open assembly open when it, or one around it, gets another path. */
  function follow(from: string, to: string) {
    if (open && within(open, from)) onOpen(rebase(open, from, to) ?? null);
  }

  /** The assembly the selection is exactly, or null. */
  const justOne = (sel: number[], whole: string[]) => (whole.length === 1 && assemblyIndices(members, whole[0]).length === sel.length ? whole[0] : null);

  function put(sel: number[], name: string, linked: boolean) {
    const plates = [...platesWith(members, panels, sel), ...extraPlates];
    const r = joinAssembly(members, panels, sel, plates, name, open, linked ? freeLink(members, panels) : null);
    onChange(r.members, r.panels);
    onSelect(r.members.flatMap((m, i) => (within(m.assembly, r.path) ? [i] : [])));
    clearExtra();
  }

  /** Joins the selection (and the plates added to it) after asking a name; plates added to one whole assembly just go in. */
  function startJoin(sel = selected) {
    if (!editing || !sel.length) return;
    const only = justOne(sel, wholeAssemblies(members, sel, open));
    if (only) {
      if (!extraPlates.length) return;
      onChange(members, setPlatesAssembly(panels, extraPlates, only));
      clearExtra();
      return;
    }
    if (sel.length + extraPlates.length < 2) return;
    onSelect(sel);
    setJoinFor(sel);
  }

  function split(sel = selected) {
    const names = wholeAssemblies(members, sel, open);
    if (!editing || !names.length) return;
    const r = splitAssemblies(members, panels, names);
    onChange(r.members, r.panels);
  }

  /** Takes pieces out of the open assembly, to the one around it. */
  function takeOut(sel = selected) {
    if (!editing || !open || !sel.length) return;
    const r = leaveAssembly(members, panels, sel, open);
    onChange(r.members, r.panels);
    onOpen(r.path ?? parentOf(open));
    onSelect([]);
  }

  /** Links the same assemblies `paths` so that they follow each other; one alone for its later copies. */
  function link(paths: string[]) {
    const r = linkTogether(drawing, paths, byCode);
    if (!r) {
      void showMessage({
        title: tr("Sklopovi nisu isti"),
        message: tr("Povezati se mogu samo sklopovi sa istim delovima na istim mestima (okrenuti ili u ogledalu smeju biti)."),
      });
      return;
    }
    onChange(r.members, r.panels);
    paths.forEach((p, i) => follow(p, r.paths[i]));
  }

  function unlink(paths: string[]) {
    const r = makeUnique(drawing, paths);
    onChange(r.members, r.panels);
    paths.forEach((p, i) => follow(p, r.paths[i]));
  }

  /** How many linked copies of `path` there are, itself counted; 0 when it has no link. */
  const copies = (path: string) => linkedPaths(drawing, path).length;
  /** How many copies a change in the open assembly reaches: its own, or those of the ones around it. */
  const reach = open ? Math.max(...levels(open).map(copies)) : 0;

  function one(path: string, sel: number[]): MenuItem {
    const n = copies(path);
    const group = linkOf(path) ? linkedPaths(drawing, path).filter((p) => parentOf(p) === parentOf(path)) : [];
    const twins = editing && !linkOf(path) ? assemblyNames(members, panels).filter((p) => p !== path && !linkOf(p) && sameShape(drawing, path, p, byCode)) : [];
    return {
      label: tr("Sklop „{0}“{1}", titleOf(path), n > 1 ? ` ⧉ ${n}` : ""),
      items: [
        {
          label: tr("Uđi u sklop"),
          shortcut: tr("dupli klik"),
          title: tr("Menjaš pojedinačne delove sklopa; ostatak crteža miruje"),
          onClick: () => enter(path),
        },
        ...(group.length > 1
          ? [{ label: tr("Izaberi sve kopije ({0})", group.length), onClick: () => onSelect(group.flatMap((p) => assemblyIndices(members, p))) }]
          : []),
        ...(editing
          ? ([
              { label: tr("Preimenuj…"), onClick: () => setRenameFor(path) },
              ...(n > 1
                ? [{ label: tr("Učini nezavisnim"), title: tr("Ovaj sklop više ne prati izmene ostalih kopija"), onClick: () => unlink([path]) }]
                : twins.length
                  ? [{ label: tr("Poveži sa istim sklopovima ({0})", twins.length + 1), title: tr(LINKED_TITLE), onClick: () => link([path, ...twins]) }]
                  : linkOf(path)
                    ? []
                    : [{ label: tr("Poveži buduće kopije"), title: tr(LINKED_TITLE), onClick: () => link([path]) }]),
              { label: tr("Razdvoji sklop"), shortcut: "Ctrl+Shift+J", onClick: () => split(sel) },
            ] satisfies MenuItem[])
          : []),
      ],
    };
  }

  /** The menu entries for selection `sel`: open, join, rename, link and split; inside an assembly, leave it. */
  function menu(sel: number[]): MenuItem[] {
    const whole = wholeAssemblies(members, sel, open);
    const items: MenuItem[] = [];
    if (whole.length === 1) items.push(one(whole[0], sel));
    else if (whole.length > 1 && editing) {
      const linked = new Set(whole.map((p) => linkOf(p)?.id));
      const together = linked.size === 1 && !linked.has(undefined);
      items.push({
        label: tr("Sklopovi ({0})", whole.length),
        items: [
          ...(together ? [] : [{ label: tr("Poveži kao iste"), title: tr(LINKED_TITLE), onClick: () => link(whole) }]),
          ...(whole.some((p) => copies(p) > 1)
            ? [
                {
                  label: tr("Učini nezavisnim od ostalih"),
                  title: tr("Izabrani više ne prate izmene ostalih kopija; iste među njima ostaju povezane"),
                  onClick: () => unlink(whole),
                },
              ]
            : []),
          { label: tr("Razdvoji sklopove"), shortcut: "Ctrl+Shift+J", onClick: () => split(sel) },
        ],
      });
    }
    const only = justOne(sel, whole);
    const extra = sel === selected ? extraPlates.length : 0;
    if (editing && only && extra) {
      items.push({
        label: tr("Dodaj {0} u sklop „{1}“", extra > 1 ? tr("ploče ({0})", extra) : tr("ploču"), titleOf(only)),
        shortcut: "Ctrl+J",
        onClick: () => startJoin(sel),
      });
    } else if (editing && !only && sel.length + extra > 1) {
      if (whole.length === 1)
        items.push({
          label: tr("Dodaj izabrano u sklop „{0}“", titleOf(whole[0])),
          title: tr("Ostali izabrani delovi ulaze u taj sklop"),
          onClick: () => put(sel, titleOf(whole[0]), false),
        });
      items.push({
        label: whole.length ? tr("Spoji u jedan sklop…") : tr("Spoji u sklop…"),
        shortcut: "Ctrl+J",
        title: tr("Izabrani delovi postaju jedan element: bira se jednim klikom, pomera, kopira i briše zajedno. Sklopovi u njemu ostaju sklopovi."),
        onClick: () => startJoin(sel),
      });
    }
    if (open) {
      if (editing && sel.length)
        items.push({
          label: sel.length > 1 ? tr("Izdvoji iz sklopa ({0})", sel.length) : tr("Izdvoji iz sklopa"),
          title: tr("Izabrani delovi više nisu deo sklopa „{0}“", titleOf(open)),
          onClick: () => takeOut(sel),
        });
      items.push({ label: tr("Izađi iz sklopa „{0}“", titleOf(open)), shortcut: tr("Esc"), onClick: exit });
    }
    return items;
  }

  /** The menu entries for plate `k`: pick or open its assembly, take it out, or put it in one. */
  function plateMenu(k: number): MenuItem[] {
    const p = panels[k];
    if (!editing || !p) return [];
    const owner = plateOwner(members, p, open);
    const place = (path: string | null) => {
      onChange(members, setPlatesAssembly(panels, [k], path));
      if (path && path !== open) {
        onSelectPlate(null);
        onSelect(expandPick(members, assemblyIndices(members, path).slice(0, 1), open));
      } else if (open) onSelectPlate(null);
    };
    if (owner) {
      return [
        {
          label: tr("Sklop „{0}“", titleOf(owner)),
          items: [
            {
              label: tr("Izaberi ceo sklop"),
              title: tr("Klik na ploču bira ceo sklop"),
              onClick: () => (onSelectPlate(null), onSelect(assemblyIndices(members, owner))),
            },
            { label: tr("Uđi u sklop"), shortcut: tr("dupli klik"), onClick: () => void enterAt(null, k) },
            { label: tr("Izdvoji ploču iz sklopa"), title: tr("Ploča se opet bira i pomera sama"), onClick: () => place(open) },
          ],
        },
      ];
    }
    if (open && within(p.assembly, open))
      return [{ label: tr("Izdvoji ploču iz sklopa"), title: tr("Ploča se opet bira i pomera sama"), onClick: () => place(parentOf(open)) }];
    // The assembly it lies on comes first.
    const near = plateAssembly(members, p, null);
    const names = assemblyNames(members).sort((a, b) => Number(b === near) - Number(a === near));
    if (open || !names.length) return [];
    return [
      {
        label: tr("Dodaj u sklop"),
        items: names
          .slice(0, 30)
          .map((n) => ({ label: tr("„{0}“", pathTitle(n)), title: tr("Ploča se bira, pomera, kopira i briše zajedno sa sklopom"), onClick: () => place(n) })),
      },
    ];
  }

  const close = (what: (v: null) => void) => {
    what(null);
    onDone();
  };
  const dialogs = (
    <>
      {joinFor && (
        <AssemblyDialog
          title={tr("Spoji u sklop")}
          count={joinFor.length}
          plates={new Set([...platesWith(members, panels, joinFor), ...extraPlates]).size}
          initial={suggestAssemblyName(members, panels, joinFor, open)}
          taken={namesBesides(members, panels, joinFor, open)}
          linkable
          onClose={() => close(setJoinFor)}
          onSubmit={(name, linked) => {
            put(joinFor, name, linked);
            close(setJoinFor);
          }}
        />
      )}
      {renameFor && (
        <AssemblyDialog
          title={tr("Preimenuj sklop")}
          count={assemblyIndices(members, renameFor).length}
          initial={titleOf(renameFor)}
          taken={takenNames(members, panels, parentOf(renameFor)).filter((n) => n !== titleOf(renameFor))}
          onClose={() => close(setRenameFor)}
          onSubmit={(name) => {
            const r = renameAssembly(members, panels, renameFor, name);
            onChange(r.members, r.panels);
            follow(renameFor, r.path);
            close(setRenameFor);
          }}
        />
      )}
    </>
  );

  return { enter, enterAt, exit, choose, startJoin, split, takeOut, rename: setRenameFor, menu, plateMenu, copies, reach, dialogs };
}

/** "Unutar: Regal › Stranica", over the view while an assembly is open; a click on one around it goes out to it. */
export function OpenAssemblyBar({
  open,
  copies,
  onOpen,
  onExit,
  className = "",
}: {
  open: string;
  copies: number;
  onOpen: (path: string) => void;
  onExit: () => void;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-md bg-amber-950/90 px-3 py-1.5 text-xs text-amber-100 shadow-lg ring-1 ring-amber-700 ${className}`}
    >
      <span>
        {tr("Unutar sklopa")}{" "}
        {levels(open).map((path, i, all) => (
          <Fragment key={path}>
            {i > 0 && " › "}
            {path === open ? (
              <b>{tr("„{0}“", titleOf(path))}</b>
            ) : (
              <button className="underline decoration-amber-600 underline-offset-2 hover:text-white" onClick={() => onOpen(all[i])}>
                {titleOf(path)}
              </button>
            )}
          </Fragment>
        ))}
        {copies > 1 && <span title={tr(LINKED_TITLE)}> {tr("· ⧉ izmene važe za sve kopije ({0})", copies)}</span>}
      </span>
      <button className="rounded border border-amber-600 bg-amber-900 px-2 py-0.5 font-semibold hover:bg-amber-800" onClick={onExit}>
        {tr("Izađi (Esc)")}
      </button>
    </div>
  );
}
