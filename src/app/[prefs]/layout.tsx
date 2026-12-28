import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { HeaderNav } from "@/components/auth/HeaderNav";
import { DialogHost } from "@/components/ui/dialogs";
import { prefs } from "next/root-params";
import { tr } from "@/lib/i18n";
import { PrefsProvider } from "@/lib/i18n/client";
import { PREFS_KEYS } from "@/lib/i18n/prefs";
import { activatePrefs } from "@/lib/i18n/server";
import "../globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext"],
});

export const generateStaticParams = () => PREFS_KEYS.map((prefs) => ({ prefs }));

export async function generateMetadata(): Promise<Metadata> {
  activatePrefs(await prefs());
  return { title: tr("Ćaletova radionica"), description: tr("Projekti, krojne liste, skice i ponude za bravarske radove.") };
}

export default async function RootLayout({ children }: LayoutProps<"/[prefs]">) {
  const chosen = activatePrefs(await prefs());
  return (
    <html lang={chosen.lang} className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <PrefsProvider prefs={chosen}>
          <header className="sticky top-0 z-20 border-b border-steel-800 bg-steel-950/90 backdrop-blur">
            <div className="mx-auto flex max-w-[1920px] items-center gap-3 px-4 py-3 sm:gap-6 lg:px-8">
              <Link href="/" className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-md bg-gradient-to-br from-spark-400 to-spark-600 text-lg text-steel-950 shadow-[0_0_16px_rgba(255,106,26,0.35)]">
                  ⚒
                </span>
                <span className="hidden font-semibold tracking-wide sm:inline">{tr("Ćaletova radionica")}</span>
              </Link>
              <Suspense fallback={null}>
                <HeaderNav />
              </Suspense>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1920px] flex-1 px-4 py-6 lg:px-8">{children}</main>
          <DialogHost />
        </PrefsProvider>
      </body>
    </html>
  );
}
