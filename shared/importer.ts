import { createHash } from "node:crypto";
import * as Papa from "papaparse";
import type { CsvPreviewResult, Dependency, ImportErrorDetail, LeadTrainingSample, TaskCard } from "./types";
import { inferDiscipline } from "./review";

const papa = ("default" in Papa ? Papa.default : Papa) as typeof Papa;

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_ROWS = 60_000;
const MAX_PREVIEW_ROWS = 10;

const CARD_COLUMNS = [
  "check_id", "check_name", "start_date", "card_id", "task_code", "title",
  "phase", "work_area", "planned_start", "planned_end",
];
const DEP_COLUMNS = ["check_id", "predecessor_card_id", "successor_card_id"];
const REVIEW_COLUMNS = ["review_id", "check_id", "card_id", "old_shift", "new_shift", "reason"];

interface ImportedCheck {
  checkId: string;
  checkName: string;
  startDate: string;
  basePlanId: string | null;
  simulationVariant: string | null;
  cards: Array<Omit<TaskCard, "checkId" | "version">>;
  dependencies: Array<Omit<Dependency, "checkId" | "version">>;
  reviews: Array<{
    reviewId: string;
    cardId: string;
    oldShift: number;
    newShift: number;
    reason: string;
    relatedCardId: string | null;
    status: string;
  }>;
}

export interface ParsedImportDataset {
  preview: CsvPreviewResult;
  checks: ImportedCheck[];
  trainingSamples: LeadTrainingSample[];
  hashes: {
    cardsSha256: string;
    depsSha256: string | null;
    reviewsSha256: string | null;
  };
}

interface CsvRow {
  get(column: string): string;
  error(column: string, message: string): void;
  isValid: boolean;
}

function readCsv(
  csv: string | null | undefined,
  file: string,
  requiredColumns: string[],
  errors: ImportErrorDetail[],
  visit: (row: CsvRow) => void,
): number {
  if (csv == null) return 0;
  if (Buffer.byteLength(csv, "utf8") > MAX_BYTES) {
    errors.push({ file, row: 0, column: "", message: "CSV exceeds the 25 MB limit" });
    return 0;
  }
  if (!csv.trim() && file !== "cards.csv") return 0;

  const headers = new Map<string, number>();
  let headerWidth = 0;
  let headerValid = true;
  let rowNumber = 0;
  let total = 0;
  const addError = (column: string, message: string) => {
    errors.push({ file, row: rowNumber, column, message });
  };

  function readHeader(fields: string[]) {
    headerWidth = fields.length;
    fields.forEach((name, index) => headers.set(name.trim(), index));
    for (const column of requiredColumns) {
      if (!headers.has(column)) {
        addError(column, `Missing required column '${column}'`);
        headerValid = false;
      }
    }
  }

  papa.parse<string[]>(csv, {
    delimiter: ",",
    skipEmptyLines: true,
    step(result, parser) {
      rowNumber++;
      if (rowNumber > MAX_ROWS + 1) {
        addError("", "CSV exceeds the 60,000 row limit");
        parser.abort();
        return;
      }

      const { data, errors: parseErrors } = result;
      if (parseErrors.length > 0) {
        for (const error of parseErrors) addError("", `CSV parse error: ${error.message}`);
        if (rowNumber === 1) headerValid = false;
        return;
      }
      if (rowNumber === 1) {
        readHeader(data);
        return;
      }
      if (!headerValid) return;
      if (data.length !== headerWidth) {
        addError("", `CSV parse error: expected ${headerWidth} fields, found ${data.length}`);
        return;
      }

      total++;
      const row: CsvRow = {
        isValid: true,
        get(column) {
          const index = headers.get(column);
          return index === undefined ? "" : data[index].trim();
        },
        error(column, message) {
          this.isValid = false;
          addError(column, message);
        },
      };
      for (const column of requiredColumns) {
        if (!row.get(column)) row.error(column, `Required field '${column}' is empty`);
      }
      visit(row);
    },
  });

  if (rowNumber === 0) {
    rowNumber = 1;
    readHeader([]);
  }
  if (file === "cards.csv" && headerValid && total === 0) {
    errors.push({ file, row: 1, column: "", message: "cards.csv contains no task card rows" });
  }
  return total;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function readDateTime(row: CsvRow, column: string) {
  const value = row.get(column);
  if (!value) return null;

  const parts = /^(\d{4}-\d{2}-\d{2})[Tt ](\d{2}:\d{2}:)([0-5]\d|60)(?:\.(\d+))?([Zz]|[+-]\d{2}:\d{2})$/.exec(value);
  if (parts) {
    const [, date, time, second, fraction = "", zone] = parts;
    const leapSecond = second === "60";
    const millis = Date.parse(`${date}T${time}${leapSecond ? "59" : second}${zone}`);
    if (Number.isFinite(millis) && isIsoDate(date) && !time.startsWith("24:")) {
      return {
        millis,
        nanoseconds: Number(fraction.slice(0, 9).padEnd(9, "0")) + (leapSecond ? 1e9 : 0),
      };
    }
  }
  row.error(column, `Invalid ISO-8601 RFC3339 datetime '${value}'`);
  return null;
}

function readCriticalFlag(row: CsvRow): boolean {
  const value = row.get("is_critical_path");
  switch (value.toLowerCase()) {
    case "1":
    case "true":
    case "yes":
      return true;
    case "":
    case "0":
    case "false":
    case "no":
      return false;
    default:
      row.error("is_critical_path", `Invalid boolean flag '${value}' (expected 0/1 or true/false)`);
      return false;
  }
}

function readShift(row: CsvRow, column: string): number {
  const value = row.get(column);
  if (!value) return 0;
  const shift = Number(value);
  if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(shift)) {
    row.error(column, `Invalid integer '${value}'`);
  }
  return shift;
}

