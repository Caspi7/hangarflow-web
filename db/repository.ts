import { and, desc, eq, gt, inArray, lt, lte, max, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { ensureSchema, getDbMode } from "./index.ts";
import {
  aiAuditLogs,
  checks,
  dependencies,
  leadTrainingSamples,
  modelVersions,
  mutations,
  planVersions,
  rateLimits,
  rawImports,
  reviews,
  sessions,
  settings,
  taskCards,
  users,
} from "./schema.ts";

type Database = Awaited<ReturnType<typeof ensureSchema>>;
type PlanColumns = {
  checkId: AnyPgColumn<{ data: string }>;
  version: AnyPgColumn<{ data: number }>;
};
type ModelVersionInput = typeof modelVersions.$inferInsert;

export interface ImportedCheck {
  check: Omit<typeof checks.$inferInsert, "activeVersion" | "source" | "createdAt" | "updatedAt">;
  rawImport: Omit<typeof rawImports.$inferInsert, "id" | "rowCount" | "importedAt">;
  taskCards: readonly Omit<typeof taskCards.$inferInsert, "checkId" | "version">[];
  dependencies?: readonly Omit<typeof dependencies.$inferInsert, "id" | "checkId" | "version">[];
  reviews?: readonly Omit<typeof reviews.$inferInsert, "id" | "checkId" | "version">[];
}

export interface UserSettings {
  themeMode: string;
  role: string;
  autoUpdateCheck: boolean;
}

export type TrainingCheck = Awaited<ReturnType<typeof listChecks>>[number];

export interface TrainingCheckInputRows {
  check: TrainingCheck;
  isFrozen: boolean;
  cards: typeof taskCards.$inferSelect[];
  dependencies: typeof dependencies.$inferSelect[];
  reviews: (typeof reviews.$inferSelect & {
    confidence: number;
    suggestedDeltaShifts: number;
    rationale: string;
  })[];
  mutations: typeof mutations.$inferSelect[];
}

function versionKey(checkId: string, version: number) {
  return `${checkId}\u0000${version}`;
}

export async function getFrozenCheckVersions(
  checksToCheck: readonly { checkId: string; activeVersion: number }[],
): Promise<Set<string>> {
  if (checksToCheck.length === 0) return new Set();
  const checkIds = [...new Set(checksToCheck.map(({ checkId }) => checkId))];
  const versions = [...new Set(checksToCheck.map(({ activeVersion }) => activeVersion))];
  if (checkIds.length === 0 || versions.length === 0) return new Set();
  const db = await ensureSchema();
  const rows = await db.select({ checkId: reviews.checkId, version: reviews.version })
    .from(reviews).where(and(
      inArray(reviews.checkId, checkIds),
      inArray(reviews.version, versions),
      eq(reviews.status, "finalized"),
    ));
  const requested = new Set(checksToCheck.map(({ checkId, activeVersion }) => versionKey(checkId, activeVersion)));
  return new Set(rows
    .map(({ checkId, version }) => versionKey(checkId, version))
    .filter((key) => requested.has(key)));
}

export async function loadTrainingInputsForChecks(
  checksToLoad: readonly TrainingCheck[],
): Promise<TrainingCheckInputRows[]> {
  if (checksToLoad.length === 0) return [];
  const checkIds = [...new Set(checksToLoad.map(({ checkId }) => checkId))];
  const versions = [...new Set(checksToLoad.map(({ activeVersion }) => activeVersion))];
  if (checkIds.length === 0 || versions.length === 0) return [];
  const db = await ensureSchema();
  const pairKeys = new Set(checksToLoad.map(({ checkId, activeVersion }) => versionKey(checkId, activeVersion)));
  const pairMatch = (checkId: string, version: number) => pairKeys.has(versionKey(checkId, version));

  const [frozenRows, cardRows, dependencyRows, reviewRows, mutationRows] = await Promise.all([
    db.select({ checkId: reviews.checkId, version: reviews.version }).from(reviews).where(and(
      inArray(reviews.checkId, checkIds), inArray(reviews.version, versions), eq(reviews.status, "finalized"),
    )),
    db.select().from(taskCards).where(and(inArray(taskCards.checkId, checkIds), inArray(taskCards.version, versions)))
      .orderBy(taskCards.plannedStart, taskCards.cardId),
    db.select().from(dependencies).where(and(inArray(dependencies.checkId, checkIds), inArray(dependencies.version, versions)))
      .orderBy(dependencies.id),
    db.select().from(reviews).where(and(inArray(reviews.checkId, checkIds), inArray(reviews.version, versions)))
      .orderBy(reviews.id),
    db.select().from(mutations).where(and(inArray(mutations.checkId, checkIds), inArray(mutations.version, versions)))
      .orderBy(desc(mutations.id)),
  ]);
  const frozen = new Set(frozenRows
    .filter(({ checkId, version }) => pairMatch(checkId, version))
    .map(({ checkId, version }) => versionKey(checkId, version)));
  const groups = new Map<string, Omit<TrainingCheckInputRows, "check">>();
  for (const check of checksToLoad) {
    groups.set(versionKey(check.checkId, check.activeVersion), {
      isFrozen: frozen.has(versionKey(check.checkId, check.activeVersion)),
      cards: [], dependencies: [], reviews: [], mutations: [],
    });
  }
  for (const row of cardRows) if (pairMatch(row.checkId, row.version)) groups.get(versionKey(row.checkId, row.version))?.cards.push(row);
  for (const row of dependencyRows) if (pairMatch(row.checkId, row.version)) groups.get(versionKey(row.checkId, row.version))?.dependencies.push(row);
  for (const row of reviewRows) if (pairMatch(row.checkId, row.version)) groups.get(versionKey(row.checkId, row.version))?.reviews.push({
    ...row, confidence: 1, suggestedDeltaShifts: row.newShift - row.oldShift, rationale: row.reason,
  });
  for (const row of mutationRows) if (pairMatch(row.checkId, row.version)) groups.get(versionKey(row.checkId, row.version))?.mutations.push(row);
  return checksToLoad.map((check) => ({ check, ...groups.get(versionKey(check.checkId, check.activeVersion))! }));
}

function checkSummaries(db: Database) {
  return db.select({
    checkId: checks.checkId,
    checkName: checks.checkName,
    startDate: checks.startDate,
    basePlanId: checks.basePlanId,
    simulationVariant: checks.simulationVariant,
    activeVersion: checks.activeVersion,
    source: checks.source,
    createdAt: checks.createdAt,
    updatedAt: checks.updatedAt,
    cardCount: db.$count(taskCards, and(
      eq(taskCards.checkId, checks.checkId),
      eq(taskCards.version, checks.activeVersion),
    )),
    dependencyCount: db.$count(dependencies, and(
      eq(dependencies.checkId, checks.checkId),
      eq(dependencies.version, checks.activeVersion),
    )),
    reviewCount: db.$count(reviews, and(
      eq(reviews.checkId, checks.checkId),
      eq(reviews.version, checks.activeVersion),
    )),
    criticalCount: db.$count(taskCards, and(
      eq(taskCards.checkId, checks.checkId),
      eq(taskCards.version, checks.activeVersion),
      eq(taskCards.isCriticalPath, true),
    )),
  }).from(checks);
}

export async function listChecks() {
  return checkSummaries(await ensureSchema()).orderBy(desc(checks.createdAt), checks.checkId);
}

export async function getCheckById(checkId: string) {
  const [check] = await checkSummaries(await ensureSchema())
    .where(eq(checks.checkId, checkId));
  return check ?? null;
}

function* importBatches<T>(rows: readonly T[], checkId: string, version: number) {
  // Keep the number of bind parameters below PostgreSQL's per-statement limit.
  const batchSize = 1000;
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    yield rows.slice(offset, offset + batchSize).map((row) => ({ ...row, checkId, version }));
  }
}

