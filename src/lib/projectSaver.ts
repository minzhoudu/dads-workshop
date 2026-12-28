import { tr } from "@/lib/i18n";
import { revalidateProject, saveProject, type SavePayload, type SaveResult } from "@/app/actions";

/** Wait after the last change before saving, so a drag, typing or a few quick changes save once. */
const DELAY_MS = 2000;
/** Waits between tries while the server cannot be reached; the last one repeats. */
const RETRY_MS = [3_000, 10_000, 30_000, 60_000];

export type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: Date }
  | { kind: "error"; reason: "offline" | "refused" | "signedOut" | "conflict"; message: string };

export const IDLE: SaveState = { kind: "idle" };

/** A fresh mark. `randomUUID` is missing where the page is not served securely (a phone on the local network). */
const newId = () => ("randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

/**
 * Saves one project in the background, one save at a time and always the newest state, so an older one
 * can never land on top of it. It outlives the page: leaving the project while the connection is down
 * keeps the changes, and they are saved from any other page, or shown again when the project is reopened.
 */
export class ProjectSaver {
  /** The newest state not yet saved. */
  pending: SavePayload | null = null;
  state: SaveState = IDLE;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private inFlight = false;
  /** The marks the project may carry and still be as this page left it; null stops asking. */
  private seen: (string | null)[] | null = null;
  /** The mark of the last save made from here. */
  private last: string | null = null;
  private open = false;
  /** Saved without telling the router, whose cached copy of the page is therefore old. */
  private quietly = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly id: number) {}

  readonly subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  readonly snapshot = () => this.state;

  private set(state: SaveState) {
    this.state = state;
    this.listeners.forEach((l) => l());
  }

  /** The project's page is open, loaded with mark `saveId`. True when that is older than what was saved from here. */
  attach(saveId: string | null): boolean {
    this.open = true;
    if (this.pending || this.inFlight) {
      if (!this.seen) this.seen = [saveId];
      this.flush();
      return false;
    }
    this.seen = [saveId];
    return this.last !== null && this.last !== saveId;
  }

  /** The page is left: what waits is saved right away, and the router's copy of the page is dropped. */
  detach() {
    this.open = false;
    this.flush();
    if (!this.pending && !this.inFlight) this.left();
  }

  change(p: SavePayload) {
    this.pending = p;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), DELAY_MS);
    // A problem stays in sight until a save goes through.
    if (this.state.kind !== "error" && this.state.kind !== "saving") this.set({ kind: "saving" });
    watch();
  }

  /** Saves now what waits, if anything does. */
  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.run();
  }

  /** Saves this page's state over the one made elsewhere. */
  keepMine() {
    this.seen = null;
    this.flush();
  }

  /** Forgets what is not saved; the page is about to be loaded anew. */
  discard() {
    if (this.timer) clearTimeout(this.timer);
    if (this.retry) clearTimeout(this.retry);
    this.timer = this.retry = null;
    this.pending = null;
    this.last = null;
    this.set(IDLE);
    watch();
  }

  get unsaved() {
    return this.pending !== null;
  }

  private left() {
    if (!this.quietly) return;
    this.quietly = false;
    revalidateProject(this.id).catch(() => {});
  }

  private async run() {
    if (this.timer) clearTimeout(this.timer);
    if (this.retry) clearTimeout(this.retry);
    this.timer = this.retry = null;
    const p = this.pending;
    if (this.inFlight || !p) return;
    this.inFlight = true;
    const saveId = newId();
    const seen = this.seen;
    // The save may go through and only its answer be lost, so the mark counts as known from now on.
    if (seen) this.seen = [...seen, saveId].slice(-50);
    if (this.state.kind !== "error") this.set({ kind: "saving" });
    let res: SaveResult | null = null;
    try {
      res = await saveProject(p, { quiet: true, saveId, ...(seen && { seen }) });
    } catch {
      // No answer: tried again below.
    }
    this.inFlight = false;
    if (!res) {
      this.set({ kind: "error", reason: "offline", message: tr("Server nije dostupan. Izmene se čuvaju čim se veza vrati; ne zatvaraj ovu karticu.") });
      if (!this.timer && this.pending) this.retry = setTimeout(() => void this.run(), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
      return;
    }
    this.tries = 0;
    if ("error" in res) {
      // Saved while this one was being refused? A newer state may be right.
      const newer = this.pending !== p && !res.reason;
      this.set({ kind: "error", reason: res.reason ?? "refused", message: res.error });
      if (newer && !this.timer) void this.run();
      return;
    }
    this.seen = [saveId];
    this.last = saveId;
    this.quietly = true;
    if (this.pending !== p) {
      // Changed meanwhile: a running timer saves it, otherwise it goes right away.
      if (this.pending) this.set({ kind: "saving" });
      if (!this.timer) void this.run();
      return;
    }
    this.pending = null;
    watch();
    this.set({ kind: "saved", at: new Date() });
    if (!this.open) this.left();
  }

  /** The connection or the sign-in may be back. */
  wake(why: "online" | "focus") {
    if (this.state.kind !== "error") return;
    if (this.state.reason === "offline" || (why === "focus" && this.state.reason === "signedOut")) this.flush();
  }
}

const savers = new Map<number, ProjectSaver>();

/** The saver of project `id`, the same one every time the project is opened. */
export function saverOf(id: number): ProjectSaver {
  // While rendering on the server nothing is saved, and nothing may be kept between requests.
  if (typeof window === "undefined") return new ProjectSaver(id);
  let s = savers.get(id);
  if (!s) savers.set(id, (s = new ProjectSaver(id)));
  return s;
}

const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
const onOnline = () => savers.forEach((s) => s.wake("online"));
const onFocus = () => savers.forEach((s) => s.wake("focus"));
let watching = false;

/** While anything is unsaved, closing the tab asks first, and a returning connection saves at once. */
function watch() {
  const need = [...savers.values()].some((s) => s.unsaved);
  if (need === watching) return;
  watching = need;
  const set = need ? window.addEventListener.bind(window) : window.removeEventListener.bind(window);
  set("beforeunload", onUnload as EventListener);
  set("online", onOnline);
  set("focus", onFocus);
}
