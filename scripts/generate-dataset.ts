import { strict as assert } from "node:assert";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Papa from "papaparse";

const SEED = 2026;
const SHIFT_MS = 8 * 60 * 60 * 1000;
const OFFSET_MS = 60 * 60 * 1000;
const TOTAL_SHIFTS = 60; // 20 dagen x 3 shifts
const CARDS_PER_CHECK = 2400;
const TRAINING_ROWS = 35_000;

const CHECKS = [
  ["SYN-2026-01", "2026-01-05", "B737-800 | C2-Check Hangar 14"],
  ["SYN-2026-02", "2026-03-02", "B787-9 | C04-Check Hangar 14"],
  ["SYN-2026-03", "2026-05-04", "A320neo | C1-Check Hangar 14"],
] as const;

const DISCIPLINES = [
  {
    name: "Langs",
    weight: 0.22,
    areas: [
      { area: "Romp Onder", ata: "100", skill: "B1" },
      { area: "Romp Boven", ata: "100", skill: "B1" },
      { area: "Vrachtruim Voor/Achter", ata: "100", skill: "B1" },
      { area: "Staart & Kielvlak", ata: "300", skill: "B1" },
    ],
    templates: [
      ["INK-L", "Inkomend", "Any", "Toegangspaneel en rompzone vrijmaken"],
      ["INS-L", "Inspectie", "Any", "Rompspanten en stringers visueel inspecteren"],
      ["HER-L", "Herstel", "Power-Off", "Afdichting en drukspant herstellen"],
      ["SYS-L", "Systemen & Test", "Power-On", "Drukcabine lektest en kleppen testen"],
      ["AFR-L", "Afronding", "Any", "Romppanelen sluiten en borgen"],
    ],
  },
  {
    name: "Dwars",
    weight: 0.22,
    areas: [
      { area: "Vleugel Links", ata: "500", skill: "B1" },
      { area: "Vleugel Rechts", ata: "600", skill: "B1" },
      { area: "Landingsgestel", ata: "700", skill: "B1" },
      { area: "Motoren & Pylons", ata: "400", skill: "B1" },
    ],
    templates: [
      ["INK-D", "Inkomend", "Any", "Vleugel- en wielbaktoegang openen"],
      ["INS-D", "Inspectie", "Any", "Flaptracks en actuators inspecteren"],
      ["HER-D", "Herstel", "Power-Off", "Hydrauliekleiding en pakking vervangen"],
      ["SYS-D", "Systemen & Test", "Power-On", "Gear swing en flapfunctietest uitvoeren"],
      ["AFR-D", "Afronding", "Any", "Vleugelpanelen sluiten en aftekenen"],
    ],
  },
  {
    name: "Cockpit",
    weight: 0.12,
    areas: [
      { area: "Cockpit Voor", ata: "200", skill: "B2" },
      { area: "Pedestal & Overhead", ata: "200", skill: "B2" },
      { area: "Avionics Bay", ata: "100", skill: "B2" },
    ],
    templates: [
      ["INK-C", "Inkomend", "Power-Off", "Cockpitstoelen en panelen uitbouwen"],
      ["INS-C", "Inspectie", "Power-Off", "Instrumenten en schakelaars inspecteren"],
      ["HER-C", "Herstel", "Power-Off", "Display-unit en bedrading vervangen"],
      ["SYS-C", "Systemen & Test", "Power-On", "Avionics BITE-test en waarschuwingen testen"],
      ["AFR-C", "Afronding", "Any", "Cockpit inbouwen en CRS voorbereiden"],
    ],
  },
  {
    name: "Elektro",
    weight: 0.16,
    areas: [
      { area: "E&E Bay", ata: "100", skill: "B2" },
      { area: "Antennes & Radome", ata: "200", skill: "B2" },
      { area: "Vleugelbekabeling", ata: "500", skill: "B2" },
    ],
    templates: [
      ["INK-E", "Inkomend", "Power-Off", "Stroomcircuits isoleren en taggen"],
      ["INS-E", "Inspectie", "Power-Off", "Kabelbomen en connectoren op schavielen controleren"],
      ["HER-E", "Herstel", "Power-Off", "Beschadigde coax- of voedingskabel vervangen"],
      ["SYS-E", "Systemen & Test", "Power-On", "Bus-overname en grondstroomtest uitvoeren"],
      ["AFR-E", "Afronding", "Power-Off", "E&E-luiken sluiten en aardingsstrip borgen"],
    ],
  },
  {
    name: "Metaal",
    weight: 0.16,
    areas: [
      { area: "Romphuid & Doublers", ata: "100", skill: "Metaal" },
      { area: "Vleugelwortel & Spar", ata: "500", skill: "NDT" },
      { area: "Deursponning & Cargo", ata: "100", skill: "Metaal" },
    ],
    templates: [
      ["INK-M", "Inkomend", "Any", "Verfstrippen en structuurzone reinigen"],
      ["NDT-M", "Inspectie", "Any", "Wervelstroom- en ultrasoon NDT-inspectie"],
      ["HER-M", "Herstel", "Power-Off", "Corrosie uitslijpen en plaatwerk-doubler klinken"],
      ["MOD-M", "Modificatie", "Power-Off", "Service Bulletin structuurversterking inbouwen"],
      ["AFR-M", "Afronding", "Any", "Primer, sealant en laklaag afwerken"],
    ],
  },
  {
    name: "Cabine",
    weight: 0.12,
    areas: [
      { area: "Cabine Voor", ata: "200", skill: "Cabine" },
      { area: "Cabine Midden", ata: "200", skill: "Cabine" },
      { area: "Galleys & Lavatories", ata: "200", skill: "Cabine" },
    ],
    templates: [
      ["INK-K", "Inkomend", "Any", "Stoelen, tapijt en zijpanelen demonteren"],
      ["INS-K", "Inspectie", "Any", "Vloerbalken en nooduitgangen inspecteren"],
      ["HER-K", "Herstel", "Any", "Galley-leidingen en stoelrails herstellen"],
      ["SYS-K", "Systemen & Test", "Power-On", "IFE, cabineverlichting en PA-systeem testen"],
      ["AFR-K", "Afronding", "Any", "Cabine-interieur terugbouwen en eindcontrole"],
    ],
  },
] as const;

