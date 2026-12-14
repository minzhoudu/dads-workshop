"use client";

import { useEffect, useId, useState } from "react";
import { listParts, savePart } from "@/app/actions";
import { BusyLabel } from "@/components/ui/Spinner";
import { levels, titleOf, within } from "@/lib/assembly";
import { partFromPieces, piecesWord, platesWord } from "@/lib/parts";
import type { MemberDraft, PanelDraft } from "@/lib/types";

/** The name a part is first offered: the pieces' group when they share one, else the first one's name. */
function suggestedName(pieces: MemberDraft[]): string {
  // One assembly saved whole is named after it.
  const first = pieces[0]?.assembly;
  const around = first && levels(first).findLast((path) => pieces.every((m) => within(m.assembly, path)));
  if (around) return titleOf(around);
  const groups = new Set(pieces.map((m) => m.group));
  if (groups.size === 1 && pieces[0].group) return pieces[0].group;
  return pieces[0]?.label || "Moj deo";
}

/** "Sačuvaj kao moj deo": asks for a name and keeps the selected pieces (and the plates on them) in the user's own parts. */
export function SavePartDialog({ pieces, plates = [], onClose }: { pieces: MemberDraft[]; plates?: PanelDraft[]; onClose: () => void }) {
  const [name, setName] = useState(() => suggestedName(pieces));
  const [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const listId = useId();
  const trimmed = name.trim();
  const exists = names.includes(trimmed);

  useEffect(() => {
    let live = true;
    listParts()
      .then((rows) => live && setNames(rows.map((r) => r.name)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  async function submit() {
    if (!trimmed || busy || done) return;
    setBusy(true);
    setError(null);
    try {
      const r = await savePart({ name: trimmed, ...partFromPieces(pieces, trimmed, plates) });
      if ("error" in r) setError(r.error);
      else setDone(trimmed);
    } catch {
      setError("Čuvanje nije uspelo. Proveri vezu i pokušaj ponovo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
        if (e.key === "Enter") (done ? onClose : submit)();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Sačuvaj kao moj deo" className="card w-full max-w-md shadow-2xl">
        <h2 className="card-title">Sačuvaj kao moj deo</h2>
        {done ? (
          <p className="text-sm leading-relaxed text-steel-300">
            Deo „{done}“ je sačuvan. U bilo kom projektu ga ubacuješ desnim klikom pored modela → <b>Ubaci moj deo…</b> (ili dugmetom{" "}
            <b>Moji delovi</b> iznad modela), po želji i u ogledalu.
          </p>
        ) : (
          <>
            <label className="label" htmlFor={`${listId}-name`}>
              Naziv dela ({[piecesWord(pieces.length), platesWord(plates.length)].filter(Boolean).join(" i ")})
            </label>
            <input
              id={`${listId}-name`}
              className="input"
              value={name}
              list={listId}
              autoFocus
              maxLength={120}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setName(e.target.value)}
            />
            <datalist id={listId}>
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <p className="mt-2 text-xs text-steel-400">
              {exists
                ? `Već imaš deo „${trimmed}“ – biće zamenjen ovim.`
                : `Deo se čuva sa svim merama, profilima, rupama, okovom i spojevima${plates.length ? ", i sa pločama koje leže na njemu" : ""}, i može se ubaciti u bilo koji projekat.`}
            </p>
            {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          {done ? (
            <button className="btn btn-primary" autoFocus onClick={onClose}>
              U redu
            </button>
          ) : (
            <>
              <button className="btn btn-ghost" onClick={onClose}>
                Otkaži
              </button>
              <button className="btn btn-primary" onClick={submit} disabled={!trimmed || busy}>
                <BusyLabel busy={busy} label="Čuvam…">
                  {exists ? "Zameni deo" : "Sačuvaj"}
                </BusyLabel>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
