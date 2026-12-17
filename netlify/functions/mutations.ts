import type { Config } from "@netlify/functions";
import {
  deleteModelMutations,
  deleteMutationById,
  createMutationsBatch,
  finalizeCheckReview,
  getActiveModelVersion,
  getCheckById,
  insertMutation,
  isCheckFrozen,
  loadDependencies,
  loadMutations,
  loadTaskCards,
} from "../../db/repository.ts";
import { requireAuth } from "../../shared/auth.ts";
import { planModelAdjustments } from "../../shared/ml.ts";
import { computeEffectiveStates, validateCardMove } from "../../shared/review.ts";
import { assertSafeId, MoveCardSchema, UndoMutationSchema } from "../../shared/security.ts";
import type { ModelArtifact } from "../../shared/types.ts";
import {
  buildCheckDetailPayload,
  handleApiError,
  HttpError,
  jsonResponse,
  parseJsonBody,
} from "./_shared.ts";

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    await requireAuth(req);
    const url = new URL(req.url);
    const match = url.pathname.match(/^\/api\/checks\/([^/]+)\/(move|undo|freeze|apply-model|revert-model)\/?$/);
    if (!match) {
      throw new HttpError(404, "Onbekend mutatie-endpoint.");
    }

    const checkId = assertSafeId(decodeURIComponent(match[1]), "checkId");
    const action = match[2];
    const check = await getCheckById(checkId);
    if (!check) {
      throw new HttpError(404, `Check '${checkId}' niet gevonden.`);
    }

    const includePostReview = url.searchParams.get("postReview") === "true";

    if (action === "freeze") {
      const frozen = await finalizeCheckReview(checkId, check.activeVersion);
      const detail = await buildCheckDetailPayload(checkId, includePostReview);
      return jsonResponse({ frozen, check: detail }, 200);
    }

    const frozen = await isCheckFrozen(checkId, check.activeVersion);
    if (action === "apply-model") {
      if (frozen) {
        throw new HttpError(400, "Deze planning is afgerond en bevroren; model toepassen is vergrendeld.");
      }
      const activeModel = await getActiveModelVersion();
      if (!activeModel) {
        throw new HttpError(400, "Er is nog geen actief model gepubliceerd. Train eerst een model op het tabblad 'Model'.");
      }
      const [cards, deps, mutations] = await Promise.all([
        loadTaskCards(checkId, check.activeVersion),
        loadDependencies(checkId, check.activeVersion),
        loadMutations(checkId, check.activeVersion),
      ]);
      const artifact = activeModel.artifactJson as unknown as ModelArtifact;
      const plannedMoves = planModelAdjustments({
        artifact,
        checkStartDate: check.startDate,
        cards,
        dependencies: deps,
        mutations,
      });

      await createMutationsBatch(plannedMoves.map((move) => ({
          checkId,
          version: check.activeVersion,
          cardId: move.cardId,
          oldShift: move.oldShift,
          newShift: move.newShift,
          reason: move.reason,
          relatedCardId: move.relatedCardId,
          status: "model_applied",
        })));

      const directCount = plannedMoves.filter((m) => !m.isCascade).length;
      const cascadeCount = plannedMoves.filter((m) => m.isCascade).length;
      const detail = await buildCheckDetailPayload(checkId, true);
      return jsonResponse(
        {
          appliedCount: plannedMoves.length,
          directCount,
          cascadeCount,
          modelVersion: activeModel.version,
          check: detail,
        },
        plannedMoves.length > 0 ? 201 : 200,
      );
    }

    if (action === "revert-model") {
      if (frozen) {
        throw new HttpError(400, "Deze planning is afgerond en bevroren; modelaanpassingen terugdraaien is vergrendeld.");
      }
      const revertedCount = await deleteModelMutations(checkId, check.activeVersion);
      const detail = await buildCheckDetailPayload(checkId, true);
      return jsonResponse({ revertedCount, check: detail }, 200);
    }
    if (action === "undo") {
      if (frozen) {
        throw new HttpError(400, "Deze review is afgerond en bevroren; ongedaan maken is vergrendeld.");
      }
      const rawText = await req.text();
      const body = rawText.trim()
        ? UndoMutationSchema.parse(JSON.parse(rawText))
        : {};
      const mutations = await loadMutations(checkId, check.activeVersion);
      const target = body.mutationId
        ? mutations.find((m) => m.id === body.mutationId && m.status !== "finalized")
        : mutations.find((m) => m.status !== "finalized");

      if (!target) {
        throw new HttpError(400, "Geen mutatie beschikbaar om ongedaan te maken.");
      }

      const undone = await deleteMutationById(target.id);
      const detail = await buildCheckDetailPayload(checkId, includePostReview);
      return jsonResponse({ undone, check: detail }, 200);
    }

    if (action === "move") {
      const body = MoveCardSchema.parse(await parseJsonBody(req));
      const [cards, deps, mutations] = await Promise.all([
        loadTaskCards(checkId, check.activeVersion),
        loadDependencies(checkId, check.activeVersion),
        loadMutations(checkId, check.activeVersion),
      ]);

      const validation = validateCardMove({
        checkStartDate: check.startDate,
        isFrozen: frozen,
        cards,
        dependencies: deps,
        reviews: [],
        mutations,
        cardId: body.cardId,
        newShift: body.newShift,
      });

      if (validation.blocked) {
        return jsonResponse(
          {
            error: validation.blockMessage ?? "Verplaatsing geblokkeerd door planningsregels.",
            validation,
          },
          400,
        );
      }

      const states = computeEffectiveStates(check.startDate, cards, [], mutations);
      const currentShift = states.get(body.cardId)?.currentShift ?? 1;
      const mutation = await insertMutation({
        checkId,
        version: check.activeVersion,
        cardId: body.cardId,
        oldShift: currentShift,
        newShift: body.newShift,
        reason: body.reason,
        relatedCardId: body.relatedCardId ?? null,
        status: "applied",
      });

      const detail = await buildCheckDetailPayload(checkId, includePostReview);
      return jsonResponse({ mutation, validation, check: detail }, 201);
    }

    throw new HttpError(404, "Onbekende actie.");
  } catch (error) {
    return handleApiError(error);
  }
}

export const config: Config = {
  path: [
    "/api/checks/:checkId/move",
    "/api/checks/:checkId/undo",
    "/api/checks/:checkId/freeze",
    "/api/checks/:checkId/apply-model",
    "/api/checks/:checkId/revert-model",
  ],
};
