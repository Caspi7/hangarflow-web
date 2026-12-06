import { useMemo, useRef, useState, type CSSProperties } from "react";
import type { CriticalPathSummary } from "../../shared/criticalPath.ts";
import type { BoardCardView, Dependency } from "../../shared/types.ts";
import { FluentIcon } from "./FluentIcon.tsx";

interface GanttChartProps {
  cards: BoardCardView[];
  dependencies: Dependency[];
  cpm: CriticalPathSummary;
  modelMovedCardIds: Set<string>;
  selectedCardId: string | null;
  onSelectCard: (cardId: string) => void;
}

const PHASE_ORDER = ["Inkomend", "Inspectie", "Herstel", "Modificatie", "Systemen & Test", "Afronding"];
const SHIFTS = [
  { code: "V", name: "Vroeg" },
  { code: "L", name: "Laat" },
  { code: "N", name: "Nacht" },
];
const DEFAULT_ZOOM = 24;
const MIN_ZOOM = 14;
const MAX_ZOOM = 44;
const PHASE_LIMIT = 35;
const ROW_HEIGHT = 34;
const BAR_HEIGHT = 18;
const LEFT_GUTTER = 18;
const DELIVERY_STRIP_HEIGHT = 24;

interface GanttTask {
  card: BoardCardView;
  start: number;
  finish: number;
  lateFinish: number;
  slack: number;
  critical: boolean;
  modelMoved: boolean;
}

interface GanttPhase {
  name: string;
  tasks: GanttTask[];
  total: number;
  criticalCount: number;
  canShowAll: boolean;
  start: number;
  finish: number;
  milestoneId: string | undefined;
}

type GanttRow =
  | { kind: "phase"; phase: GanttPhase; y: number }
  | { kind: "task"; task: GanttTask; milestone: boolean; y: number };

function dependencyPath(x1: number, y1: number, x2: number, y2: number) {
  const radius = 6;
  const middleX = (x1 + x2) / 2;
  const exitY = y1 + Math.sign(y2 - y1) * ROW_HEIGHT / 2;
  const elbow = x2 - x1 >= radius * 2
    ? `H ${middleX} V ${y2}`
    : `H ${x1 + radius} V ${exitY} H ${x2 - radius} V ${y2}`;
  return `M ${x1} ${y1} ${elbow} H ${x2} m -4 -3 l 4 3 -4 3`;
}

function GanttLegend() {
  const items = [
    ["standard", "Standaard"],
    ["critical", "Kritiek pad (rode rand)"],
    ["model", "Model verplaatst (paars)"],
    ["slack", "Speling"],
    ["nrc", "Non-routine (+)"],
    ["milestone", "Milestone (◆)"],
    ["delivery", "Oplevering"],
  ];

  return (
    <ul className="gantt-legend" aria-label="Legenda">
      {items.map(([type, label]) => (
        <li key={type}>
          <span className={`gantt-key gantt-key-${type}`} aria-hidden="true">
            {type === "nrc" ? "+" : type === "milestone" ? "◆" : ""}
          </span>
          {label}
        </li>
      ))}
    </ul>
  );
}

