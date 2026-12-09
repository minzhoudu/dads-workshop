"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/** A small turning ring, as tall as the text around it. */
export function Spinner({ className = "" }: { className?: string }) {
  return (
    <svg className={`inline-block h-[1em] w-[1em] shrink-0 animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21.5 12A9.5 9.5 0 0 0 12 2.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** A button's text while it waits: the spinner and `label` when `busy`, else the normal text. */
export function BusyLabel({ busy, label, children }: { busy: boolean; label: string; children: ReactNode }) {
  return busy ? (
    <span className="inline-flex items-center gap-2">
      <Spinner />
      {label}
    </span>
  ) : (
    <>{children}</>
  );
}

/** A form's submit button that shows a spinner and `pendingLabel` while the form's action runs. */
export function SubmitButton({ className, pendingLabel, children }: { className?: string; pendingLabel: string; children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending} aria-busy={pending}>
      <BusyLabel busy={pending} label={pendingLabel}>
        {children}
      </BusyLabel>
    </button>
  );
}

/** Inside a `<Link>`: a spinner that shows while the page it opens is loading. Always rendered, so nothing jumps. */
export function LinkPending({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return <Spinner className={`transition-opacity ${pending ? "opacity-100" : "opacity-0"} ${className}`} />;
}

/** Covers the page while something that ends on another page runs (deleting a project). */
export function BusyOverlay({ label }: { label: string }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-lg bg-steel-900 px-5 py-4 text-sm font-semibold text-steel-100 shadow-2xl ring-1 ring-steel-700">
        <Spinner className="text-spark-400" />
        {label}
      </div>
    </div>
  );
}
