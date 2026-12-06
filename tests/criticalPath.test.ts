import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeCriticalPath } from "../shared/criticalPath";
import { parseAndValidateCsv } from "../shared/importer";
import { buildBoardCards } from "../shared/review";
import type { BoardCardView, Dependency } from "../shared/types";

function card(cardId: string, plannedShift: number, durationShifts: number, displayedShift = plannedShift): BoardCardView {
  return {
    cardId,
    taskCode: cardId,
    title: cardId,
    phase: "Inspectie",
    workArea: "Romp Onder",
    plannedShift,
    currentShift: displayedShift,
    displayedShift,
    durationShifts,
    startLabel: "",
    endLabel: "",
    isCriticalPath: false,
    discipline: "Langs",
    ataZone: "100",
    taskType: "Routine",
    estimatedHours: 8 * durationShifts,
    headcount: 1,
    requiredSkill: "B1",
    powerState: "Any",
    materialStatus: "Beschikbaar",
    isMoved: plannedShift !== displayedShift,
    isReviewed: false,
  };
}

function edge(predecessorCardId: string, successorCardId: string): Dependency {
  return { checkId: "test", version: 1, predecessorCardId, successorCardId, origin: "planning" };
}

const cards = [card("D", 5, 2), card("C", 3, 1, 2), card("B", 3, 2, 2), card("A", 1, 2), card("E", 4, 1)];
const dependencies = [edge("A", "B"), edge("A", "C"), edge("B", "D"), edge("C", "D")];

describe("computeCriticalPath", () => {
  it("uses all predecessors and successors to compute inclusive shift ranges and slack", () => {
    const result = computeCriticalPath(cards, dependencies);

    expect(result).toMatchObject({
      ok: true,
      plannedDeliveryShift: 6,
      expectedDeliveryShift: 6,
      deliveryDeviationShifts: 0,
      criticalCount: 3,
      modelImpactedCriticalCount: 0,
    });
    expect(result.criticalChain.map((task) => task.cardId)).toEqual(["A", "B", "D"]);
    expect(result.byCardId.A).toMatchObject({
      earliestStartShift: 1, earliestFinishShift: 2, latestStartShift: 1, latestFinishShift: 2,
      slackShifts: 0, slackHours: 0, predecessorIds: [], successorIds: ["B", "C"], isCritical: true,
    });
    expect(result.byCardId.B).toMatchObject({
      earliestStartShift: 3, earliestFinishShift: 4, latestStartShift: 3, latestFinishShift: 4,
      slackShifts: 0, predecessorIds: ["A"], successorIds: ["D"],
    });
    expect(result.byCardId.C).toMatchObject({
      earliestStartShift: 3, earliestFinishShift: 3, latestStartShift: 4, latestFinishShift: 4,
      slackShifts: 1, slackHours: 8, isCritical: false,
    });
    expect(result.byCardId.D).toMatchObject({
      earliestStartShift: 5, earliestFinishShift: 6, latestStartShift: 5, latestFinishShift: 6,
      predecessorIds: ["B", "C"],
    });
    expect(result.byCardId.E).toMatchObject({ slackShifts: 2, slackHours: 16, isCritical: false });
  });

  it("reports an actual cycle even when some cards are only downstream of it", () => {
    const result = computeCriticalPath(cards, [...dependencies, edge("D", "B"), edge("D", "E")]);

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/cycle/i);
    expect(result.cycle).toEqual(["D", "B", "D"]);
    expect(result.byCardId).toEqual({});
  });

  it("propagates a delayed critical task and counts model moves on minimum-slack tasks", () => {
    const delayed = cards.map((task) => task.cardId === "B" ? card("B", 3, 2, 5) : task);
    const result = computeCriticalPath(delayed, dependencies, new Set(["B", "C"]));

    expect(result).toMatchObject({
      ok: true,
      plannedDeliveryShift: 6,
      expectedDeliveryShift: 8,
      deliveryDeviationShifts: 2,
      deliveryDeviationHours: 16,
      criticalCount: 2,
      modelImpactedCriticalCount: 1,
    });
    expect(result.criticalChain.map((task) => task.cardId)).toEqual(["B", "D"]);
    expect(result.byCardId.B).toMatchObject({ slackShifts: -2, slackHours: -16, isModelMoved: true });
    expect(result.byCardId.C).toMatchObject({ isCritical: false, isModelMoved: true });
    expect(result.byCardId.D).toMatchObject({
      earliestStartShift: 7, earliestFinishShift: 8, latestStartShift: 5, isModelMoved: false,
    });
  });

  it("orders critical tasks with the same earliest start by card ID", () => {
    const result = computeCriticalPath([card("Z", 1, 1), card("A", 1, 1)], []);

    expect(result.criticalChain.map((task) => task.cardId)).toEqual(["A", "Z"]);
  });

  it("finds the connected zero-slack Shift 1–60 backbone in every generated check", () => {
    const output = new URL("../data/generated/", import.meta.url);
    const { preview, checks } = parseAndValidateCsv(
      readFileSync(new URL("voorlopige_taakkaarten.csv", output), "utf8"),
      readFileSync(new URL("voorlopige_afhankelijkheden.csv", output), "utf8"),
      readFileSync(new URL("leadreview_aanpassingen.csv", output), "utf8"),
    );
    expect(preview.isValid).toBe(true);
    expect(checks.map((check) => check.checkId)).toEqual(["SYN-2026-01", "SYN-2026-02", "SYN-2026-03"]);

    for (const check of checks) {
      const boardCards = buildBoardCards(
        check.startDate,
        check.cards.map((task) => ({ ...task, checkId: check.checkId, version: 1 })),
        [],
        [],
        false,
      );
      const result = computeCriticalPath(
        boardCards,
        check.dependencies.map((dep) => ({ ...dep, checkId: check.checkId, version: 1 })),
      );
      const { criticalChain } = result;
      const edgeIds = new Set(check.dependencies
        .filter((dep) => dep.origin === "critical_path")
        .map((dep) => `${dep.predecessorCardId}->${dep.successorCardId}`));

      expect(result).toMatchObject({
        ok: true, plannedDeliveryShift: 60, expectedDeliveryShift: 60, deliveryDeviationShifts: 0,
      });
      expect(criticalChain).toHaveLength(40);
      expect(criticalChain[0].earliestStartShift).toBe(1);
      expect(criticalChain.at(-1)!.earliestFinishShift).toBe(60);
      expect(criticalChain.map((task) => task.cardId)).toEqual(
        boardCards.filter((task) => task.isCriticalPath).map((task) => task.cardId),
      );

      for (let index = 1; index < criticalChain.length; index++) {
        const previous = criticalChain[index - 1];
        const current = criticalChain[index];
        expect(current.earliestStartShift).toBe(previous.earliestFinishShift + 1);
        expect(edgeIds.has(`${previous.cardId}->${current.cardId}`)).toBe(true);
      }
      for (const task of boardCards) {
        const metrics = result.byCardId[task.cardId];
        if (task.isCriticalPath) {
          expect(metrics.slackShifts).toBe(0);
        } else {
          expect(task.plannedShift).toBeGreaterThanOrEqual(2);
          expect(task.plannedShift + task.durationShifts - 1).toBeLessThanOrEqual(58);
          expect(metrics.slackShifts).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });
});