export function GanttChart({
  cards,
  dependencies,
  cpm,
  modelMovedCardIds,
  selectedCardId,
  onSelectCard,
}: GanttChartProps) {
  const [focused, setFocused] = useState(false);
  const [pixelsPerShift, setPixelsPerShift] = useState(DEFAULT_ZOOM);
  const [collapsedPhases, setCollapsedPhases] = useState<Set<string>>(() => new Set());
  const [uncappedPhases, setUncappedPhases] = useState<Set<string>>(() => new Set());
  const viewportRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);

  const phases = useMemo(() => {
    const groups = new Map<string, GanttTask[]>();
    for (const card of cards) {
      const metric = cpm.byCardId[card.cardId];
      const critical = metric?.isCritical ?? card.isCriticalPath;
      const modelMoved = modelMovedCardIds.has(card.cardId) || Boolean(metric?.isModelMoved);
      const start = metric?.earliestStartShift ?? card.displayedShift;
      const finish = metric?.earliestFinishShift ?? start + card.durationShifts - 1;
      const task = {
        card, start, finish, critical, modelMoved,
        lateFinish: metric?.latestFinishShift ?? finish,
        slack: metric?.slackShifts ?? 0,
      };
      const group = groups.get(card.phase);
      if (group) group.push(task);
      else groups.set(card.phase, [task]);
    }

    const phaseOrder = [...PHASE_ORDER, ...[...groups.keys()]
      .filter((name) => !PHASE_ORDER.includes(name))
      .sort((a, b) => a.localeCompare(b, "nl"))];

    return phaseOrder.flatMap((name): GanttPhase[] => {
      const group = groups.get(name);
      if (!group) return [];
      group.sort((a, b) => a.start - b.start || a.card.taskCode.localeCompare(b.card.taskCode));
      const priorityTasks = group.filter((task) => task.critical || task.modelMoved);
      const criticalCount = priorityTasks.filter((task) => task.critical).length;
      const canShowAll = group.length > Math.max(PHASE_LIMIT, priorityTasks.length);
      let tasks = focused ? priorityTasks : group;
      if (!focused && canShowAll && !uncappedPhases.has(name)) {
        let normalSlots = PHASE_LIMIT - priorityTasks.length;
        tasks = [];
        for (const task of group) {
          if (task.critical || task.modelMoved) {
            tasks.push(task);
          } else if (normalSlots > 0) {
            tasks.push(task);
            normalSlots--;
          }
        }
      }
      if (!tasks.length) return [];

      let start = Infinity;
      let finish = 0;
      let milestone: GanttTask | undefined;
      for (const task of tasks) {
        start = Math.min(start, task.start);
        finish = Math.max(finish, task.finish);
        if (task.critical && (!milestone || task.finish >= milestone.finish)) milestone = task;
      }
      return [{
        name, tasks, total: group.length, criticalCount, canShowAll,
        start, finish, milestoneId: milestone?.card.cardId,
      }];
    });
  }, [cards, cpm.byCardId, focused, modelMovedCardIds, uncappedPhases]);

  const { rows, taskRows } = useMemo(() => {
    const rows: GanttRow[] = [];
    const taskRows = new Map<string, Extract<GanttRow, { kind: "task" }>>();
    for (const phase of phases) {
      rows.push({ kind: "phase", phase, y: DELIVERY_STRIP_HEIGHT + rows.length * ROW_HEIGHT });
      if (collapsedPhases.has(phase.name)) continue;
      for (const task of phase.tasks) {
        const row = {
          kind: "task" as const,
          task,
          milestone: phase.milestoneId === task.card.cardId,
          y: DELIVERY_STRIP_HEIGHT + rows.length * ROW_HEIGHT,
        };
        rows.push(row);
        taskRows.set(task.card.cardId, row);
      }
    }
    return { rows, taskRows };
  }, [phases, collapsedPhases]);

  const connectors = useMemo(() => {
    const edges = new Map<string, { from: string; to: string; selected: boolean }>();
    const addEdge = (from: string, to: string, selected: boolean) => {
      if (from === to || !taskRows.has(from) || !taskRows.has(to)) return;
      edges.set(JSON.stringify([from, to]), { from, to, selected });
    };
    for (let i = 1; i < cpm.criticalChain.length; i++) {
      addEdge(cpm.criticalChain[i - 1].cardId, cpm.criticalChain[i].cardId, false);
    }
    if (selectedCardId && taskRows.has(selectedCardId)) {
      for (const { predecessorCardId, successorCardId } of dependencies) {
        if (selectedCardId === predecessorCardId || selectedCardId === successorCardId) {
          addEdge(predecessorCardId, successorCardId, true);
        }
      }
    }
    return [...edges].sort((a, b) => Number(a[1].selected) - Number(b[1].selected));
  }, [cpm.criticalChain, dependencies, selectedCardId, taskRows]);

  const dayCount = useMemo(() => {
    let lastShift = Math.max(3, cpm.plannedDeliveryShift, cpm.expectedDeliveryShift);
    for (const phase of phases) {
      for (const task of phase.tasks) {
        lastShift = Math.max(lastShift, task.finish, task.lateFinish);
        if (task.card.isMoved || task.modelMoved) {
          lastShift = Math.max(lastShift, task.card.plannedShift + task.card.durationShifts - 1);
        }
      }
    }
    return Math.ceil(lastShift / SHIFTS.length);
  }, [phases, cpm.plannedDeliveryShift, cpm.expectedDeliveryShift]);

  const hasDelivery = cpm.plannedDeliveryShift > 0;
  const hasDelayedForecast = cpm.expectedDeliveryShift > cpm.plannedDeliveryShift;
  const startX = (shift: number) => LEFT_GUTTER + (shift - 1) * pixelsPerShift;
  // CPM finish shifts are inclusive, so their endpoints fall on the next grid boundary.
  const endX = (shift: number) => startX(shift + 1);
  const plannedX = endX(cpm.plannedDeliveryShift);
  const forecastX = endX(cpm.expectedDeliveryShift);
  const plannedLabelOnLeft = hasDelayedForecast && plannedX >= 100;
  const timeWidth = dayCount * SHIFTS.length * pixelsPerShift;
  const plotWidth = LEFT_GUTTER + timeWidth + 232;
  const plotHeight = DELIVERY_STRIP_HEIGHT + rows.length * ROW_HEIGHT;
  const uncappablePhases = phases.filter((phase) => phase.canShowAll);
  const hasCollapsedPhase = phases.some((phase) => collapsedPhases.has(phase.name));
  const showingAllRows = !hasCollapsedPhase && uncappablePhases.every((phase) => uncappedPhases.has(phase.name));

  const togglePhase = (name: string) => {
    setCollapsedPhases((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const togglePhaseLimit = (name: string) => {
    setUncappedPhases((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const toggleAllRows = () => {
    setUncappedPhases(new Set(showingAllRows ? [] : uncappablePhases.map((phase) => phase.name)));
    if (!showingAllRows) setCollapsedPhases(new Set());
  };

  const scrollToDelivery = () => {
    const viewport = viewportRef.current;
    const sidebar = sidebarRef.current;
    if (!viewport || !sidebar) return;
    viewport.scrollTo({
      left: Math.max(0, plannedX - (viewport.clientWidth - sidebar.offsetWidth) / 2),
    });
  };

  return (
    <section className="gantt-shell" aria-label="Gantt (Kritiek pad)">
      <div className="gantt-toolbar">
        <label className="gantt-toggle">
          <input type="checkbox" checked={focused} onChange={(event) => setFocused(event.target.checked)} />
          Alleen kritiek pad &amp; model
        </label>
        <div className="gantt-controls">
          {!focused && (uncappablePhases.length > 0 || hasCollapsedPhase) && (
            <button type="button" className={`btn btn-sm${showingAllRows ? " btn-accent" : ""}`}
              aria-pressed={showingAllRows} onClick={toggleAllRows}>
              Alle rijen
            </button>
          )}
          <div className="gantt-zoom" role="group" aria-label="Tijdlijnzoom">
            <button type="button" className="btn btn-sm" aria-label="Uitzoomen" disabled={pixelsPerShift === MIN_ZOOM}
              onClick={() => setPixelsPerShift((current) => Math.max(MIN_ZOOM, current - 4))}>−</button>
            <output aria-label="Zoomniveau">{Math.round(pixelsPerShift / DEFAULT_ZOOM * 100)}%</output>
            <button type="button" className="btn btn-sm" aria-label="Inzoomen" disabled={pixelsPerShift === MAX_ZOOM}
              onClick={() => setPixelsPerShift((current) => Math.min(MAX_ZOOM, current + 4))}>+</button>
          </div>
          <button type="button" className="btn btn-sm" onClick={scrollToDelivery} disabled={!hasDelivery || !rows.length}>
            Scroll naar oplevering
          </button>
        </div>
      </div>

      {rows.length ? (
        <div className="gantt-viewport" ref={viewportRef} role="region" aria-label="Gantt-tijdlijn" tabIndex={0}
          style={{
            "--gantt-shift-width": `${pixelsPerShift}px`,
            "--gantt-day-width": `${pixelsPerShift * SHIFTS.length}px`,
            "--gantt-row-height": `${ROW_HEIGHT}px`,
            "--gantt-gutter": `${LEFT_GUTTER}px`,
            "--gantt-time-width": `${timeWidth}px`,
            gridTemplateColumns: `min(320px, 52%) ${plotWidth}px`,
          } as CSSProperties}>
          <div className="gantt-header gantt-sidebar-header" ref={sidebarRef}>Fase / Taakkaart</div>
          <div className="gantt-header gantt-timeline-header">
            {Array.from({ length: dayCount }, (_, day) => (
              <div className="gantt-day" key={day}>
                <div className="gantt-day-name">Dag {day + 1}</div>
                <div className="gantt-shifts">
                  {SHIFTS.map(({ code, name }) => <span key={code} title={name} aria-label={name}>{code}</span>)}
                </div>
              </div>
            ))}
          </div>

          <div className="gantt-sidebar" style={{ paddingTop: DELIVERY_STRIP_HEIGHT }}>
            {rows.map((row) => {
              if (row.kind === "phase") {
                const { phase } = row;
                const expanded = !collapsedPhases.has(phase.name);
                const uncapped = uncappedPhases.has(phase.name);
                return (
                  <div key={`phase-${phase.name}`} className="gantt-phase-row">
                    <button type="button" className="gantt-row gantt-phase"
                      aria-expanded={expanded} onClick={() => togglePhase(phase.name)}>
                      <FluentIcon name="arrow-right" size={12} className="gantt-chevron" />
                      <span className="gantt-phase-label">
                        <span className="gantt-row-title" title={phase.name}>{phase.name}</span>
                        <span className="gantt-phase-count">{phase.total} taken ({phase.criticalCount} kritiek)</span>
                      </span>
                    </button>
                    {!focused && expanded && phase.canShowAll && (
                      <button type="button" className="btn btn-sm gantt-phase-limit"
                        aria-label={uncapped ? `Toon minder taken in ${phase.name}` : `Toon alle ${phase.total} taken in ${phase.name}`}
                        onClick={() => togglePhaseLimit(phase.name)}>
                        {uncapped ? "Toon minder" : `Toon alle ${phase.total}`}
                      </button>
                    )}
                  </div>
                );
              }
              const { card, critical, modelMoved } = row.task;
              const status = critical ? "Kritiek pad" : modelMoved ? "Model verplaatst"
                : card.isMoved ? "Verplaatst" : card.isReviewed ? "Beoordeeld" : "Ongewijzigd";
              return (
                <button type="button" key={`task-${card.cardId}`} className="gantt-row gantt-task"
                  aria-pressed={selectedCardId === card.cardId} onClick={() => onSelectCard(card.cardId)}>
                  <span className="gantt-status" title={status} aria-label={status}>
                    {critical ? <FluentIcon name="warning" size={12} tint="danger" />
                      : modelMoved ? <FluentIcon name="model" size={12} tint="imported" />
                      : card.isMoved ? <FluentIcon name="arrow-right" size={12} tint="warning" />
                      : card.isReviewed ? <FluentIcon name="check" size={12} tint="success" />
                      : <span aria-hidden="true">·</span>}
                  </span>
                  <span className="gantt-task-code mono" title={card.taskCode}>{card.taskCode}</span>
                  <span className="gantt-row-title" title={card.title}>{card.title}</span>
                  <span className="gantt-discipline" title={card.discipline}>{card.discipline}</span>
                </button>
              );
            })}
          </div>

          <svg width={plotWidth} height={plotHeight} className="gantt-plot" role="img"
            aria-label="Taakbalken, afhankelijkheden en oplevering">
            {rows.map((row) => (
              <rect key={row.y} y={row.y} width={plotWidth} height={ROW_HEIGHT}
                className={row.kind === "phase" ? "gantt-phase-bg"
                  : row.task.card.cardId === selectedCardId ? "gantt-selected-bg" : "gantt-task-bg"} />
            ))}
            {hasDelivery && (
              <g className="gantt-delivery-line">
                <line x1={plannedX} x2={plannedX} y1={DELIVERY_STRIP_HEIGHT} y2={plotHeight} />
                <text x={plannedX + (plannedLabelOnLeft ? -5 : 5)} y={16} textAnchor={plannedLabelOnLeft ? "end" : "start"}>
                  Oplevering S{cpm.plannedDeliveryShift}
                </text>
              </g>
            )}
            {hasDelayedForecast && (
              <g className="gantt-delivery-line gantt-forecast-line">
                <line x1={forecastX} x2={forecastX} y1={DELIVERY_STRIP_HEIGHT} y2={plotHeight} />
                <text x={Math.max(forecastX + 5, plannedLabelOnLeft ? 0 : plannedX + 104)} y={16}>
                  Prognose S{cpm.expectedDeliveryShift}
                </text>
              </g>
            )}
            {connectors.map(([key, { from, to, selected }]) => {
              const source = taskRows.get(from)!;
              const target = taskRows.get(to)!;
              return (
                <path key={key} className={`gantt-connector${selected ? " is-selected" : ""}`}
                  d={dependencyPath(endX(source.task.finish), source.y + ROW_HEIGHT / 2,
                    startX(target.task.start), target.y + ROW_HEIGHT / 2)} />
              );
            })}
            {rows.map((row) => {
              const centerY = row.y + ROW_HEIGHT / 2;
              if (row.kind === "phase") {
                const left = startX(row.phase.start);
                const right = endX(row.phase.finish);
                return (
                  <path key={`phase-${row.phase.name}`} className="gantt-bracket"
                    d={`M ${left} ${centerY + 5} v -5 H ${right} v 5`}>
                    <title>{`${row.phase.name} · S${row.phase.start}–S${row.phase.finish}`}</title>
                  </path>
                );
              }

              const { card, start, finish, lateFinish, slack, critical, modelMoved } = row.task;
              const x = startX(start);
              const end = endX(finish);
              const lateEnd = endX(lateFinish);
              const originalX = startX(card.plannedShift);
              const moved = card.isMoved || modelMoved;
              const label = modelMoved ? `${card.taskCode} · Model S${card.plannedShift}→S${card.currentShift}` : card.taskCode;
              const slackLabel = slack > 0 ? ` · ${slack} shifts speling` : "";
              const nonRoutine = card.taskType === "Non-Routine";
              return (
                <g key={card.cardId} className="gantt-task-plot" onClick={() => onSelectCard(card.cardId)}>
                  <title>{`${label} · ${card.title} · S${start}–S${finish}${slackLabel}`}</title>
                  {slack > 0 && (
                    <path className="gantt-slack" d={`M ${end} ${centerY + 6} H ${lateEnd} m 0 -4 v 8`} />
                  )}
                  {moved && (
                    <g className={`gantt-ghost${modelMoved ? " is-model" : ""}`}>
                      <rect x={originalX} y={centerY - 5} width={card.durationShifts * pixelsPerShift} height={18} rx={4} />
                      <path d={`M ${originalX} ${centerY + 13} v 2 H ${x} v -6`} />
                    </g>
                  )}
                  <rect x={x} y={centerY - BAR_HEIGHT / 2} width={end - x} height={BAR_HEIGHT} rx={4}
                    className={`gantt-bar${modelMoved ? " is-model" : ""}${critical ? " is-critical" : ""}`} />
                  {nonRoutine && (
                    <g className="gantt-nrc" transform={`translate(${x - 8} ${centerY})`}>
                      <circle r={5.5} />
                      <path d="M -2.5 0 H 2.5 M 0 -2.5 V 2.5" />
                    </g>
                  )}
                  {row.milestone && (
                    <rect className="gantt-milestone" x={end - 3.5} y={centerY - 3.5} width={7} height={7}
                      transform={`rotate(45 ${end} ${centerY})`} />
                  )}
                  <text className={`gantt-task-label${modelMoved ? " is-model" : ""}`}
                    x={end + (row.milestone ? 8 : 5)} y={centerY + (slack > 0 ? -1 : 4)}>{label}</text>
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <div className="gantt-empty">
          {focused ? "Geen kritieke of door het model verplaatste taken in deze selectie." : "Geen taakkaarten gevonden voor deze selectie."}
        </div>
      )}
      <GanttLegend />
    </section>
  );
}
