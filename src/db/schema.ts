import { EUR_RATE, type CurrencyCode } from "../lib/currency";
import type { Lang, Units } from "../lib/i18n/prefs";
import type { Fitting, Hole, MemberDraft, LaborMode, PanelDraft, SteelPricing } from "@/lib/types";
import { relations } from "drizzle-orm";
import { boolean, index, integer, jsonb, numeric, pgEnum, pgTable, serial, text, timestamp, unique } from "drizzle-orm/pg-core";

const num = (name: string) => numeric(name, { precision: 12, scale: 3, mode: "number" });
const stamp = (name: string) => timestamp(name, { withTimezone: true });

// ---- accounts (Better Auth: the property names are the ones it expects) ----

export const user = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** A new account waits for the administrator; only an approved one can sign in. */
  status: text("status", { enum: ["pending", "approved", "blocked"] })
    .notNull()
    .default("pending"),
  createdAt: stamp("created_at").notNull().defaultNow(),
  updatedAt: stamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: stamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: stamp("access_token_expires_at"),
    refreshTokenExpiresAt: stamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("accounts_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: stamp("expires_at").notNull(),
    createdAt: stamp("created_at").notNull().defaultNow(),
    updatedAt: stamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/** What happened in the app, for the administrator's page; kept for 90 days (see lib/events). */
export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    at: stamp("at").notNull().defaultNow(),
    kind: text("kind").notNull(),
    /** Whose doing it was; the name stays readable after the account is gone. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    who: text("who").notNull(),
    detail: text("detail").notNull().default(""),
  },
  (t) => [index("events_at_idx").on(t.at)],
);

/** Attempts counted per key (an email, an address) until `resetAt`: sign-in and registration limits. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: stamp("reset_at").notNull(),
});

/** Owner of a row; null marks the shared defaults (price list, settings) and the template projects. */
const ownerId = () => text("user_id").references(() => user.id, { onDelete: "cascade" });

export const profileKind = pgEnum("profile_kind", ["square_tube", "rect_tube", "round_tube", "angle", "flat_bar", "round_bar", "square_bar", "u_channel"]);

/** Where a price list entry's current price came from. */
export const priceSource = pgEnum("price_source", ["estimate", "manual", "shop"]);

/** Columns shared by every price list entry: provenance, shop link and lock. */
const priceTracking = () => ({
  priceSource: priceSource("price_source").notNull().default("estimate"),
  priceUpdatedAt: timestamp("price_updated_at", { withTimezone: true }),
  /** Product page in an online shop; the administrator's "Povuci cene" reads the price from it. */
  sourceUrl: text("source_url"),
  /** Locked prices are never changed by "Povuci cene"; one typed by hand over a shop price is locked. */
  priceLocked: boolean("price_locked").notNull().default(false),
  /** Added by the user, not copied from the default price list: it may be edited and deleted. */
  custom: boolean("custom").notNull().default(false),
});

export const projectStatus = pgEnum("project_status", ["template", "draft", "quoted", "in_progress", "done"]);

/**
 * Linear steel stock: tubes, bars, angles. Priced per kg, bought in stock-length bars.
 * Rows without an owner are the default price list; every user works on an own copy of it.
 */
export const profiles = pgTable(
  "profiles",
  {
    id: serial("id").primaryKey(),
    userId: ownerId(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: profileKind("kind").notNull(),
    widthMm: num("width_mm").notNull(),
    heightMm: num("height_mm").notNull(),
    thicknessMm: num("thickness_mm").notNull(),
    weightKgPerM: num("weight_kg_per_m").notNull(),
    pricePerKg: num("price_per_kg").notNull(),
    stockLengthMm: integer("stock_length_mm").notNull().default(6000),
    ...priceTracking(),
  },
  (t) => [unique("profiles_user_code").on(t.userId, t.code).nullsNotDistinct()],
);

/** Non-linear materials and hardware: hinges, wheels, axles, paint, sheets... Owned like `profiles`. */
export const catalogItems = pgTable(
  "catalog_items",
  {
    id: serial("id").primaryKey(),
    userId: ownerId(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    unit: text("unit").notNull(),
    unitPrice: num("unit_price").notNull(),
    ...priceTracking(),
  },
  (t) => [unique("catalog_items_user_code").on(t.userId, t.code).nullsNotDistinct()],
);

/** A user's project, or (without an owner and with status "template") a shared ready-made project. */
export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    userId: ownerId(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull(),
    status: projectStatus("status").notNull().default("draft"),
    /** Template project this one was copied from. */
    sourceId: integer("source_id"),
    customerName: text("customer_name").notNull().default(""),
    /** Key of the parametric generator, or "custom" for hand-built geometry. */
    generator: text("generator").notNull(),
    params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
    /** Plates on or in the frame (custom projects); see PanelDraft. */
    panels: jsonb("panels").$type<PanelDraft[]>().notNull().default([]),
    laborHours: num("labor_hours").notNull().default(0),
    /** Per-project overrides; null falls back to settings. */
    laborRate: num("labor_rate"),
    overheadPct: num("overhead_pct"),
    markupPct: num("markup_pct"),
    extraFee: num("extra_fee").notNull().default(0),
    /** Steel reckoned as the whole bars to buy, or only what is used up. */
    steelPricing: text("steel_pricing").$type<SteelPricing>().notNull().default("bars"),
    /** Work by the hour (hours × rate) or one fixed amount. */
    laborMode: text("labor_mode").$type<LaborMode>().notNull().default("hours"),
    /** The fixed amount for the work; null follows the material cost. */
    laborFixed: num("labor_fixed"),
    /** Set anew by every save, so a page open elsewhere can tell that the project changed under it. */
    saveId: text("save_id"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("projects_user_id_idx").on(t.userId)],
);

/**
 * One cut piece of linear stock. Endpoints are the piece's cut ends in mm,
 * placed on the piece's centerline: x = width, y = height, z = depth.
 */
export const projectMembers = pgTable(
  "project_members",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id),
    groupName: text("group_name").notNull(),
    /** The assembly ("sklop") the piece is welded into, as a path "Regal › Stranica ⧉3" (see lib/assembly); null when it stands alone. */
    assembly: text("assembly"),
    label: text("label").notNull(),
    x1: num("x1").notNull(),
    y1: num("y1").notNull(),
    z1: num("z1").notNull().default(0),
    x2: num("x2").notNull(),
    y2: num("y2").notNull(),
    z2: num("z2").notNull().default(0),
    /** The end is cut at an angle to meet another piece (miter); otherwise it is cut square. */
    miterA: boolean("miter_a").notNull().default(false),
    miterB: boolean("miter_b").notNull().default(false),
    fitA: boolean("fit_a").notNull().default(false),
    fitB: boolean("fit_b").notNull().default(false),
    /** The section turned a quarter about the bar's axis (upright instead of flat, or the other way). */
    turned: boolean("turned").notNull().default(false),
    /** A further turn of the section about the bar's axis, in degrees (a purlin leaning with the roof). */
    rollDeg: num("roll_deg").notNull().default(0),
    /** Holes drilled in the piece, in its own frame (lib/holes). */
    holes: jsonb("holes").$type<Hole[]>().notNull().default([]),
    /** Hardware fixed to the piece (lib/fittings): hinges, latches, wheels, caps... */
    fittings: jsonb("fittings").$type<Fitting[]>().notNull().default([]),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("project_members_project_id_idx").on(t.projectId)],
);

export const projectItems = pgTable(
  "project_items",
  {
    id: serial("id").primaryKey(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    catalogItemId: integer("catalog_item_id").references(() => catalogItems.id),
    name: text("name").notNull(),
    quantity: num("quantity").notNull(),
    unit: text("unit").notNull(),
    unitPrice: num("unit_price").notNull(),
    /** Generated by the project's generator (replaced on regenerate) vs added by hand. */
    generated: boolean("generated").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("project_items_project_id_idx").on(t.projectId)],
);

/**
 * "Moji delovi": a user's saved assembly of pieces (a bracket with its holes, a hinge plate, a leg
 * with its foot) to put into any project, as drawn or mirrored. The pieces are stored with the
 * lowest corner of their bounding box at the origin.
 */
export const parts = pgTable(
  "parts",
  {
    id: serial("id").primaryKey(),
    userId: ownerId().notNull(),
    name: text("name").notNull(),
    members: jsonb("members").$type<MemberDraft[]>().notNull(),
    /** Plates that go with the pieces (a cover sheet, an anchor plate), in the same coordinates. */
    panels: jsonb("panels").$type<PanelDraft[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("parts_user_id_idx").on(t.userId)],
);

/** Shop settings per user; the row without an owner holds the defaults for new accounts. */
export const settings = pgTable("settings", {
  id: serial("id").primaryKey(),
  userId: ownerId().unique("settings_user_id", { nulls: "not distinct" }),
  /** What amounts are shown in; all of them are kept in dinars. */
  currency: text("currency").$type<CurrencyCode>().notNull().default("RSD"),
  /** Dinars for a euro. */
  eurRate: num("eur_rate").notNull().default(EUR_RATE),
  laborRate: num("labor_rate").notNull(),
  overheadPct: num("overhead_pct").notNull(),
  markupPct: num("markup_pct").notNull(),
  kerfMm: num("kerf_mm").notNull().default(3),
  /** Workshop name, and its other details (phone, address, …), printed at the top of a customer quote. */
  businessName: text("business_name").notNull().default(""),
  businessDetails: text("business_details").notNull().default(""),
  /** The language and the unit of length last chosen; null until then. Pages go by the cookies these are copied to at sign-in. */
  language: text("language").$type<Lang>(),
  units: text("units").$type<Units>(),
});

export const projectsRelations = relations(projects, ({ many }) => ({
  members: many(projectMembers),
  items: many(projectItems),
}));

export const projectMembersRelations = relations(projectMembers, ({ one }) => ({
  project: one(projects, { fields: [projectMembers.projectId], references: [projects.id] }),
  profile: one(profiles, { fields: [projectMembers.profileId], references: [profiles.id] }),
}));

export const projectItemsRelations = relations(projectItems, ({ one }) => ({
  project: one(projects, { fields: [projectItems.projectId], references: [projects.id] }),
  catalogItem: one(catalogItems, {
    fields: [projectItems.catalogItemId],
    references: [catalogItems.id],
  }),
}));

export type Profile = typeof profiles.$inferSelect;
export type CatalogItem = typeof catalogItems.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectMember = typeof projectMembers.$inferSelect;
export type ProjectItem = typeof projectItems.$inferSelect;
export type Settings = typeof settings.$inferSelect;
