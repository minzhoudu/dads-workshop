import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: "Bravarska radionica",
  description: "Projekti, krojne liste, skice i ponude za bravarske radove.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="sr" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="sticky top-0 z-20 border-b border-steel-800 bg-steel-950/90 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-gradient-to-br from-spark-400 to-spark-600 text-lg text-steel-950 shadow-[0_0_16px_rgba(255,106,26,0.35)]">
                ⚒
              </span>
              <span className="hidden font-semibold tracking-wide sm:inline">Bravarska radionica</span>
            </Link>
            <nav className="flex gap-4 text-sm whitespace-nowrap text-steel-300">
              <Link href="/" className="hover:text-spark-400">
                Moji projekti
              </Link>
              <Link href="/novi" className="hover:text-spark-400">
                Novi projekat
              </Link>
              <Link href="/cenovnik" className="hover:text-spark-400">
                Cenovnik
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