export async function upsertImportedCheck(input: ImportedCheck) {
  const { check, rawImport } = input;
  if (input.taskCards.length === 0) {
    throw new RangeError("An imported plan must have at least one task card.");
  }

  const db = await ensureSchema();
  return db.transaction(async (tx) => {
    const now = new Date().toISOString();
    const { checkId } = check;
    const checkDetails = {
      checkName: check.checkName,
      startDate: check.startDate,
      basePlanId: check.basePlanId ?? null,
      simulationVariant: check.simulationVariant ?? null,
      source: rawImport.source,
      updatedAt: now,
    };

    // This upsert holds the check row lock while the next plan version is allocated.
    await tx.insert(checks).values({ ...checkDetails, checkId, createdAt: now })
      .onConflictDoUpdate({ target: checks.checkId, set: checkDetails });
    const [latest] = await tx.select({ version: max(planVersions.version) })
      .from(planVersions).where(eq(planVersions.checkId, checkId));
    const version = (latest.version ?? 0) + 1;
    const [{ id: importId }] = await tx.insert(rawImports).values({
      ...rawImport,
      rowCount: input.taskCards.length,
      importedAt: now,
    }).returning({ id: rawImports.id });

    await tx.insert(planVersions).values({
      checkId, version, importId, source: rawImport.source,
      cardCount: input.taskCards.length, createdAt: now,
    });
    for (const batch of importBatches(input.taskCards, checkId, version)) {
      await tx.insert(taskCards).values(batch);
    }
    for (const batch of importBatches(input.dependencies ?? [], checkId, version)) {
      await tx.insert(dependencies).values(batch);
    }
    for (const batch of importBatches(input.reviews ?? [], checkId, version)) {
      await tx.insert(reviews).values(batch);
    }
    await tx.update(checks).set({ activeVersion: version }).where(eq(checks.checkId, checkId));
    return { checkId, version, importId };
  });
}

