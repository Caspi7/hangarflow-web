import { strict as assert } from "node:assert";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Papa from "papaparse";

const SEED = 2026;
const SHIFT_MS = 8 * 60 * 60 * 1000;
const OFFSET_MS = 60 * 60 * 1000;
const CHECKS = [
  ["2026-01-05", "A320-NEO-SYN01"],
  ["2026-02-16", "B737-MAX-SYN02"],
  ["2026-03-30", "A321-NEO-SYN03"],
  ["2026-05-11", "B737-MAX-SYN04"],
  ["2026-06-22", "A320-NEO-SYN05"],
  ["2026-08-03", "B737-MAX-SYN06"],
] as const;
const PHASES = ["Inkomend", "Inspectie", "Inspectie", "Herstel", "Systemen & Test", "Afronding"];
const AREAS = [
  {
    name: "Romp Onder",
    tasks: [
      ["INK-DOCK", "Vliegtuig op onderhoudspositie plaatsen"],
      ["INS-ONDER", "Onderromp en paneelranden visueel inspecteren"],
      ["NDT-ONDER", "Onderrompverbindingen met wervelstroom inspecteren"],
      ["HER-ONDER", "Beschadigd onderromppaneel herstellen"],
      ["SYS-LEK", "Gecombineerde lek- en afdichtingscontrole uitvoeren"],
      ["AFR-VRIJ", "Eindinspectie en onderhoudsdossier vrijgeven"],
    ],
  },
  {
    name: "Romp Boven",
    tasks: [
      ["INK-BOVEN", "Werkplatform bij bovenromp gereedmaken"],
      ["INS-BOVEN", "Bovenromp en antennezones visueel inspecteren"],
      ["NDT-BOVEN", "Bovenrompnaad ultrasoon inspecteren"],
      ["HER-BOVEN", "Afdichting van bovenromppaneel vernieuwen"],
      ["SYS-ANT", "Antenneverbinding controleren"],
      ["AFR-BOVEN", "Toegang bovenromp sluiten en aftekenen"],
    ],
  },
  {
    name: "Vleugel Links",
    tasks: [
      ["INK-VL", "Toegang tot linker vleugel vrijmaken"],
      ["INS-VL", "Linker vleugelpanelen visueel inspecteren"],
      ["NDT-VL", "Linker vleugelbevestiging met wervelstroom inspecteren"],
      ["HER-VL", "Beschermlaag van linker vleugelpaneel bijwerken"],
      ["SYS-FLAP-L", "Linker flapstandindicatie functioneel testen"],
      ["AFR-VL", "Linker vleugelpanelen sluiten en aftekenen"],
    ],
  },
  {
    name: "Vleugel Rechts",
    tasks: [
      ["INK-VR", "Toegang tot rechter vleugel vrijmaken"],
      ["INS-VR", "Rechter vleugelpanelen visueel inspecteren"],
      ["NDT-VR", "Rechter paneelbevestiging met wervelstroom inspecteren"],
      ["HER-VR", "Rechter vleugelpaneel en bevestigers vervangen"],
      ["SYS-FLAP-R", "Rechter flapstandindicatie functioneel testen"],
      ["AFR-VR", "Rechter vleugelpanelen sluiten en aftekenen"],
    ],
  },
  {
    name: "Cockpit",
    tasks: [
      ["INK-COCKPIT", "Cockpit voorbereiden voor onderhoud"],
      ["INS-DISPLAY", "Instrumentpanelen visueel inspecteren"],
      ["INS-BEKABELING", "Kabelbevestiging achter instrumenten inspecteren"],
      ["HER-COCKPIT", "Beschadigde kabelklem vervangen"],
      ["SYS-WAARSCHUWING", "Waarschuwingsindicaties functioneel testen"],
      ["AFR-COCKPIT", "Cockpitpanelen sluiten en aftekenen"],
    ],
  },
  {
    name: "Landingsgestel",
    tasks: [
      ["INK-GESTEL", "Werkzone bij het landingsgestel voorbereiden"],
      ["INS-GESTEL", "Landingsgestel en wielbak visueel inspecteren"],
      ["NDT-GESTEL", "Bevestigingsbeugels in wielbak inspecteren"],
      ["HER-GESTEL", "Leidingsteun in wielbak vervangen"],
      ["SYS-GESTEL", "Standindicatie van het landingsgestel testen"],
      ["AFR-GESTEL", "Wielbak en werkzone gereedmelden"],
    ],
  },
] as const;

