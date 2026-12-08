CREATE TYPE "public"."price_source" AS ENUM('estimate', 'manual', 'shop');--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "price_source" "price_source" DEFAULT 'estimate' NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "price_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "catalog_items" ADD COLUMN "price_locked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "price_source" "price_source" DEFAULT 'estimate' NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "price_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "price_locked" boolean DEFAULT false NOT NULL;