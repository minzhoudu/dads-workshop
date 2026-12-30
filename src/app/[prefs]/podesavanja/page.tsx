import type { Metadata } from "next";
import { prefs } from "next/root-params";
import { Suspense } from "react";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { loadSettings } from "@/db/queries";
import { tr } from "@/lib/i18n";
import { activatePrefs } from "@/lib/i18n/server";
import { getCurrentUser } from "@/lib/session";

export async function generateMetadata(): Promise<Metadata> {
  activatePrefs(await prefs());
  return { title: tr("Podešavanja · Ćaletova radionica") };
}

export default async function SettingsPage() {
  activatePrefs(await prefs());
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{tr("Podešavanja")}</h1>
        <p className="mt-1 text-sm text-steel-300">{tr("Jezik, jedinice, valuta i podaci vaše radionice.")}</p>
      </div>
      <Suspense fallback={<div className="card h-96 animate-pulse" />}>
        <SettingsLoader />
      </Suspense>
    </div>
  );
}

async function SettingsLoader() {
  const { id } = await getCurrentUser();
  return <SettingsForm settings={await loadSettings(id)} />;
}
