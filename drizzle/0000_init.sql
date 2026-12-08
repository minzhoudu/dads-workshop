CREATE TYPE "public"."profile_kind" AS ENUM('square_tube', 'rect_tube', 'round_tube', 'angle', 'flat_bar', 'round_bar', 'square_bar', 'u_channel');--> statement-breakpoint
CREATE TYPE "public"."project_status" AS ENUM('template', 'draft', 'quoted', 'in_progress', 'done');--> statement-breakpoint
CREATE TABLE "catalog_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"unit" text NOT NULL,
	"unit_price" numeric(12, 3) NOT NULL,
	CONSTRAINT "catalog_items_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" "profile_kind" NOT NULL,
	"width_mm" numeric(12, 3) NOT NULL,
	"height_mm" numeric(12, 3) NOT NULL,
	"thickness_mm" numeric(12, 3) NOT NULL,
	"weight_kg_per_m" numeric(12, 3) NOT NULL,
	"price_per_kg" numeric(12, 3) NOT NULL,
	"stock_length_mm" integer DEFAULT 6000 NOT NULL,
	CONSTRAINT "profiles_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "project_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"catalog_item_id" integer,
	"name" text NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"unit" text NOT NULL,
	"unit_price" numeric(12, 3) NOT NULL,
	"generated" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_members" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"profile_id" integer NOT NULL,
	"group_name" text NOT NULL,
	"label" text NOT NULL,
	"x1" numeric(12, 3) NOT NULL,
	"y1" numeric(12, 3) NOT NULL,
	"z1" numeric(12, 3) DEFAULT 0 NOT NULL,
	"x2" numeric(12, 3) NOT NULL,
	"y2" numeric(12, 3) NOT NULL,
	"z2" numeric(12, 3) DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text NOT NULL,
	"status" "project_status" DEFAULT 'draft' NOT NULL,
	"source_id" integer,
	"customer_name" text DEFAULT '' NOT NULL,
	"generator" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"labor_hours" numeric(12, 3) DEFAULT 0 NOT NULL,
	"labor_rate" numeric(12, 3),
	"overhead_pct" numeric(12, 3),
	"markup_pct" numeric(12, 3),
	"extra_fee" numeric(12, 3) DEFAULT 0 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"currency" text DEFAULT 'RSD' NOT NULL,
	"labor_rate" numeric(12, 3) NOT NULL,
	"overhead_pct" numeric(12, 3) NOT NULL,
	"markup_pct" numeric(12, 3) NOT NULL,
	"kerf_mm" numeric(12, 3) DEFAULT 3 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "project_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_items" ADD CONSTRAINT "project_items_catalog_item_id_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;