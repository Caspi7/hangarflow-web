import { computeEffectiveStates, durationShifts } from "./review";
import type {
  CheckSummary,
  Dependency,
  EvalCheckDisplayRow,
  LeadTrainingSample,
  ModelArtifact,
  MutationRecord,
  ReviewAdvice,
  ScoredCard,
  TaskCard,
  TrainReport,
} from "./types";
import { inferDiscipline } from "./review";

export interface TrainingCheckInput {
  check: CheckSummary;
  isFrozen: boolean;
  cards: TaskCard[];
  dependencies: Dependency[];
  reviews: ReviewAdvice[];
  mutations: MutationRecord[];
}

type NumericFeatures = ModelArtifact["numMeans"];
type Split = EvalCheckDisplayRow["splitLabel"];

interface Sample {
  card: TaskCard;
  numeric: NumericFeatures;
  label: 0 | 1;
}

interface CheckSamples {
  check: CheckSummary;
  basePlanId: string;
  rows: Sample[];
}

const LEARNING_RATE = 0.18;
const L2 = 0.01;
const EPOCHS = 140;
const MIN_STD = 1e-6;

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  return a === b ? 0 : 1;
}

function predecessorsByCard(dependencies: Dependency[]): Map<string, Dependency[]> {
  const predecessors = new Map<string, Dependency[]>();
  for (const dep of dependencies) {
    const list = predecessors.get(dep.successorCardId);
    if (list) list.push(dep);
    else predecessors.set(dep.successorCardId, [dep]);
  }
  return predecessors;
}

function numericFeatures(card: TaskCard, plannedShift: number, predecessorCount: number): NumericFeatures {
  const duration = durationShifts(card.plannedStart, card.plannedEnd);
  const hours = card.estimatedHours ?? duration * 8;
  return [duration, hours, plannedShift, predecessorCount, Number(card.isCriticalPath)];
}

function categoryKeys(card: TaskCard): string[] {
  const disc = card.discipline || inferDiscipline(card.workArea, card.title, card.taskCode);
  return [
    `T:${card.taskCode}`,
    `P:${card.phase}`,
    `W:${card.workArea}`,
    `D:${disc}`,
    `TT:${card.taskType || "Routine"}`,
    `SK:${card.requiredSkill || "B1"}`,
    `PW:${card.powerState || "Any"}`,
    `MAT:${card.materialStatus || "Beschikbaar"}`,
    `AZ:${card.ataZone || "100"}`,
  ];
}

function buildSamples(inputs: TrainingCheckInput[]): CheckSamples[] {
  const frozen = inputs.filter(({ isFrozen }) => isFrozen);
  frozen.sort((a, b) => compareText(a.check.startDate, b.check.startDate) || compareText(a.check.checkId, b.check.checkId));

  const samples: CheckSamples[] = [];
  for (const { check, cards, dependencies, reviews, mutations } of frozen) {
    const states = computeEffectiveStates(check.startDate, cards, reviews, mutations);
    const predecessors = predecessorsByCard(dependencies);
    const rows: Sample[] = [];
    for (const card of cards) {
      const state = states.get(card.cardId)!;
      if (!state.isReviewed) continue;

      rows.push({
        card,
        numeric: numericFeatures(card, state.plannedShift, predecessors.get(card.cardId)?.length ?? 0),
        label: state.isMoved ? 1 : 0,
      });
    }
    if (rows.length) {
      samples.push({
        check,
        basePlanId: check.basePlanId?.trim() ? check.basePlanId : check.checkId,
        rows,
      });
    }
  }
  return samples;
}

function splitBasePlans(samples: CheckSamples[]): Map<string, Split> {
  // Samples are ordered by start date, so the first variant establishes its plan's date.
  const planDates = new Map<string, string>();
  for (const { basePlanId, check } of samples) {
    if (!planDates.has(basePlanId)) planDates.set(basePlanId, check.startDate);
  }
  const plans = Array.from(planDates.entries()).sort(([aId, aDate], [bId, bDate]) => (
    compareText(aDate, bDate) || compareText(aId, bId)
  ));
  const count = plans.length;
  if (count < 3) return new Map(plans.map(([planId]) => [planId, "Train"]));

  const trainCount = Math.max(1, Math.round(count * 0.6));
  const validationCount = Math.max(1, Math.floor((count - trainCount) / 2));
  const trainEnd = Math.min(trainCount, count - 2);
  const validationEnd = Math.min(trainEnd + validationCount, count - 1);
  return new Map(plans.map(([planId], index) => {
    const split = index < trainEnd ? "Train" : index < validationEnd ? "Validatie" : "Test";
    return [planId, split];
  }));
}

