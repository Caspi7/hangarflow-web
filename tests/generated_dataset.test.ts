import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateDataset } from "../scripts/generate-dataset";
import { parseAndValidateCsv } from "../shared/importer";
import { scoreCheckWithArtifact, trainModelFromChecks, type TrainingCheckInput } from "../shared/ml";
import { durationShifts, shiftFromIso } from "../shared/review";

const output = new URL("../data/generated/", import.meta.url);
const cardsCsv = readFileSync(new URL("voorlopige_taakkaarten.csv", output), "utf8");
const depsCsv = readFileSync(new URL("voorlopige_afhankelijkheden.csv", output), "utf8");
const reviewsCsv = readFileSync(new URL("leadreview_aanpassingen.csv", output), "utf8");
const { preview, checks } = parseAndValidateCsv(cardsCsv, depsCsv, reviewsCsv);
const expectedDates = ["2026-01-05", "2026-02-16", "2026-03-30", "2026-05-11", "2026-06-22", "2026-08-03"];
const expectedIds = expectedDates.map((_, index) => `SYN-2026-0${index + 1}`);

function toTrainingInput(group: (typeof checks)[number]): TrainingCheckInput {
  const { checkId, checkName, startDate, basePlanId, simulationVariant } = group;
  const version = 1;
  return {
    check: {
      checkId, checkName, startDate, basePlanId, simulationVariant,
      activeVersion: version,
      source: "synthetic",
      createdAt: startDate,
      updatedAt: startDate,
      cardCount: group.cards.length,
      dependencyCount: group.dependencies.length,
      reviewCount: group.reviews.length,
      criticalCount: group.cards.filter((card) => card.isCriticalPath).length,
    },
    isFrozen: group.reviews.some(({ status }) => status === "finalized"),
    cards: group.cards.map((card) => ({ ...card, checkId, version })),
    dependencies: group.dependencies.map((dep) => ({ ...dep, checkId, version })),
    reviews: group.reviews.map((review) => ({
      ...review,
      checkId,
      version,
      confidence: 0,
      suggestedDeltaShifts: review.newShift - review.oldShift,
      rationale: "",
    })),
    mutations: [],
  };
}