function sha256(csv: string): string {
  return createHash("sha256").update(csv).digest("hex");
}

export function parseTrainingSamplesCsv(reviewsCsv: string): {
  samples: LeadTrainingSample[];
  errors: ImportErrorDetail[];
} {
  const errors: ImportErrorDetail[] = [];
  const samples: LeadTrainingSample[] = [];
  readCsv(reviewsCsv, "reviews.csv", REVIEW_COLUMNS, errors, (row) => {
    const checkId = row.get("check_id");
    const cardId = row.get("card_id");
    const oldShift = readShift(row, "old_shift");
    const newShift = readShift(row, "new_shift");
    if (!row.isValid) return;

    const workArea = row.get("work_area") || "Romp Onder";
    const taskCode = row.get("task_code") || cardId;
    const estHours = Number(row.get("estimated_hours"));
    const hc = Number(row.get("headcount"));
    const dur = Number(row.get("duration_shifts"));
    const pred = Number(row.get("predecessor_count"));
    const succ = Number(row.get("successor_count"));
    const critRaw = row.get("is_critical_path").toLowerCase();
    samples.push({
      reviewId: row.get("review_id"),
      checkId,
      cardId,
      taskCode,
      phase: row.get("phase") || "Inspectie",
      discipline: row.get("discipline") || inferDiscipline(workArea, "", taskCode),
      workArea,
      ataZone: row.get("ata_zone") || "100",
      taskType: row.get("task_type") || "Routine",
      estimatedHours: Number.isFinite(estHours) && estHours > 0 ? estHours : 4,
      headcount: Number.isInteger(hc) && hc > 0 ? hc : 1,
      requiredSkill: row.get("required_skill") || "B1",
      powerState: row.get("power_state") || "Any",
      materialStatus: row.get("material_status") || "Beschikbaar",
      isCriticalPath: critRaw === "1" || critRaw === "true" || critRaw === "yes",
      durationShifts: Number.isInteger(dur) && dur > 0 ? dur : 1,
      predecessorCount: Number.isInteger(pred) && pred >= 0 ? pred : 0,
      successorCount: Number.isInteger(succ) && succ >= 0 ? succ : 0,
      oldShift,
      newShift,
      movedFlag: oldShift !== newShift,
      reason: row.get("reason"),
      status: row.get("status") || "finalized",
    });
  });
  return { samples, errors };
}

