"use client";

import { usePrefs } from "@/lib/i18n/client";
import { tr } from "@/lib/i18n";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { keepTabIn } from "./Modal";

/**
 * The app's own question and message windows, in place of the browser's confirm() and alert(),
 * which look foreign, show the site's address and cannot be styled. Call `askConfirm` or
 * `showMessage` from anywhere on the client; `DialogHost` (once, in the root layout) draws them.
 */
export interface DialogOptions {
  title: string;
  message?: string;
  /** Text of the main button. */
  confirmLabel?: string;
  /** Text of the second button; a message window has none. */
  cancelLabel?: string;
  /** The main button is red, for deleting and the like. */
  danger?: boolean;
}

interface Open extends DialogOptions {
  id: number;
  kind: "confirm" | "message";
  resolve: (ok: boolean) => void;
}

let queue: Open[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function open(kind: Open["kind"], options: DialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    queue = [...queue, { ...options, kind, id: ++seq, resolve }];
    emit();
  });
}

/** Asks a yes/no question; true when the main button was chosen. */
export function askConfirm(options: DialogOptions): Promise<boolean> {
  return open("confirm", options);
}

/** Shows a message with one button. */
export function showMessage(options: DialogOptions): Promise<void> {
  return open("message", options).then(() => undefined);
}

function close(d: Open, ok: boolean) {
  queue = queue.filter((x) => x !== d);
  emit();
  d.resolve(ok);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function DialogHost() {
  usePrefs();
  const current = useSyncExternalStore(
    subscribe,
    () => queue[0] ?? null,
    () => null,
  );
  if (!current) return null;
  return <Dialog key={current.id} d={current} />;
}

function Dialog({ d }: { d: Open }) {
  const mainRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const titleId = `dialog-${d.id}`;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    mainRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(d, false);
      }
      if (e.key === "Tab") {
        e.stopPropagation();
        keepTabIn(cardRef.current, e);
      }
    };
    // Capture phase, so Escape closes this window and not also a dialog or editor underneath.
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [d]);

  const message = d.kind === "message";
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && close(d, false)}
    >
      <div
        ref={cardRef}
        role={message ? "dialog" : "alertdialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        className="card w-full max-w-md !bg-steel-900 p-5 shadow-2xl"
      >
        <h2 id={titleId} className="text-base font-semibold text-steel-100">
          {d.title}
        </h2>
        {d.message && <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-steel-300">{d.message}</p>}
        <div className="mt-5 flex justify-end gap-2">
          {!message && (
            <button className="btn btn-ghost" onClick={() => close(d, false)}>
              {d.cancelLabel ?? tr("Odustani")}
            </button>
          )}
          <button ref={mainRef} className={`btn ${d.danger ? "btn-danger" : "btn-primary"}`} onClick={() => close(d, true)}>
            {d.confirmLabel ?? (message ? tr("U redu") : tr("Nastavi"))}
          </button>
        </div>
      </div>
    </div>
  );
}