type BackboneTask = readonly [
  discipline: (typeof DISCIPLINES)[number]["name"],
  areaIndex: number,
  durationShifts: number,
  title: string,
];

const BACKBONE_PHASES: Array<{ phase: string; powerState: string; tasks: BackboneTask[] }> = [
  { phase: "Inkomend", powerState: "Power-Off", tasks: [
    ["Langs", 0, 1, "Vliegtuig innemen, positioneren en op blokken zetten"],
    ["Elektro", 0, 1, "Grondstroom ontkoppelen en werkzones elektrisch veiligstellen"],
    ["Dwars", 2, 1, "Hydraulische druk aflaten en landingsgestel borgen"],
    ["Cabine", 1, 2, "Stoelrijen en vloerpanelen boven het inspectiegebied uitbouwen"],
    ["Langs", 2, 2, "Vrachtruimbekleding en toegangspanelen verwijderen"],
    ["Metaal", 1, 1, "Vleugelwortel reinigen en coating rond inspectiepunten verwijderen"],
  ] },
  { phase: "Inspectie", powerState: "Power-Off", tasks: [
    ["Langs", 2, 1, "Vrachtruimspanten en vloerliggers visueel inspecteren"],
    ["Cabine", 1, 1, "Corrosie aan stoelrails en vloeraansluitingen in kaart brengen"],
    ["Metaal", 0, 2, "Rompbeplating ultrasoon meten en corrosiegrenzen vastleggen"],
    ["Dwars", 0, 2, "Vleugelwortelverbinding en linker flaptracks inspecteren"],
    ["Metaal", 1, 2, "Bevestigingsgaten bij de vleugelwortel met wervelstroom inspecteren"],
    ["Elektro", 2, 2, "Bekabeling in de geopende vleugelwortel op schavielen inspecteren"],
    ["Cockpit", 2, 1, "Avionica-aansluitingen op vocht en losse pennen controleren"],
    ["Metaal", 1, 1, "Meetresultaten met herstelgrenzen vergelijken en werkpakket vrijgeven"],
  ] },
  { phase: "Herstel", powerState: "Power-Off", tasks: [
    ["Metaal", 0, 2, "Aangetaste rompbeplating uitslijpen en resterende dikte meten"],
    ["Langs", 2, 2, "Aangetaste vloerligger verwijderen en aansluitvlakken voorbereiden"],
    ["Metaal", 0, 2, "Reparatieplaat passen, boren en vastklinken"],
    ["Metaal", 1, 2, "Beschadigde bevestigingen aan de vleugelwortel vervangen"],
    ["Dwars", 0, 2, "Hydrauliekleiding bij de vleugelwortel vervangen en ondersteunen"],
    ["Elektro", 2, 2, "Beschadigde kabelsectie vervangen en continuïteit meten"],
    ["Cabine", 1, 2, "Vloerligger en stoelrails monteren en uitlijnen"],
    ["Cockpit", 2, 1, "Avionica-connector herbedraden en penbezetting controleren"],
    ["Metaal", 0, 1, "Constructieherstel onafhankelijk inspecteren en aftekenen"],
  ] },
  { phase: "Modificatie", powerState: "Power-Off", tasks: [
    ["Metaal", 1, 2, "Versterkingsbeugels uit het servicebulletin bij de vleugelwortel monteren"],
    ["Elektro", 2, 2, "Kabelklemmen verplaatsen en bedrading langs de versterking omleggen"],
    ["Langs", 0, 2, "Herstelde constructie afdichten en uitharding controleren"],
    ["Elektro", 2, 1, "Aardverbindingen en isolatieweerstand na modificatie meten"],
    ["Dwars", 0, 1, "Afstand tussen kabelboom, hydrauliekleiding en bewegende delen controleren"],
  ] },
  { phase: "Systemen & Test", powerState: "Power-On", tasks: [
    ["Elektro", 0, 1, "Grondstroom aansluiten en elektrische busovername testen"],
    ["Dwars", 0, 2, "Hydrauliekcircuit op druk brengen en op lekkage testen"],
    ["Dwars", 2, 2, "Landingsgestel intrekken en flapfuncties onder hydraulische druk testen"],
    ["Cockpit", 0, 1, "Standmeldingen en waarschuwingen voor landingsgestel en flaps testen"],
    ["Cabine", 1, 1, "Noodverlichting en omroepinstallatie functioneel testen"],
    ["Langs", 0, 2, "Drukcabine op lekkage testen en meetwaarden vastleggen"],
    ["Elektro", 0, 1, "Testresultaten vastleggen en installaties veiligstellen voor sluiting"],
  ] },
  { phase: "Afronding", powerState: "Any", tasks: [
    ["Cabine", 1, 2, "Vloerpanelen, stoelen en cabinebekleding terugplaatsen"],
    ["Dwars", 0, 1, "Vleugeltoegang sluiten en paneelbevestigingen aftekenen"],
    ["Langs", 2, 1, "Vrachtruimbekleding sluiten en gereedschapscontrole afronden"],
    ["Metaal", 0, 1, "Oppervlakteafwerking en zichtbare herstelzones eindinspecteren"],
    ["Cockpit", 0, 1, "Werkpakket op volledigheid controleren en vrijgave voor aflevering vastleggen"],
  ] },
];

