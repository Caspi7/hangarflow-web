import type {
  BoardCardView,
  Dependency,
  EffectiveCardState,
  MoveValidationResult,
  MutationRecord,
  ReviewAdvice,
  TaskCard,
} from "./types";

const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_SHIFT = 8 * SECONDS_PER_HOUR;
const OFFSET_SECONDS = SECONDS_PER_HOUR;

function parseIsoDateTime(value: string) {
  const parts = /^(\d{4}-\d{2}-\d{2})[Tt ](\d{2}:\d{2}:)([0-5]\d|60)(?:\.(\d+))?([Zz]|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return null;

  const [, date, time, second, fraction = "", zone] = parts;
  const midnight = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date || time.startsWith("24:")) {
    return null;
  }

  const leapSecond = second === "60";
  const timestamp = Date.parse(`${date}T${time}${leapSecond ? "59" : second}${zone}`);
  if (!Number.isFinite(timestamp)) return null;

  return {
    seconds: timestamp / 1000,
    nanoseconds: Number(fraction.slice(0, 9).padEnd(9, "0")) + (leapSecond ? 1e9 : 0),
  };
}

function elapsedHours(start: string, end: string): number | null {
  const from = parseIsoDateTime(start);
  const to = parseIsoDateTime(end);
  if (!from || !to) return null;

  let seconds = to.seconds - from.seconds;
  const nanoseconds = to.nanoseconds - from.nanoseconds;
  if (seconds > 0 && nanoseconds < 0) seconds -= 1;
  if (seconds < 0 && nanoseconds > 0) seconds += 1;
  return Math.trunc(seconds / SECONDS_PER_HOUR);
}

function shiftBase(checkStartDate: string): string {
  return `${checkStartDate}T06:00:00+01:00`;
}

export function shiftFromIso(checkStartDate: string, isoDt: string): number {
  const hours = elapsedHours(shiftBase(checkStartDate), isoDt) ?? 0;
  return Math.max(1, Math.floor(hours / 8) + 1);
}

export function durationShifts(plannedStart: string, plannedEnd: string): number {
  const hours = elapsedHours(plannedStart, plannedEnd) ?? 0;
  return Math.max(1, Math.ceil(hours / 8));
}

function formatShiftTime(seconds: number): string | null {
  const timestamp = new Date((seconds + OFFSET_SECONDS) * 1000);
  if (!Number.isFinite(timestamp.getTime())) return null;

  const iso = timestamp.toISOString();
  const [date, time] = iso.split("T");
  return `${date.slice(-2)}/${date.slice(-5, -3)} ${time.slice(0, 5)}`;
}

export function shiftWindowStrings(checkStartDate: string, shiftIdx: number, durShifts: number): [string, string] {
  const fallback: [string, string] = [`Shift ${shiftIdx}`, `Shift ${shiftIdx + durShifts - 1}`];
  const base = parseIsoDateTime(shiftBase(checkStartDate));
  if (!base) return fallback;

  const start = base.seconds + Math.max(0, shiftIdx - 1) * SECONDS_PER_SHIFT;
  const end = start + Math.max(1, durShifts) * SECONDS_PER_SHIFT;
  const startLabel = formatShiftTime(start);
  const endLabel = formatShiftTime(end);
  return startLabel && endLabel ? [startLabel, endLabel] : fallback;
}

export function computeEffectiveStates(
  checkStartDate: string,
  cards: TaskCard[],
  reviews: ReviewAdvice[],
  mutations: MutationRecord[],
): Map<string, EffectiveCardState> {
  const states = new Map<string, EffectiveCardState>();
  for (const card of cards) {
    const plannedShift = shiftFromIso(checkStartDate, card.plannedStart);
    states.set(card.cardId, { plannedShift, currentShift: plannedShift, isMoved: false, isReviewed: false });
  }

  function applyMove(cardId: string, newShift: number) {
    const state = states.get(cardId);
    if (state) {
      state.currentShift = Math.max(1, newShift);
      state.isMoved = state.currentShift !== state.plannedShift;
      state.isReviewed = true;
    }
  }

  for (const review of reviews) applyMove(review.cardId, review.newShift);
  for (let index = mutations.length - 1; index >= 0; index--) {
    const mutation = mutations[index];
    applyMove(mutation.cardId, mutation.newShift);
  }
  return states;
}

