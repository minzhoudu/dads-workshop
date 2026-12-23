"use client";

import { localName, tr } from "@/lib/i18n";
import { usePrefs } from "@/lib/i18n/client";
import Link from "next/link";
import { useState } from "react";
import { statusLabels } from "@/lib/format";
import { LinkPending } from "@/components/ui/Spinner";
import { ProjectMenu, type MenuAt } from "./ProjectMenu";

export interface ProjectCard {
  id: number;
  name: string;
  description: string;
  category: string;
  status: string;
  customerName: string;
  generator: string;
}

const CATEGORY_ICONS: Record<string, string> = {
  Kapije: "🚪",
  Ograde: "🧱",
  Rukohvati: "🤚",
  Stepenice: "🪜",
  Rešetke: "🪟",
  Nadstrešnice: "⛱️",
  Stolovi: "🪑",
  Prikolice: "🚚",
  Boksovi: "🐕",
  Police: "🗄️",
  Roštilji: "🔥",
  Ostalo: "🔧",
};

const icon = (category: string) => CATEGORY_ICONS[category] ?? "🔧";

export function ProjectGrid({
  projects,
  grouped = false,
  menu = false,
  emptyMessage,
}: {
  projects: ProjectCard[];
  /** Render one section per category instead of a single grid. */
  grouped?: boolean;
  /** The user's own projects: a menu on a right click or "⋮" to rename, copy, remove… */
  menu?: boolean;
  emptyMessage: React.ReactNode;
}) {
  usePrefs();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [menuAt, setMenuAt] = useState<MenuAt | null>(null);
  const onMenu = menu ? setMenuAt : undefined;

  const categories = [...new Set(projects.map((p) => p.category))].sort();
  const q = query.trim().toLowerCase();
  const visible = projects.filter(
    (p) => (!category || p.category === category) && (!q || `${p.name} ${p.description} ${p.customerName}`.toLowerCase().includes(q)),
  );

  if (!projects.length) return <div className="card text-center text-sm text-steel-400">{emptyMessage}</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" placeholder={tr("Pretraga…")} value={query} onChange={(e) => setQuery(e.target.value)} />
        {categories.length > 1 && (
          <>
            <Chip active={!category} onClick={() => setCategory(null)}>
              {tr("Sve")}
            </Chip>
            {categories.map((c) => (
              <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
                {icon(c)} {localName(c)}
              </Chip>
            ))}
          </>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="card text-center text-sm text-steel-400">{tr("Nema projekata za ovu pretragu.")}</div>
      ) : grouped ? (
        categories
          .filter((c) => visible.some((p) => p.category === c))
          .map((c) => (
            <section key={c} className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-steel-300">
                <span className="text-lg">{icon(c)}</span> {localName(c)}
              </h2>
              <Cards projects={visible.filter((p) => p.category === c)} onMenu={onMenu} />
            </section>
          ))
      ) : (
        <Cards projects={visible} onMenu={onMenu} />
      )}
      {menu && <ProjectMenu at={menuAt} onClose={() => setMenuAt(null)} />}
    </div>
  );
}

function Cards({ projects, onMenu }: { projects: ProjectCard[]; onMenu?: (at: MenuAt) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {projects.map((p) => (
        <div
          key={p.id}
          className="relative flex"
          onContextMenu={
            onMenu &&
            ((e) => {
              e.preventDefault();
              onMenu({ project: p, x: e.clientX, y: e.clientY });
            })
          }
        >
          <Link href={`/projekti/${p.id}`} className="card group relative flex w-full flex-col gap-2 transition-colors hover:border-spark-500/60">
            <div className={`flex items-start justify-between gap-3 ${onMenu ? "pr-8" : ""}`}>
              <span className="text-2xl">{icon(p.category)}</span>
              {p.status !== "template" && (
                <span className="rounded-full bg-steel-800 px-2 py-0.5 text-[11px] text-steel-300">
                  {p.generator === "custom" ? `${tr("Ručni ·")} ` : ""}
                  {statusLabels[p.status]}
                </span>
              )}
            </div>
            <h3 className="font-semibold group-hover:text-spark-300">{p.name}</h3>
            {p.customerName && <p className="text-xs text-spark-300">{tr("Kupac: {0}", p.customerName)}</p>}
            <p className="line-clamp-2 text-sm text-steel-400">{p.description}</p>
            <LinkPending className="absolute right-3 bottom-3 text-spark-400" />
          </Link>
          {onMenu && (
            <button
              type="button"
              aria-label={tr("Meni projekta „{0}“", p.name)}
              title={tr("Više opcija (ili desni klik)")}
              className="absolute top-3 right-2 rounded px-2 py-0.5 text-lg leading-none text-steel-400 hover:bg-steel-800 hover:text-steel-100"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                onMenu({ project: p, x: r.right - 4, y: r.bottom + 2 });
              }}
            >
              ⋮
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs transition-colors ${
        active ? "border-spark-500 bg-spark-500/15 text-spark-300" : "border-steel-700 text-steel-300 hover:border-steel-500"
      }`}
    >
      {children}
    </button>
  );
}
