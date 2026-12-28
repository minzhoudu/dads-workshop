"use client";

import { tr } from "@/lib/i18n";
const BTN =
  "rounded-md border border-steel-600 bg-steel-800 px-2.5 py-1.5 text-xs font-semibold hover:border-steel-400 disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Copies of the selection, under the 3D view and the 2D drawing alike: one more, a row of them, and in 2D
 * mirrored, on the other side or spread evenly across the screen. The same are in the menu, under Kopije i nizovi.
 */
export function CopyTools({
  onDuplicate,
  onRow,
  flat,
}: {
  onDuplicate: () => void;
  onRow: () => void;
  /** In a 2D view: the mirrors and the spreading go across and up its screen. */
  flat?: {
    /** What the view looks along: "širina", "visina" or "dubina". */
    depthAxis: string;
    /** Whether there is something to spread between the outermost two, across and up the screen. */
    canSpread: { h: boolean; v: boolean };
    onMirror: (way: "h" | "v") => void;
    /** Null when the selection already stands in the middle. */
    onOpposite: (() => void) | null;
    onSpread: (way: "h" | "v") => void;
  };
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <button className={BTN} title={tr("Kopija pored izabranog (Ctrl+D)")} onClick={onDuplicate}>
        {tr("⧉ Dupliraj")}
      </button>
      <button className={BTN} title={tr("Npr. letvice ograde: koliko još komada, na kom razmaku i u kom pravcu")} onClick={onRow}>
        {tr("⋯ Niz kopija…")}
      </button>
      {flat && (
        <>
          <button className={BTN} title={tr("Kopija u ogledalu, desno od izabranog")} onClick={() => flat.onMirror("h")}>
            {tr("⇋ Ogledalo levo-desno")}
          </button>
          <button className={BTN} title={tr("Kopija u ogledalu, iznad izabranog")} onClick={() => flat.onMirror("v")}>
            {tr("⇅ Ogledalo gore-dole")}
          </button>
          <button
            className={BTN}
            disabled={!flat.onOpposite}
            title={tr("Kopija na istom mestu sa suprotne strane predmeta (po pravcu: {0}), npr. noga sa leve na desnu stranu stola", flat.depthAxis)}
            onClick={() => flat.onOpposite?.()}
          >
            {tr("⇄ Kopiraj na suprotnu stranu")}
          </button>
          {(["h", "v"] as const).map(
            (way) =>
              flat.canSpread[way] && (
                <button
                  key={way}
                  className={BTN}
                  title={tr("Krajnji ostaju, a srednji delovi ili sklopovi se raspoređuju na jednake razmake")}
                  onClick={() => flat.onSpread(way)}
                >
                  {way === "h" ? tr("⇹ Rasporedi ravnomerno ↔") : tr("⇕ Rasporedi ravnomerno ↕")}
                </button>
              ),
          )}
        </>
      )}
    </div>
  );
}
