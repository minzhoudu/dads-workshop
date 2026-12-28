"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

export type MenuItem =
  | { label: string; shortcut?: string; onClick: () => void; disabled?: boolean; danger?: boolean; title?: string }
  | { label: string; items: MenuItem[]; disabled?: boolean }
  | "separator";

/** The visible part of the window, without the scrollbars (`innerWidth` counts them, so a menu by the edge hid under one). */
function viewport() {
  const d = document.documentElement;
  return { w: d.clientWidth || window.innerWidth, h: d.clientHeight || window.innerHeight };
}

/** The rows of a menu that can be picked, without those of its submenus. */
const rowsOf = (menu: HTMLElement) => [
  ...menu.querySelectorAll<HTMLElement>(":scope > [role=menuitem]:not(:disabled), :scope > div > [role=menuitem]:not(:disabled)"),
];

const PANEL = "z-50 min-w-56 rounded-lg border border-steel-600 bg-steel-850 py-1 text-sm shadow-2xl shadow-black/60";

/**
 * A small menu at a screen position; closes on outside click, Escape, scroll or resize. An item
 * with `items` opens a submenu beside it on hover or click (click for touch). It has the keyboard
 * while open: the arrows go through it and into submenus, Enter picks.
 */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  /** What had the keyboard when the menu opened (the drawing): an item clicked gives it back, so shortcuts go on working. */
  const [before] = useState(() => document.activeElement);
  const onPick = () => {
    if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    onClose();
  };
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);

  function onKeys(e: ReactKeyboardEvent) {
    const focus = document.activeElement as HTMLElement;
    const menu = focus.closest<HTMLElement>("[role=menu]") ?? ref.current;
    if (!menu) return;
    const row = focus.getAttribute("role") === "menuitem" ? focus : null;
    const step = (d: number) => {
      const list = rowsOf(menu);
      const at = row ? list.indexOf(row) : d > 0 ? -1 : list.length;
      list[(at + d + list.length) % list.length]?.focus();
    };
    switch (e.key) {
      case "ArrowDown":
        step(1);
        break;
      case "ArrowUp":
        step(-1);
        break;
      case "Home":
        rowsOf(menu)[0]?.focus();
        break;
      case "End":
        rowsOf(menu).at(-1)?.focus();
        break;
      case "ArrowRight":
      case "Enter":
      case " ": {
        if (!row) break;
        if (!row.hasAttribute("aria-haspopup")) {
          if (e.key !== "ArrowRight") row.click();
          break;
        }
        if (row.getAttribute("aria-expanded") !== "true") row.click();
        // The submenu is drawn by now or on the next frame.
        requestAnimationFrame(() => {
          const sub = row.parentElement?.querySelector<HTMLElement>("[role=menu]");
          if (sub) rowsOf(sub)[0]?.focus();
        });
        break;
      }
      case "ArrowLeft": {
        const parent = menu.parentElement?.querySelector<HTMLElement>(":scope > [aria-haspopup]");
        if (menu === ref.current || !parent) break;
        parent.focus();
        parent.click();
        break;
      }
      case "Tab":
      case "Escape":
        onPick();
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const v = viewport();
    el.style.left = `${Math.max(4, Math.min(x, v.w - r.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, v.h - r.height - 4))}px`;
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
      tabIndex={-1}
      className={`fixed outline-none ${PANEL}`}
      style={{ left: x, top: y }}
      onKeyDown={onKeys}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Items items={items} onPick={onPick} />
    </div>
  );
}

/** The rows of a menu; `onPick` closes it before the item's own action runs (which may open a dialog that takes the keyboard). */
function Items({ items, onPick }: { items: MenuItem[]; onPick: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  return items.map((item, i) => {
    if (item === "separator") return <div key={i} className="my-1 border-t border-steel-700" onPointerEnter={() => setOpen(null)} />;
    const row = "flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left outline-none disabled:opacity-35 disabled:hover:bg-transparent";
    if ("items" in item) {
      const isOpen = open === i && !item.disabled;
      return (
        <div key={i} className="relative" onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(i)}>
          <button
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={isOpen}
            disabled={item.disabled}
            className={`${row} text-steel-100 hover:bg-steel-700 focus-visible:bg-steel-700 ${isOpen ? "bg-steel-700" : ""}`}
            onClick={() => setOpen(isOpen ? null : i)}
          >
            <span>{item.label}</span>
            <span className="text-xs text-steel-400">▸</span>
          </button>
          {isOpen && <Submenu items={item.items} onPick={onPick} />}
        </div>
      );
    }
    return (
      <button
        key={i}
        role="menuitem"
        disabled={item.disabled}
        title={item.title}
        className={`${row} ${item.danger ? "text-red-300 hover:bg-red-950/60 focus-visible:bg-red-950/60" : "text-steel-100 hover:bg-steel-700 focus-visible:bg-steel-700"}`}
        onPointerEnter={() => setOpen(null)}
        onClick={() => {
          onPick();
          item.onClick();
        }}
      >
        <span>{item.label}</span>
        {item.shortcut && <span className="text-xs text-steel-400">{item.shortcut}</span>}
      </button>
    );
  });
}

/** A submenu beside its row: to the right, or to the left when there is no room, kept on screen. */
function Submenu({ items, onPick }: { items: MenuItem[]; onPick: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const v = viewport();
    if (r.right > v.w - 4) {
      el.style.left = "auto";
      el.style.right = "100%";
    }
    const over = r.bottom - (v.h - 4);
    if (over > 0) el.style.top = `${-over}px`;
  }, []);
  return (
    <div ref={ref} role="menu" className={`absolute top-0 left-full -mt-1 ${PANEL}`}>
      <Items items={items} onPick={onPick} />
    </div>
  );
}
