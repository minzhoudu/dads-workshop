import { tr } from "@/lib/i18n";
import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { levels, linkOf, parentOf, titleOf, within } from "@/lib/assembly";
import { toUnit } from "@/lib/format";
import type { MemberDraft, PanelDraft, ProfileLite } from "@/lib/types";

interface Node {
  path: string;
  children: Node[];
  /** Pieces and plates standing directly in it. */
  pieces: number[];
  plates: number[];
  /** All its pieces, with those of the assemblies in it. */
  all: number[];
}

/** The assemblies as they stand in each other, with what is in none of them at the top. */
function treeOf(members: MemberDraft[], panels: PanelDraft[]): Node {
  const root: Node = { path: "", children: [], pieces: [], plates: [], all: [] };
  const nodes = new Map<string, Node>();
  const nodeFor = (path: string): Node => {
    let node = nodes.get(path);
    if (!node) {
      node = { path, children: [], pieces: [], plates: [], all: [] };
      nodes.set(path, node);
      const parent = parentOf(path);
      (parent ? nodeFor(parent) : root).children.push(node);
    }
    return node;
  };
  members.forEach((m, i) => {
    (m.assembly ? nodeFor(m.assembly) : root).pieces.push(i);
    if (m.assembly) for (const path of levels(m.assembly)) nodeFor(path).all.push(i);
  });
  panels.forEach((p, k) => (p.assembly ? nodeFor(p.assembly) : root).plates.push(k));
  return root;
}

const eye = (on: boolean) => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    {on ? <circle cx="12" cy="12" r="2.8" /> : <path d="M4 4l16 16" />}
  </svg>
);

export interface StructureProps {
  members: MemberDraft[];
  panels: PanelDraft[];
  byCode: Map<string, ProfileLite>;
  selected: ReadonlySet<number>;
  selPlate: number | null;
  open: string | null;
  hidden: ReadonlySet<number>;
  /** The plates hidden one by one. */
  hiddenPlates: ReadonlySet<number>;
  onAssembly: (path: string) => void;
  onEnter: (path: string) => void;
  onPiece: (i: number, additive: boolean) => void;
  onPlate: (k: number) => void;
  onShow: (indices: number[], show: boolean) => void;
  onShowPlates: (plates: number[], show: boolean) => void;
  /** A right click on a row: the same menu as on the thing itself. */
  onMenu: (e: MouseEvent, at: { index: number } | { plate: number }) => void;
  /** The piece whose row is under the pointer, to light it up in the view. */
  onHover: (i: number | null) => void;
}

/**
 * Every piece of the drawing as a tree of assemblies (an outliner): a click selects, a double
 * click opens the assembly, the eye hides. What stands in an assembly is selected inside it.
 *
 * With the keyboard it is one stop for Tab; the arrows go through the rows and fold them, Enter or
 * Space selects, Shift+Enter opens an assembly and the menu key shows the same menu as a right click.
 */