function sigmoid(value: number): number {
  if (value >= 0) return 1 / (1 + Math.exp(-value));
  const exp = Math.exp(value);
  return exp / (1 + exp);
}

function normalize(numeric: NumericFeatures, means: NumericFeatures, stds: NumericFeatures): number[] {
  return numeric.map((value, index) => (value - means[index]) / stds[index]);
}

function categoryIndices(card: TaskCard, vocab: ModelArtifact["vocab"]): number[] {
  return categoryKeys(card).map((key) => vocab[key]).filter((index) => index !== undefined);
}

function predict(numeric: number[], categories: number[], weights: number[], bias: number): number {
  let value = bias;
  for (let index = 0; index < numeric.length; index++) value += weights[index] * numeric[index];
  for (const index of categories) value += weights[index];
  return sigmoid(value);
}

function groupKey(card: TaskCard): string {
  return `${card.phase}::${card.workArea}`;
}

function baselineLookup(artifact: ModelArtifact, card: TaskCard): [number, string] {
  const { taskCode, phase, workArea } = card;
  const { taskStats, groupStats, globalMoved, globalTotal } = artifact;
  const [taskMoved, taskTotal] = Object.prototype.hasOwnProperty.call(taskStats, taskCode) ? taskStats[taskCode] : [0, 0];
  if (taskTotal >= 3) {
    return [
      taskMoved / taskTotal,
      `Taak ${taskCode} werd in ${taskMoved} van ${taskTotal} vergelijkbare, afgeronde reviews definitief verplaatst.`,
    ];
  }
  const [groupMoved, groupTotal] = groupStats[groupKey(card)] ?? [0, 0];
  if (groupTotal >= 3) {
    return [
      groupMoved / groupTotal,
      `Groep ${phase} / ${workArea} werd in ${groupMoved} van ${groupTotal} afgeronde voorbeelden verplaatst.`,
    ];
  }
  return [
    globalTotal > 0 ? globalMoved / globalTotal : 0.15,
    `Beperkte historie voor ${taskCode}; globale referentie (${globalMoved}/${globalTotal}).`,
  ];
}

function evalTopK(scores: number[], labels: number[], k: number): [number, number] {
  const positives = labels.reduce((sum, label) => sum + label, 0);
  if (positives === 0) return [0, 0];

  const indices = scores.map((_, index) => index);
  indices.sort((a, b) => scores[b] - scores[a] || a - b);
  const hits = indices.slice(0, k).reduce((sum, index) => sum + labels[index], 0);
  return [hits, hits / positives];
}

function fitModel(rows: Sample[], positives: number) {
  const taskStats: ModelArtifact["taskStats"] = Object.create(null);
  const groupStats: ModelArtifact["groupStats"] = Object.create(null);
  const vocab: ModelArtifact["vocab"] = Object.create(null);
  const numMeans: NumericFeatures = [0, 0, 0, 0, 0];
  const numStds: NumericFeatures = [0, 0, 0, 0, 0];
  let weightCount = numMeans.length;

  for (const { card, numeric, label } of rows) {
    const task = taskStats[card.taskCode] ?? (taskStats[card.taskCode] = [0, 0]);
    task[0] += label;
    task[1]++;
    const group = groupKey(card);
    const groupStat = groupStats[group] ?? (groupStats[group] = [0, 0]);
    groupStat[0] += label;
    groupStat[1]++;
    for (const key of categoryKeys(card)) {
      if (vocab[key] === undefined) vocab[key] = weightCount++;
    }
    for (let index = 0; index < numeric.length; index++) numMeans[index] += numeric[index];
  }
  for (let index = 0; index < numMeans.length; index++) numMeans[index] /= rows.length;

  for (const { numeric } of rows) {
    for (let index = 0; index < numeric.length; index++) {
      const difference = numeric[index] - numMeans[index];
      numStds[index] += difference * difference;
    }
  }
  for (let index = 0; index < numStds.length; index++) {
    numStds[index] = Math.max(MIN_STD, Math.sqrt(numStds[index] / rows.length));
  }

  const negatives = rows.length - positives;
  const positiveWeight = rows.length / (2 * Math.max(1, positives));
  const negativeWeight = rows.length / (2 * Math.max(1, negatives));
  const training = rows.map(({ card, numeric, label }) => ({
    numeric: normalize(numeric, numMeans, numStds),
    categories: categoryIndices(card, vocab),
    label,
    classWeight: label === 1 ? positiveWeight : negativeWeight,
  }));

  const weights = new Array<number>(weightCount).fill(0);
  const gradient = new Array<number>(weightCount);
  const inverseRows = 1 / rows.length;
  let bias = 0;
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    gradient.fill(0);
    let biasGradient = 0;
    for (const { numeric, categories, label, classWeight } of training) {
      const error = classWeight * (predict(numeric, categories, weights, bias) - label);
      biasGradient += error;
      for (let index = 0; index < numeric.length; index++) gradient[index] += error * numeric[index];
      for (const index of categories) gradient[index] += error;
    }
    bias -= LEARNING_RATE * biasGradient * inverseRows;
    for (let index = 0; index < weightCount; index++) {
      weights[index] -= LEARNING_RATE * (gradient[index] * inverseRows + L2 * weights[index]);
    }
  }

  return { vocab, weights, bias, numMeans, numStds, taskStats, groupStats, globalMoved: positives, globalTotal: rows.length };
}