interface Card {
  id: string;
  taskCode: string;
  title: string;
  phase: string;
  area: string;
  critical: boolean;
  start: number;
  duration: number;
  predecessors: number[];
}

interface Review {
  shift: number;
  reason: string;
  relatedCardId: string;
}

function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function formatShift(startDate: string, shift: number): string {
  const start = Date.parse(`${startDate}T06:00:00+01:00`);
  const local = new Date(start + (shift - 1) * SHIFT_MS + OFFSET_MS);
  return `${local.toISOString().slice(0, 19)}+01:00`;
}

function planCards(checkId: string, random: () => number): Card[] {
  const cards: Card[] = [];
  const criticalDurations = [1, 2, 2, 3, 2, 1];
  const areaOrder = AREAS.map((_, index) => index);
  const finishOrder = [...areaOrder.slice(1), 0];
  for (const [step, phase] of PHASES.entries()) {
    const isFinish = step === PHASES.length - 1;
    for (const areaIndex of isFinish ? finishOrder : areaOrder) {
      const area = AREAS[areaIndex];
      const critical = areaIndex === 0;
      const predecessors = step === 0
        ? (critical ? [] : [0])
        : [(step - 1) * AREAS.length + areaIndex];

      // The combined leak check needs the upper fuselage and right wing repairs.
      if (critical && step === 4) predecessors.push(3 * AREAS.length + 1, 3 * AREAS.length + 3);
      // Release is the common finish. The lower fuselage chain controls its start.
      if (critical && isFinish) {
        predecessors.push(...finishOrder.slice(0, -1).map((_, index) => step * AREAS.length + index));
      }

      const duration = critical ? criticalDurations[step] : 1 + Number(step === 3 && random() < 0.5);
      const accessGap = Number(!critical && step === 2 && random() < 0.5);
      const earliest = predecessors.reduce((start, predIndex) => {
        const pred = cards[predIndex];
        assert(pred, `${checkId} has a non-topological predecessor at index ${predIndex}`);
        return Math.max(start, pred.start + pred.duration);
      }, 1);
      const [taskCode, title] = area.tasks[step];
      cards.push({
        id: `${checkId}-C${String(cards.length + 1).padStart(2, "0")}`,
        taskCode,
        title,
        phase,
        area: area.name,
        critical,
        start: earliest + accessGap,
        duration,
        predecessors,
      });
    }
  }
  return cards;
}

function reviewCards(cards: Card[], random: () => number): Review[] {
  let reviews = cards.map(({ start }): Review => ({ shift: start, reason: "planning akkoord", relatedCardId: "" }));
  const candidates = cards.map((card, index) => {
    const ndt = card.taskCode.startsWith("NDT-");
    const repair = card.phase === "Herstel";
    const systems = card.phase === "Systemen & Test";
    return {
      index,
      priority: 3 * Number(ndt || repair || systems) + 1.5 * Number(card.critical)
        + 0.7 * card.predecessors.length + 5 * random(),
      delay: random() < 0.25 ? 2 : 1,
      reason: repair ? "materiaal vertraagd" : systems ? "capaciteit werkgebied" : "toegang tot werkgebied",
    };
  }).sort((a, b) => b.priority - a.priority || a.index - b.index);

  const targetMoved = Math.round(cards.length / 3);
  for (const { index, delay, reason } of candidates) {
    if (reviews[index].shift > cards[index].start) continue;

    // Try the delay and propagate it forward. Reject it if the full change exceeds the label budget.
    const proposal = [...reviews];
    proposal[index] = { shift: cards[index].start + delay, reason, relatedCardId: "" };
    for (let successor = index + 1; successor < cards.length; successor++) {
      for (const predecessor of cards[successor].predecessors) {
        const predEnd = proposal[predecessor].shift + cards[predecessor].duration;
        if (predEnd > proposal[successor].shift) {
          proposal[successor] = {
            shift: predEnd,
            reason: "volgorde voorganger",
            relatedCardId: cards[predecessor].id,
          };
        }
      }
    }
    const moved = proposal.filter(({ shift }, i) => shift > cards[i].start).length;
    if (moved <= targetMoved) reviews = proposal;
    if (moved === targetMoved) break;
  }
  assert.equal(reviews.filter(({ shift }, i) => shift > cards[i].start).length, targetMoved);
  return reviews;
}