export function StructureTree(props: StructureProps) {
  const { members, panels, byCode, selected, selPlate, open, hidden } = props;
  const tree = useMemo(() => treeOf(members, panels), [members, panels]);
  const copies = useMemo(() => {
    const out = new Map<number, number>();
    const walk = (n: Node) => {
      const id = n.path ? linkOf(n.path)?.id : undefined;
      if (id !== undefined) out.set(id, (out.get(id) ?? 0) + 1);
      n.children.forEach(walk);
    };
    walk(tree);
    return out;
  }, [tree]);
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const toggle = (path: string) =>
    setShown((s) => {
      const next = new Set(s);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const eyeButton = (indices: number[], name: string, plates = false) => {
    const off = indices.length > 0 && indices.every((i) => (plates ? props.hiddenPlates : hidden).has(i));
    return (
      <button
        tabIndex={-1}
        className={`shrink-0 rounded p-0.5 ${off ? "text-spark-300" : "text-steel-500 hover:text-steel-200"}`}
        title={off ? tr("Prikaži") : tr("Sakrij")}
        aria-label={`${off ? tr("Prikaži") : tr("Sakrij")} ${name}`}
        onClick={(e) => {
          e.stopPropagation();
          if (plates) props.onShowPlates(indices, off);
          else props.onShow(indices, off);
        }}
      >
        {eye(!off)}
      </button>
    );
  };

  const rowClass = (on: boolean, faded: boolean) =>
    `flex cursor-pointer items-center gap-1 rounded py-0.5 pr-1 outline-none select-none focus-visible:ring-1 focus-visible:ring-spark-400 [content-visibility:auto] ${on ? "bg-spark-500/25 text-spark-100" : "hover:bg-steel-800/80"} ${faded ? "opacity-50" : ""}`;
  const outside = (path: string | undefined) => open !== null && !within(path, open) && !(path && within(open, path));

  /** Whether the focus is on a row: the list is then no stop of its own, so Shift+Tab leaves it. */
  const [inside, setInside] = useState(false);
  function rowKeys(e: KeyboardEvent<HTMLElement>, node?: { path: string; unfolded: boolean }) {
    const row = e.currentTarget;
    if (e.target !== row) return;
    const list = [...(row.closest("[role=tree]")?.querySelectorAll<HTMLElement>("[data-tree-row]") ?? [])];
    const to = (i: number) => list[Math.min(Math.max(i, 0), list.length - 1)]?.focus();
    if (e.key === "ArrowDown") to(list.indexOf(row) + 1);
    else if (e.key === "ArrowUp") to(list.indexOf(row) - 1);
    else if (e.key === "Home") to(0);
    else if (e.key === "End") to(list.length - 1);
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      if (node && node.unfolded !== (e.key === "ArrowRight")) toggle(node.path);
    } else if (e.key === "Enter" && e.shiftKey && node) props.onEnter(node.path);
    else if (e.key === "Enter" || e.key === " ") row.click();
    else return;
    // The arrows would move the chosen pieces or the camera.
    e.preventDefault();
    e.stopPropagation();
  }

  function rows(node: Node, depth: number): ReactNode {
    const pad = { paddingLeft: `${depth * 0.85 + 0.25}rem` };
    return (
      <>
        {node.children.map((n) => {
          // The way to the open assembly is always unfolded.
          const unfolded = shown.has(n.path) || (open !== null && within(open, n.path));
          const on = n.all.length > 0 && n.all.every((i) => selected.has(i));
          const link = linkOf(n.path);
          const count = link ? (copies.get(link.id) ?? 1) : 0;
          const title = titleOf(n.path);
          return (
            <li key={n.path} role="treeitem" aria-expanded={unfolded} aria-selected={on}>
              <div
                data-tree-row={on ? "on" : ""}
                tabIndex={-1}
                onKeyDown={(e) => rowKeys(e, { path: n.path, unfolded })}
                className={`${rowClass(on, outside(n.path))} ${open === n.path ? "ring-1 ring-amber-600" : ""}`}
                style={pad}
                title={tr("{0} · dupli klik ulazi u sklop", title)}
                onClick={() => props.onAssembly(n.path)}
                onDoubleClick={() => props.onEnter(n.path)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  props.onAssembly(n.path);
                  if (n.all.length) props.onMenu(e, { index: n.all[0] });
                }}
              >
                <button
                  tabIndex={-1}
                  className="w-4 shrink-0 text-steel-400 hover:text-steel-100"
                  aria-label={unfolded ? tr("Skupi") : tr("Raširi")}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(n.path);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  {unfolded ? "▾" : "▸"}
                </button>
                <span className="min-w-0 flex-1 truncate font-semibold text-steel-100">{title}</span>
                {count > 1 && (
                  <span
                    className="shrink-0 rounded bg-sky-500/15 px-1 text-[10px] text-sky-200"
                    title={tr("Povezane kopije: {0}. Izmena jedne menja sve.", count)}
                  >
                    ⧉ {count}
                  </span>
                )}
                <span className="shrink-0 text-steel-500 tabular-nums">{n.all.length}</span>
                {eyeButton(n.all, title)}
              </div>
              {unfolded && <ul role="group">{rows(n, depth + 1)}</ul>}
            </li>
          );
        })}
        {node.pieces.map((i) => {
          const m = members[i];
          const on = selected.has(i);
          return (
            <li key={i} role="treeitem" aria-selected={on}>
              <div
                data-tree-row={on ? "on" : ""}
                tabIndex={-1}
                onKeyDown={(e) => rowKeys(e)}
                className={rowClass(on, outside(m.assembly))}
                style={pad}
                title={tr("{0} · {1} · dužina između krajeva, mm", m.label || tr("Šipka"), byCode.get(m.profileCode)?.name ?? m.profileCode)}
                onClick={(e) => props.onPiece(i, e.ctrlKey || e.metaKey)}
                onMouseEnter={() => props.onHover(i)}
                onMouseLeave={() => props.onHover(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!on) props.onPiece(i, false);
                  props.onMenu(e, { index: i });
                }}
              >
                <span className="w-4 shrink-0 text-center text-steel-600">–</span>
                <span className="min-w-0 flex-1 truncate text-steel-200">{m.label || tr("Šipka")}</span>
                <span className="shrink-0 text-steel-500 tabular-nums">{toUnit(Math.hypot(m.a[0] - m.b[0], m.a[1] - m.b[1], m.a[2] - m.b[2]))}</span>
                {eyeButton([i], m.label)}
              </div>
            </li>
          );
        })}
        {node.plates.map((k) => (
          <li key={`p${k}`} role="treeitem" aria-selected={selPlate === k}>
            <div
              data-tree-row={selPlate === k ? "on" : ""}
              tabIndex={-1}
              onKeyDown={(e) => rowKeys(e)}
              className={rowClass(selPlate === k, outside(panels[k].assembly))}
              style={pad}
              onClick={() => props.onPlate(k)}
              onContextMenu={(e) => {
                e.preventDefault();
                props.onPlate(k);
                props.onMenu(e, { plate: k });
              }}
            >
              <span className="w-4 shrink-0 text-center text-steel-500">▱</span>
              <span className="min-w-0 flex-1 truncate text-steel-200">{panels[k].label || tr("Ploča")}</span>
              {eyeButton([k], panels[k].label || tr("ploču"), true)}
            </div>
          </li>
        ))}
      </>
    );
  }

  if (!members.length && !panels.length) return <p className="px-2.5 py-3 text-steel-400">{tr("Crtež je prazan.")}</p>;
  return (
    <ul
      role="tree"
      aria-label={tr("Svi delovi")}
      className="overflow-y-auto p-1"
      tabIndex={inside ? -1 : 0}
      onFocus={(e) => {
        setInside(true);
        if (e.target !== e.currentTarget) return;
        const at = e.currentTarget.querySelector<HTMLElement>('[data-tree-row="on"]') ?? e.currentTarget.querySelector<HTMLElement>("[data-tree-row]");
        at?.focus();
      }}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setInside(false)}
    >
      {rows(tree, 0)}
    </ul>
  );
}
