import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { closeDb } from "../db/index.ts";
import { resetDatabaseForTests } from "../db/repository.ts";
import aiAdviseHandler from "../netlify/functions/ai-advise.ts";
import aiCheckSummaryHandler from "../netlify/functions/ai-check-summary.ts";
import auditHandler from "../netlify/functions/audit.ts";
import checksHandler from "../netlify/functions/checks.ts";
import healthHandler from "../netlify/functions/health.ts";
import modelHandler from "../netlify/functions/model.ts";
import mutationsHandler from "../netlify/functions/mutations.ts";
import { SECURITY_POSTURE } from "../shared/security.ts";
import type {
  AiAdviceResponse,
  AiAuditLog,
  AiCheckSummaryResponse,
  CheckDetailPayload,
  CheckSummary,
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
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await handler(new Request(`http://localhost${path}`, {
    method,
    headers: body && { "content-type": "application/json" },
    body: body && JSON.stringify(body),
  }));
  const payload = await response.json();
  expect(response.status, `${method} ${path}: ${payload.error ?? ""}`).toBe(expectedStatus);
  return payload as T;
}

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("OPENAI_API_KEY", undefined);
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

  const health = await call<HealthStatus>(healthHandler, "GET", "/api/health", 200);
  expect(health).toMatchObject({
    version: "2.0.0",
    dbMode: "pglite",
    openaiConfigured: false,
    activeModelVersion: null,
  });

  const { imported } = await call<{ imported: CheckSummary[] }>(
    checksHandler, "POST", "/api/checks/demo", 201,
  );
  expect(imported).toHaveLength(7);
  expect(imported).toContainEqual(expect.objectContaining({ checkId, source: "demo", isFrozen: false }));
  const { checks } = await call<{ checks: CheckSummary[] }>(checksHandler, "GET", "/api/checks", 200);
  expect(checks).toEqual(imported);

  const before = await call<CheckDetailPayload>(checksHandler, "GET", checkPath, 200);
  expect(before.dependencies).toContainEqual(expect.objectContaining({
    predecessorCardId: predecessorId,
    successorCardId: cardId,
  }));
  const predecessor = before.cards.find((card) => card.cardId === predecessorId)!;
  const originalCard = before.cards.find((card) => card.cardId === cardId)!;
  const predecessorEndShift = predecessor.currentShift + predecessor.durationShifts;
  const reason = "Adjust landing gear inspection";
  const blocked = await call<{ validation: MoveValidationResult }>(
    mutationsHandler, "POST", `${checkPath}/move`, 400,
    { cardId, newShift: predecessorEndShift - 1, reason },
  );
  expect(blocked.validation).toMatchObject({
    blocked: true,
    blockMessage: expect.stringMatching(/Voorganger-schending.*CARD-001/),
  });
  expect(await call<CheckDetailPayload>(checksHandler, "GET", checkPath, 200)).toEqual(before);

  const laterShift = Math.max(originalCard.currentShift + 1, predecessorEndShift);
  const moved = await call<{ mutation: MutationRecord; check: CheckDetailPayload }>(
    mutationsHandler, "POST", `${checkPath}/move`, 201, { cardId, newShift: laterShift, reason },
  );
  expect(moved.mutation).toMatchObject({
    checkId, cardId, oldShift: originalCard.currentShift, newShift: laterShift, status: "applied",
  });
  expect(moved.check.cards.find((card) => card.cardId === cardId)?.currentShift).toBe(laterShift);
  expect(moved.check.mutations).toEqual([moved.mutation]);

  const undone = await call<{ undone: boolean; check: CheckDetailPayload }>(
    mutationsHandler, "POST", `${checkPath}/undo`, 200, { mutationId: moved.mutation.id },
  );
  expect(undone).toEqual({ undone: true, check: before });

  const frozen = await call<{ frozen: boolean; check: CheckDetailPayload }>(
    mutationsHandler, "POST", `${checkPath}/freeze`, 200,
  );
  expect(frozen).toMatchObject({ frozen: true, check: { check: { checkId }, isFrozen: true } });
  const persisted = await call<CheckDetailPayload>(checksHandler, "GET", checkPath, 200);
  expect(persisted.isFrozen).toBe(true);

  const { model, report } = await call<{ model: ModelVersionSummary; report: TrainReport }>(
    modelHandler, "POST", "/api/model/train", 201,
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
    modelHandler, "POST", "/api/model/publish", 200, { version: model.version },
  );
  expect(published.published).toBe(model.version);
  const scored = await call<{ modelVersion: string; scores: ScoredCard[] }>(
    modelHandler, "GET", `${checkPath}/score`, 200,
  );
  expect(scored.modelVersion).toBe(model.version);
  expect(scored.scores.map((card) => card.cardId).sort()).toEqual(before.cards.map((card) => card.cardId).sort());
  const ranks = scored.scores.map((card) => card.mlScore);
  expect(ranks.every((score) => score >= 0 && score <= 1)).toBe(true);
  expect(ranks).toEqual([...ranks].sort((a, b) => b - a));

  const advice = await call<AiAdviceResponse>(aiAdviseHandler, "POST", "/api/ai/advise", 200, { checkId, cardId });
  expect(advice).toMatchObject({ mode: "local-fallback", checkId, cardId, samenvatting: expect.any(String) });
  const summary = await call<AiCheckSummaryResponse>(
    aiCheckSummaryHandler, "POST", "/api/ai/check-summary", 200, { checkId },
  );
  expect(summary).toMatchObject({ mode: "local-fallback", checkId, briefing: expect.any(String) });
  expect(summary.knelpunten.length).toBeGreaterThan(0);

  const audit = await call<{ logs: AiAuditLog[]; posture: SecurityPosture }>(auditHandler, "GET", "/api/audit", 200);
  expect(audit.posture).toEqual(SECURITY_POSTURE);
  expect(audit.logs).toHaveLength(2);
  expect(audit.logs).toEqual(expect.arrayContaining([
    expect.objectContaining({ checkId, cardId, actionType: "advise", status: "fallback_ok" }),
    expect.objectContaining({ checkId, cardId: null, actionType: "check_summary", status: "fallback_ok" }),
  ]));
});