export function inferDiscipline(workArea: string, title = "", taskCode = ""): string {
  const hay = `${workArea} ${title} ${taskCode}`.toLowerCase();
  if (hay.includes("cockpit") || hay.includes("flight deck")) return "Cockpit";
  if (hay.includes("cabine") || hay.includes("cabin") || hay.includes("stoel") || hay.includes("galley")) return "Cabine";
  if (hay.includes("elektro") || hay.includes("avionics") || hay.includes("kabel") || hay.includes("antenne") || hay.includes("sensor")) return "Elektro";
  if (hay.includes("metaal") || hay.includes("plaatwerk") || hay.includes("paneel") || hay.includes("corrosie") || hay.includes("ndt")) return "Metaal";
  if (hay.includes("vleugel") || hay.includes("gestel") || hay.includes("flap") || hay.includes("motor") || hay.includes("dwars")) return "Dwars";
  return "Langs";
}

export function buildBoardCards(
  checkStartDate: string,
  cards: TaskCard[],
  reviews: ReviewAdvice[],
  mutations: MutationRecord[],
  postReview: boolean,
): BoardCardView[] {
  const states = computeEffectiveStates(checkStartDate, cards, reviews, mutations);
  return cards.map((card) => {
    const state = states.get(card.cardId)!;
    const displayedShift = postReview ? state.currentShift : state.plannedShift;
    const duration = durationShifts(card.plannedStart, card.plannedEnd);
    const [startLabel, endLabel] = shiftWindowStrings(checkStartDate, displayedShift, duration);
    return {
      cardId: card.cardId,
      taskCode: card.taskCode,
      title: card.title,
      phase: card.phase,
      workArea: card.workArea,
      ...state,
      displayedShift,
      durationShifts: duration,
      startLabel,
      endLabel,
      isCriticalPath: card.isCriticalPath,
      discipline: card.discipline || inferDiscipline(card.workArea, card.title, card.taskCode),
      ataZone: card.ataZone || "100",
      taskType: card.taskType || "Routine",
      estimatedHours: card.estimatedHours ?? 4,
      headcount: card.headcount ?? 1,
      requiredSkill: card.requiredSkill || "B1",
      powerState: card.powerState || "Any",
      materialStatus: card.materialStatus || "Beschikbaar",
    };
  });
}

export function validateCardMove(params: {
  checkStartDate: string;
  isFrozen: boolean;
  cards: TaskCard[];
  dependencies: Dependency[];
  reviews: ReviewAdvice[];
  mutations: MutationRecord[];
  cardId: string;
  newShift: number;
}): MoveValidationResult {
  const { checkStartDate, isFrozen, cards, dependencies, reviews, mutations, cardId, newShift } = params;
  const blocked = (blockMessage: string, targetWindow: string | null = null): MoveValidationResult => ({
    blocked: true,
    blockMessage,
    warningMessage: null,
    targetWindow,
  });

  if (isFrozen) return blocked("Deze review is afgerond en bevroren. Wijzigingen zijn niet meer toegestaan.");
  if (newShift < 1) return blocked("Doelshift moet minimaal 1 zijn.");
  if (!Number.isSafeInteger(newShift)) return blocked("Doelshift moet een geheel getal zijn.");

  const cardsById = new Map(cards.map((card) => [card.cardId, card]));
  const target = cardsById.get(cardId);
  if (!target) return blocked(`Kaart '${cardId}' niet gevonden.`);

  const states = computeEffectiveStates(checkStartDate, cards, reviews, mutations);
  const targetDuration = durationShifts(target.plannedStart, target.plannedEnd);
  const [start, end] = shiftWindowStrings(checkStartDate, newShift, targetDuration);
  const targetWindow = `${start} → ${end}`;

  const violations: string[] = [];
  for (const dep of dependencies) {
    if (dep.successorCardId !== cardId) continue;
    const pred = cardsById.get(dep.predecessorCardId);
    if (!pred) continue;

    const predShift = states.get(pred.cardId)!.currentShift;
    const predEndShift = predShift + durationShifts(pred.plannedStart, pred.plannedEnd);
    if (newShift < predEndShift) {
      violations.push(`${pred.cardId} (${pred.taskCode}) eindigt pas vóór shift ${predEndShift}`);
    }
  }
  if (violations.length) return blocked(`Voorganger-schending geblokkeerd: ${violations.join("; ")}`, targetWindow);

  const warnings: string[] = [];
  for (const dep of dependencies) {
    if (dep.predecessorCardId !== cardId) continue;
    const succ = cardsById.get(dep.successorCardId);
    if (!succ) continue;

    const succShift = states.get(succ.cardId)!.currentShift;
    if (newShift + targetDuration > succShift) {
      warnings.push(`Let op: opvolger ${succ.cardId} (${succ.taskCode}) staat nu op shift ${succShift}.`);
    }
  }
  return {
    blocked: false,
    blockMessage: null,
    warningMessage: warnings.length ? warnings.join(" ") : null,
    targetWindow,
  };
}
