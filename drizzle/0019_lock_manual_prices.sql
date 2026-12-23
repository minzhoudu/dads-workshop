-- The administrator now reads the shop's prices for everyone, and only the lock keeps a price out of it.
-- Prices users typed over a default entry are locked, so the first refresh does not take them away.
UPDATE "profiles" SET "price_locked" = true
WHERE "user_id" IS NOT NULL AND "price_source" = 'manual' AND "source_url" IS NOT NULL AND NOT "custom";--> statement-breakpoint
UPDATE "catalog_items" SET "price_locked" = true
WHERE "user_id" IS NOT NULL AND "price_source" = 'manual' AND "source_url" IS NOT NULL AND NOT "custom";
