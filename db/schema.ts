import {
  bigint,
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  unique,
} from "drizzle-orm/pg-core";

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export const checks = pgTable("checks", {
  checkId: text("check_id").primaryKey(),
  checkName: text("check_name").notNull(),
  startDate: text("start_date").notNull(),
  basePlanId: text("base_plan_id"),
  simulationVariant: text("simulation_variant"),
  activeVersion: integer("active_version").notNull().default(1),
  source: text("source").notNull().default("demo"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const rawImports = pgTable("raw_imports", {
  id: serial("id").primaryKey(),
  source: text("source").notNull(),
  cardsSha256: text("cards_sha256").notNull(),
  depsSha256: text("deps_sha256"),
  reviewsSha256: text("reviews_sha256"),
  rowCount: integer("row_count").notNull(),
  status: text("status").notNull(),
  importedAt: text("imported_at").notNull(),
});

export const planVersions = pgTable("plan_versions", {
  checkId: text("check_id").notNull().references(() => checks.checkId, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  importId: integer("import_id").references(() => rawImports.id, { onDelete: "set null" }),
  source: text("source").notNull(),
  cardCount: integer("card_count").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (table) => [
  primaryKey({ name: "plan_versions_pkey", columns: [table.checkId, table.version] }),
]);

export const taskCards = pgTable("task_cards", {
  checkId: text("check_id").notNull(),
  version: integer("version").notNull(),
  cardId: text("card_id").notNull(),
  taskCode: text("task_code").notNull(),
  title: text("title").notNull(),
  phase: text("phase").notNull(),
  workArea: text("work_area").notNull(),
  plannedStart: text("planned_start").notNull(),
  plannedEnd: text("planned_end").notNull(),
  isCriticalPath: boolean("is_critical_path").notNull().default(false),
  discipline: text("discipline").notNull().default("Langs"),
  ataZone: text("ata_zone").notNull().default("100"),
  taskType: text("task_type").notNull().default("Routine"),
  estimatedHours: doublePrecision("estimated_hours").notNull().default(4),
  headcount: integer("headcount").notNull().default(1),
  requiredSkill: text("required_skill").notNull().default("B1"),
  powerState: text("power_state").notNull().default("Any"),
  materialStatus: text("material_status").notNull().default("Beschikbaar"),
  basePlanId: text("base_plan_id"),
  simulationVariant: text("simulation_variant"),
}, (table) => [
  primaryKey({ name: "task_cards_pkey", columns: [table.checkId, table.version, table.cardId] }),
  foreignKey({
    name: "task_cards_plan_fk",
    columns: [table.checkId, table.version],
    foreignColumns: [planVersions.checkId, planVersions.version],
  }).onDelete("cascade"),
  index("idx_task_cards_check_ver").on(table.checkId, table.version),
]);

export const dependencies = pgTable("dependencies", {
  id: serial("id").primaryKey(),
  checkId: text("check_id").notNull(),
  version: integer("version").notNull(),
  predecessorCardId: text("predecessor_card_id").notNull(),
  successorCardId: text("successor_card_id").notNull(),
  origin: text("origin").notNull().default("planning"),
}, (table) => [
  unique("dependencies_edge_key").on(
    table.checkId, table.version, table.predecessorCardId, table.successorCardId,
  ),
  foreignKey({
    name: "dependencies_predecessor_fk",
    columns: [table.checkId, table.version, table.predecessorCardId],
    foreignColumns: [taskCards.checkId, taskCards.version, taskCards.cardId],
  }).onDelete("cascade"),
  foreignKey({
    name: "dependencies_successor_fk",
    columns: [table.checkId, table.version, table.successorCardId],
    foreignColumns: [taskCards.checkId, taskCards.version, taskCards.cardId],
  }).onDelete("cascade"),
  index("idx_dependencies_check_ver").on(table.checkId, table.version),
]);

export const reviews = pgTable("reviews", {
  id: serial("id").primaryKey(),
  reviewId: text("review_id").notNull(),
  checkId: text("check_id").notNull(),
  version: integer("version").notNull().default(1),
  cardId: text("card_id").notNull(),
  oldShift: integer("old_shift").notNull(),
  newShift: integer("new_shift").notNull(),
  reason: text("reason").notNull(),
  relatedCardId: text("related_card_id"),
  status: text("status").notNull().default("finalized"),
}, (table) => [
  foreignKey({
    name: "reviews_card_fk",
    columns: [table.checkId, table.version, table.cardId],
    foreignColumns: [taskCards.checkId, taskCards.version, taskCards.cardId],
  }).onDelete("cascade"),
  index("idx_reviews_check_ver").on(table.checkId, table.version),
]);

export const mutations = pgTable("mutations", {
  id: serial("id").primaryKey(),
  checkId: text("check_id").notNull(),
  version: integer("version").notNull(),
  cardId: text("card_id").notNull(),
  oldShift: integer("old_shift").notNull(),
  newShift: integer("new_shift").notNull(),
  reason: text("reason").notNull(),
  relatedCardId: text("related_card_id"),
  status: text("status").notNull().default("applied"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  foreignKey({
    name: "mutations_card_fk",
    columns: [table.checkId, table.version, table.cardId],
    foreignColumns: [taskCards.checkId, taskCards.version, taskCards.cardId],
  }).onDelete("cascade"),
  index("idx_mutations_check_ver").on(table.checkId, table.version),
]);

export const modelVersions = pgTable("model_versions", {
  version: text("version").primaryKey(),
  trainedAt: text("trained_at").notNull(),
  trainRows: integer("train_rows").notNull(),
  accuracy: doublePrecision("accuracy").notNull(),
  f1Score: doublePrecision("f1_score").notNull(),
  notes: text("notes").notNull(),
  artifactJson: jsonb("artifact_json").$type<Exclude<JsonValue, null>>().notNull(),
  isActive: boolean("is_active").notNull().default(false),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const aiAuditLogs = pgTable("ai_audit_logs", {
  id: serial("id").primaryKey(),
  checkId: text("check_id"),
  cardId: text("card_id"),
  actionType: text("action_type").notNull(),
  model: text("model").notNull(),
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  piiRedacted: boolean("pii_redacted").notNull().default(false),
  injectionBlocked: boolean("injection_blocked").notNull().default(false),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("idx_ai_audit_logs_recent").on(table.createdAt.desc(), table.id.desc()),
]);

export const rateLimits = pgTable("rate_limits", {
  clientHash: text("client_hash").notNull(),
  windowStart: bigint("window_start", { mode: "number" }).notNull(),
  requestCount: integer("request_count").notNull().default(1),
}, (table) => [
  primaryKey({ name: "rate_limits_pkey", columns: [table.clientHash, table.windowStart] }),
]);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique("users_username_key"),
  displayName: text("display_name").notNull(),
  role: text("role").notNull().default("planner"),
  passwordHash: text("password_hash").notNull(),
  createdAt: text("created_at").notNull(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  foreignKey({
    name: "sessions_user_id_fkey",
    columns: [table.userId],
    foreignColumns: [users.id],
  }).onDelete("cascade"),
  index("idx_sessions_user_id").on(table.userId),
  index("idx_sessions_expires_at").on(table.expiresAt),
]);

export const leadTrainingSamples = pgTable("lead_training_samples", {
  id: serial("id").primaryKey(),
  reviewId: text("review_id").notNull(),
  checkId: text("check_id").notNull(),
  cardId: text("card_id").notNull(),
  taskCode: text("task_code").notNull().default(""),
  phase: text("phase").notNull().default("Inspectie"),
  discipline: text("discipline").notNull().default("Langs"),
  workArea: text("work_area").notNull().default("Romp Onder"),
  ataZone: text("ata_zone").notNull().default("100"),
  taskType: text("task_type").notNull().default("Routine"),
  estimatedHours: doublePrecision("estimated_hours").notNull().default(4),
  headcount: integer("headcount").notNull().default(1),
  requiredSkill: text("required_skill").notNull().default("B1"),
  powerState: text("power_state").notNull().default("Any"),
  materialStatus: text("material_status").notNull().default("Beschikbaar"),
  isCriticalPath: boolean("is_critical_path").notNull().default(false),
  durationShifts: integer("duration_shifts").notNull().default(1),
  predecessorCount: integer("predecessor_count").notNull().default(0),
  successorCount: integer("successor_count").notNull().default(0),
  oldShift: integer("old_shift").notNull(),
  newShift: integer("new_shift").notNull(),
  movedFlag: boolean("moved_flag").notNull().default(false),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("finalized"),
}, (table) => [
  index("idx_lead_training_samples_check").on(table.checkId),
  index("idx_lead_training_samples_moved").on(table.movedFlag),
]);
