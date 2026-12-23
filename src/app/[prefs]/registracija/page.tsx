import type { Metadata } from "next";
import { tr } from "@/lib/i18n";
import { activatePrefs } from "@/lib/i18n/server";
import { prefs } from "next/root-params";
import { AuthPage } from "@/components/auth/AuthPage";

export async function generateMetadata(): Promise<Metadata> {
  activatePrefs(await prefs());
  return { title: tr("Registracija · Ćaletova radionica") };
}

export default async function SignUpPage() {
  activatePrefs(await prefs());
  return (
    <AuthPage mode="signup" title={tr("Novi nalog")} intro={tr("Novi nalog prvo odobrava administrator. Svaki nalog ima svoje projekte i svoj cenovnik.")} />
  );
}
