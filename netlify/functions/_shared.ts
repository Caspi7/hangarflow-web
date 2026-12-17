import { readFile } from "node:fs/promises";
import { ZodError } from "zod";
import {
  getCheckById,
  getActiveModelVersion,
  isCheckFrozen,
  loadDependencies,
  loadMutations,
  loadReviews,
  loadTaskCards,
} from "../../db/repository.ts";
import { AuthError } from "../../shared/auth.ts";
import { buildBoardCards } from "../../shared/review.ts";
import { SafeIdError } from "../../shared/security.ts";
import { scoreCheckWithArtifact } from "../../shared/ml.ts";
import type { ModelArtifact, CheckDetailPayload, CheckSummary } from "../../shared/types.ts";

export const APP_NAME = "HangarFlow Web";
export const APP_VERSION = "2.5.3";

export function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export async function parseJsonBody<T>(req: Request): Promise<T> {
  const raw = await req.text();
  if (!raw.trim()) {
    throw new HttpError(400, "Lege JSON-body ontvangen.");
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new HttpError(400, "Ongeldige JSON-syntaxis in request body.");
  }
}

export class HttpError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function handleApiError(error: unknown): Response {
  if (error instanceof AuthError) {
    return jsonResponse({ error: error.message }, error.status);
  }
  if (error instanceof SafeIdError) {
    return jsonResponse({ error: error.message }, 400);
  }
  if (error instanceof HttpError) {
    return jsonResponse(
      { error: error.message, ...(error.details ? { details: error.details } : {}) },
      error.status,
    );
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    return jsonResponse(
      {
        error: first ? `${first.path.join(".") || "input"}: ${first.message}` : "Validatiefout",
        issues: error.issues,
      },
      400,
    );
  }
  const message = error instanceof Error ? error.message : "Onbekende serverfout";
  return jsonResponse({ error: message }, 500);
}

export async function readDemoCsvFiles(): Promise<{
  cardsCsv: string;
  depsCsv: string;
  reviewsCsv: string;
}> {
  const resolveDemoFile = async (fileName: string): Promise<string> => {
    try {
      return await readFile(new URL(`../../data/demo/${fileName}`, import.meta.url), "utf8");
    } catch {
      return await readFile(`data/demo/${fileName}`, "utf8");
    }
  };

  const [cardsCsv, depsCsv, reviewsCsv] = await Promise.all([
    resolveDemoFile("cards.csv"),
    resolveDemoFile("dependencies.csv"),
    resolveDemoFile("reviews.csv"),
  ]);

  return { cardsCsv, depsCsv, reviewsCsv };
}

export async function readGeneratedCsvFiles(): Promise<{
  cardsCsv: string;
  depsCsv: string;
  reviewsCsv: string;
}> {
  const resolveGeneratedFile = async (fileName: string): Promise<string> => {
    try {
      return await readFile(new URL(`../../data/generated/${fileName}`, import.meta.url), "utf8");
    } catch {
      return await readFile(`data/generated/${fileName}`, "utf8");
    }
  };

  const [cardsCsv, depsCsv, reviewsCsv] = await Promise.all([
    resolveGeneratedFile("voorlopige_taakkaarten.csv"),
    resolveGeneratedFile("voorlopige_afhankelijkheden.csv"),
    resolveGeneratedFile("leadreview_aanpassingen.csv"),
  ]);

  return { cardsCsv, depsCsv, reviewsCsv };
}

export async function buildCheckDetailPayload(
  checkId: string,
  includeReviews = false,
  includeScores = false,
): Promise<CheckDetailPayload> {
  const check = await getCheckById(checkId);
  if (!check) {
    throw new HttpError(404, `Check '${checkId}' niet gevonden.`);
  }

  const [cards, dependencies, reviews, mutations, frozen, model] = await Promise.all([
    loadTaskCards(checkId, check.activeVersion),
    loadDependencies(checkId, check.activeVersion),
    includeReviews || includeScores ? loadReviews(checkId, check.activeVersion) : Promise.resolve([]),
    loadMutations(checkId, check.activeVersion),
    isCheckFrozen(checkId, check.activeVersion),
    includeScores ? getActiveModelVersion().catch(() => undefined) : undefined,
  ]);

  let scoring: CheckDetailPayload["scoring"];
  if (includeScores && model !== undefined) {
    try {
      scoring = {
        modelVersion: model?.version ?? null,
        scores: scoreCheckWithArtifact({
          artifact: model ? (model.artifactJson as unknown as ModelArtifact) : null,
          checkStartDate: check.startDate, cards, dependencies, reviews, mutations,
        }),
      };
    } catch {
      // Keep the board available if the active model cannot score this check.
      scoring = { modelVersion: null, scores: [] };
    }
  }
  const visibleReviews = includeReviews ? reviews : [];
  const boardCards = buildBoardCards(check.startDate, cards, visibleReviews, mutations, includeReviews);
  const summary: CheckSummary = {
    ...check,
    isFrozen: frozen,
  };

  return {
    check: summary,
    isFrozen: frozen,
    cards: boardCards,
    dependencies: dependencies.map((d) => ({
      checkId: d.checkId,
      version: d.version,
      predecessorCardId: d.predecessorCardId,
      successorCardId: d.successorCardId,
      origin: d.origin,
    })),
    reviews: visibleReviews,
    scoring,
    mutations,
  };
}
