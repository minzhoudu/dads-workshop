"use client";

import Link from "next/link";
import { useState } from "react";
import { statusLabels } from "@/lib/format";
import { LinkPending } from "@/components/ui/Spinner";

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
  emptyMessage,
}: {
  projects: ProjectCard[];
  /** Render one section per category instead of a single grid. */
  grouped?: boolean;
  emptyMessage: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);

  const categories = [...new Set(projects.map((p) => p.category))].sort();
  const q = query.trim().toLowerCase();
  const visible = projects.filter(
    (p) =>
      (!category || p.category === category) &&
      (!q || `${p.name} ${p.description} ${p.customerName}`.toLowerCase().includes(q)),
  );

  if (!projects.length) return <div className="card text-center text-sm text-steel-400">{emptyMessage}</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" placeholder="Pretraga…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {categories.length > 1 && (
          <>
            <Chip active={!category} onClick={() => setCategory(null)}>
              Sve
            </Chip>
            {categories.map((c) => (
              <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
                {icon(c)} {c}
              </Chip>
            ))}
          </>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="card text-center text-sm text-steel-400">Nema projekata za ovu pretragu.</div>
      ) : grouped ? (
        categories
          .filter((c) => visible.some((p) => p.category === c))
          .map((c) => (
            <section key={c} className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-steel-300">
                <span className="text-lg">{icon(c)}</span> {c}
              </h2>
              <Cards projects={visible.filter((p) => p.category === c)} />
            </section>
          ))
      ) : (
        <Cards projects={visible} />
      )}
    </div>
  );
}

function Cards({ projects }: { projects: ProjectCard[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {projects.map((p) => (
        <Link
          key={p.id}
          href={`/projekti/${p.id}`}
          className="card group relative flex flex-col gap-2 transition-colors hover:border-spark-500/60"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="text-2xl">{icon(p.category)}</span>
            {p.status !== "template" && (
              <span className="rounded-full bg-steel-800 px-2 py-0.5 text-[11px] text-steel-300">
                {p.generator === "custom" ? "Ručni · " : ""}
                {statusLabels[p.status]}
              </span>
            )}
          </div>
          <h3 className="font-semibold group-hover:text-spark-300">{p.name}</h3>
          {p.customerName && <p className="text-xs text-spark-300">Kupac: {p.customerName}</p>}
          <p className="line-clamp-2 text-sm text-steel-400">{p.description}</p>
          <LinkPending className="absolute right-3 bottom-3 text-spark-400" />
        </Link>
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