function scoreSample(artifact: ModelArtifact, numeric: NumericFeatures, card: TaskCard): number {
  const stds: NumericFeatures = [...artifact.numStds];
  for (let index = 0; index < stds.length; index++) {
    if (stds[index] <= MIN_STD) stds[index] = 1;
  }
  return predict(normalize(numeric, artifact.numMeans, stds), categoryIndices(card, artifact.vocab), artifact.weights, artifact.bias);
}

function buildSamplesFromLeadHistory(trainingSamples: LeadTrainingSample[]): CheckSamples[] {
  const byCheck = new Map<string, Sample[]>();
  for (const s of trainingSamples) {
    const card: TaskCard = {
      checkId: s.checkId,
      version: 1,
      cardId: s.cardId,
      taskCode: s.taskCode,
      title: "",
      phase: s.phase,
      workArea: s.workArea,
      plannedStart: "2025-01-01T06:00:00+01:00",
      plannedEnd: "2025-01-01T14:00:00+01:00",
      isCriticalPath: s.isCriticalPath,
      discipline: s.discipline,
      ataZone: s.ataZone,
      taskType: s.taskType,
      estimatedHours: s.estimatedHours,
      headcount: s.headcount,
      requiredSkill: s.requiredSkill,
      powerState: s.powerState,
      materialStatus: s.materialStatus,
      basePlanId: s.checkId,
      simulationVariant: "historical",
    };
    const numeric: NumericFeatures = [
      s.durationShifts,
      s.estimatedHours,
      s.oldShift,
      s.predecessorCount,
      Number(s.isCriticalPath),
    ];
    const bucket = byCheck.get(s.checkId) ?? [];
    bucket.push({ card, numeric, label: s.movedFlag ? 1 : 0 });
    byCheck.set(s.checkId, bucket);
  }
  return Array.from(byCheck.entries())
    .sort(([a], [b]) => compareText(a, b))
    .map(([checkId, rows]) => ({
      check: {
        checkId,
        checkName: `Historische C-check ${checkId}`,
        startDate: "2025-01-01",
        basePlanId: checkId,
        simulationVariant: "historical",
        activeVersion: 1,
        source: "historical",
        createdAt: "2025-01-01T00:00:00Z",
        updatedAt: "2025-01-01T00:00:00Z",
        cardCount: rows.length,
        dependencyCount: 0,
        reviewCount: rows.length,
        criticalCount: rows.filter((r) => r.card.isCriticalPath).length,
      },
      basePlanId: checkId,
      rows,
    }));
}

