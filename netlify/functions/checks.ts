import type { Config } from "@netlify/functions";
import {
  appendLeadTrainingSamples,
  clearDatasetData,
  clearLeadTrainingSamples,
  getFrozenCheckVersions,
  hardResetConfiguredData,
  listChecks,
  upsertImportedCheck,
} from "../../db/repository.ts";
import { requireAuth } from "../../shared/auth.ts";
import { parseAndValidateCsv, parseTrainingSamplesCsv } from "../../shared/importer.ts";
import { assertSafeId, ImportCsvSchema, ImportTrainingBatchSchema } from "../../shared/security.ts";
import type { CheckSummary } from "../../shared/types.ts";
import {
  buildCheckDetailPayload,
  handleApiError,
  HttpError,
  jsonResponse,
  parseJsonBody,
  readDemoCsvFiles,
  readGeneratedCsvFiles,
} from "./_shared.ts";

async function enrichChecksWithFrozen(rows: CheckSummary[]): Promise<CheckSummary[]> {
  const frozen = await getFrozenCheckVersions(rows);
  return rows.map((chk) => ({
    ...chk,
    isFrozen: frozen.has(`${chk.checkId}\u0000${chk.activeVersion}`),
  }));
}

async function importParsedDataset(
  cardsCsv: string,
  depsCsv: string | null | undefined,
  reviewsCsv: string | null | undefined,
  source: string,
  replaceExisting = false,
): Promise<{ preview: ReturnType<typeof parseAndValidateCsv>["preview"]; imported: CheckSummary[] }> {
  const parsed = parseAndValidateCsv(cardsCsv, depsCsv, reviewsCsv);
  if (!parsed.preview.isValid) {
    return { preview: parsed.preview, imported: [] };
  }

  if (replaceExisting) {
    await clearDatasetData();
  }

  const importedIds: string[] = [];
  for (const chk of parsed.checks) {
    await upsertImportedCheck({
      check: {
        checkId: chk.checkId,
        checkName: chk.checkName,
        startDate: chk.startDate,
        basePlanId: chk.basePlanId,
        simulationVariant: chk.simulationVariant,
      },
      rawImport: {
        source,
        cardsSha256: parsed.hashes.cardsSha256,
        depsSha256: parsed.hashes.depsSha256,
        reviewsSha256: parsed.hashes.reviewsSha256,
        status: "imported",
      },
      taskCards: chk.cards,
      dependencies: chk.dependencies,
      reviews: chk.reviews,
    });
    importedIds.push(chk.checkId);
  }

  if (parsed.trainingSamples.length > 0) {
    await appendLeadTrainingSamples(parsed.trainingSamples);
  }

  const allChecks = await enrichChecksWithFrozen(await listChecks());
  const imported = allChecks.filter((c) => importedIds.includes(c.checkId));
  return { preview: parsed.preview, imported };
}

