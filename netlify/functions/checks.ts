import type { Config } from "@netlify/functions";
import { clearDatasetData, isCheckFrozen, listChecks, upsertImportedCheck } from "../../db/repository.ts";
import { requireAuth } from "../../shared/auth.ts";
import { parseAndValidateCsv } from "../../shared/importer.ts";
import { assertSafeId, ImportCsvSchema } from "../../shared/security.ts";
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
  return Promise.all(
    rows.map(async (chk) => ({
      ...chk,
      isFrozen: await isCheckFrozen(chk.checkId, chk.activeVersion),
    })),
  );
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
      await requireAuth(req, ["lead", "admin"]);
      await clearDatasetData();
      return jsonResponse(
        {
          cleared: true,
          message: "Actieve dataset en getrainde modelversies gewist.",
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
      await requireAuth(req, ["lead", "admin"]);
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
          message: `Standaard dataset (seed=2026) hersteld als schone werkset: ${imported.length} checks, ${preview.totalCards} taakkaarten.`,
          imported,
          preview,
          files: {
            cardsFileName: "voorlopige_taakkaarten.csv",
            cardsCsv: generated.cardsCsv,
            depsFileName: "voorlopige_afhankelijkheden.csv",
            depsCsv: generated.depsCsv,
            reviewsFileName: "leadreview_aanpassingen.csv",
            reviewsCsv: generated.reviewsCsv,
          },
        },
        201,
      );
    }

    if (req.method === "POST" && pathname === "/api/checks/import") {
      const body = ImportCsvSchema.parse(await parseJsonBody(req));
      if (body.dryRun) {
        const parsed = parseAndValidateCsv(body.cardsCsv, body.depsCsv, body.reviewsCsv);
        return jsonResponse({ preview: parsed.preview }, parsed.preview.isValid ? 200 : 400);
      }

      const replaceExisting = body.replaceExisting ?? false;
      if (replaceExisting) {
        await requireAuth(req, ["lead", "admin"]);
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
      const payload = await buildCheckDetailPayload(checkId, includeReviews);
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
    "/api/checks/reset",
    "/api/checks/import",
    "/api/checks/:checkId",
  ],
};
