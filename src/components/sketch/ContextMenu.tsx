"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

export type MenuItem =
  | { label: string; shortcut?: string; onClick: () => void; disabled?: boolean; danger?: boolean }
  | "separator";

/** A small menu at a screen position; closes on outside click, Escape, scroll or resize. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-50 min-w-56 overflow-hidden rounded-lg border border-steel-600 bg-steel-850 py-1 text-sm shadow-2xl shadow-black/60"
      style={{ left: x, top: y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) =>
        item === "separator" ? (
          <div key={i} className="my-1 border-t border-steel-700" />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={item.disabled}
            className={`flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left disabled:opacity-35 ${
              item.danger ? "text-red-300 hover:bg-red-950/60" : "text-steel-100 hover:bg-steel-700"
            } disabled:hover:bg-transparent`}
            onClick={() => {
              onClose();
              item.onClick();
            }}
          >
            <span>{item.label}</span>
            {item.shortcut && <span className="text-xs text-steel-400">{item.shortcut}</span>}
          </button>
        ),
      )}
    </div>
  );
}
