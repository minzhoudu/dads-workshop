import { tr } from "@/lib/i18n";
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
  const platesNote = plates ? ` + ${plates} ${plates === 1 ? tr("ploča") : plates < 5 ? tr("ploče") : tr("ploča")}` : "";
  const btn = "rounded-md border border-steel-600 bg-steel-800 px-2 py-1 text-xs font-semibold hover:border-steel-400";
  const justOne = whole.length === 1 && assemblyIndices(members, whole[0]).length === sel.length;
  let body: ReactNode = null;
  if (open && !whole.length) {
    body = (
      <>
        <span>
          {tr("Unutar sklopa")} <b className="text-amber-200">{tr("„{0}“", titleOf(open))}</b>
          {sel.length ? ` ${tr("· izabrano {0}", sel.length)}` : ` ${tr("· klikni deo da ga menjaš")}`}
        </span>
        {editing && sel.length > 0 && (
          <button className={btn} onClick={props.onLeave} title={tr("Izabrani delovi više nisu deo sklopa")}>
            {tr("Izdvoji iz sklopa")}
          </button>
        )}
        {editing && sel.length + plates > 1 && (
          <button className={btn} onClick={props.onJoin} title={tr("Ctrl+J: izabrano postaje sklop u ovom sklopu")}>
            {tr("⧉ Spoji u sklop (Ctrl+J)")}
          </button>
        )}
        <button className={btn} onClick={props.onExit}>
          {tr("Izađi iz sklopa (Esc)")}
        </button>
      </>
    );
  } else if (justOne) {
    const n = sel.length;
    body = (
      <>
        <span>
          {tr("Sklop")} <b className="text-orange-200">{tr("„{0}“", titleOf(whole[0]))}</b> · {countPieces(n)}
          {props.copies(whole[0]) > 1 &&
            ` · ⧉ ${props.copies(whole[0])} ${plural(props.copies(whole[0]), "povezana kopija", "povezane kopije", "povezanih kopija")}`}
        </span>
        {editing && plates > 0 && (
          <button className={btn} onClick={props.onJoin} title={tr("Ctrl+J: ploče se biraju i pomeraju zajedno sa sklopom")}>
            {tr("⧉ Dodaj {0} u sklop (Ctrl+J)", plates === 1 ? tr("ploču") : tr("ploče ({0})", plates))}
          </button>
        )}
        <button className={btn} onClick={() => props.onEnter(whole[0])} title={tr("Ili dupli klik na sklop")}>
          {tr("Uđi u sklop")}
        </button>
        {editing && (
          <>
            <button className={btn} onClick={() => props.onRename(whole[0])}>
              {tr("Preimenuj")}
            </button>
            <button className={btn} onClick={props.onSplit} title={tr("Ctrl+Shift+J")}>
              {tr("Razdvoji")}
            </button>
          </>
        )}
      </>
    );
  } else if (editing && sel.length + plates > 1) {
    body = (
      <>
        <span className="text-steel-400">
          {whole.length
            ? tr("Izabrano {0} i još delova", whole.length > 1 ? tr("{0} sklopa", whole.length) : tr("sklop"))
            : sel.length > 1
              ? tr("Više izabranih delova")
              : tr("Izabran deo")}
          {platesNote}.
        </span>
        <button className={btn} onClick={props.onJoin} title={tr("Ctrl+J: izabrano postaje jedan element koji se bira jednim klikom")}>
          {tr("⧉ Spoji u sklop (Ctrl+J)")}
        </button>
        {whole.length > 1 && (
          <button className={btn} onClick={props.onSplit}>
            {tr("Razdvoji sklopove")}
          </button>
        )}
      </>
    );
  }
  if (!body) return null;
  return <div className="flex flex-wrap items-center gap-2 rounded-md bg-steel-900/60 px-3 py-1.5 text-xs text-steel-300 ring-1 ring-steel-700">{body}</div>;
}