export function trainModelFromChecks(
  inputs: TrainingCheckInput[],
  trainingSamples: LeadTrainingSample[] = [],
): {
  artifact: ModelArtifact;
  report: TrainReport;
  trainRows: number;
  accuracy: number;
  f1Score: number;
} {
  const fromChecks = buildSamples(inputs);
  const activeCheckIds = new Set(fromChecks.map((s) => s.check.checkId));
  const fromHistory = buildSamplesFromLeadHistory(
    trainingSamples.filter((s) => !activeCheckIds.has(s.checkId)),
  );
  const samples = [...fromHistory, ...fromChecks];
  if (samples.reduce((total, sample) => total + sample.rows.length, 0) < 10) {
    throw new Error("Te weinig beoordeelde kaarten in afgeronde reviews (minimaal 10 nodig).");
  }

  const splits = splitBasePlans(samples);
  const train = samples.filter(({ basePlanId }) => splits.get(basePlanId) === "Train").flatMap(({ rows }) => rows);
  const positives = train.reduce((total, row) => total + row.label, 0);
  if (!positives) throw new Error("Onvoldoende positieve verplaatsingen in trainingschecks.");

  const date = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const version = `v${date}`;
  const planCounts = { Train: 0, Validatie: 0, Test: 0 };
  splits.forEach((split) => planCounts[split]++);
  const report: TrainReport = {
    version,
    trainSummary: `${planCounts.Train} checks (${train.length} rijen, ${positives} verplaatst)`,
    valSummary: "",
    testSummary: "",
    histAvgHits20: 0,
    histAvgRecall20: 0,
    mlAvgHits20: 0,
    mlAvgRecall20: 0,
    checkRows: [],
  };
  const artifact: ModelArtifact = { version, ...fitModel(train, positives), report };

  const rowCounts = { Train: 0, Validatie: 0, Test: 0 };
  let evalChecks = 0;
  let evalRows = 0;
  let correct = 0;
  let truePositives = 0;
  let predictedPositives = 0;
  let actualPositives = 0;

  samples.sort((a, b) => compareText(a.check.checkId, b.check.checkId));
  for (const { check, basePlanId, rows } of samples) {
    const splitLabel = splits.get(basePlanId)!;
    rowCounts[splitLabel] += rows.length;

    const labels = rows.map(({ label }) => label);
    const historical = rows.map(({ card }) => baselineLookup(artifact, card)[0]);
    const scores = rows.map(({ card, numeric }) => scoreSample(artifact, numeric, card));
    const [histHits20, histRecall20] = evalTopK(historical, labels, 20);
    const [mlHits20, mlRecall20] = evalTopK(scores, labels, 20);
    report.checkRows.push({ checkId: check.checkId, checkName: check.checkName, splitLabel, histHits20, histRecall20, mlHits20, mlRecall20 });

    if (splitLabel === "Train" && splits.size >= 3) continue;

    evalChecks++;
    evalRows += rows.length;
    report.histAvgHits20 += histHits20;
    report.histAvgRecall20 += histRecall20;
    report.mlAvgHits20 += mlHits20;
    report.mlAvgRecall20 += mlRecall20;
    for (let index = 0; index < rows.length; index++) {
      const predicted = scores[index] >= 0.5 ? 1 : 0;
      const actual = labels[index];
      correct += Number(predicted === actual);
      truePositives += predicted * actual;
      predictedPositives += predicted;
      actualPositives += actual;
    }
  }

  report.valSummary = `${planCounts.Validatie} basisplannen (${rowCounts.Validatie} rijen)`;
  report.testSummary = `${planCounts.Test} basisplannen (${rowCounts.Test} rijen)`;
  report.histAvgHits20 /= evalChecks;
  report.histAvgRecall20 /= evalChecks;
  report.mlAvgHits20 /= evalChecks;
  report.mlAvgRecall20 /= evalChecks;

  const f1Denominator = predictedPositives + actualPositives;
  return {
    artifact,
    report,
    trainRows: train.length,
    accuracy: correct / evalRows,
    f1Score: f1Denominator ? 2 * truePositives / f1Denominator : 0,
  };
}

export function scoreCheckWithArtifact(params: {
  artifact: ModelArtifact | null;
  checkStartDate: string;
  cards: TaskCard[];
  dependencies: Dependency[];
  reviews: ReviewAdvice[];
  mutations: MutationRecord[];
}): ScoredCard[] {
  const { artifact, checkStartDate, cards, dependencies, reviews, mutations } = params;
  const states = computeEffectiveStates(checkStartDate, cards, reviews, mutations);
  const predecessors = predecessorsByCard(dependencies);

  const scored = cards.map((card): ScoredCard => {
    const { plannedShift, currentShift } = states.get(card.cardId)!;
    const preds = predecessors.get(card.cardId) ?? [];
    const heuristic = (card.isCriticalPath ? 0.4 : 0.2) + Math.min(preds.length * 0.08, 0.4);
    const [baselineRate, historicalNote] = artifact
      ? baselineLookup(artifact, card)
      : [heuristic, "Geen getraind model actief; heuristische rangschikking op kritiek pad en voorgangers."];
    const mlScore = artifact ? scoreSample(artifact, numericFeatures(card, plannedShift, preds.length), card) : heuristic;
    return {
      cardId: card.cardId,
      taskCode: card.taskCode,
      title: card.title,
      phase: card.phase,
      workArea: card.workArea,
      plannedShift,
      currentShift,
      mlScore,
      baselineRate,
      historicalNote,
      dependenciesSummary: preds.length
        ? preds.map((dep) => `${dep.predecessorCardId} (${dep.origin})`).join(", ")
        : "Geen expliciete voorgangers",
      isCriticalPath: card.isCriticalPath,
    };
  });
  return scored.sort((a, b) => b.mlScore - a.mlScore || compareText(a.cardId, b.cardId));
}