function planScope(db: Database, table: PlanColumns, checkId: string, version?: number) {
  const activeVersion = db.select({ version: checks.activeVersion })
    .from(checks).where(eq(checks.checkId, checkId));
  return and(
    eq(table.checkId, checkId),
    eq(table.version, version ?? sql<number>`coalesce((${activeVersion}), 1)`),
  );
}

export async function loadTaskCards(checkId: string, version?: number) {
  const db = await ensureSchema();
  return db.select().from(taskCards).where(planScope(db, taskCards, checkId, version))
    .orderBy(taskCards.plannedStart, taskCards.cardId);
}

export async function loadDependencies(checkId: string, version?: number) {
  const db = await ensureSchema();
  return db.select().from(dependencies).where(planScope(db, dependencies, checkId, version))
    .orderBy(dependencies.id);
}

export async function loadReviews(checkId: string, version?: number) {
  const db = await ensureSchema();
  const rows = await db.select().from(reviews).where(planScope(db, reviews, checkId, version))
    .orderBy(reviews.id);
  return rows.map((row) => ({
    ...row,
    confidence: 1,
    suggestedDeltaShifts: row.newShift - row.oldShift,
    rationale: row.reason,
  }));
}

export async function loadMutations(checkId: string, version?: number) {
  const db = await ensureSchema();
  return db.select().from(mutations).where(planScope(db, mutations, checkId, version))
    .orderBy(desc(mutations.id));
}

export async function insertMutation(
  mutation: Omit<typeof mutations.$inferInsert, "id" | "createdAt"> & { createdAt?: string },
) {
  const db = await ensureSchema();
  const [inserted] = await db.insert(mutations).values({
    ...mutation,
    createdAt: mutation.createdAt ?? new Date().toISOString(),
  }).returning();
  return inserted;
}

export async function createMutationsBatch(
  rows: readonly (Omit<typeof mutations.$inferInsert, "id" | "createdAt"> & { createdAt?: string })[],
) {
  if (rows.length === 0) return [];
  const db = await ensureSchema();
  const now = new Date().toISOString();
  return db.transaction(async (tx) => tx.insert(mutations).values(rows.map((row) => ({
    ...row,
    createdAt: row.createdAt ?? now,
  }))).returning());
}

