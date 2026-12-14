# Dad's Workshop – Ćaletova radionica

Web app for a small metal fabrication shop: a library of ready-made projects (gates, fences, railings,
table frames, car trailers) and custom projects. Every project gets a generated blueprint with dimensions,
a cut list with stock-bar planning, materials and hardware, and a price quote.

Stack: Next.js 16 (App Router, Cache Components) · React 19 · Tailwind 4 · Drizzle ORM · PostgreSQL.

## Local setup

Requirements: Node 20+, Docker.

```bash
npm install
cp .env.example .env
npm run db:up        # Postgres 17 in Docker on port 5433
npm run db:migrate   # apply migrations
npm run db:seed      # steel profiles, hardware catalog, settings and template projects
npm run dev          # http://localhost:3000
```

Re-running `db:seed` updates template projects but keeps prices you edited in the catalog.

## How it works

- **Generators** (`src/lib/generators`) turn a project's parameters (width, height, profiles, spacing…)
  into straight steel members with 3D endpoints, plus hardware items and a labor estimate. They are pure
  functions, so the project page recomputes everything live while you edit.
- **Custom projects** store their members directly; any generated project can be converted into one.
- **Blueprint** (`src/components/blueprint`) projects members into front / top / side views with
  overall and chain dimensions and position numbers that match the cut list.
- **Cut list** groups identical pieces into positions and plans cuts from 6 m stock bars (first-fit
  decreasing, with saw kerf).

Steel prices in the seed come from a Serbian steel shop's public price list (Dec 2026); hardware prices are
estimates meant to be adjusted.

## Before hosting

Set `ADMIN_EMAIL` to the email of the administrator's account. New accounts cannot sign in until the
administrator approves them on `/admin`, which nobody else can open. In an empty database the administrator's
account needs no approval; once there are other accounts it waits like the rest, so register it first.
