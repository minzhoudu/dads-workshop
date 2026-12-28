"use client";

import { usePrefs } from "@/lib/i18n/client";
import { tr } from "@/lib/i18n";
import { useTransition } from "react";
import { decide, deleteAccount, type Decision } from "@/app/admin/actions";
import { askConfirm, showMessage, type DialogOptions } from "@/components/ui/dialogs";
import { BusyLabel } from "@/components/ui/Spinner";
import { plural } from "@/lib/format";
import { reach } from "@/lib/reach";

/** What the administrator can decide about an account in its present state. */
export function DecisionButtons({
  userId,
  email,
  status,
  projects = 0,
}: {
  userId: string;
  email: string;
  status: "pending" | "approved" | "blocked";
  /** How many projects go with the account when it is deleted. */
  projects?: number;
}) {
  usePrefs();
  const [busy, start] = useTransition();

  const run = async (what: Decision, question?: DialogOptions) => {
    if (question && !(await askConfirm(question))) return;
    start(async () => {
      const res = await reach(() => decide(userId, what));
      if ("error" in res) await showMessage({ title: tr("Nije uspelo"), message: res.error });
    });
  };

  const remove = async () => {
    const what = projects ? `${projects} ${plural(projects, "projekat", "projekta", "projekata")}` : tr("nijedan projekat");
    const ok = await askConfirm({
      title: tr("Obrisati nalog?"),
      message: tr(
        "{0} se briše zajedno sa svim što mu pripada: {1}, cenovnik, profili, sačuvani delovi i podešavanja. Brisanje ne može da se poništi.",
        email,
        what,
      ),
      confirmLabel: tr("Obriši nalog"),
      cancelLabel: tr("Otkaži"),
      danger: true,
    });
    if (!ok) return;
    start(async () => {
      const res = await reach(() => deleteAccount(userId));
      if ("error" in res) await showMessage({ title: tr("Nalog nije obrisan"), message: res.error });
    });
  };

  const small = "btn px-3 py-1.5 text-xs";
  return (
    <div className="inline-flex gap-2">
      {status === "pending" && (
        <>
          <button className={`${small} btn-primary`} disabled={busy} onClick={() => run("approve")}>
            <BusyLabel busy={busy} label={tr("Čuvam…")}>
              {tr("Prihvati")}
            </BusyLabel>
          </button>
          <button
            className={`${small} btn-ghost`}
            disabled={busy}
            onClick={() =>
              run("reject", {
                title: tr("Odbiti zahtev?"),
                message: tr("Zahtev za {0} se briše. Ista osoba može ponovo da pošalje zahtev.", email),
                confirmLabel: tr("Odbij"),
                cancelLabel: tr("Otkaži"),
                danger: true,
              })
            }
          >
            {tr("Odbij")}
          </button>
        </>
      )}
      {status === "approved" && (
        <button
          className={`${small} btn-ghost`}
          disabled={busy}
          onClick={() =>
            run("block", {
              title: tr("Blokirati nalog?"),
              message: tr("{0} se odmah odjavljuje i ne može da se prijavi. Projekti ostaju sačuvani, a nalog možete kasnije da odblokirate.", email),
              confirmLabel: tr("Blokiraj"),
              cancelLabel: tr("Otkaži"),
              danger: true,
            })
          }
        >
          <BusyLabel busy={busy} label={tr("Čuvam…")}>
            {tr("Blokiraj")}
          </BusyLabel>
        </button>
      )}
      {status === "blocked" && (
        <button className={`${small} btn-ghost`} disabled={busy} onClick={() => run("unblock")}>
          <BusyLabel busy={busy} label={tr("Čuvam…")}>
            {tr("Odblokiraj")}
          </BusyLabel>
        </button>
      )}
      {status !== "pending" && (
        <button className={`${small} btn-ghost text-red-300 hover:text-red-200`} disabled={busy} onClick={remove}>
          {tr("Obriši")}
        </button>
      )}
    </div>
  );
}