export async function deleteMutationById(id: number): Promise<boolean> {
  const db = await ensureSchema();
  const deleted = await db.delete(mutations).where(eq(mutations.id, id))
    .returning({ id: mutations.id });
  return deleted.length > 0;
}

export async function deleteModelMutations(checkId: string, version: number): Promise<number> {
  const db = await ensureSchema();
  const deleted = await db
    .delete(mutations)
    .where(and(eq(mutations.checkId, checkId), eq(mutations.version, version), eq(mutations.status, "model_applied")))
    .returning({ id: mutations.id });
  return deleted.length;
}

export async function isCheckFrozen(checkId: string, version?: number): Promise<boolean> {
  const db = await ensureSchema();
  const [review] = await db.select({ id: reviews.id }).from(reviews).where(and(
    planScope(db, reviews, checkId, version),
    eq(reviews.status, "finalized"),
  )).limit(1);
  return review !== undefined;
}

export async function finalizeCheckReview(checkId: string, version?: number): Promise<boolean> {
  const db = await ensureSchema();
  return db.transaction(async (tx) => {
    const [plan] = await tx.select({ version: planVersions.version }).from(planVersions)
      .where(planScope(tx, planVersions, checkId, version)).for("update");
    if (!plan) return false;

    await tx.update(mutations).set({ status: "finalized" }).where(and(
      planScope(tx, mutations, checkId, plan.version),
      inArray(mutations.status, ["pending", "applied"]),
    ));
    await tx.update(reviews).set({ status: "finalized" }).where(and(
      planScope(tx, reviews, checkId, plan.version),
      inArray(reviews.status, ["pending", "applied"]),
    ));
    const [finalized] = await tx.select({ id: reviews.id }).from(reviews).where(and(
      planScope(tx, reviews, checkId, plan.version),
      eq(reviews.status, "finalized"),
    )).limit(1);
    if (!finalized) {
      const [card] = await tx.select({ cardId: taskCards.cardId }).from(taskCards)
        .where(planScope(tx, taskCards, checkId, plan.version)).orderBy(taskCards.cardId).limit(1);
      if (!card) throw new Error("Cannot finalize a plan with no task cards.");
      await tx.insert(reviews).values({
        reviewId: "finalized-marker",
        checkId,
        version: plan.version,
        cardId: card.cardId,
        oldShift: 0,
        newShift: 0,
        reason: "Check review finalized",
        status: "finalized",
      });
    }
    return true;
  });
}

export async function saveModelVersion(model: ModelVersionInput) {
  const db = await ensureSchema();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${104}, ${2})`);
    const { version, ...details } = model;
    if (model.isActive) {
      await tx.update(modelVersions).set({ isActive: false }).where(eq(modelVersions.isActive, true));
    }
    const [saved] = await tx.insert(modelVersions).values(model)
      .onConflictDoUpdate({ target: modelVersions.version, set: details }).returning();
    return saved;
  });
}

export async function listModelVersions() {
  const db = await ensureSchema();
  return db.select().from(modelVersions).orderBy(desc(modelVersions.trainedAt), modelVersions.version);
}

export async function publishModelVersion(version: string): Promise<boolean> {
  const db = await ensureSchema();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${104}, ${2})`);
    const [model] = await tx.select({ version: modelVersions.version }).from(modelVersions)
      .where(eq(modelVersions.version, version));
    if (!model) return false;

    await tx.update(modelVersions).set({ isActive: false }).where(eq(modelVersions.isActive, true));
    await tx.update(modelVersions).set({ isActive: true }).where(eq(modelVersions.version, version));
    return true;
  });
}

export async function getActiveModelVersion() {
  const db = await ensureSchema();
  const [model] = await db.select().from(modelVersions).where(eq(modelVersions.isActive, true))
    .orderBy(desc(modelVersions.trainedAt), modelVersions.version).limit(1);
  return model ?? null;
}