export function parseAndValidateCsv(
  cardsCsv: string,
  depsCsv?: string | null,
  reviewsCsv?: string | null,
): ParsedImportDataset {
  const errors: ImportErrorDetail[] = [];
  const previewRows: TaskCard[] = [];
  const checksById = new Map<string, ImportedCheck>();
  const seenCards = new Set<string>();
  const seenDeps = new Set<string>();

  function validateCardReference(row: CsvRow, checkId: string, cardId: string, column: string) {
    if (checkId && cardId && !seenCards.has(JSON.stringify([checkId, cardId]))) {
      const reference = column === "related_card_id" ? "related card" : "card";
      row.error(column, `Unknown ${reference} reference (${checkId}, ${cardId}) not present in cards.csv`);
    }
  }

  const totalCards = readCsv(cardsCsv, "cards.csv", CARD_COLUMNS, errors, (row) => {
    const checkId = row.get("check_id");
    const cardId = row.get("card_id");
    const startDate = row.get("start_date");
    if (checkId && cardId) {
      const key = JSON.stringify([checkId, cardId]);
      if (seenCards.has(key)) row.error("card_id", `Duplicate (check_id, card_id) pair: (${checkId}, ${cardId})`);
      seenCards.add(key);
    }
    if (startDate && !isIsoDate(startDate)) row.error("start_date", `Invalid ISO-8601 date '${startDate}'`);

    const plannedStart = row.get("planned_start");
    const plannedEnd = row.get("planned_end");
    const start = readDateTime(row, "planned_start");
    const end = readDateTime(row, "planned_end");
    if (start && end && (end.millis < start.millis || (end.millis === start.millis && end.nanoseconds <= start.nanoseconds))) {
      row.error("planned_end", `planned_end (${plannedEnd}) must be strictly after planned_start (${plannedStart})`);
    }
    const isCriticalPath = readCriticalFlag(row);
    if (!row.isValid) return;

    const basePlanId = row.get("base_plan_id") || null;
    const simulationVariant = row.get("simulation_variant") || null;
    const taskCode = row.get("task_code");
    const title = row.get("title");
    const workArea = row.get("work_area");
    const estimatedRaw = Number(row.get("estimated_hours"));
    const headcountRaw = Number(row.get("headcount"));
    const card = {
      cardId,
      taskCode,
      title,
      phase: row.get("phase"),
      workArea,
      plannedStart,
      plannedEnd,
      isCriticalPath,
      discipline: row.get("discipline") || inferDiscipline(workArea, title, taskCode),
      ataZone: row.get("ata_zone") || "100",
      taskType: row.get("task_type") || "Routine",
      estimatedHours: Number.isFinite(estimatedRaw) && estimatedRaw > 0 ? estimatedRaw : 4,
      headcount: Number.isInteger(headcountRaw) && headcountRaw > 0 ? headcountRaw : 1,
      requiredSkill: row.get("required_skill") || "B1",
      powerState: row.get("power_state") || "Any",
      materialStatus: row.get("material_status") || "Beschikbaar",
      basePlanId,
      simulationVariant,
    };

    let check = checksById.get(checkId);
    if (!check) {
      check = {
        checkId,
        checkName: row.get("check_name"),
        startDate,
        basePlanId,
        simulationVariant,
        cards: [],
        dependencies: [],
        reviews: [],
      };
      checksById.set(checkId, check);
    }
    check.cards.push(card);
    if (previewRows.length < MAX_PREVIEW_ROWS) previewRows.push({ ...card, checkId, version: 1 });
  });

  const totalDependencies = readCsv(depsCsv, "dependencies.csv", DEP_COLUMNS, errors, (row) => {
    const checkId = row.get("check_id");
    const predecessorCardId = row.get("predecessor_card_id");
    const successorCardId = row.get("successor_card_id");
    validateCardReference(row, checkId, predecessorCardId, "predecessor_card_id");
    validateCardReference(row, checkId, successorCardId, "successor_card_id");
    if (predecessorCardId && predecessorCardId === successorCardId) {
      row.error("successor_card_id", `Self-dependency is not allowed for card '${predecessorCardId}'`);
    }
    if (checkId && predecessorCardId && successorCardId) {
      const key = JSON.stringify([checkId, predecessorCardId, successorCardId]);
      if (seenDeps.has(key)) {
        row.error("successor_card_id", `Duplicate dependency (${checkId}: ${predecessorCardId} -> ${successorCardId})`);
      }
      seenDeps.add(key);
    }
    if (row.isValid) {
      checksById.get(checkId)?.dependencies.push({
        predecessorCardId,
        successorCardId,
        origin: row.get("origin") || "planning",
      });
    }
  });

  const trainingSamples: LeadTrainingSample[] = [];
  const totalReviews = readCsv(reviewsCsv, "reviews.csv", REVIEW_COLUMNS, errors, (row) => {
    const checkId = row.get("check_id");
    const cardId = row.get("card_id");
    const relatedCardId = row.get("related_card_id") || null;
    const oldShift = readShift(row, "old_shift");
    const newShift = readShift(row, "new_shift");
    const hasActiveCard = Boolean(checkId && cardId && seenCards.has(JSON.stringify([checkId, cardId])));
    const hasTrainingFeatures = Boolean(row.get("discipline") || row.get("phase") || row.get("task_type"));
    if (!hasActiveCard && !hasTrainingFeatures) {
      validateCardReference(row, checkId, cardId, "card_id");
    }
    if (hasActiveCard && relatedCardId) validateCardReference(row, checkId, relatedCardId, "related_card_id");
    if (!row.isValid) return;

    const reviewId = row.get("review_id");
    const reason = row.get("reason");
    const status = row.get("status") || "finalized";
    if (hasActiveCard) {
      checksById.get(checkId)?.reviews.push({
        reviewId,
        cardId,
        oldShift,
        newShift,
        reason,
        relatedCardId,
        status,
      });
    }

    const workArea = row.get("work_area") || "Romp Onder";
    const taskCode = row.get("task_code") || cardId;
    const estHours = Number(row.get("estimated_hours"));
    const hc = Number(row.get("headcount"));
    const dur = Number(row.get("duration_shifts"));
    const pred = Number(row.get("predecessor_count"));
    const succ = Number(row.get("successor_count"));
    const critRaw = row.get("is_critical_path").toLowerCase();
    trainingSamples.push({
      reviewId,
      checkId,
      cardId,
      taskCode,
      phase: row.get("phase") || "Inspectie",
      discipline: row.get("discipline") || inferDiscipline(workArea, "", taskCode),
      workArea,
      ataZone: row.get("ata_zone") || "100",
      taskType: row.get("task_type") || "Routine",
      estimatedHours: Number.isFinite(estHours) && estHours > 0 ? estHours : 4,
      headcount: Number.isInteger(hc) && hc > 0 ? hc : 1,
      requiredSkill: row.get("required_skill") || "B1",
      powerState: row.get("power_state") || "Any",
      materialStatus: row.get("material_status") || "Beschikbaar",
      isCriticalPath: critRaw === "1" || critRaw === "true" || critRaw === "yes",
      durationShifts: Number.isInteger(dur) && dur > 0 ? dur : 1,
      predecessorCount: Number.isInteger(pred) && pred >= 0 ? pred : 0,
      successorCount: Number.isInteger(succ) && succ >= 0 ? succ : 0,
      oldShift,
      newShift,
      movedFlag: oldShift !== newShift,
      reason,
      status,
    });
  });

  const checkIds = Array.from(checksById.keys()).sort();
  return {
    preview: {
      isValid: errors.length === 0,
      totalCards,
      totalDependencies,
      totalReviews,
      checkIds,
      previewRows,
      errors,
    },
    checks: checkIds.map((checkId) => checksById.get(checkId)!),
    trainingSamples,
    hashes: {
      cardsSha256: sha256(cardsCsv),
      depsSha256: depsCsv?.trim() ? sha256(depsCsv) : null,
      reviewsSha256: reviewsCsv?.trim() ? sha256(reviewsCsv) : null,
    },
  };
}