const BACKBONE = BACKBONE_PHASES.flatMap(({ phase, powerState, tasks }) =>
  tasks.map(([discipline, areaIndex, durationShifts, title]) => ({
    phase,
    powerState,
    discipline: DISCIPLINES.find((item) => item.name === discipline)!,
    areaIndex,
    durationShifts,
    title,
  })),
);

type Rng = () => number;

function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: Rng, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)];
}

function shiftIso(startDate: string, shiftIndex: number): string {
  const baseMs = Date.parse(`${startDate}T05:00:00Z`);
  const d = new Date(baseMs + (shiftIndex - 1) * SHIFT_MS + OFFSET_MS);
  return `${d.toISOString().slice(0, 19)}+01:00`;
}

function phaseWindow(phase: string): [number, number] {
  switch (phase) {
    case "Inkomend":
      return [1, 10];
    case "Inspectie":
      return [7, 26];
    case "Herstel":
      return [20, 44];
    case "Modificatie":
      return [24, 46];
    case "Systemen & Test":
      return [42, 54];
    case "Afronding":
    default:
      return [52, 60];
  }
}

function pickDiscipline(rng: Rng) {
  const r = rng();
  let acc = 0;
  for (const d of DISCIPLINES) {
    acc += d.weight;
    if (r <= acc) return d;
  }
  return DISCIPLINES[0];
}

