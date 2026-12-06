import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAndValidateCsv } from "../shared/importer";
import { scoreCheckWithArtifact, trainModelFromChecks } from "../shared/ml";
import { DISCIPLINE_BOARDS } from "../shared/types";

const output = new URL("../data/generated/", import.meta.url);
const cardsCsv = readFileSync(new URL("voorlopige_taakkaarten.csv", output), "utf8");
const depsCsv = readFileSync(new URL("voorlopige_afhankelijkheden.csv", output), "utf8");
const reviewsCsv = readFileSync(new URL("leadreview_aanpassingen.csv", output), "utf8");
const { preview, checks, trainingSamples } = parseAndValidateCsv(cardsCsv, depsCsv, reviewsCsv);

describe("generated Hangar 14 dataset", () => {
  it("imports all 3 active C-checks (7,200 cards), 4,200 dependencies, and 35,000 ML training rows with zero errors", () => {
    expect(preview.isValid).toBe(true);
    expect(preview.errors).toEqual([]);
    expect(preview.checkIds).toEqual(["SYN-2026-01", "SYN-2026-02", "SYN-2026-03"]);
    expect(preview.totalCards).toBe(7200);
    expect(preview.totalDependencies).toBe(4200);
    expect(preview.totalReviews).toBe(35000);
    expect(trainingSamples).toHaveLength(35000);

    for (const check of checks) {
      expect(check.cards).toHaveLength(2400);
      expect(check.dependencies).toHaveLength(1400);
      const discSet = new Set(check.cards.map((c) => c.discipline));
      expect(discSet).toEqual(new Set(DISCIPLINE_BOARDS));
    }
  });

  it("keeps every dependency strictly forward-in-time (acyclic) across shifts", () => {
    for (const check of checks) {
      const byId = new Map(check.cards.map((card) => [card.cardId, card]));
      for (const dep of check.dependencies) {
        const predecessor = byId.get(dep.predecessorCardId)!;
        const successor = byId.get(dep.successorCardId)!;
        expect(Date.parse(successor.plannedStart)).toBeGreaterThanOrEqual(
          Date.parse(predecessor.plannedEnd),
        );
      }
    }
  });

  it("trains the ML model on 35,000 historical lead samples and scores a 2,400-card C-check", () => {
    const { artifact, report, trainRows, accuracy, f1Score } = trainModelFromChecks([], trainingSamples);
    expect(trainRows).toBeGreaterThan(15000);
    expect(report.checkRows.length).toBe(15);
    expect(accuracy).toBeGreaterThan(0.65);
    expect(f1Score).toBeGreaterThan(0.3);

    const first = checks[0];
    const cards = first.cards.map((c) => ({ ...c, checkId: first.checkId, version: 1 }));
    const dependencies = first.dependencies.map((d) => ({ ...d, checkId: first.checkId, version: 1 }));
    const scores = scoreCheckWithArtifact({
      artifact,
      checkStartDate: first.startDate,
      cards,
      dependencies,
      reviews: [],
      mutations: [],
    });
    expect(scores).toHaveLength(2400);
    expect(scores[0].mlScore).toBeGreaterThan(scores.at(-1)!.mlScore);
  });
});
