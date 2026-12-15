"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

const STOPS = "a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), [tabindex='0']";

/** Tab goes round inside the window, so the keyboard never reaches the page behind it. */
export function keepTabIn(card: HTMLElement | null, e: Pick<KeyboardEvent, "shiftKey" | "preventDefault">) {
  const stops = [...(card?.querySelectorAll<HTMLElement>(STOPS) ?? [])].filter((x) => x.tabIndex >= 0 && x.getClientRects().length > 0);
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const edge = e.shiftKey ? at <= 0 : at === stops.length - 1;
  if (!edge) return;
  e.preventDefault();
  (stops[e.shiftKey ? stops.length - 1 : 0] ?? card)?.focus();
}

/**
 * The keyboard side of a window over the page: it takes the focus when it opens (unless a field in it
 * has `autoFocus`), keeps it while open, closes on Escape, and gives the focus back to what had it.
 * Put `card` on the window (with `tabIndex={-1}`, so a click on its text keeps the focus in it) and
 * `onKeyDown` around it.
 */
export function useModal<T extends HTMLElement>(onEscape: () => void) {
  const card = useRef<T>(null);
  // Read while rendering for the first time: by the time effects run, a field in the window may have the focus.
  const [before] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });

  useEffect(() => {
    const el = card.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    // The focus falls to the page when what had it is removed (a deleted row); the keys still belong here.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.activeElement && document.activeElement !== document.body) return;
      if (e.key === "Escape") escape.current();
      else if (e.key === "Tab") {
        e.preventDefault();
        el?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      setTimeout(() => {
        const free = !document.activeElement || document.activeElement === document.body;
        if (!el?.isConnected && free && before?.isConnected) before.focus({ preventScroll: true });
      });
    };
  }, [before]);

  const onKeyDown = (e: KeyboardEvent) => {
    // Nothing typed here reaches the drawing the window was opened from.
    e.stopPropagation();
    if (e.key === "Escape") onEscape();
    if (e.key === "Tab") keepTabIn(card.current, e);
  };
  return { card, onKeyDown };
}

/**
 * A window over the page. With `onSubmit` it is a form: Enter in a field submits it, so every other
 * button in it needs `type="button"`.
 */
export function Modal({
  label,
  className = "",
  children,
  onClose,
  onEscape = onClose,
  onSubmit,
  onKeyDown,
}: {
  /** The window's name for a screen reader. */
  label: string;
  /** Its width and whatever else the card needs. */
  className?: string;
  children: ReactNode;
  onClose: () => void;
  /** When Escape does something else first (gives up a rename). */
  onEscape?: () => void;
  onSubmit?: () => void;
  /** Keys of the window's own. */
  onKeyDown?: (e: KeyboardEvent) => void;
}) {
  const { card, onKeyDown: keep } = useModal<HTMLDivElement & HTMLFormElement>(onEscape);
  const Card = onSubmit ? "form" : "div";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        keep(e);
        onKeyDown?.(e);
      }}
    >
      <Card
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`card max-h-[94dvh] w-full overflow-y-auto shadow-2xl outline-none ${className}`}
        onSubmit={
          onSubmit &&
          ((e: FormEvent) => {
            e.preventDefault();
            e.stopPropagation();
            onSubmit();
          })
        }
      >
        {children}
      </Card>
    </div>
  );
}
