"use client";

import { useTransition } from "react";
import { decide, type Decision } from "@/app/admin/actions";
import { askConfirm, showMessage, type DialogOptions } from "@/components/ui/dialogs";
import { BusyLabel } from "@/components/ui/Spinner";
import { reach } from "@/lib/reach";

/** What the administrator can decide about an account in its present state. */
export function DecisionButtons({ userId, email, status }: { userId: string; email: string; status: "pending" | "approved" | "blocked" }) {
  const [busy, start] = useTransition();

  const run = async (what: Decision, question?: DialogOptions) => {
    if (question && !(await askConfirm(question))) return;
    start(async () => {
      const res = await reach(() => decide(userId, what));
      if ("error" in res) await showMessage({ title: "Nije uspelo", message: res.error });
    });
  };

  const small = "btn px-3 py-1.5 text-xs";
  return (
    <div className="inline-flex gap-2">
      {status === "pending" && (
        <>
          <button className={`${small} btn-primary`} disabled={busy} onClick={() => run("approve")}>
            <BusyLabel busy={busy} label="Čuvam…">
              Prihvati
            </BusyLabel>
          </button>
          <button
            className={`${small} btn-ghost`}
            disabled={busy}
            onClick={() =>
              run("reject", {
                title: "Odbiti zahtev?",
                message: `Zahtev za ${email} se briše. Ista osoba može ponovo da pošalje zahtev.`,
                confirmLabel: "Odbij",
                cancelLabel: "Otkaži",
                danger: true,
              })
            }
          >
            Odbij
          </button>
        </>
      )}
      {status === "approved" && (
        <button
          className={`${small} btn-ghost`}
          disabled={busy}
          onClick={() =>
            run("block", {
              title: "Blokirati nalog?",
              message: `${email} se odmah odjavljuje i ne može da se prijavi. Projekti ostaju sačuvani, a nalog možete kasnije da odblokirate.`,
              confirmLabel: "Blokiraj",
              cancelLabel: "Otkaži",
              danger: true,
            })
          }
        >
          <BusyLabel busy={busy} label="Čuvam…">
            Blokiraj
          </BusyLabel>
        </button>
      )}
      {status === "blocked" && (
        <button className={`${small} btn-ghost`} disabled={busy} onClick={() => run("unblock")}>
          <BusyLabel busy={busy} label="Čuvam…">
            Odblokiraj
          </BusyLabel>
        </button>
      )}
    </div>
  );
}
