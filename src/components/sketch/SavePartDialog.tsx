"use client";

import { tr } from "@/lib/i18n";
import { useEffect, useId, useState } from "react";
import { useWorkspaceServer } from "@/components/workspace/server";
import { Modal } from "@/components/ui/Modal";
import { BusyLabel } from "@/components/ui/Spinner";
import { levels, titleOf, within } from "@/lib/assembly";
import { MAX_LABEL } from "@/lib/limits";
import { partFromPieces, piecesWord, platesWord } from "@/lib/parts";
import type { MemberDraft, PanelDraft } from "@/lib/types";

/** The name a part is first offered: the assembly they are all in, else the first one's name. */
function suggestedName(pieces: MemberDraft[]): string {
  // One assembly saved whole is named after it.
  const first = pieces[0]?.assembly;
  const around = first && levels(first).findLast((path) => pieces.every((m) => within(m.assembly, path)));
  if (around) return titleOf(around);
  return pieces[0]?.label || tr("Moj deo");
}

/** "Sačuvaj kao moj deo": asks for a name and keeps the selected pieces (and the plates on them) in the user's own parts. */
export function SavePartDialog({ pieces, plates = [], onClose }: { pieces: MemberDraft[]; plates?: PanelDraft[]; onClose: () => void }) {
  const { listParts, savePart } = useWorkspaceServer();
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
  }, [listParts]);

  async function submit() {
    if (!trimmed || busy || done) return;
    setBusy(true);
    setError(null);
    try {
      const r = await savePart({ name: trimmed, ...partFromPieces(pieces, trimmed, plates) });
      if ("error" in r) setError(r.error);
      else setDone(trimmed);
    } catch {
      setError(tr("Čuvanje nije uspelo. Proveri vezu i pokušaj ponovo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal label={tr("Sačuvaj kao moj deo")} className="max-w-md" onClose={onClose} onSubmit={done ? onClose : submit}>
      <h2 className="card-title">{tr("Sačuvaj kao moj deo")}</h2>
      {done ? (
        <p className="text-sm leading-relaxed text-steel-300">
          {tr("Deo „{0}“ je sačuvan. U bilo kom projektu ga ubacuješ desnim klikom pored modela →", done)} <b>{tr("Ubaci moj deo…")}</b> {tr("(ili dugmetom")}{" "}
          <b>{tr("Moji delovi")}</b> {tr("iznad modela), po želji i u ogledalu.")}
        </p>
      ) : (
        <>
          <label className="label" htmlFor={`${listId}-name`}>
            {tr("Naziv dela ({0})", plates.length ? tr("{0} i {1}", piecesWord(pieces.length), platesWord(plates.length)) : piecesWord(pieces.length))}
          </label>
          <input
            id={`${listId}-name`}
            className="input"
            value={name}
            list={listId}
            autoFocus
            maxLength={MAX_LABEL}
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
              ? tr("Već imaš deo „{0}“ – biće zamenjen ovim.", trimmed)
              : tr(
                  "Deo se čuva sa svim merama, profilima, rupama, okovom i spojevima{0}, i može se ubaciti u bilo koji projekat.",
                  plates.length ? tr(", i sa pločama koje leže na njemu") : "",
                )}
          </p>
          {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
        </>
      )}
      <div className="mt-4 flex justify-end gap-2">
        {done ? (
          <button type="submit" className="btn btn-primary" autoFocus>
            {tr("U redu")}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {tr("Otkaži")}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!trimmed || busy}>
              <BusyLabel busy={busy} label={tr("Čuvam…")}>
                {exists ? tr("Zameni deo") : tr("Sačuvaj")}
              </BusyLabel>
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
