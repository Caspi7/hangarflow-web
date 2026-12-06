import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { closeDb } from "../db/index.ts";
import { countUsers, findUserByUsername, resetDatabaseForTests } from "../db/repository.ts";
import aiAdviseHandler from "../netlify/functions/ai-advise.ts";
import aiCheckSummaryHandler from "../netlify/functions/ai-check-summary.ts";
import auditHandler from "../netlify/functions/audit.ts";
import authHandler from "../netlify/functions/auth.ts";
import checksHandler from "../netlify/functions/checks.ts";
import healthHandler from "../netlify/functions/health.ts";
import modelHandler from "../netlify/functions/model.ts";
import mutationsHandler from "../netlify/functions/mutations.ts";
import { SECURITY_POSTURE } from "../shared/security.ts";
import type {
  AiAdviceResponse,
  AiAuditLog,
  AiCheckSummaryResponse,
  AuthStatusResponse,
  CheckDetailPayload,
  CheckSummary,
  CsvPreviewResult,
  HealthStatus,
  ModelVersionSummary,
  MoveValidationResult,
  MutationRecord,
  ScoredCard,
  SecurityPosture,
  TrainReport,
} from "../shared/types.ts";

type Handler = (request: Request) => Promise<Response>;

async function call<T>(
  handler: Handler,
  method: "GET" | "POST",
  path: string,
  expectedStatus: number,
  cookie?: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  if (body) headers.set("Content-Type", "application/json");
  const response = await handler(new Request(`http://localhost${path}`, {
    method,
    headers,
    body: body && JSON.stringify(body),
  }));
  const payload = await response.json();
  expect(response.status, `${method} ${path}: ${payload.error ?? ""}`).toBe(expectedStatus);
  return payload as T;
}

async function login(username: "lead" | "planner"): Promise<string> {
  const response = await authHandler(new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "HangarFlow2026!" }),
  }));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ authenticated: true, user: { username, role: username } });
  const [cookie, ...attributes] = (response.headers.get("Set-Cookie") ?? "").split(/;\s*/);
  expect(cookie).toMatch(/^hf_session=[^;\s]+$/);
  expect(attributes).toEqual(expect.arrayContaining(["HttpOnly", "SameSite=Lax"]));
  return cookie;
}

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("GEMINI_API_KEY", undefined);
  vi.stubEnv("DEMO_LEAD_PASSWORD", undefined);
  vi.stubEnv("DEMO_PLANNER_PASSWORD", undefined);
  await resetDatabaseForTests();
});

