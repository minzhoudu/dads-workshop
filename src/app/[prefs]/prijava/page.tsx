import type { Metadata } from "next";
import { tr } from "@/lib/i18n";
import { activatePrefs } from "@/lib/i18n/server";
import { prefs } from "next/root-params";
import { AuthPage } from "@/components/auth/AuthPage";

export async function generateMetadata(): Promise<Metadata> {
  activatePrefs(await prefs());
  return { title: tr("Prijava · Ćaletova radionica") };
}

export default async function SignInPage({ searchParams }: PageProps<"/[prefs]/prijava">) {
  const next = searchParams.then((p) => (typeof p.next === "string" ? p.next : undefined));
  activatePrefs(await prefs());
  return <AuthPage mode="signin" title={tr("Prijava")} intro={tr("Prijavite se da biste videli svoje projekte i cenovnik.")} next={next} />;
}