export default async function handler(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, "");

    if (req.method === "GET" && pathname === "/api/checks") {
      const checks = await enrichChecksWithFrozen(await listChecks());
      return jsonResponse({ checks }, 200);
    }

    if (req.method === "GET" && pathname === "/api/checks/example-files") {
      const generated = await readGeneratedCsvFiles();
      const part = url.searchParams.get("part");
      if (part === "cards") {
        return jsonResponse({ part, fileName: "voorlopige_taakkaarten.csv", csv: generated.cardsCsv }, 200);
      }
      if (part === "deps") {
        return jsonResponse({ part, fileName: "voorlopige_afhankelijkheden.csv", csv: generated.depsCsv }, 200);
      }
      if (part === "reviews-1" || part === "reviews-2") {
        const lines = generated.reviewsCsv.trimEnd().split(/\r?\n/);
        const header = lines[0] ?? "";
        const dataLines = lines.slice(1);
        const mid = Math.ceil(dataLines.length / 2);
        const slice = part === "reviews-1" ? dataLines.slice(0, mid) : dataLines.slice(mid);
        return jsonResponse(
          {
            part,
            fileName: "leadreview_aanpassingen.csv",
            csv: `${[header, ...slice].join("\n")}\n`,
            hasMore: part === "reviews-1",
          },
          200,
        );
      }
      return jsonResponse(
        {
          files: {
            cardsFileName: "voorlopige_taakkaarten.csv",
            cardsCsv: generated.cardsCsv,
            depsFileName: "voorlopige_afhankelijkheden.csv",
            depsCsv: generated.depsCsv,
            reviewsFileName: "leadreview_aanpassingen.csv",
            reviewsCsv: generated.reviewsCsv,
          },
        },
        200,
      );
    }

    if (req.method === "POST" && pathname === "/api/checks/clear") {
      await requireAuth(req);
      await clearDatasetData();
      return jsonResponse(
        {
          cleared: true,
          message: "Actieve dataset en getrainde modelversies gewist.",
        },
        200,
      );
    }

    if (req.method === "POST" && pathname === "/api/checks/hard-reset") {
      await requireAuth(req);
      await hardResetConfiguredData();
      return jsonResponse(
        {
          cleared: true,
          hardReset: true,
          message:
            "Harde reset voltooid: alle geconfigureerde data, modelversies, instellingen en auditlogs zijn gewist.",
        },
        200,
      );
    }

    if (req.method === "POST" && pathname === "/api/checks/demo") {
      const demo = await readDemoCsvFiles();
      const { preview, imported } = await importParsedDataset(
        demo.cardsCsv,
        demo.depsCsv,
        demo.reviewsCsv,
        "demo",
      );
      if (!preview.isValid) {
        throw new HttpError(500, "Demo CSV-validatie mislukt.", preview.errors);
      }
      return jsonResponse(
        {
          message: `Demo-dataset (seed=42, 100% fictief) geladen: ${imported.length} checks, ${preview.totalCards} taakkaarten.`,
          imported,
          preview,
          files: {
            cardsFileName: "cards.csv",
            cardsCsv: demo.cardsCsv,
            depsFileName: "dependencies.csv",
            depsCsv: demo.depsCsv,
            reviewsFileName: "reviews.csv",
            reviewsCsv: demo.reviewsCsv,
          },
        },
        201,
      );
    }

    if (req.method === "POST" && (pathname === "/api/checks/generated" || pathname === "/api/checks/reset")) {
      await requireAuth(req);
      const generated = await readGeneratedCsvFiles();
      const { preview, imported } = await importParsedDataset(
        generated.cardsCsv,
        generated.depsCsv,
        generated.reviewsCsv,
        "synthetic",
        true,
      );
      if (!preview.isValid) {
        throw new HttpError(500, "Standaard synthetische CSV-validatie mislukt.", preview.errors);
      }
      return jsonResponse(
        {
          message: `Standaard Hangar 14 dataset hersteld: ${imported.length} C-checks (${preview.totalCards} taakkaarten), ${preview.totalReviews} ML-trainingsrijen.`,
          imported,
          preview,
        },
        201,
      );
    }

    if (req.method === "POST" && pathname === "/api/checks/import-training-batch") {
      const body = ImportTrainingBatchSchema.parse(await parseJsonBody(req));
      const { samples, errors } = parseTrainingSamplesCsv(body.reviewsCsv);
      if (errors.length > 0) {
        return jsonResponse({ error: "Trainings-CSV validatie mislukt.", errors }, 400);
      }
      if (body.replaceExisting) {
        await clearLeadTrainingSamples();
      }
      const inserted = await appendLeadTrainingSamples(samples);
      return jsonResponse({ inserted }, 201);
    }

    if (req.method === "POST" && pathname === "/api/checks/import") {
      const body = ImportCsvSchema.parse(await parseJsonBody(req));
      if (body.dryRun) {
        const parsed = parseAndValidateCsv(body.cardsCsv, body.depsCsv, body.reviewsCsv);
        return jsonResponse({ preview: parsed.preview }, parsed.preview.isValid ? 200 : 400);
      }

      const replaceExisting = body.replaceExisting ?? false;
      if (replaceExisting) {
        await requireAuth(req);
      }

      const { preview, imported } = await importParsedDataset(
        body.cardsCsv,
        body.depsCsv,
        body.reviewsCsv,
        body.source ?? "csv-upload",
        replaceExisting,
      );
      if (!preview.isValid) {
        return jsonResponse({ error: "CSV-validatie mislukt.", preview }, 400);
      }
      return jsonResponse({ preview, imported }, 201);
    }

    if (req.method === "GET" && pathname.startsWith("/api/checks/")) {
      const rawCheckId = decodeURIComponent(pathname.slice("/api/checks/".length));
      if (!rawCheckId || rawCheckId.includes("/")) {
        throw new HttpError(404, "Endpoint niet gevonden.");
      }
      const checkId = assertSafeId(rawCheckId, "checkId");
      const includeReviews = url.searchParams.get("postReview") === "true";
      const payload = await buildCheckDetailPayload(checkId, includeReviews, url.searchParams.get("scores") === "true");
      return jsonResponse(payload, 200);
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (error) {
    return handleApiError(error);
  }
}

export const config: Config = {
  path: [
    "/api/checks",
    "/api/checks/demo",
    "/api/checks/generated",
    "/api/checks/example-files",
    "/api/checks/clear",
    "/api/checks/hard-reset",
    "/api/checks/reset",
    "/api/checks/import",
    "/api/checks/import-training-batch",
    "/api/checks/:checkId",
  ],
};