export interface ModelAppliedMove {
  cardId: string;
  oldShift: number;
  newShift: number;
  reason: string;
  relatedCardId: string | null;
  isCascade: boolean;
  mlScore: number;
}

/**
 * Computes valid forward shift adjustments for cards flagged by the trained ML model
 * and cascades any dependent successor cards so all predecessor constraints hold.
 */
export function planModelAdjustments(params: {
  artifact: ModelArtifact;
  checkStartDate: string;
  cards: TaskCard[];
  dependencies: Dependency[];
  mutations: MutationRecord[];
  threshold?: number;
}): ModelAppliedMove[] {
  const { artifact, checkStartDate, cards, dependencies, mutations, threshold = 0.55 } = params;
  const states = computeEffectiveStates(checkStartDate, cards, [], mutations);
  const scored = scoreCheckWithArtifact({
    artifact,
    checkStartDate,
    cards,
    dependencies,
    reviews: [],
    mutations,
  });

  const initialShift = new Map<string, number>();
  const workingShift = new Map<string, number>();
  const durationByCard = new Map<string, number>();
  for (const card of cards) {
    const shift = states.get(card.cardId)?.currentShift ?? 1;
    initialShift.set(card.cardId, shift);
    workingShift.set(card.cardId, shift);
    durationByCard.set(card.cardId, durationShifts(card.plannedStart, card.plannedEnd));
  }

  const successors = new Map<string, string[]>();
  for (const dep of dependencies) {
    const list = successors.get(dep.predecessorCardId);
    if (list) list.push(dep.successorCardId);
    else successors.set(dep.predecessorCardId, [dep.successorCardId]);
  }

  const alreadyModelMoved = new Set(
    mutations.filter((m) => m.status === "model_applied").map((m) => m.cardId),
  );
  const eligible = scored.filter(
    (item) => !alreadyModelMoved.has(item.cardId) && (states.get(item.cardId)?.isMoved === false),
  );
  let candidates = eligible.filter((item) => item.mlScore >= threshold).slice(0, 40);
  if (candidates.length === 0) {
    candidates = eligible.slice(0, 3);
  }

  const moveMeta = new Map<
    string,
    { reason: string; relatedCardId: string | null; isCascade: boolean; mlScore: number }
  >();
  const scoreByCard = new Map(scored.map((s) => [s.cardId, s.mlScore]));

  function propagateFrom(startId: string) {
    const queue = [startId];
    while (queue.length > 0) {
      const predId = queue.shift()!;
      const predEnd = (workingShift.get(predId) ?? 1) + (durationByCard.get(predId) ?? 1);
      for (const succId of successors.get(predId) ?? []) {
        const succShift = workingShift.get(succId) ?? 1;
        if (predEnd > succShift) {
          workingShift.set(succId, predEnd);
          if (!moveMeta.has(succId)) {
            moveMeta.set(succId, {
              reason: `Model: mee verschoven door voorganger ${predId}`,
              relatedCardId: predId,
              isCascade: true,
              mlScore: scoreByCard.get(succId) ?? 0,
            });
          }
          queue.push(succId);
        }
      }
    }
  }

  for (const candidate of candidates) {
    const baseShift = initialShift.get(candidate.cardId) ?? 1;
    const current = workingShift.get(candidate.cardId) ?? baseShift;
    const delta = candidate.mlScore >= 0.8 ? 2 : 1;
    const target = Math.max(current, baseShift + delta);
    if (target > current) {
      workingShift.set(candidate.cardId, target);
      moveMeta.set(candidate.cardId, {
        reason: `Model: ML-risicoscore ${Math.round(candidate.mlScore * 100)}%`,
        relatedCardId: null,
        isCascade: false,
        mlScore: candidate.mlScore,
      });
      propagateFrom(candidate.cardId);
    }
  }

  const moves: ModelAppliedMove[] = [];
  for (const card of cards) {
    const oldShift = initialShift.get(card.cardId) ?? 1;
    const newShift = workingShift.get(card.cardId) ?? oldShift;
    if (newShift > oldShift) {
      const meta = moveMeta.get(card.cardId)!;
      moves.push({
        cardId: card.cardId,
        oldShift,
        newShift,
        reason: meta.reason,
        relatedCardId: meta.relatedCardId,
        isCascade: meta.isCascade,
        mlScore: meta.mlScore,
      });
    }
  }
  return moves;
}
