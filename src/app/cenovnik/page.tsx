import { asc, eq } from "drizzle-orm";
import { Suspense } from "react";
import { db } from "@/db";
import { catalogItems, profiles } from "@/db/schema";
import { getCurrentUser } from "@/lib/session";
import { PriceList, type CatalogRow, type ProfileRow } from "@/components/prices/PriceList";

export const metadata = { title: "Cenovnik · Ćaletova radionica" };

export default function PricesPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Cenovnik</h1>
        <p className="mt-1 max-w-3xl text-sm text-steel-300">
          Cene materijala iz kojih se računaju svi projekti. Promena cene ovde odmah menja procene u projektima. Zaključane cene (🔒) dugme „Povuci
          trenutne cene“ nikad ne menja.
        </p>
      </div>
      <Suspense fallback={<div className="card h-96 animate-pulse" />}>
        <PriceLoader />
      </Suspense>
    </div>
  );
}

async function PriceLoader() {
  const { id: userId } = await getCurrentUser();
  const [profileRows, catalogRows] = await Promise.all([
    db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .orderBy(asc(profiles.kind), asc(profiles.widthMm), asc(profiles.heightMm), asc(profiles.thicknessMm)),
    db.select().from(catalogItems).where(eq(catalogItems.userId, userId)).orderBy(asc(catalogItems.category), asc(catalogItems.name)),
  ]);
  const track = (r: {
    priceSource: "estimate" | "manual" | "shop";
    priceUpdatedAt: Date | null;
    sourceUrl: string | null;
    priceLocked: boolean;
  }) => ({
    priceSource: r.priceSource,
    priceUpdatedAt: r.priceUpdatedAt?.toISOString() ?? null,
    sourceUrl: r.sourceUrl,
    priceLocked: r.priceLocked,
  });
  const profileList: ProfileRow[] = profileRows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    kind: p.kind,
    weightKgPerM: p.weightKgPerM,
    stockLengthMm: p.stockLengthMm,
    price: p.pricePerKg,
    ...track(p),
  }));
  const catalogList: CatalogRow[] = catalogRows.map((c) => ({
    id: c.id,
    code: c.code,
    name: c.name,
    category: c.category,
    unit: c.unit,
    price: c.unitPrice,
    ...track(c),
  }));
  return <PriceList profiles={profileList} catalog={catalogList} />;
}