type CsvRow = (string | number)[];

function csv(fields: string[], data: CsvRow[]): string {
  return Papa.unparse({ fields, data }, { newline: "\n" }) + "\n";
}

export function generateDataset() {
  const random = createRandom(SEED);
  const cardRows: CsvRow[] = [];
  const depRows: CsvRow[] = [];
  const reviewRows: CsvRow[] = [];
  let moved = 0;
  for (const [checkIndex, [startDate, aircraft]] of CHECKS.entries()) {
    const checkId = `SYN-2026-${String(checkIndex + 1).padStart(2, "0")}`;
    const status = checkIndex === CHECKS.length - 1 ? "in_progress" : "finalized";
    const cards = planCards(checkId, random);
    const reviews = reviewCards(cards, random);
    for (const [index, card] of cards.entries()) {
      const review = reviews[index];
      for (const predIndex of card.predecessors) {
        const pred = cards[predIndex];
        const edge = `${pred.id} -> ${card.id}`;
        assert(card.start >= pred.start + pred.duration, `Invalid provisional dependency: ${edge}`);
        assert(review.shift >= reviews[predIndex].shift + pred.duration, `Invalid lead review dependency: ${edge}`);
        depRows.push([checkId, pred.id, card.id, "planning"]);
      }
      cardRows.push([
        checkId, `${aircraft} | Synthetische C-check`, startDate, card.id, card.taskCode, card.title,
        card.phase, card.area, formatShift(startDate, card.start), formatShift(startDate, card.start + card.duration),
        Number(card.critical), `BASE-${checkId}`, "",
      ]);
      reviewRows.push([
        `REV-${card.id}`, checkId, card.id, card.start, review.shift, review.reason, review.relatedCardId, status,
      ]);
      moved += Number(review.shift > card.start);
    }
  }

  return {
    files: {
      "voorlopige_taakkaarten.csv": csv([
        "check_id", "check_name", "start_date", "card_id", "task_code", "title", "phase", "work_area",
        "planned_start", "planned_end", "is_critical_path", "base_plan_id", "simulation_variant",
      ], cardRows),
      "voorlopige_afhankelijkheden.csv": csv([
        "check_id", "predecessor_card_id", "successor_card_id", "origin",
      ], depRows),
      "leadreview_aanpassingen.csv": csv([
        "review_id", "check_id", "card_id", "old_shift", "new_shift", "reason", "related_card_id", "status",
      ], reviewRows),
    },
    summary: { checks: CHECKS.length, cards: cardRows.length, dependencies: depRows.length, reviews: reviewRows.length, moved },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { files, summary } = generateDataset();
  const output = new URL("../data/generated/", import.meta.url);
  mkdirSync(output, { recursive: true });
  for (const [filename, contents] of Object.entries(files)) {
    writeFileSync(new URL(filename, output), contents, "utf8");
  }
  const { checks, cards, dependencies, reviews, moved } = summary;
  console.log(`Seed ${SEED}: ${checks} checks (5 finalized, 1 in progress), ${cards} cards, ${dependencies} dependencies, ${reviews} reviews (${moved} moved).`);
}
