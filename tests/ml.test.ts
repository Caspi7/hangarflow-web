import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAndValidateCsv } from "../shared/importer";
import { scoreCheckWithArtifact, trainModelFromChecks } from "../shared/ml";
import type { TrainingCheckInput } from "../shared/ml";
import { buildBoardCards, durationShifts, shiftFromIso, shiftWindowStrings, validateCardMove } from "../shared/review";

const cardsCsv = readFileSync("data/demo/cards.csv", "utf8");
const depsCsv = readFileSync("data/demo/dependencies.csv", "utf8");
const reviewsCsv = readFileSync("data/demo/reviews.csv", "utf8");
const demo = parseAndValidateCsv(cardsCsv, depsCsv, reviewsCsv);

const inputs: TrainingCheckInput[] = demo.checks.map((group) => {
  const { checkId, checkName, startDate, basePlanId, simulationVariant } = group;
  const version = 1;
  const isFrozen = group.reviews.some((review) => review.status === "finalized");
  return {
    check: {
      checkId,
      checkName,
      startDate,
      basePlanId,
      simulationVariant,
      activeVersion: version,
      source: "demo",
      createdAt: startDate,
      updatedAt: startDate,
      cardCount: group.cards.length,
      dependencyCount: group.dependencies.length,
      reviewCount: group.reviews.length,
      criticalCount: group.cards.filter((card) => card.isCriticalPath).length,
    },
    isFrozen,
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
});

describe("CSV imports", () => {
  it("validates and groups the demo files", () => {
    expect(demo.preview).toMatchObject({
      isValid: true,
      totalCards: 294,
      totalDependencies: 158,
      totalReviews: 70,
      errors: [],
    });
    expect(demo.preview.previewRows).toHaveLength(10);
    expect(demo.preview.previewRows[0]).toMatchObject({ checkId: "CHK-2025-01", cardId: "CARD-001", version: 1 });
    expect(demo.checks).toHaveLength(7);
    expect(demo.checks.find(({ checkId }) => checkId === "CHK-2025-05-V2")?.basePlanId).toBe("BASE-2025-05");
    const hash = (csv: string) => createHash("sha256").update(csv).digest("hex");
    expect(demo.hashes).toEqual({ cardsSha256: hash(cardsCsv), depsSha256: hash(depsCsv), reviewsSha256: hash(reviewsCsv) });
  });

  it("reports invalid dates, unknown references and invalid shifts by row and column", () => {
    const { preview } = parseAndValidateCsv(
      cardsCsv.replace("2025-01-06T06:00:00+01:00", "2025-02-30T06:00:00+01:00"),
      "check_id,predecessor_card_id,successor_card_id\nCHK-2025-01,CARD-002,UNKNOWN",
      "review_id,check_id,card_id,old_shift,new_shift,reason,related_card_id\nREV,CHK-2025-01,CARD-002,1,1.5,review,UNKNOWN",
    );
    expect(preview.isValid).toBe(false);
    expect(preview.errors.map(({ file, row, column }) => [file, row, column])).toEqual([
      ["cards.csv", 2, "planned_start"],
      ["dependencies.csv", 2, "successor_card_id"],
      ["reviews.csv", 2, "new_shift"],
      ["reviews.csv", 2, "related_card_id"],
    ]);
  });

  it("enforces byte and row limits independently for optional files", () => {
    const reviews = "review_id,check_id,card_id,old_shift,new_shift,reason\n"
      + "REV,CHK-2025-01,CARD-001,1,2,review\n".repeat(60_001);
    const { preview } = parseAndValidateCsv(cardsCsv, "é".repeat(13 * 1024 * 1024), reviews);
    expect(preview.isValid).toBe(false);
    expect(preview.totalReviews).toBe(60_000);
    expect(preview.errors).toEqual(expect.arrayContaining([
      expect.objectContaining({ file: "dependencies.csv", row: 0, message: expect.stringContaining("25 MB") }),
      expect.objectContaining({ file: "reviews.csv", row: 60_002, message: expect.stringContaining("60,000") }),
    ]));
  });
});

describe("review moves", () => {
  it("blocks early moves and allows starting at the predecessor's end shift", () => {
    const input = inputs[0];
    const dep = input.dependencies[0];
    const predecessor = input.cards.find(({ cardId }) => cardId === dep.predecessorCardId)!;
    const params = {
      checkStartDate: input.check.startDate,
      isFrozen: false,
      cards: input.cards,
      dependencies: [dep],
      reviews: [],
      mutations: [],
      cardId: dep.successorCardId,
    };
    const firstAllowedShift = shiftFromIso(params.checkStartDate, predecessor.plannedStart)
      + durationShifts(predecessor.plannedStart, predecessor.plannedEnd);

    expect(validateCardMove({ ...params, newShift: firstAllowedShift - 1 })).toMatchObject({
      blocked: true,
      blockMessage: expect.stringContaining(predecessor.cardId),
      warningMessage: null,
      targetWindow: expect.any(String),
    });
    expect(validateCardMove({ ...params, newShift: firstAllowedShift }).blocked).toBe(false);
    expect(validateCardMove({ ...params, newShift: firstAllowedShift, isFrozen: true })).toMatchObject({
      blocked: true,
      blockMessage: expect.stringContaining("bevroren"),
      targetWindow: null,
    });
  });

  it("projects planned and reviewed shifts with newest-first mutation history", () => {
    const input = inputs[0];
    const card = input.cards[0];
    const startDate = input.check.startDate;
    const mutation = {
      checkId: card.checkId,
      version: card.version,
      cardId: card.cardId,
      oldShift: 1,
      reason: "review",
      relatedCardId: null,
      status: "applied",
      createdAt: card.plannedStart,
    };
    const mutations = [{ ...mutation, id: 2, newShift: 3 }, { ...mutation, id: 1, newShift: 2 }];

    expect(buildBoardCards(startDate, [card], [], mutations, false)[0]).toMatchObject({
      plannedShift: 1,
      currentShift: 3,
      displayedShift: 1,
      durationShifts: 1,
      isMoved: true,
      isReviewed: true,
    });
    expect(buildBoardCards(startDate, [card], [], mutations, true)[0]).toMatchObject({
      displayedShift: 3,
      startLabel: "06/01 22:00",
      endLabel: "07/01 06:00",
    });
    expect(shiftWindowStrings("2025-07-01", 2, 1)).toEqual(["01/07 14:00", "01/07 22:00"]);
  });
});

describe("model training and scoring", () => {
  it("requires reviewed cards from frozen checks", () => {
    expect(() => trainModelFromChecks(inputs.map((input) => ({ ...input, isFrozen: false })))).toThrow(/minimaal 10/);
  });

  it("groups variants in the same chronological split and ranks cards deterministically", () => {
    const { artifact, report, accuracy, f1Score, trainRows } = trainModelFromChecks(inputs);
    expect(report.checkRows.map(({ checkId, splitLabel }) => [checkId, splitLabel])).toEqual([
      ["CHK-2025-01", "Train"],
      ["CHK-2025-02", "Train"],
      ["CHK-2025-03", "Train"],
      ["CHK-2025-04", "Validatie"],
      ["CHK-2025-05", "Test"],
      ["CHK-2025-05-V2", "Test"],
    ]);
    const reviewedTrainCards = inputs.slice(0, 3).reduce((count, input) => (
      count + new Set(input.reviews.map(({ cardId }) => cardId)).size
    ), 0);
    expect(trainRows).toBe(reviewedTrainCards);
    expect(artifact.globalTotal).toBe(trainRows);
    expect(artifact.report).toEqual(report);

    const checksById = new Map(inputs.map((input) => [input.check.checkId, input]));
    const evaluation = report.checkRows.filter(({ splitLabel }) => splitLabel !== "Train").flatMap(({ checkId }) => {
      const input = checksById.get(checkId)!;
      const reviewedCardIds = new Set(input.reviews.map(({ cardId }) => cardId));
      return scoreCheckWithArtifact({ ...input, checkStartDate: input.check.startDate, artifact })
        .filter(({ cardId }) => reviewedCardIds.has(cardId))
        .map(({ mlScore, plannedShift, currentShift }) => ({
          predicted: mlScore >= 0.5,
          moved: currentShift !== plannedShift,
        }));
    });
    const correct = evaluation.filter(({ predicted, moved }) => predicted === moved).length;
    const truePositives = evaluation.filter(({ predicted, moved }) => predicted && moved).length;
    const predictedPositives = evaluation.filter(({ predicted }) => predicted).length;
    const actualPositives = evaluation.filter(({ moved }) => moved).length;
    expect(accuracy).toBe(correct / evaluation.length);
    expect(f1Score).toBe(2 * truePositives / (predictedPositives + actualPositives));

    const refitted = trainModelFromChecks([...inputs].reverse()).artifact;
    expect(refitted.weights).toEqual(artifact.weights);
    expect(refitted.bias).toEqual(artifact.bias);

    const test = checksById.get("CHK-2025-06")!;
    const params = { ...test, checkStartDate: test.check.startDate, artifact };
    const ranked = scoreCheckWithArtifact(params);
    expect(ranked).toHaveLength(test.cards.length);
    expect(scoreCheckWithArtifact({ ...params, artifact: refitted, cards: [...test.cards].reverse() })).toEqual(ranked);
    expect(ranked.every((card, index) => index === 0 || ranked[index - 1].mlScore >= card.mlScore)).toBe(true);
    expect(ranked.every(({ mlScore }) => mlScore > 0 && mlScore < 1)).toBe(true);
  });
});
