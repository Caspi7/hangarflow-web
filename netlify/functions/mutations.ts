import type { Config } from "@netlify/functions";
import {
  deleteMutationById,
  finalizeCheckReview,
  getCheckById,
  insertMutation,
  isCheckFrozen,
  loadDependencies,
  loadMutations,
  loadReviews,
  loadTaskCards,
} from "../../db/repository.ts";
import { requireAuth } from "../../shared/auth.ts";
import { computeEffectiveStates, validateCardMove } from "../../shared/review.ts";
import { assertSafeId, MoveCardSchema, UndoMutationSchema } from "../../shared/security.ts";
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
    const match = url.pathname.match(/^\/api\/checks\/([^/]+)\/(move|undo|freeze)\/?$/);
    if (!match) {
      throw new HttpError(404, "Onbekend mutatie-endpoint.");
    }

    const checkId = assertSafeId(decodeURIComponent(match[1]), "checkId");
    const action = match[2];
    const check = await getCheckById(checkId);
    if (!check) {
      throw new HttpError(404, `Check '${checkId}' niet gevonden.`);
    }

    if (action === "freeze") {
      await requireAuth(req, ["lead", "admin"]);
      const frozen = await finalizeCheckReview(checkId, check.activeVersion);
      const detail = await buildCheckDetailPayload(checkId, true);
      return jsonResponse({ frozen, check: detail }, 200);
    }

    const frozen = await isCheckFrozen(checkId, check.activeVersion);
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
      const detail = await buildCheckDetailPayload(checkId, true);
      return jsonResponse({ undone, check: detail }, 200);
    }

    if (action === "move") {
      const body = MoveCardSchema.parse(await parseJsonBody(req));
      const [cards, deps, reviews, mutations] = await Promise.all([
        loadTaskCards(checkId, check.activeVersion),
        loadDependencies(checkId, check.activeVersion),
        loadReviews(checkId, check.activeVersion),
        loadMutations(checkId, check.activeVersion),
      ]);

      const validation = validateCardMove({
        checkStartDate: check.startDate,
        isFrozen: frozen,
        cards,
        dependencies: deps,
        reviews,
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

      const states = computeEffectiveStates(check.startDate, cards, reviews, mutations);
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

      const detail = await buildCheckDetailPayload(checkId, true);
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
  ],
};
