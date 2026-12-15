ALTER TABLE "projects" ADD COLUMN "labor_mode" text DEFAULT 'hours' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "labor_fixed" numeric(12, 3);