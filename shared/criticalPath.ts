import type { BoardCardView, Dependency } from "./types";

const HOURS_PER_SHIFT = 8;

export interface CriticalTaskMetrics {
  cardId: string;
  earliestStartShift: number;
  earliestFinishShift: number;
  latestStartShift: number;
  latestFinishShift: number;
  slackShifts: number;
  slackHours: number;
  isCritical: boolean;
  isModelMoved: boolean;
  predecessorIds: string[];
  successorIds: string[];
}

export interface CriticalPathSummary {
  ok: boolean;
  error?: string;
  cycle?: string[];
  plannedDeliveryShift: number;
  expectedDeliveryShift: number;
  deliveryDeviationShifts: number;
  deliveryDeviationHours: number;
  criticalCount: number;
  modelImpactedCriticalCount: number;
  criticalChain: CriticalTaskMetrics[];
  byCardId: Record<string, CriticalTaskMetrics>;
}

interface TaskNode {
  card: BoardCardView;
  predecessors: Set<string>;
  successors: Set<string>;
  remainingPredecessors: number;
}

function findCycle(nodes: Map<string, TaskNode>): string[] {
  const finished = new Set<string>();

  for (const [cardId, node] of nodes) {
    if (node.remainingPredecessors === 0 || finished.has(cardId)) continue;

    const stack = [{ cardId, successors: node.successors.values() }];
    const active = new Map([[cardId, 0]]);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const next = frame.successors.next();
      if (next.done) {
        finished.add(frame.cardId);
        active.delete(frame.cardId);
        stack.pop();
        continue;
      }

      const successorId = next.value;
      const cycleStart = active.get(successorId);
      if (cycleStart !== undefined) {
        return [...stack.slice(cycleStart).map((entry) => entry.cardId), successorId];
      }

      if (finished.has(successorId)) continue;
      active.set(successorId, stack.length);
      stack.push({ cardId: successorId, successors: nodes.get(successorId)!.successors.values() });
    }
  }

  return [];
}

export function computeCriticalPath(
  cards: BoardCardView[],
  dependencies: Dependency[],
  modelMovedCardIds?: Set<string>,
): CriticalPathSummary {
  const nodes = new Map<string, TaskNode>();
  const summary: CriticalPathSummary = {
    ok: true,
    plannedDeliveryShift: cards.length ? -Infinity : 0,
    expectedDeliveryShift: 0,
    deliveryDeviationShifts: 0,
    deliveryDeviationHours: 0,
    criticalCount: 0,
    modelImpactedCriticalCount: 0,
    criticalChain: [],
    byCardId: {},
  };
  if (cards.length === 0) return summary;

  for (const card of cards) {
    nodes.set(card.cardId, { card, predecessors: new Set(), successors: new Set(), remainingPredecessors: 0 });
    summary.plannedDeliveryShift = Math.max(
      summary.plannedDeliveryShift,
      card.plannedShift + card.durationShifts - 1,
    );
  }

  for (const { predecessorCardId, successorCardId } of dependencies) {
    const predecessor = nodes.get(predecessorCardId);
    const successor = nodes.get(successorCardId);
    if (!predecessor || !successor) continue;
    predecessor.successors.add(successorCardId);
    successor.predecessors.add(predecessorCardId);
  }

  // Kahn's algorithm uses the ordered list as a queue.
  const ordered: TaskNode[] = [];
  for (const node of nodes.values()) {
    node.remainingPredecessors = node.predecessors.size;
    if (node.remainingPredecessors === 0) ordered.push(node);
  }
  for (let index = 0; index < ordered.length; index++) {
    for (const successorId of ordered[index].successors) {
      const successor = nodes.get(successorId)!;
      successor.remainingPredecessors--;
      if (successor.remainingPredecessors === 0) ordered.push(successor);
    }
  }
  if (ordered.length !== nodes.size) {
    const cycle = findCycle(nodes);
    return { ...summary, ok: false, error: `Dependency cycle detected: ${cycle.join(" -> ")}`, cycle };
  }

  const metricsById = new Map<string, CriticalTaskMetrics>();
  let expectedDeliveryShift = -Infinity;
  for (const { card, predecessors, successors } of ordered) {
    let earliestStartShift = card.displayedShift;
    for (const predecessorId of predecessors) {
      earliestStartShift = Math.max(earliestStartShift, metricsById.get(predecessorId)!.earliestFinishShift + 1);
    }
    const earliestFinishShift = earliestStartShift + card.durationShifts - 1;
    expectedDeliveryShift = Math.max(expectedDeliveryShift, earliestFinishShift);
    metricsById.set(card.cardId, {
      cardId: card.cardId,
      earliestStartShift,
      earliestFinishShift,
      latestStartShift: 0,
      latestFinishShift: 0,
      slackShifts: 0,
      slackHours: 0,
      isCritical: false,
      isModelMoved: modelMovedCardIds?.has(card.cardId) ?? false,
      predecessorIds: [...predecessors],
      successorIds: [...successors],
    });
  }

  let minSlack = Infinity;
  for (let index = ordered.length - 1; index >= 0; index--) {
    const { card, successors } = ordered[index];
    const metrics = metricsById.get(card.cardId)!;
    metrics.latestFinishShift = summary.plannedDeliveryShift;
    for (const successorId of successors) {
      metrics.latestFinishShift = Math.min(metrics.latestFinishShift, metricsById.get(successorId)!.latestStartShift - 1);
    }
    metrics.latestStartShift = metrics.latestFinishShift - card.durationShifts + 1;
    metrics.slackShifts = metrics.latestStartShift - metrics.earliestStartShift;
    metrics.slackHours = metrics.slackShifts * HOURS_PER_SHIFT;
    minSlack = Math.min(minSlack, metrics.slackShifts);
  }

  const criticalChain: CriticalTaskMetrics[] = [];
  let modelImpactedCriticalCount = 0;
  for (const metrics of metricsById.values()) {
    metrics.isCritical = metrics.slackShifts <= minSlack;
    if (metrics.isCritical) {
      criticalChain.push(metrics);
      if (metrics.isModelMoved) modelImpactedCriticalCount++;
    }
  }
  criticalChain.sort((a, b) => a.earliestStartShift - b.earliestStartShift || a.cardId.localeCompare(b.cardId));

  const deliveryDeviationShifts = expectedDeliveryShift - summary.plannedDeliveryShift;
  return {
    ...summary,
    expectedDeliveryShift,
    deliveryDeviationShifts,
    deliveryDeviationHours: deliveryDeviationShifts * HOURS_PER_SHIFT,
    criticalCount: criticalChain.length,
    modelImpactedCriticalCount,
    criticalChain,
    byCardId: Object.fromEntries(metricsById),
  };
}