describe("generated synthetic dataset", () => {
  it("reproduces the committed CSV bytes from the seed", () => {
    expect(generateDataset().files).toEqual({
      "voorlopige_taakkaarten.csv": cardsCsv,
      "voorlopige_afhankelijkheden.csv": depsCsv,
      "leadreview_aanpassingen.csv": reviewsCsv,
    });
  });

  it("imports all three CSVs with zero errors and the expected check coverage", () => {
    expect(preview).toMatchObject({
      isValid: true, errors: [], checkIds: expectedIds, totalCards: 216, totalReviews: 216, totalDependencies: 252,
    });
    expect(checks.map(({ startDate }) => startDate)).toEqual(expectedDates);
    for (const [index, check] of checks.entries()) {
      expect(check.checkName).toMatch(new RegExp(`^(A32[01]-NEO|B737-MAX)-SYN0${index + 1} \\|`));
      expect(check.cards).toHaveLength(36);
      expect(new Set(check.cards.map(({ phase }) => phase))).toEqual(new Set([
        "Inkomend", "Inspectie", "Herstel", "Systemen & Test", "Afronding",
      ]));
      expect(new Set(check.cards.map(({ workArea }) => workArea))).toEqual(new Set([
        "Romp Onder", "Romp Boven", "Vleugel Links", "Vleugel Rechts", "Cockpit", "Landingsgestel",
      ]));
    }
  });

  it("keeps every provisional dependency valid and links the critical cards end to end", () => {
    const shiftMs = 8 * 60 * 60 * 1000;
    for (const check of checks) {
      const byId = new Map(check.cards.map((card) => [card.cardId, card]));
      const base = Date.parse(`${check.startDate}T06:00:00+01:00`);
      for (const card of check.cards) {
        for (const time of [card.plannedStart, card.plannedEnd]) {
          expect(time).toMatch(/\+01:00$/);
          const elapsed = Date.parse(time) - base;
          expect(elapsed).toBeGreaterThanOrEqual(0);
          expect(elapsed % shiftMs).toBe(0);
        }
      }
      for (const dep of check.dependencies) {
        const predecessor = byId.get(dep.predecessorCardId)!;
        const successor = byId.get(dep.successorCardId)!;
        expect(Date.parse(successor.plannedStart), `${predecessor.cardId} -> ${successor.cardId}`)
          .toBeGreaterThanOrEqual(Date.parse(predecessor.plannedEnd));
      }
      const critical = check.cards.filter((card) => card.isCriticalPath)
        .sort((a, b) => Date.parse(a.plannedStart) - Date.parse(b.plannedStart));
      expect(critical).toHaveLength(6);
      expect(Date.parse(critical[0].plannedStart)).toBe(base);
      expect(Date.parse(critical.at(-1)!.plannedEnd))
        .toBe(Math.max(...check.cards.map(({ plannedEnd }) => Date.parse(plannedEnd))));
      for (const [index, predecessor] of critical.slice(0, -1).entries()) {
        const successor = critical[index + 1];
        expect(check.dependencies).toContainEqual(expect.objectContaining({
          predecessorCardId: predecessor.cardId, successorCardId: successor.cardId,
        }));
        expect(successor.plannedStart).toBe(predecessor.plannedEnd);
      }
    }
  });

  it("reviews each card once and preserves every dependency after all shifts", () => {
    for (const [index, check] of checks.entries()) {
      const byId = new Map(check.cards.map((card) => [card.cardId, card]));
      const reviews = new Map(check.reviews.map((review) => [review.cardId, review]));
      expect(check.reviews).toHaveLength(check.cards.length);
      expect(reviews.size).toBe(check.cards.length);
      expect(new Set(check.reviews.map(({ status }) => status)))
        .toEqual(new Set([index < 5 ? "finalized" : "in_progress"]));
      const moved = check.reviews.filter(({ oldShift, newShift }) => newShift > oldShift);
      expect(moved).toHaveLength(12);

      for (const card of check.cards) {
        const review = reviews.get(card.cardId)!;
        expect(review.oldShift).toBe(shiftFromIso(check.startDate, card.plannedStart));
        expect(review.newShift).toBeGreaterThanOrEqual(review.oldShift);
        if (review.newShift === review.oldShift) {
          expect(review.reason).toBe("planning akkoord");
        } else {
          expect(["toegang tot werkgebied", "materiaal vertraagd", "capaciteit werkgebied", "volgorde voorganger"])
            .toContain(review.reason);
        }
      }
      for (const { predecessorCardId, successorCardId } of check.dependencies) {
        const predecessor = byId.get(predecessorCardId)!;
        const predEnd = reviews.get(predecessorCardId)!.newShift + durationShifts(predecessor.plannedStart, predecessor.plannedEnd);
        expect(reviews.get(successorCardId)!.newShift, `${predecessorCardId} -> ${successorCardId}`)
          .toBeGreaterThanOrEqual(predEnd);
      }
    }
  });

  it("trains on five finalized checks and deterministically scores the open check", () => {
    const inputs = checks.map(toTrainingInput);
    const finalized = inputs.filter(({ isFrozen }) => isFrozen);
    const open = inputs.find(({ check }) => check.checkId === "SYN-2026-06")!;
    expect(finalized).toHaveLength(5);
    expect(open.isFrozen).toBe(false);
    const { artifact, report, trainRows, accuracy, f1Score } = trainModelFromChecks(inputs);
    expect(trainRows).toBe(108);
    expect(artifact.globalMoved).toBe(36);
    expect(report.checkRows.map(({ checkId, splitLabel }) => [checkId, splitLabel])).toEqual([
      [expectedIds[0], "Train"], [expectedIds[1], "Train"], [expectedIds[2], "Train"],
      [expectedIds[3], "Validatie"], [expectedIds[4], "Test"],
    ]);
    expect(report.trainSummary).toBe("3 checks (108 rijen, 36 verplaatst)");
    expect(report.valSummary).toBe("1 basisplannen (36 rijen)");
    expect(report.testSummary).toBe("1 basisplannen (36 rijen)");
    expect(report.version).toBe(artifact.version);
    for (const metric of [accuracy, f1Score, report.histAvgRecall20, report.mlAvgRecall20]) {
      expect(metric).toBeGreaterThanOrEqual(0);
      expect(metric).toBeLessThanOrEqual(1);
    }
    expect(report.mlAvgRecall20).toBeGreaterThan(0.65);

    const scoreOpen = (model: typeof artifact) => scoreCheckWithArtifact({
      artifact: model,
      checkStartDate: open.check.startDate,
      cards: open.cards,
      dependencies: open.dependencies,
      reviews: open.reviews,
      mutations: open.mutations,
    });
    const scores = scoreOpen(artifact);
    expect(scores).toHaveLength(open.cards.length);
    expect(new Set(scores.map(({ cardId }) => cardId))).toEqual(new Set(open.cards.map(({ cardId }) => cardId)));
    for (const { mlScore } of scores) {
      expect(mlScore).toBeGreaterThan(0);
      expect(mlScore).toBeLessThan(1);
    }
    expect(scores[0].mlScore).toBeGreaterThan(scores.at(-1)!.mlScore);
    expect(scoreOpen(trainModelFromChecks([...finalized].reverse()).artifact)).toEqual(scores);
  });
});