function computeRiskAndOutcome(
  rng: Rng,
  f: {
    phase: string;
    discipline: string;
    taskType: string;
    estimatedHours: number;
    requiredSkill: string;
    powerState: string;
    materialStatus: string;
    isCriticalPath: boolean;
    predecessorCount: number;
  },
): { moved: boolean; delta: number; reason: string } {
  let score = -2.15;
  if (f.materialStatus === "Tekort") score += 2.65;
  else if (f.materialStatus === "Besteld") score += 0.95;

  if (f.taskType === "Non-Routine") score += 1.45;
  if (f.discipline === "Metaal" && (f.phase === "Inspectie" || f.phase === "Herstel")) score += 0.75;
  if (f.discipline === "Elektro" && f.powerState === "Power-On") score += 0.7;
  if (f.requiredSkill === "NDT" || f.requiredSkill === "B2") score += 0.45;
  if (f.estimatedHours >= 8) score += 0.65;
  if (f.predecessorCount >= 2) score += 0.55;
  if (f.isCriticalPath && f.materialStatus === "Beschikbaar" && f.taskType === "Routine") score -= 0.75;

  const prob = 1 / (1 + Math.exp(-score));
  const moved = rng() < prob;
  if (!moved) {
    return { moved: false, delta: 0, reason: "Uitgevoerd volgens basisplanning" };
  }

  let delta = 1;
  if (f.materialStatus === "Tekort") delta = 2 + Math.floor(rng() * 3);
  else if (f.taskType === "Non-Routine" && f.estimatedHours >= 6) delta = 2 + Math.floor(rng() * 2);
  else if (prob > 0.7) delta = 2;

  let reason = "Uitloop door afstemming op de vloer";
  if (f.materialStatus === "Tekort") reason = "Wachten op onderdeel (materiaaltekort SAP/Maintenix)";
  else if (f.materialStatus === "Besteld") reason = "Onderdeel vertraagd binnengekomen";
  else if (f.taskType === "Non-Routine") reason = "Non-routine bevinding vereist extra bewerking";
  else if (f.powerState === "Power-On") reason = "Wachten op vrijgave Power-On venster";
  else if (f.requiredSkill === "NDT" || f.requiredSkill === "B2") reason = "Beperkte beschikbaarheid specialistische bevoegdheid (MINT)";
  else if (f.predecessorCount >= 2) reason = "Wachten op afronding voorgaande afhankelijkheid";

  return { moved: true, delta, reason };
}

