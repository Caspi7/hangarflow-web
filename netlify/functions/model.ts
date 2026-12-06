import type { Config } from "@netlify/functions";
import {
  getActiveModelVersion,
  getCheckById,
  isCheckFrozen,
  listChecks,
  listModelVersions,
  loadDependencies,
  loadLeadTrainingSamples,
  loadMutations,
  loadReviews,
  loadTaskCards,
  publishModelVersion,
  saveModelVersion,
} from "../../db/repository.ts";
import type { JsonValue } from "../../db/schema.ts";
import { requireAuth } from "../../shared/auth.ts";
import { scoreCheckWithArtifact, trainModelFromChecks, type TrainingCheckInput } from "../../shared/ml.ts";
import { assertSafeId, PublishModelSchema } from "../../shared/security.ts";
import type { ModelArtifact, ModelVersionSummary, TrainReport } from "../../shared/types.ts";
import { handleApiError, HttpError, jsonResponse, parseJsonBody } from "./_shared.ts";

function toModelSummary(row: Awaited<ReturnType<typeof listModelVersions>>[number]): ModelVersionSummary {
  const artifact = row.artifactJson as unknown as ModelArtifact;
  return {
    version: row.version,
    trainedAt: row.trainedAt,
    trainRows: row.trainRows,
    accuracy: row.accuracy,
    f1Score: row.f1Score,
    notes: row.notes,
    isActive: row.isActive,
    report: artifact.report,
  };
}

export default async function handler(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, "");

    if (req.method === "GET" && pathname === "/api/model") {
      const rows = await listModelVersions();
      const versions = rows.map(toModelSummary);
      const activeVersion = versions.find((v) => v.isActive)?.version ?? null;
      return jsonResponse({ versions, activeVersion }, 200);
    }

    if (req.method === "POST" && pathname === "/api/model/train") {
      await requireAuth(req, ["lead", "admin"]);
      const [checks, trainingSamples] = await Promise.all([
        listChecks(),
        loadLeadTrainingSamples(),
      ]);
      const inputs: TrainingCheckInput[] = await Promise.all(
        checks.map(async (check) => {
          const [frozen, cards, dependencies, reviews, mutations] = await Promise.all([
            isCheckFrozen(check.checkId, check.activeVersion),
            loadTaskCards(check.checkId, check.activeVersion),
            loadDependencies(check.checkId, check.activeVersion),
            loadReviews(check.checkId, check.activeVersion),
            loadMutations(check.checkId, check.activeVersion),
          ]);
          return { check, isFrozen: frozen, cards, dependencies, reviews, mutations };
        }),
      );

      const trained = trainModelFromChecks(inputs, trainingSamples);
      const saved = await saveModelVersion({
        version: trained.artifact.version,
        trainedAt: new Date().toISOString(),
        trainRows: trained.trainRows,
        accuracy: trained.accuracy,
        f1Score: trained.f1Score,
        notes: "Server-side LogisticRegression (chronologische base_plan_id split)",
        artifactJson: trained.artifact as unknown as Exclude<JsonValue, null>,
        isActive: true,
      });

      return jsonResponse(
        {
          model: toModelSummary(saved),
          report: trained.report as TrainReport,
        },
        201,
      );
    }

    if (req.method === "POST" && pathname === "/api/model/publish") {
      await requireAuth(req, ["lead", "admin"]);
      const body = PublishModelSchema.parse(await parseJsonBody(req));
      const published = await publishModelVersion(body.version);
      if (!published) {
        throw new HttpError(404, `Modelversie '${body.version}' niet gevonden.`);
      }
      return jsonResponse({ published: body.version }, 200);
    }

    const scoreMatch = pathname.match(/^\/api\/checks\/([^/]+)\/score$/);
    if (req.method === "GET" && scoreMatch) {
      const checkId = assertSafeId(decodeURIComponent(scoreMatch[1]), "checkId");
      const check = await getCheckById(checkId);
      if (!check) {
        throw new HttpError(404, `Check '${checkId}' niet gevonden.`);
      }

      const [activeModel, cards, dependencies, reviews, mutations] = await Promise.all([
        getActiveModelVersion(),
        loadTaskCards(checkId, check.activeVersion),
        loadDependencies(checkId, check.activeVersion),
        loadReviews(checkId, check.activeVersion),
        loadMutations(checkId, check.activeVersion),
      ]);

      const artifact = activeModel ? (activeModel.artifactJson as unknown as ModelArtifact) : null;
      const scores = scoreCheckWithArtifact({
        artifact,
        checkStartDate: check.startDate,
        cards,
        dependencies,
        reviews,
        mutations,
      });

      return jsonResponse(
        {
          modelVersion: activeModel?.version ?? null,
          scores,
        },
        200,
      );
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (error) {
    return handleApiError(error);
  }
}

export const config: Config = {
  path: [
    "/api/model",
    "/api/model/train",
    "/api/model/publish",
    "/api/checks/:checkId/score",
  ],
};