export async function loadSettings(): Promise<UserSettings> {
  const db = await ensureSchema();
  const rows = await db.select().from(settings).where(inArray(
    settings.key, ["theme_mode", "role", "auto_update_check"],
  ));
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  const autoUpdateCheck = values.get("auto_update_check");
  return {
    themeMode: values.get("theme_mode") ?? "system",
    role: values.get("role") ?? "planner",
    autoUpdateCheck: autoUpdateCheck === undefined ||
      ["1", "true", "True", "TRUE"].includes(autoUpdateCheck),
  };
}

export async function saveSettings(preferences: UserSettings): Promise<void> {
  const db = await ensureSchema();
  const updatedAt = new Date().toISOString();
  await db.insert(settings).values([
    { key: "theme_mode", value: preferences.themeMode, updatedAt },
    { key: "role", value: preferences.role, updatedAt },
    { key: "auto_update_check", value: String(preferences.autoUpdateCheck), updatedAt },
  ]).onConflictDoUpdate({
    target: settings.key,
    set: { value: sql`excluded.value`, updatedAt: sql`excluded.updated_at` },
  });
}

export async function insertAiAuditLog(
  log: Omit<typeof aiAuditLogs.$inferInsert, "id" | "createdAt"> & { createdAt?: string },
) {
  const db = await ensureSchema();
  const [inserted] = await db.insert(aiAuditLogs).values({
    ...log,
    createdAt: log.createdAt ?? new Date().toISOString(),
  }).returning();
  return inserted;
}

export async function listRecentAiAuditLogs(limit = 100) {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError("Audit log limit must be a non-negative integer.");
  }
  const db = await ensureSchema();
  return db.select().from(aiAuditLogs).orderBy(desc(aiAuditLogs.createdAt), desc(aiAuditLogs.id))
    .limit(limit);
}

export async function checkAndIncrementRateLimit(
  clientHash: string, windowMs: number, maxRequests: number,
) {
  const maxCounter = 2_147_483_647;
  if (!Number.isSafeInteger(windowMs) || windowMs <= 0 ||
      !Number.isSafeInteger(maxRequests) || maxRequests < 0 || maxRequests > maxCounter) {
    throw new RangeError("Rate limits require a positive integer window and a PostgreSQL integer quota.");
  }
  const db = await ensureSchema();
  const now = Date.now();
  const windowStart = now - (now % windowMs);
  const [counter] = await db.insert(rateLimits).values({ clientHash, windowStart })
    .onConflictDoUpdate({
      target: [rateLimits.clientHash, rateLimits.windowStart],
      set: { requestCount: sql`${rateLimits.requestCount} + 1` },
      setWhere: lt(rateLimits.requestCount, maxCounter),
    }).returning({ requestCount: rateLimits.requestCount });
  const requestCount = counter?.requestCount ?? maxCounter;
  return {
    allowed: counter !== undefined && requestCount <= maxRequests,
    requestCount,
    remaining: Math.max(0, maxRequests - requestCount),
    resetAt: windowStart + windowMs,
  };
}

export async function findUserByUsername(username: string) {
  const db = await ensureSchema();
  const [user] = await db.select().from(users).where(eq(users.username, username));
  return user ?? null;
}

export async function createUser(input: {
  username: string;
  displayName: string;
  role: string;
  passwordHash: string;
}) {
  const db = await ensureSchema();
  const [user] = await db.insert(users).values({
    ...input,
    createdAt: new Date().toISOString(),
  }).returning();
  return user;
}

export async function countUsers(): Promise<number> {
  const db = await ensureSchema();
  return db.$count(users);
}

export async function createSession(input: { tokenHash: string; userId: number; expiresAt: string }) {
  const db = await ensureSchema();
  const [session] = await db.insert(sessions).values({
    ...input,
    createdAt: new Date().toISOString(),
  }).returning();
  return session;
}

