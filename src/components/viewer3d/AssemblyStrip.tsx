import type { ReactNode } from "react";
import { assemblyIndices, titleOf, wholeAssemblies } from "@/lib/assembly";
import { pieces as countPieces, plural } from "@/lib/format";
import type { MemberDraft } from "@/lib/types";

/**
 * The line above the selection panel for assemblies: what is selected and what can be done with it
 * (join, open, rename, split), or that an assembly is open.
 */
export function AssemblyStrip(props: {
  members: MemberDraft[];
  sel: number[];
  /** Plates added to the selection with Ctrl+click. */
  plates: number;
  open: string | null;
  editing: boolean;
  /** How many linked copies of an assembly there are. */
  copies: (path: string) => number;
  onJoin: () => void;
  onEnter: (name: string) => void;
  onExit: () => void;
  onRename: (name: string) => void;
  onSplit: () => void;
  onLeave: () => void;
}) {
  const { members, sel, open, editing, plates } = props;
  const whole = wholeAssemblies(members, sel, open);
  const platesNote = plates ? ` + ${plates} ${plates === 1 ? "ploča" : plates < 5 ? "ploče" : "ploča"}` : "";
  const btn = "rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400";
  const justOne = whole.length === 1 && assemblyIndices(members, whole[0]).length === sel.length;
  let body: ReactNode = null;
  if (open && !whole.length) {
    body = (
      <>
        <span>
          Unutar sklopa <b className="text-amber-200">„{titleOf(open)}“</b>
          {sel.length ? ` · izabrano ${sel.length}` : " · klikni deo da ga menjaš"}
        </span>
        {editing && sel.length > 0 && (
          <button className={btn} onClick={props.onLeave} title="Izabrani delovi više nisu deo sklopa">
            Izdvoji iz sklopa
          </button>
        )}
        {editing && sel.length + plates > 1 && (
          <button className={btn} onClick={props.onJoin} title="Ctrl+J: izabrano postaje sklop u ovom sklopu">
            ⧉ Spoji u sklop (Ctrl+J)
          </button>
        )}
        <button className={btn} onClick={props.onExit}>
          Izađi iz sklopa (Esc)
        </button>
      </>
    );
  } else if (justOne) {
    const n = sel.length;
    body = (
      <>
        <span>
          Sklop <b className="text-orange-200">„{titleOf(whole[0])}“</b> · {countPieces(n)}
          {props.copies(whole[0]) > 1 && ` · ⧉ ${props.copies(whole[0])} ${plural(props.copies(whole[0]), "povezana kopija", "povezane kopije", "povezanih kopija")}`}
        </span>
        {editing && plates > 0 && (
          <button className={btn} onClick={props.onJoin} title="Ctrl+J: ploče se biraju i pomeraju zajedno sa sklopom">
            ⧉ Dodaj {plates === 1 ? "ploču" : `ploče (${plates})`} u sklop (Ctrl+J)
          </button>
        )}
        <button className={btn} onClick={() => props.onEnter(whole[0])} title="Ili dupli klik na sklop">
          Uđi u sklop
        </button>
        {editing && (
          <>
            <button className={btn} onClick={() => props.onRename(whole[0])}>
              Preimenuj
            </button>
            <button className={btn} onClick={props.onSplit} title="Ctrl+Shift+J">
              Razdvoji
            </button>
          </>
        )}
      </>
    );
  } else if (editing && sel.length + plates > 1) {
    body = (
      <>
        <span className="text-steel-400">
          {whole.length ? `Izabrano ${whole.length > 1 ? `${whole.length} sklopa` : "sklop"} i još delova` : sel.length > 1 ? "Više izabranih delova" : "Izabran deo"}
          {platesNote}.
        </span>
        <button className={btn} onClick={props.onJoin} title="Ctrl+J: izabrano postaje jedan element koji se bira jednim klikom">
          ⧉ Spoji u sklop (Ctrl+J)
        </button>
        {whole.length > 1 && (
          <button className={btn} onClick={props.onSplit}>
            Razdvoji sklopove
          </button>
        )}
      </>
    );
  }
  if (!body) return null;
  return <div className="flex flex-wrap items-center gap-2 rounded-md bg-steel-900/60 px-3 py-1.5 text-xs text-steel-300 ring-1 ring-steel-700">{body}</div>;
}
