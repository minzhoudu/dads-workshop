import type { Metadata } from "next";
import { Landing } from "@/components/landing/Landing";

export const metadata: Metadata = {
  title: "Ćaletova radionica · od skice do ponude za bravarske radove",
  description: "Nacrtaj konstrukciju u 3D ili 2D, a aplikacija sama izračuna krojnu listu, otpad šipki, težinu čelika i cenu, i složi ponudu za kupca.",
};

/** The start page for visitors; the proxy shows it at `/` to those not signed in. */
export default function StartPage() {
  return <Landing />;
}
