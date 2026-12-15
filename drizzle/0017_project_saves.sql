ALTER TABLE "projects" ADD COLUMN "steel_pricing" text DEFAULT 'bars' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "save_id" text;--> statement-breakpoint
CREATE INDEX "project_items_project_id_idx" ON "project_items" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "project_members_project_id_idx" ON "project_members" USING btree ("project_id");