export function generateDataset() {
  const rng = mulberry32(SEED);
  const cardRows: Record<string, string | number>[] = [];
  const depRows: Record<string, string | number>[] = [];
  const reviewRows: Record<string, string | number>[] = [];

  for (const [checkId, startDate, checkName] of CHECKS) {
    const basePlanId = `BASE-${checkId}`;
    const generatedCards: Array<{
      cardId: string;
      discipline: string;
      startShift: number;
      endShift: number;
      isCriticalPath: boolean;
    }> = [];
    let nextBackboneShift = 1;

    for (let i = 1; i <= CARDS_PER_CHECK; i++) {
      const backboneTask = BACKBONE[i - 1];
      const disc = backboneTask?.discipline ?? pickDiscipline(rng);
      const areaInfo = backboneTask ? disc.areas[backboneTask.areaIndex] : pick(rng, disc.areas);
      const [prefix, phase, powerState, baseTitle] = backboneTask
        ? ["CP", backboneTask.phase, backboneTask.powerState, backboneTask.title]
        : pick(rng, disc.templates);

      const isCriticalPath = backboneTask !== undefined;
      const isNrc = !isCriticalPath && phase !== "Inkomend" && phase !== "Afronding" && rng() < 0.18;
      const taskType = isNrc ? "Non-Routine" : "Routine";
      let hours: number;
      if (backboneTask) {
        hours = (backboneTask.durationShifts - 1) * 8 + 5.5 + rng() * 2;
      } else {
        hours = isNrc ? 2 + rng() * 10 : 1.5 + rng() * 6.5;
      }
      const estimatedHours = Number(hours.toFixed(1));
      const durShifts = backboneTask?.durationShifts ?? (estimatedHours > 8 ? 2 : 1);
      let startShift = nextBackboneShift;
      if (backboneTask) {
        nextBackboneShift += durShifts;
      } else {
        const [phaseStart, phaseEnd] = phaseWindow(phase);
        const firstShift = Math.max(2, phaseStart);
        const lastShift = Math.min(phaseEnd, TOTAL_SHIFTS - 1 - durShifts);
        startShift = firstShift + Math.floor(rng() * (lastShift - firstShift + 1));
      }
      const endShift = startShift + durShifts - 1;
      const headcount = estimatedHours >= 7 || rng() < 0.2 ? 2 : 1;
      const matRoll = rng();
      const materialStatus = matRoll < 0.06 ? "Tekort" : matRoll < 0.17 ? "Besteld" : "Beschikbaar";

      const cardId = `${checkId}-C${String(i).padStart(4, "0")}`;
      const taskCode = `${isNrc ? "NRC" : prefix}-${areaInfo.ata}-${String((i % 899) + 100)}`;
      const title = isNrc
        ? `[NRC] Aanvullend herstel ${areaInfo.area.toLowerCase()} (${baseTitle.toLowerCase()})`
        : `${baseTitle} — ${areaInfo.area}`;

      cardRows.push({
        check_id: checkId,
        check_name: checkName,
        start_date: startDate,
        card_id: cardId,
        task_code: taskCode,
        title,
        phase,
        work_area: areaInfo.area,
        discipline: disc.name,
        ata_zone: areaInfo.ata,
        task_type: taskType,
        estimated_hours: estimatedHours,
        headcount,
        required_skill: areaInfo.skill,
        power_state: powerState,
        material_status: materialStatus,
        planned_start: shiftIso(startDate, startShift),
        planned_end: shiftIso(startDate, endShift + 1),
        is_critical_path: isCriticalPath ? 1 : 0,
        base_plan_id: basePlanId,
        simulation_variant: "hangar14_v1",
      });

      generatedCards.push({
        cardId,
        discipline: disc.name,
        startShift,
        endShift,
        isCriticalPath,
      });
    }
    assert.equal(nextBackboneShift, TOTAL_SHIFTS + 1);

    // Bouw ~1.400 acyclische afhankelijkheden (predecessor.endShift < successor.startShift)
    const byShift = new Map<number, typeof generatedCards>();
    for (const c of generatedCards) {
      const bucket = byShift.get(c.startShift) ?? [];
      bucket.push(c);
      byShift.set(c.startShift, bucket);
    }

    const seenEdge = new Set<string>();
    for (let index = 1; index < BACKBONE.length; index++) {
      const pred = generatedCards[index - 1];
      const succ = generatedCards[index];
      seenEdge.add(`${pred.cardId}->${succ.cardId}`);
      depRows.push({
        check_id: checkId,
        predecessor_card_id: pred.cardId,
        successor_card_id: succ.cardId,
        origin: "critical_path",
      });
    }

    const targetDeps = 1400;
    let attempts = 0;
    while (seenEdge.size < targetDeps && attempts < 12000) {
      attempts++;
      const pred = generatedCards[Math.floor(rng() * generatedCards.length)];
      const nextShift = pred.endShift + 1 + Math.floor(rng() * 4);
      const candidates = (byShift.get(nextShift) ?? []).filter((succ) => {
        if (pred.isCriticalPath && succ.isCriticalPath) return false;
        // Leave at least one free shift wherever parallel work joins or leaves the backbone.
        return (!pred.isCriticalPath && !succ.isCriticalPath) || succ.startShift > pred.endShift + 1;
      });
      if (candidates.length === 0) continue;
      // Kies bij voorkeur dezelfde discipline of een logische vervolgstap
      const sameDisc = candidates.filter((c) => c.discipline === pred.discipline);
      const succ = sameDisc.length > 0 && rng() < 0.75 ? pick(rng, sameDisc) : pick(rng, candidates);
      const key = `${pred.cardId}->${succ.cardId}`;
      if (seenEdge.has(key)) continue;
      seenEdge.add(key);
      depRows.push({
        check_id: checkId,
        predecessor_card_id: pred.cardId,
        successor_card_id: succ.cardId,
        origin: "planning",
      });
    }
    assert.equal(seenEdge.size, targetDeps);
  }

  // Genereer 35.000 historische lead-trainingsrijen (15 historische C-checks uit 2025)
  for (let idx = 1; idx <= TRAINING_ROWS; idx++) {
    const histCheckNum = ((idx - 1) % 15) + 1;
    const histCheckId = `HIST-2025-${String(histCheckNum).padStart(2, "0")}`;
    const disc = pickDiscipline(rng);
    const areaInfo = pick(rng, disc.areas);
    const tmpl = pick(rng, disc.templates);
    const [prefix, phase, powerState] = tmpl;
    const [minS, maxS] = phaseWindow(phase);
    const isNrc = phase !== "Inkomend" && phase !== "Afronding" && rng() < 0.22;
    const taskType = isNrc ? "Non-Routine" : "Routine";
    const estimatedHours = Number((isNrc ? 2 + rng() * 10 : 1.5 + rng() * 6.5).toFixed(1));
    const durationShifts = estimatedHours > 8 ? 2 : 1;
    const headcount = estimatedHours >= 7 || rng() < 0.2 ? 2 : 1;
    const matRoll = rng();
    const materialStatus = matRoll < 0.08 ? "Tekort" : matRoll < 0.2 ? "Besteld" : "Beschikbaar";
    const isCriticalPath = (disc.name === "Langs" || disc.name === "Dwars" || disc.name === "Metaal") && rng() < 0.15;
    const predecessorCount = Math.floor(rng() * 4);
    const successorCount = Math.floor(rng() * 4);
    const oldShift = minS + Math.floor(rng() * (maxS - minS + 1));

    const outcome = computeRiskAndOutcome(rng, {
      phase,
      discipline: disc.name,
      taskType,
      estimatedHours,
      requiredSkill: areaInfo.skill,
      powerState,
      materialStatus,
      isCriticalPath,
      predecessorCount,
    });

    reviewRows.push({
      review_id: `REV-H-${String(idx).padStart(6, "0")}`,
      check_id: histCheckId,
      card_id: `${histCheckId}-C${String(((idx - 1) % 2400) + 1).padStart(4, "0")}`,
      task_code: `${isNrc ? "NRC" : prefix}-${areaInfo.ata}-${String((idx % 899) + 100)}`,
      phase,
      discipline: disc.name,
      work_area: areaInfo.area,
      ata_zone: areaInfo.ata,
      task_type: taskType,
      estimated_hours: estimatedHours,
      headcount,
      required_skill: areaInfo.skill,
      power_state: powerState,
      material_status: materialStatus,
      is_critical_path: isCriticalPath ? 1 : 0,
      duration_shifts: durationShifts,
      predecessor_count: predecessorCount,
      successor_count: successorCount,
      old_shift: oldShift,
      new_shift: oldShift + outcome.delta,
      reason: outcome.reason,
      related_card_id: "",
      status: "finalized",
    });
  }

  return { cardRows, depRows, reviewRows };
}

function main() {
  const { cardRows, depRows, reviewRows } = generateDataset();
  assert.equal(cardRows.length, CHECKS.length * CARDS_PER_CHECK);
  assert.equal(reviewRows.length, TRAINING_ROWS);

  const outDir = resolve(fileURLToPath(new URL("../data/generated", import.meta.url)));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "voorlopige_taakkaarten.csv"), `${Papa.unparse(cardRows)}\n`, "utf8");
  writeFileSync(resolve(outDir, "voorlopige_afhankelijkheden.csv"), `${Papa.unparse(depRows)}\n`, "utf8");
  writeFileSync(resolve(outDir, "leadreview_aanpassingen.csv"), `${Papa.unparse(reviewRows)}\n`, "utf8");

  console.log(
    `Generated Hangar 14 dataset: ${cardRows.length} cards (${CHECKS.length} checks), ${depRows.length} dependencies, ${reviewRows.length} ML training rows`,
  );
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) main();