afterAll(async () => {
  try {
    await closeDb();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("imports, replans, freezes, trains, scores, and audits a demo check through the API", async () => {
  const checkId = "CHK-2025-06";
  const checkPath = `/api/checks/${checkId}`;
  const cardId = "CARD-013";
  const predecessorId = "CARD-001";

  await call(checksHandler, "GET", "/api/checks", 401);
  expect(await countUsers()).toBe(0);
  const authStatus = await call<AuthStatusResponse>(authHandler, "GET", "/api/auth/me", 200);
  expect(authStatus).toEqual({ authenticated: false, user: null });
  expect(await findUserByUsername("lead")).toMatchObject({ role: "lead" });
  expect(await findUserByUsername("planner")).toMatchObject({ role: "planner" });
  const cookie = await login("lead");

  const health = await call<HealthStatus>(healthHandler, "GET", "/api/health", 200, cookie);
  expect(health).toMatchObject({
    version: "2.2.0",
    dbMode: "pglite",
    aiConfigured: false,
    activeModelVersion: null,
  });

  const { imported } = await call<{ imported: CheckSummary[] }>(
    checksHandler, "POST", "/api/checks/demo", 201, cookie,
  );
  expect(imported).toHaveLength(7);
  expect(imported).toContainEqual(expect.objectContaining({ checkId, source: "demo", isFrozen: false }));
  const { checks } = await call<{ checks: CheckSummary[] }>(checksHandler, "GET", "/api/checks", 200, cookie);
  expect(checks).toEqual(imported);

  const before = await call<CheckDetailPayload>(checksHandler, "GET", checkPath, 200, cookie);
  expect(before.dependencies).toContainEqual(expect.objectContaining({
    predecessorCardId: predecessorId,
    successorCardId: cardId,
  }));
  const predecessor = before.cards.find((card) => card.cardId === predecessorId)!;
  const originalCard = before.cards.find((card) => card.cardId === cardId)!;
  const predecessorEndShift = predecessor.currentShift + predecessor.durationShifts;
  const reason = "Adjust landing gear inspection";
  const blocked = await call<{ validation: MoveValidationResult }>(
    mutationsHandler, "POST", `${checkPath}/move`, 400, cookie,
    { cardId, newShift: predecessorEndShift - 1, reason },
  );
  expect(blocked.validation).toMatchObject({
    blocked: true,
    blockMessage: expect.stringMatching(/Voorganger-schending.*CARD-001/),
  });
  expect(await call<CheckDetailPayload>(checksHandler, "GET", checkPath, 200, cookie)).toEqual(before);

  const laterShift = Math.max(originalCard.currentShift + 1, predecessorEndShift);
  const moved = await call<{ mutation: MutationRecord; check: CheckDetailPayload }>(
    mutationsHandler, "POST", `${checkPath}/move`, 201, cookie, { cardId, newShift: laterShift, reason },
  );
  expect(moved.mutation).toMatchObject({
    checkId, cardId, oldShift: originalCard.currentShift, newShift: laterShift, status: "applied",
  });
  expect(moved.check.cards.find((card) => card.cardId === cardId)?.currentShift).toBe(laterShift);
  expect(moved.check.mutations).toEqual([moved.mutation]);

  const undone = await call<{ undone: boolean; check: CheckDetailPayload }>(
    mutationsHandler, "POST", `${checkPath}/undo`, 200, cookie, { mutationId: moved.mutation.id },
  );
  expect(undone).toEqual({ undone: true, check: before });

  const frozen = await call<{ frozen: boolean; check: CheckDetailPayload }>(
    mutationsHandler, "POST", `${checkPath}/freeze`, 200, cookie,
  );
  expect(frozen).toMatchObject({ frozen: true, check: { check: { checkId }, isFrozen: true } });
  const persisted = await call<CheckDetailPayload>(checksHandler, "GET", checkPath, 200, cookie);
  expect(persisted.isFrozen).toBe(true);

  const { model, report } = await call<{ model: ModelVersionSummary; report: TrainReport }>(
    modelHandler, "POST", "/api/model/train", 201, cookie,
  );
  expect(model.version).toBeTruthy();
  expect(model.trainRows).toBeGreaterThan(0);
  expect(model.notes).toContain("LogisticRegression");
  expect(model.report).toEqual(report);
  expect(report).toMatchObject({
    version: model.version,
    trainSummary: expect.any(String),
    valSummary: expect.any(String),
    testSummary: expect.any(String),
    histAvgHits20: expect.any(Number),
    histAvgRecall20: expect.any(Number),
    mlAvgHits20: expect.any(Number),
    mlAvgRecall20: expect.any(Number),
  });
  expect(report.checkRows.length).toBeGreaterThan(0);

  const published = await call<{ published: string }>(
    modelHandler, "POST", "/api/model/publish", 200, cookie, { version: model.version },
  );
  expect(published.published).toBe(model.version);
  const scored = await call<{ modelVersion: string; scores: ScoredCard[] }>(
    modelHandler, "GET", `${checkPath}/score`, 200, cookie,
  );
  expect(scored.modelVersion).toBe(model.version);
  expect(scored.scores.map((card) => card.cardId).sort()).toEqual(before.cards.map((card) => card.cardId).sort());
  const ranks = scored.scores.map((card) => card.mlScore);
  expect(ranks.every((score) => score >= 0 && score <= 1)).toBe(true);
  expect(ranks).toEqual([...ranks].sort((a, b) => b - a));

  const advice = await call<AiAdviceResponse>(
    aiAdviseHandler, "POST", "/api/ai/advise", 200, cookie, { checkId, cardId },
  );
  expect(advice).toMatchObject({ mode: "local-fallback", checkId, cardId, samenvatting: expect.any(String) });
  const summary = await call<AiCheckSummaryResponse>(
    aiCheckSummaryHandler, "POST", "/api/ai/check-summary", 200, cookie, { checkId },
  );
  expect(summary).toMatchObject({ mode: "local-fallback", checkId, briefing: expect.any(String) });
  expect(summary.knelpunten.length).toBeGreaterThan(0);

  const audit = await call<{ logs: AiAuditLog[]; posture: SecurityPosture }>(
    auditHandler, "GET", "/api/audit", 200, cookie,
  );
  expect(audit.posture).toEqual(SECURITY_POSTURE);
  expect(audit.posture.authEnabled).toBe(true);
  expect(audit.logs).toHaveLength(2);
  expect(audit.logs).toEqual(expect.arrayContaining([
    expect.objectContaining({ checkId, cardId, actionType: "advise", status: "fallback_ok" }),
    expect.objectContaining({ checkId, cardId: null, actionType: "check_summary", status: "fallback_ok" }),
  ]));
});

it("allows any authenticated user (including planner) to train, freeze, and apply the model to planning", async () => {
  const cookie = await login("planner");
  await call(checksHandler, "POST", "/api/checks/reset", 201, cookie);

  const { model } = await call<{ model: ModelVersionSummary }>(
    modelHandler, "POST", "/api/model/train", 201, cookie,
  );
  expect(model.trainRows).toBe(108);

  const applied = await call<{
    appliedCount: number;
    directCount: number;
    cascadeCount: number;
    modelVersion: string;
    check: CheckDetailPayload;
  }>(mutationsHandler, "POST", "/api/checks/SYN-2026-06/apply-model", 201, cookie);
  expect(applied.appliedCount).toBeGreaterThan(0);
  expect(applied.modelVersion).toBe(model.version);
  expect(applied.check.mutations.some((m) => m.status === "model_applied")).toBe(true);

  const reverted = await call<{ revertedCount: number; check: CheckDetailPayload }>(
    mutationsHandler, "POST", "/api/checks/SYN-2026-06/revert-model", 200, cookie,
  );
  expect(reverted.revertedCount).toBe(applied.appliedCount);
  expect(reverted.check.mutations).toHaveLength(0);
});

it("loads the bundled synthetic dataset via /api/checks/generated, trains the model, and scores the open check", async () => {
  const cookie = await login("lead");
  const { imported, preview, files } = await call<{
    imported: CheckSummary[];
    preview: CsvPreviewResult;
    files: {
      cardsFileName: string;
      depsFileName: string;
      reviewsFileName: string;
    };
  }>(checksHandler, "POST", "/api/checks/generated", 201, cookie);

  expect(imported).toHaveLength(6);
  expect(files).toMatchObject({
    cardsFileName: "voorlopige_taakkaarten.csv",
    depsFileName: "voorlopige_afhankelijkheden.csv",
    reviewsFileName: "leadreview_aanpassingen.csv",
  });
  expect(preview).toMatchObject({
    isValid: true,
    totalCards: 216,
    totalDependencies: 252,
    totalReviews: 216,
    errors: [],
  });
  for (const idx of [1, 2, 3, 4, 5]) {
    expect(imported).toContainEqual(
      expect.objectContaining({
        checkId: `SYN-2026-0${idx}`,
        source: "synthetic",
        isFrozen: true,
      }),
    );
  }
  expect(imported).toContainEqual(
    expect.objectContaining({
      checkId: "SYN-2026-06",
      source: "synthetic",
      isFrozen: false,
    }),
  );

  const { model, report } = await call<{ model: ModelVersionSummary; report: TrainReport }>(
    modelHandler, "POST", "/api/model/train", 201, cookie,
  );
  expect(model.trainRows).toBe(108);
  expect(report.mlAvgRecall20).toBeGreaterThan(0.65);

  const scored = await call<{ modelVersion: string; scores: ScoredCard[] }>(
    modelHandler, "GET", "/api/checks/SYN-2026-06/score", 200, cookie,
  );
  expect(scored.modelVersion).toBe(model.version);
  expect(scored.scores).toHaveLength(36);

  const exampleRes = await call<{
    files: { cardsFileName: string; cardsCsv: string; depsFileName: string; depsCsv: string; reviewsFileName: string; reviewsCsv: string };
  }>(checksHandler, "GET", "/api/checks/example-files", 200, cookie);
  expect(exampleRes.files.cardsFileName).toBe("voorlopige_taakkaarten.csv");
  expect(exampleRes.files.depsFileName).toBe("voorlopige_afhankelijkheden.csv");
  expect(exampleRes.files.reviewsFileName).toBe("leadreview_aanpassingen.csv");
  expect(exampleRes.files.cardsCsv.length).toBeGreaterThan(100);

  await call(checksHandler, "POST", "/api/checks/clear", 200, cookie);
  const afterClear = await call<{ checks: CheckSummary[] }>(checksHandler, "GET", "/api/checks", 200, cookie);
  expect(afterClear.checks).toHaveLength(0);
  const modelsAfterClear = await call<{ versions: ModelVersionSummary[]; activeVersion: string | null }>(
    modelHandler, "GET", "/api/model", 200, cookie,
  );
  expect(modelsAfterClear.versions).toHaveLength(0);
  expect(modelsAfterClear.activeVersion).toBeNull();

  const resetRes = await call<{ imported: CheckSummary[] }>(checksHandler, "POST", "/api/checks/reset", 201, cookie);
  expect(resetRes.imported).toHaveLength(6);
});