export async function findSessionWithUser(
  tokenHash: string, nowIso = new Date().toISOString(),
): Promise<{
  tokenHash: string;
  expiresAt: string;
  user: { id: number; username: string; displayName: string; role: string };
} | null> {
  const db = await ensureSchema();
  const [session] = await db.select({
    tokenHash: sessions.tokenHash,
    expiresAt: sessions.expiresAt,
    user: {
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
    },
  }).from(sessions).innerJoin(users, eq(sessions.userId, users.id)).where(and(
    eq(sessions.tokenHash, tokenHash),
    gt(sql`${sessions.expiresAt}::timestamptz`, sql`${nowIso}::timestamptz`),
  ));
  return session ?? null;
}

export async function deleteSession(tokenHash: string): Promise<boolean> {
  const db = await ensureSchema();
  const deleted = await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash))
    .returning({ tokenHash: sessions.tokenHash });
  return deleted.length > 0;
}

export async function deleteExpiredSessions(nowIso = new Date().toISOString()): Promise<number> {
  const db = await ensureSchema();
  const deleted = await db.delete(sessions)
    .where(lte(sql`${sessions.expiresAt}::timestamptz`, sql`${nowIso}::timestamptz`))
    .returning({ tokenHash: sessions.tokenHash });
  return deleted.length;
}

export async function clearDatasetData(): Promise<void> {
  const db = await ensureSchema();
  await db.transaction(async (tx) => {
    await tx.delete(mutations);
    await tx.delete(reviews);
    await tx.delete(dependencies);
    await tx.delete(taskCards);
    await tx.delete(planVersions);
    await tx.delete(checks);
    await tx.delete(rawImports);
    await tx.delete(modelVersions);
    await tx.delete(leadTrainingSamples);
  });
}

export async function hardResetConfiguredData(): Promise<void> {
  const db = await ensureSchema();
  await db.transaction(async (tx) => {
    await tx.delete(mutations);
    await tx.delete(reviews);
    await tx.delete(dependencies);
    await tx.delete(taskCards);
    await tx.delete(planVersions);
    await tx.delete(checks);
    await tx.delete(rawImports);
    await tx.delete(modelVersions);
    await tx.delete(leadTrainingSamples);
    await tx.delete(aiAuditLogs);
    await tx.delete(rateLimits);
    await tx.delete(settings);
  });
}

export async function clearLeadTrainingSamples(): Promise<void> {
  const db = await ensureSchema();
  await db.delete(leadTrainingSamples);
}

export async function appendLeadTrainingSamples(
  samples: readonly Omit<typeof leadTrainingSamples.$inferInsert, "id">[],
): Promise<number> {
  if (samples.length === 0) return 0;
  const db = await ensureSchema();
  await db.transaction(async (tx) => {
    for (let index = 0; index < samples.length; index += 1000) {
      await tx.insert(leadTrainingSamples).values(samples.slice(index, index + 1000));
    }
  });
  return samples.length;
}

export async function loadLeadTrainingSamples() {
  const db = await ensureSchema();
  return db.select().from(leadTrainingSamples).orderBy(leadTrainingSamples.id);
}

export async function countLeadTrainingSamples(): Promise<number> {
  const db = await ensureSchema();
  return db.$count(leadTrainingSamples);
}

export async function resetDatabaseForTests(): Promise<void> {
  if (getDbMode() !== "pglite" ||
      (process.env.NODE_ENV !== "test" && process.env.VITEST === undefined)) {
    throw new Error("Database reset is only available for PGlite in tests.");
  }
  const db = await ensureSchema();
  await db.execute(sql`
    truncate ${checks}, ${rawImports}, ${planVersions}, ${taskCards}, ${dependencies},
      ${reviews}, ${mutations}, ${modelVersions}, ${leadTrainingSamples}, ${settings}, ${aiAuditLogs}, ${rateLimits},
      ${sessions}, ${users}
    restart identity
  `);
}
