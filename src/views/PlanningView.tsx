import React, { useCallback, useEffect, useMemo, useState } from "react";
import { computeCriticalPath } from "../../shared/criticalPath.ts";
import {
  DISCIPLINE_BOARDS,
  type AiAdviceResponse,
  type BoardCardView,
  type CheckDetailPayload,
  type CheckSummary,
  type DependencyDetailView,
  type MoveValidationResult,
} from "../../shared/types.ts";
import { ApiError } from "../api/client.ts";
import { AiAdviceCard } from "../components/AiAdviceCard.tsx";
import { DataGrid, type DataGridColumn } from "../components/DataGrid.tsx";
import { FluentIcon } from "../components/FluentIcon.tsx";
import { GanttChart } from "../components/GanttChart.tsx";
import { ChipPill, SemanticPill } from "../components/SemanticPill.tsx";

interface PlanningViewProps {
  checks: CheckSummary[];
  activeCheckId: string | null;
  checkDetail: CheckDetailPayload | null;
  activeModelVersion: string | null;
  selectedCardId: string | null;
  postReview: boolean;
  busy: boolean;
  onTogglePostReview: (next: boolean) => Promise<void>;
  onSelectCheck: (checkId: string) => void;
  onSelectCard: (cardId: string) => void;
  onMoveCard: (payload: {
    checkId: string;
    cardId: string;
    newShift: number;
    reason: string;
    relatedCardId?: string | null;
  }) => Promise<void>;
  onUndoMove: (checkId: string, mutationId?: number) => Promise<void>;
  onFreezeCheck: (checkId: string) => Promise<void>;
  onApplyModel: (checkId: string) => Promise<{
    appliedCount: number;
    directCount: number;
    cascadeCount: number;
    modelVersion: string;
  } | null>;
  onRevertModel: (checkId: string) => Promise<void>;
  onRequestAiAdvice: (
    checkId: string,
    cardId: string,
    question?: string,
  ) => Promise<AiAdviceResponse | null>;
}

const MOVE_REASONS = [
  "volgorde",
  "toegang tot werkgebied",
  "materiaal",
  "capaciteit",
  "veiligheid",
  "overig",
];
const SHIFT_WINDOW_SIZE = 15; // 5 dagen x 3 shifts

export const PlanningView: React.FC<PlanningViewProps> = ({
  checks,
  activeCheckId,
  checkDetail,
  activeModelVersion,
  selectedCardId,
  postReview,
  busy,
  onTogglePostReview,
  onSelectCheck,
  onSelectCard,
  onMoveCard,
  onUndoMove,
  onFreezeCheck,
  onApplyModel,
  onRevertModel,
  onRequestAiAdvice,
}) => {
  const [viewMode, setViewMode] = useState<"board" | "gantt" | "list">("board");
  const [search, setSearch] = useState<string>("");
  const [disciplineFilter, setDisciplineFilter] = useState<string>("");
  const [phaseFilter, setPhaseFilter] = useState<string>("");
  const [workAreaFilter, setWorkAreaFilter] = useState<string>("");
  const [taskTypeFilter, setTaskTypeFilter] = useState<string>("");
  const [materialFilter, setMaterialFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [shiftWindowStart, setShiftWindowStart] = useState<number>(1);
  const [expandAllCells, setExpandAllCells] = useState<boolean>(false);
  const [expandedCellLimits, setExpandedCellLimits] = useState<Map<string, number>>(() => new Map());

  useEffect(() => {
    setExpandedCellLimits(new Map());
  }, [activeCheckId]);

  const [sortKey, setSortKey] = useState<string>("displayedShift");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const [targetShift, setTargetShift] = useState<number>(1);
  const [moveReason, setMoveReason] = useState<string>(MOVE_REASONS[0]);
  const [relatedCardId, setRelatedCardId] = useState<string>("");
  const [moveError, setMoveError] = useState<{
    message: string;
    validation?: MoveValidationResult;
  } | null>(null);
  const [moveSuccessMsg, setMoveSuccessMsg] = useState<string | null>(null);
  const [modelBannerMsg, setModelBannerMsg] = useState<string | null>(null);
  const [showModelSummary, setShowModelSummary] = useState<boolean>(false);
  const [showCriticalChain, setShowCriticalChain] = useState(false);
  const [confirmFreeze, setConfirmFreeze] = useState<boolean>(false);

  const [aiQuestion, setAiQuestion] = useState<string>("");
  const [aiAdvice, setAiAdvice] = useState<AiAdviceResponse | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);

  const cards = checkDetail?.cards ?? [];
  const dependencies = checkDetail?.dependencies ?? [];
  const mutations = checkDetail?.mutations ?? [];
  const isFrozen = checkDetail?.isFrozen ?? false;
  const modelMovedCardIds = useMemo(
    () => new Set(mutations.filter((m) => m.status === "model_applied").map((m) => m.cardId)),
    [mutations],
  );
  const cpm = useMemo(
    () => computeCriticalPath(cards, dependencies, modelMovedCardIds),
    [cards, dependencies, modelMovedCardIds],
  );
  const isCriticalCard = useCallback(
    (card: BoardCardView) =>
      (cpm.ok ? cpm.byCardId[card.cardId]?.isCritical : card.isCriticalPath) ?? card.isCriticalPath,
    [cpm],
  );
  const cardsById = useMemo(() => new Map(cards.map((card) => [card.cardId, card])), [cards]);

  const modelAdjustmentsList = useMemo(() => {
    return mutations
      .filter((m) => m.status === "model_applied")
      .map((m) => {
        const card = cardsById.get(m.cardId);
        return {
          id: m.id,
          cardId: m.cardId,
          taskCode: card?.taskCode ?? m.cardId,
          title: card?.title ?? "",
          discipline: card?.discipline ?? "Langs",
          oldShift: m.oldShift,
          newShift: m.newShift,
          reason: m.reason,
          isCascade: Boolean(m.relatedCardId),
        };
      })
      .sort((a, b) => a.newShift - b.newShift || a.discipline.localeCompare(b.discipline));
  }, [mutations, cardsById]);

  const modelCountsByDiscipline = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of modelAdjustmentsList) {
      counts.set(item.discipline, (counts.get(item.discipline) ?? 0) + 1);
    }
    return counts;
  }, [modelAdjustmentsList]);

  const jumpToBoardCard = (cardId: string, discipline: string, shift: number) => {
    const targetWindowStart = Math.floor((shift - 1) / SHIFT_WINDOW_SIZE) * SHIFT_WINDOW_SIZE + 1;
    setShiftWindowStart(Math.max(1, targetWindowStart));
    setExpandedCellLimits((prev) => {
      const next = new Map(prev);
      const cellKey = `${discipline}::${shift}`;
      next.set(cellKey, Math.max(prev.get(cellKey) ?? 0, 50));
      return next;
    });
    setViewMode("board");
    onSelectCard(cardId);
  };

  const searchTextByCardId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cards) {
      map.set(
        c.cardId,
        `${c.cardId} ${c.taskCode} ${c.title} ${c.workArea} ${c.phase} ${c.discipline} ${c.ataZone}`.toLowerCase(),
      );
    }
    return map;
  }, [cards]);

  const phases = useMemo(
    () => Array.from(new Set(cards.map((c) => c.phase))).sort(),
    [cards],
  );
  const workAreas = useMemo(
    () => Array.from(new Set(cards.map((c) => c.workArea))).sort(),
    [cards],
  );

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((c) => {
      if (q) {
        const hay = searchTextByCardId.get(c.cardId) ?? "";
        if (!hay.includes(q)) return false;
      }
      if (disciplineFilter && c.discipline !== disciplineFilter) return false;
      if (phaseFilter && c.phase !== phaseFilter) return false;
      if (workAreaFilter && c.workArea !== workAreaFilter) return false;
      if (taskTypeFilter && c.taskType !== taskTypeFilter) return false;
      if (materialFilter && c.materialStatus !== materialFilter) return false;
      if (statusFilter === "Ongewijzigd" && (c.isMoved || c.isReviewed)) return false;
      if (statusFilter === "Verplaatst" && !c.isMoved) return false;
      if (statusFilter === "Model verplaatst" && !modelMovedCardIds.has(c.cardId)) return false;
      if (statusFilter === "Beoordeeld" && !c.isReviewed) return false;
      if (statusFilter === "Kritiek pad" && !isCriticalCard(c)) return false;
      return true;
    });
  }, [cards, search, searchTextByCardId, disciplineFilter, phaseFilter, workAreaFilter, taskTypeFilter, materialFilter, statusFilter, modelMovedCardIds, isCriticalCard]);

  const filteredCountByDiscipline = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of filteredCards) {
      counts.set(c.discipline, (counts.get(c.discipline) ?? 0) + 1);
    }
    return counts;
  }, [filteredCards]);

  const jumpToCriticalCard = (card: BoardCardView) => {
    if (!filteredCards.includes(card)) {
      setSearch("");
      setDisciplineFilter("");
      setPhaseFilter("");
      setWorkAreaFilter("");
      setTaskTypeFilter("");
      setMaterialFilter("");
      setStatusFilter("");
    }
    jumpToBoardCard(card.cardId, card.discipline, card.displayedShift);
  };

  const sortedCards = useMemo(() => {
    const copy = [...filteredCards];
    copy.sort((a, b) => {
      const val = (c: BoardCardView): string | number => {
        switch (sortKey) {
          case "taskCode":
            return c.taskCode;
          case "title":
            return c.title;
          case "phase":
            return c.phase;
          case "workArea":
            return c.workArea;
          case "displayedShift":
            return c.displayedShift;
          case "isCriticalPath":
            return Number(isCriticalCard(c));
          default:
            return c.displayedShift;
        }
      };
      const av = val(a);
      const bv = val(b);
      if (av < bv) return sortAsc ? -1 : 1;
      if (av > bv) return sortAsc ? 1 : -1;
      return a.taskCode.localeCompare(b.taskCode);
    });
    return copy;
  }, [filteredCards, sortKey, sortAsc, isCriticalCard]);

  const selectedCard = useMemo(
    () =>
      (selectedCardId ? cardsById.get(selectedCardId) : undefined) ??
      filteredCards[0] ??
      cards[0] ??
      null,
    [cardsById, cards, filteredCards, selectedCardId],
  );
  const metric = cpm.ok && selectedCard ? cpm.byCardId[selectedCard.cardId] : undefined;

  useEffect(() => {
    if (selectedCard) {
      setTargetShift(selectedCard.currentShift);
      setMoveError(null);
      setMoveSuccessMsg(null);
      if (aiAdvice && aiAdvice.cardId !== selectedCard.cardId) {
        setAiAdvice(null);
      }
    }
  }, [selectedCard?.cardId]);

  const minMaxShift = useMemo(() => {
    if (cards.length === 0) return { min: 1, max: 12 };
    let min = Infinity;
    let max = -Infinity;
    for (const c of cards) {
      if (c.displayedShift < min) min = c.displayedShift;
      if (c.displayedShift > max) max = c.displayedShift;
    }
    return { min: Math.max(1, min), max: Math.max(min, max) };
  }, [cards]);

  useEffect(() => {
    if (shiftWindowStart < minMaxShift.min || shiftWindowStart > minMaxShift.max) {
      setShiftWindowStart(minMaxShift.min);
    }
  }, [minMaxShift.min, minMaxShift.max]);

  const SHIFT_CAPACITY_HOURS = 48; // ~6 monteurs x 8u per bord/shift

  const visibleShifts = useMemo(() => {
    const end = Math.min(minMaxShift.max, shiftWindowStart + SHIFT_WINDOW_SIZE - 1);
    const list: number[] = [];
    for (let s = shiftWindowStart; s <= end; s++) {
      list.push(s);
    }
    return list;
  }, [shiftWindowStart, minMaxShift.max]);

  const boardDisciplines = useMemo(() => {
    if (disciplineFilter) return [disciplineFilter];
    return [...DISCIPLINE_BOARDS];
  }, [disciplineFilter]);

  const cardsByDisciplineShift = useMemo(() => {
    const map = new Map<string, BoardCardView[]>();
    for (const c of filteredCards) {
      const key = `${c.discipline}::${c.displayedShift}`;
      const bucket = map.get(key);
      if (bucket) bucket.push(c);
      else map.set(key, [c]);
    }
    for (const bucket of map.values()) {
      bucket.sort((a, b) => {
        const aModel = modelMovedCardIds.has(a.cardId) ? 1 : 0;
        const bModel = modelMovedCardIds.has(b.cardId) ? 1 : 0;
        if (aModel !== bModel) return bModel - aModel;
        const criticalOrder = Number(isCriticalCard(b)) - Number(isCriticalCard(a));
        if (criticalOrder !== 0) return criticalOrder;
        if (a.taskType !== b.taskType) return a.taskType === "Non-Routine" ? -1 : 1;
        return a.taskCode.localeCompare(b.taskCode);
      });
    }
    return map;
  }, [filteredCards, modelMovedCardIds, isCriticalCard]);

  const dayRanges = useMemo(() => {
    const totalDays = Math.max(1, Math.ceil(minMaxShift.max / 3));
    const ranges: Array<{ label: string; startShift: number }> = [];
    for (let d = 1; d <= totalDays; d += 5) {
      const endD = Math.min(totalDays, d + 4);
      ranges.push({ label: `Dag ${d}–${endD}`, startShift: (d - 1) * 3 + 1 });
    }
    return ranges;
  }, [minMaxShift.max]);

  const cardDependencies = useMemo<DependencyDetailView[]>(() => {
    if (!selectedCard) return [];
    const byId = new Map(cards.map((c) => [c.cardId, c]));
    const items: DependencyDetailView[] = [];
    for (const dep of dependencies) {
      if (dep.successorCardId === selectedCard.cardId) {
        const pred = byId.get(dep.predecessorCardId);
        if (pred) {
          const isTight = pred.displayedShift >= selectedCard.displayedShift;
          items.push({
            direction: "Voorganger",
            cardId: pred.cardId,
            taskCode: pred.taskCode,
            title: pred.title,
            shiftLabel: `Shift ${pred.displayedShift}`,
            origin: dep.origin,
            isTight,
          });
        }
      } else if (dep.predecessorCardId === selectedCard.cardId) {
        const succ = byId.get(dep.successorCardId);
        if (succ) {
          const isTight = succ.displayedShift <= selectedCard.displayedShift;
          items.push({
            direction: "Opvolger",
            cardId: succ.cardId,
            taskCode: succ.taskCode,
            title: succ.title,
            shiftLabel: `Shift ${succ.displayedShift}`,
            origin: dep.origin,
            isTight,
          });
        }
      }
    }
    return items;
  }, [selectedCard, dependencies, cards]);

  const cardMutations = useMemo(() => {
    if (!selectedCard) return [];
    return mutations.filter((m) => m.cardId === selectedCard.cardId);
  }, [mutations, selectedCard]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const handleMoveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCheckId || !selectedCard) return;
    setMoveError(null);
    setMoveSuccessMsg(null);
    try {
      await onMoveCard({
        checkId: activeCheckId,
        cardId: selectedCard.cardId,
        newShift: Number(targetShift),
        reason: moveReason,
        relatedCardId: relatedCardId.trim() || null,
      });
      setMoveSuccessMsg(
        `${selectedCard.taskCode} verplaatst naar Shift ${targetShift}.`,
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setMoveError({
          message: err.validation?.blockMessage ?? err.message,
          validation: err.validation,
        });
      } else {
        setMoveError({
          message:
            err instanceof Error ? err.message : "Verplaatsen mislukt.",
        });
      }
    }
  };

  const handleUndo = async () => {
    if (!activeCheckId) return;
    setMoveError(null);
    setMoveSuccessMsg(null);
    const latestCardMut = cardMutations[cardMutations.length - 1];
    try {
      await onUndoMove(activeCheckId, latestCardMut?.id);
      setMoveSuccessMsg("Laatste mutatie ongedaan gemaakt.");
    } catch (err) {
      setMoveError({
        message: err instanceof Error ? err.message : "Ongedaan maken mislukt.",
      });
    }
  };

  const handleFreeze = async () => {
    if (!activeCheckId) return;
    setMoveError(null);
    setMoveSuccessMsg(null);
    setConfirmFreeze(false);
    try {
      await onFreezeCheck(activeCheckId);
      setMoveSuccessMsg("Leadreview afgerond: planversie is bevroren.");
    } catch (err) {
      setMoveError({
        message: err instanceof Error ? err.message : "Afronden mislukt.",
      });
    }
  };

  const handleAskAi = async () => {
    if (!activeCheckId || !selectedCard) return;
    setAiLoading(true);
    try {
      const res = await onRequestAiAdvice(
        activeCheckId,
        selectedCard.cardId,
        aiQuestion.trim() || undefined,
      );
      if (res) setAiAdvice(res);
    } finally {
      setAiLoading(false);
    }
  };

  const listColumns: DataGridColumn<BoardCardView>[] = [
    {
      key: "taskCode",
      label: "Code",
      width: "105px",
      sortable: true,
      render: (c) => <span className="mono">{c.taskCode}</span>,
    },
    {
      key: "title",
      label: "Omschrijving",
      sortable: true,
      render: (c) => c.title,
    },
    {
      key: "phase",
      label: "Fase",
      width: "96px",
      sortable: true,
      render: (c) => c.phase,
    },
    {
      key: "workArea",
      label: "Werkgebied",
      width: "115px",
      sortable: true,
      render: (c) => c.workArea,
    },
    {
      key: "displayedShift",
      label: "Shift",
      width: "64px",
      align: "right",
      sortable: true,
      render: (c) => (
        <span className="mono" style={{ fontWeight: 650 }}>
          S{c.displayedShift}
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      width: "130px",
      render: (c) =>
        modelMovedCardIds.has(c.cardId) ? (
          <SemanticPill tone="imported">
            Model: S{c.plannedShift} → S{c.currentShift}
          </SemanticPill>
        ) : c.isMoved ? (
          <SemanticPill tone="warning">
            S{c.plannedShift} → S{c.currentShift}
          </SemanticPill>
        ) : (
          <SemanticPill tone="neutral">Standaard</SemanticPill>
        ),
    },
    {
      key: "isCriticalPath",
      label: "Kritiek",
      width: "76px",
      sortable: true,
      render: (c) =>
        isCriticalCard(c) ? (
          <SemanticPill tone="danger">Kritiek</SemanticPill>
        ) : (
          <span className="muted-text">-</span>
        ),
    },
  ];

  const activeFilterChips: { label: string; clear: () => void }[] = [];
  if (search.trim()) {
    activeFilterChips.push({
      label: `Zoek: "${search.trim()}"`,
      clear: () => setSearch(""),
    });
  }
  if (disciplineFilter) {
    activeFilterChips.push({
      label: `Bord: ${disciplineFilter}`,
      clear: () => setDisciplineFilter(""),
    });
  }
  if (phaseFilter) {
    activeFilterChips.push({
      label: `Fase: ${phaseFilter}`,
      clear: () => setPhaseFilter(""),
    });
  }
  if (workAreaFilter) {
    activeFilterChips.push({
      label: `Werkgebied: ${workAreaFilter}`,
      clear: () => setWorkAreaFilter(""),
    });
  }
  if (taskTypeFilter) {
    activeFilterChips.push({
      label: `Type: ${taskTypeFilter}`,
      clear: () => setTaskTypeFilter(""),
    });
  }
  if (materialFilter) {
    activeFilterChips.push({
      label: `Materiaal: ${materialFilter}`,
      clear: () => setMaterialFilter(""),
    });
  }
  if (statusFilter) {
    activeFilterChips.push({
      label: `Status: ${statusFilter}`,
      clear: () => setStatusFilter(""),
    });
  }

  return (
    <div className="split-view-col">
      {/* Top Toolbar Card */}
      <div className="section-card">
        <div
          className="row-gap-6"
          style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
        >
          <div className="row-gap-6" style={{ flexWrap: "wrap" }}>
            <select
              className="select"
              aria-label="Check selecteren"
              value={activeCheckId ?? ""}
              onChange={(e) => onSelectCheck(e.target.value)}
              style={{ maxWidth: 270 }}
            >
              {checks.length === 0 && <option value="">Geen checks geladen</option>}
              {checks.map((c) => (
                <option key={c.checkId} value={c.checkId}>
                  {c.checkId} — {c.checkName}
                </option>
              ))}
            </select>

            <div className="segmented" role="group" aria-label="Weergave">
              <button
                type="button"
                className={`segmented-btn${viewMode === "board" ? " is-active" : ""}`}
                aria-pressed={viewMode === "board"}
                onClick={() => setViewMode("board")}
              >
                <FluentIcon name="board" size={13} />
                <span>Planbord</span>
              </button>
              <button
                type="button"
                className={`segmented-btn${viewMode === "gantt" ? " is-active" : ""}`}
                aria-pressed={viewMode === "gantt"}
                onClick={() => setViewMode("gantt")}
              >
                <span>Gantt (Kritiek pad)</span>
              </button>
              <button
                type="button"
                className={`segmented-btn${viewMode === "list" ? " is-active" : ""}`}
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
              >
                <FluentIcon name="list" size={13} />
                <span>Lijstweergave</span>
              </button>
            </div>

            <div className="segmented" role="group" aria-label="Planningsstand">
              <button
                type="button"
                className={`segmented-btn${!postReview ? " is-active" : ""}`}
                aria-pressed={!postReview}
                disabled={busy}
                onClick={() => void onTogglePostReview(false)}
                title="Toon oorspronkelijke planning vóór model- of leadreview-verplaatsingen"
              >
                <span>Oorspronkelijk</span>
              </button>
              <button
                type="button"
                className={`segmented-btn${postReview ? " is-active" : ""}`}
                aria-pressed={postReview}
                disabled={busy}
                onClick={() => void onTogglePostReview(true)}
                title="Toon planning na model- en leadreview-verplaatsingen"
              >
                <span>Na leadreview</span>
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !activeCheckId || isFrozen || !activeModelVersion}
              title={
                activeModelVersion
                  ? `Pas actief model (${activeModelVersion}) toe op de huidige standaardplanning`
                  : "Train en publiceer eerst een model in het tabblad 'Model'"
              }
              onClick={async () => {
                if (!activeCheckId) return;
                setModelBannerMsg(null);
                const res = await onApplyModel(activeCheckId);
                if (res) {
                  if (res.appliedCount > 0) setShowModelSummary(true);
                  setModelBannerMsg(
                    res.appliedCount > 0
                      ? `Model (${res.modelVersion}) toegepast: ${res.appliedCount} kaart(en) verplaatst (${res.directCount} ML-risico, ${res.cascadeCount} door voorganger) — paars gemarkeerd.`
                      : `Model (${res.modelVersion}) gecontroleerd: geen nieuwe verplaatsingen nodig.`,
                  );
                }
              }}
            >
              <FluentIcon name="model" size={13} />
              <span>Pas model toe op planning</span>
            </button>

            <button
              type="button"
              className={`btn btn-sm${showCriticalChain ? " btn-teal" : ""}`}
              aria-expanded={showCriticalChain}
              onClick={() => setShowCriticalChain((visible) => !visible)}
            >
              <FluentIcon name="warning" size={13} />
              <span>Kritieke pad keten ({cpm.criticalCount})</span>
            </button>

            {modelMovedCardIds.size > 0 && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy || !activeCheckId || isFrozen}
                onClick={async () => {
                  if (!activeCheckId) return;
                  await onRevertModel(activeCheckId);
                  setModelBannerMsg("Alle modelaanpassingen zijn ongedaan gemaakt.");
                }}
              >
                <FluentIcon name="close" size={13} tint="danger" />
                <span>Maak modelaanpassingen ongedaan</span>
              </button>
            )}
          </div>

          <div className="row-gap-6" style={{ flexWrap: "wrap" }}>
            {checkDetail && (
              <>
                <SemanticPill tone={isFrozen ? "success" : "teal"} dot>
                  {isFrozen ? "Planning vastgezet (Bevroren)" : "Standaardplanning"}
                </SemanticPill>
                {!cpm.ok ? (
                  <SemanticPill tone="danger">CPM-fout: cyclus</SemanticPill>
                ) : cpm.deliveryDeviationShifts <= 0 ? (
                  <SemanticPill tone="success">
                    {`Op koers · Oplevering S${cpm.expectedDeliveryShift}`}
                  </SemanticPill>
                ) : (
                  <SemanticPill tone="danger">
                    {`Risico: +${cpm.deliveryDeviationShifts}s (+${cpm.deliveryDeviationHours}u) → S${cpm.expectedDeliveryShift}${cpm.modelImpactedCriticalCount > 0 ? ` · ${cpm.modelImpactedCriticalCount} door model` : ""}`}
                  </SemanticPill>
                )}
              </>
            )}
            <span className="muted-text" style={{ fontSize: 12 }}>
              {filteredCards.length} / {cards.length} kaarten
            </span>
          </div>
        </div>

        {(modelBannerMsg || modelMovedCardIds.size > 0) && (
          <div
            className="banner banner-info"
            style={{ marginTop: 6, flexDirection: "column", alignItems: "stretch", gap: 6 }}
          >
            <div className="row-gap-6" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <div className="row-gap-6">
                <FluentIcon name="model" size={14} tint="imported" />
                <span>
                  {modelBannerMsg ??
                    `Modelaanpassingen actief: ${modelMovedCardIds.size} kaart(en) verschoven t.o.v. de standaardplanning (paars gemarkeerd).`}
                </span>
              </div>
              {modelAdjustmentsList.length > 0 && (
                <div className="row-gap-6" style={{ flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className={`btn btn-sm${statusFilter === "Model verplaatst" ? " btn-primary" : ""}`}
                    onClick={() =>
                      setStatusFilter((prev) => (prev === "Model verplaatst" ? "" : "Model verplaatst"))
                    }
                  >
                    {statusFilter === "Model verplaatst"
                      ? "Toon alle kaarten"
                      : `Filter bord op model (${modelAdjustmentsList.length})`}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm${showModelSummary ? " btn-teal" : ""}`}
                    onClick={() => setShowModelSummary((v) => !v)}
                  >
                    {showModelSummary
                      ? "Verberg wijzigingenlijst"
                      : `Bekijk wijzigingenlijst (${modelAdjustmentsList.length})`}
                  </button>
                </div>
              )}
            </div>

            {modelAdjustmentsList.length > 0 && (
              <div className="row-gap-6" style={{ flexWrap: "wrap", fontSize: 11.5 }}>
                <span className="muted-text">Per bord:</span>
                {DISCIPLINE_BOARDS.map((disc) => {
                  const count = modelCountsByDiscipline.get(disc) ?? 0;
                  if (count === 0) return null;
                  const active = disciplineFilter === disc;
                  return (
                    <button
                      key={disc}
                      type="button"
                      className={`btn btn-sm${active ? " btn-primary" : ""}`}
                      style={{ padding: "2px 8px", fontSize: 11 }}
                      onClick={() => setDisciplineFilter((prev) => (prev === disc ? "" : disc))}
                    >
                      {disc}: +{count}
                    </button>
                  );
                })}
              </div>
            )}

            {showModelSummary && modelAdjustmentsList.length > 0 && (
              <div
                style={{
                  maxHeight: 190,
                  overflowY: "auto",
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                  background: "var(--surface)",
                }}
              >
                <table className="data-grid" style={{ width: "100%", fontSize: 11.5 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left", padding: "4px 8px" }}>Code</th>
                      <th style={{ textAlign: "left", padding: "4px 8px" }}>Bord</th>
                      <th style={{ textAlign: "left", padding: "4px 8px" }}>Verschuiving</th>
                      <th style={{ textAlign: "left", padding: "4px 8px" }}>Reden</th>
                      <th style={{ textAlign: "right", padding: "4px 8px" }}>Actie</th>
                    </tr>
                  </thead>
                  <tbody>
                    {modelAdjustmentsList.map((item) => (
                      <tr key={item.id}>
                        <td className="mono" style={{ padding: "4px 8px", fontWeight: 650 }}>
                          {item.taskCode}
                        </td>
                        <td style={{ padding: "4px 8px" }}>{item.discipline}</td>
                        <td className="mono" style={{ padding: "4px 8px", color: "var(--imported)" }}>
                          S{item.oldShift} → S{item.newShift} (+{item.newShift - item.oldShift})
                        </td>
                        <td style={{ padding: "4px 8px" }}>{item.reason}</td>
                        <td style={{ padding: "4px 8px", textAlign: "right" }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ padding: "2px 8px", fontSize: 11 }}
                            onClick={() => jumpToBoardCard(item.cardId, item.discipline, item.newShift)}
                          >
                            Spring naar kaart
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {showCriticalChain && (
          <div className="data-grid-wrap critical-chain" role="region" aria-label="Kritieke pad keten" tabIndex={0}>
            <table className="data-grid" aria-label="Kritieke pad keten">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Discipline</th>
                  <th scope="col">Fase</th>
                  <th scope="col">ES–EF</th>
                  <th scope="col">Model</th>
                  <th scope="col">Speling</th>
                  <th scope="col" className="align-right">Actie</th>
                </tr>
              </thead>
              <tbody>
                {cpm.criticalChain.map((m) => {
                  const card = cardsById.get(m.cardId);
                  if (!card) return null;
                  return (
                    <tr key={m.cardId} className={m.isModelMoved ? "is-model-moved" : undefined}>
                      <td className="mono">{card.taskCode}</td>
                      <td>{card.discipline}</td>
                      <td>{card.phase}</td>
                      <td className="mono">S{m.earliestStartShift}–S{m.earliestFinishShift}</td>
                      <td>
                        {m.isModelMoved && (
                          <SemanticPill tone="imported">
                            Model: S{card.plannedShift}→S{card.currentShift}
                          </SemanticPill>
                        )}
                      </td>
                      <td className="mono">{m.slackShifts}s ({m.slackHours}u)</td>
                      <td className="align-right">
                        <button type="button" className="btn btn-sm" onClick={() => jumpToCriticalCard(card)}>
                          Spring naar kaart
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {cpm.criticalCount === 0 && (
                  <tr>
                    <td colSpan={7} className="muted-text">
                      {cpm.ok ? "Geen kaarten in het kritieke pad." : "Kritieke pad keten niet beschikbaar door een cyclus."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="row-gap-6">
          <div style={{ position: "relative", flex: 1, minWidth: 180 }}>
            <input
              type="text"
              className="input"
              style={{ width: "100%", paddingLeft: 28 }}
              placeholder="Zoek op code, titel, fase of werkgebied..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span
              style={{
                position: "absolute",
                left: 8,
                top: "50%",
                transform: "translateY(-50%)",
                pointerEvents: "none",
                display: "flex",
              }}
            >
              <FluentIcon name="search" size={13} tint="muted" />
            </span>
          </div>

          <select
            className="select"
            aria-label="Filter op bord/discipline"
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
          >
            <option value="">Alle 6 borden</option>
            {DISCIPLINE_BOARDS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter op fase"
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
          >
            <option value="">Alle fasen</option>
            {phases.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter op werkgebied"
            value={workAreaFilter}
            onChange={(e) => setWorkAreaFilter(e.target.value)}
          >
            <option value="">Alle werkgebieden</option>
            {workAreas.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter op taaktype"
            value={taskTypeFilter}
            onChange={(e) => setTaskTypeFilter(e.target.value)}
          >
            <option value="">Alle types</option>
            <option value="Routine">Routine</option>
            <option value="Non-Routine">Non-Routine (NRC)</option>
          </select>

          <select
            className="select"
            aria-label="Filter op materiaal"
            value={materialFilter}
            onChange={(e) => setMaterialFilter(e.target.value)}
          >
            <option value="">Alle materiaal</option>
            <option value="Beschikbaar">Beschikbaar</option>
            <option value="Besteld">Besteld</option>
            <option value="Tekort">Materiaaltekort</option>
          </select>

          <select
            className="select"
            aria-label="Filter op status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Alle statussen</option>
            <option value="Ongewijzigd">Ongewijzigd</option>
            <option value="Verplaatst">Verplaatst</option>
            <option value="Model verplaatst">Model verplaatst</option>
            <option value="Beoordeeld">Beoordeeld</option>
            <option value="Kritiek pad">Kritiek pad</option>
          </select>

          {activeFilterChips.map((chip) => (
            <ChipPill key={chip.label} label={chip.label} onRemove={chip.clear} />
          ))}
        </div>
      </div>

      {/* Main Split: Planning Pane + Inspector Card */}
      <div className="split-view" style={{ flex: 1 }}>
        <div className="section-card" style={{ flex: 1 }}>
          {viewMode === "gantt" ? (
            <GanttChart
              key={activeCheckId}
              cards={filteredCards}
              dependencies={dependencies}
              cpm={cpm}
              modelMovedCardIds={modelMovedCardIds}
              selectedCardId={selectedCardId}
              onSelectCard={onSelectCard}
            />
          ) : viewMode === "board" ? (
            <>
              <div className="section-card-header" style={{ flexWrap: "wrap", gap: 8 }}>
                <h3 className="section-title">
                  <span>Planbord (6 Borden × Shiftvenster)</span>
                </h3>
                <div className="row-gap-6" style={{ flexWrap: "wrap" }}>
                  {dayRanges.map((r) => {
                    const isActiveRange =
                      shiftWindowStart >= r.startShift &&
                      shiftWindowStart < r.startShift + SHIFT_WINDOW_SIZE;
                    const rangeEnd = r.startShift + SHIFT_WINDOW_SIZE - 1;
                    const modelInRange = modelAdjustmentsList.filter(
                      (m) => m.newShift >= r.startShift && m.newShift <= rangeEnd,
                    ).length;
                    return (
                      <button
                        key={r.label}
                        type="button"
                        className={`btn btn-sm${isActiveRange ? " btn-primary" : ""}`}
                        onClick={() => setShiftWindowStart(r.startShift)}
                      >
                        {r.label}
                        {modelInRange > 0 ? ` (+${modelInRange})` : ""}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={shiftWindowStart <= minMaxShift.min}
                    onClick={() =>
                      setShiftWindowStart((s) => Math.max(minMaxShift.min, s - SHIFT_WINDOW_SIZE))
                    }
                  >
                    <FluentIcon name="arrow-left" size={13} />
                    <span>Vorige 5d</span>
                  </button>
                  <span className="mono" style={{ fontSize: 12 }}>
                    S{visibleShifts[0] ?? 1}–S{visibleShifts[visibleShifts.length - 1] ?? 1} / S{minMaxShift.max}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={
                      (visibleShifts[visibleShifts.length - 1] ?? 0) >= minMaxShift.max
                    }
                    onClick={() =>
                      setShiftWindowStart((s) =>
                        Math.min(minMaxShift.max, s + SHIFT_WINDOW_SIZE),
                      )
                    }
                  >
                    <span>Volgende 5d</span>
                    <FluentIcon name="arrow-right" size={13} />
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm${expandAllCells ? " btn-teal" : ""}`}
                    onClick={() => setExpandAllCells((v) => !v)}
                    title="Toon alle taakkaarten in elke zichtbare cel of alleen de top-3 per cel"
                  >
                    {expandAllCells ? "Compacte cellen" : "Alle kaarten uitklappen"}
                  </button>
                </div>
              </div>

              <div className="board-matrix-wrap">
                {filteredCards.length === 0 ? (
                  <div style={{ padding: 20, color: "var(--muted)" }}>
                    Geen taakkaarten gevonden voor deze filters. Laad eerst een dataset of
                    pas filters aan.
                  </div>
                ) : (
                  <table className="board-matrix">
                    <thead>
                      <tr>
                        <th className="board-area-cell">Bord / Discipline</th>
                        {visibleShifts.map((shift) => {
                          const day = Math.floor((shift - 1) / 3) + 1;
                          const slot = ((shift - 1) % 3) + 1;
                          const slotLabel = slot === 1 ? "O" : slot === 2 ? "M" : "N";
                          return (
                            <th key={shift} title={`Dag ${day}, Shift ${shift}`}>
                              S{shift} <span className="muted-text">(D{day}{slotLabel})</span>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {boardDisciplines.map((disc) => (
                        <tr key={disc}>
                          <td className="board-area-cell">
                            <div style={{ fontWeight: 700 }}>{disc}</div>
                            <div className="muted-text" style={{ fontSize: 11 }}>
                              {filteredCountByDiscipline.get(disc) ?? 0} taken
                            </div>
                          </td>
                          {visibleShifts.map((shift) => {
                            const cellKey = `${disc}::${shift}`;
                            const cellCards = cardsByDisciplineShift.get(cellKey) ?? [];
                            const totalHours = cellCards.reduce((sum, c) => sum + c.estimatedHours, 0);
                            const modelCount = cellCards.filter((c) => modelMovedCardIds.has(c.cardId)).length;
                            const cellLimit = Math.max(
                              expandAllCells ? 25 : 3,
                              expandedCellLimits.get(cellKey) ?? 0,
                            );
                            const visibleCellCards = cellCards.slice(0, cellLimit);
                            const hiddenCount = Math.max(0, cellCards.length - visibleCellCards.length);
                            const overCapacity = totalHours > SHIFT_CAPACITY_HOURS;
                            return (
                              <td key={shift}>
                                {cellCards.length > 0 && (
                                  <div className={`board-cell-summary${overCapacity ? " is-over" : ""}`}>
                                    <span>
                                      {cellCards.length}t · {totalHours.toFixed(0)}u/{SHIFT_CAPACITY_HOURS}u
                                    </span>
                                    {modelCount > 0 && (
                                      <span className="board-cell-model-badge">
                                        Model +{modelCount}
                                      </span>
                                    )}
                                  </div>
                                )}
                                {visibleCellCards.map((card) => {
                                  const isSel = selectedCard?.cardId === card.cardId;
                                  const isModelMoved = modelMovedCardIds.has(card.cardId);
                                  const isCritical = isCriticalCard(card);
                                  return (
                                    <div
                                      key={card.cardId}
                                      className={`board-card-tile${
                                        isSel ? " is-selected" : ""
                                      }${
                                        isCritical ? " is-critical" : ""
                                      }${
                                        isModelMoved
                                          ? " is-model-moved"
                                          : card.isMoved
                                            ? " is-moved"
                                            : ""
                                      }`}
                                      onClick={() => onSelectCard(card.cardId)}
                                      role="button"
                                      tabIndex={0}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                          e.preventDefault();
                                          onSelectCard(card.cardId);
                                        }
                                      }}
                                    >
                                      <div className="board-card-code">
                                        <span>{card.taskCode}</span>
                                        <span>{card.estimatedHours}u · {card.requiredSkill}</span>
                                      </div>
                                      <div className="board-card-title">
                                        {card.title}
                                      </div>
                                      {(card.taskType === "Non-Routine" || card.materialStatus === "Tekort" || card.isMoved || (isCritical && isModelMoved)) && (
                                        <div className="board-card-badges">
                                          {card.taskType === "Non-Routine" && <span className="mini-tag is-nrc">NRC</span>}
                                          {card.materialStatus === "Tekort" && <span className="mini-tag is-mat">Tekort</span>}
                                          {isCritical && isModelMoved && <span className="mini-tag is-shift">Kritiek · Model</span>}
                                          {card.isMoved && (
                                            <span className="mini-tag is-shift">
                                              {isModelMoved ? "Model " : ""}S{card.plannedShift}→S{card.currentShift}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                                {hiddenCount > 0 && (
                                  <button
                                    type="button"
                                    className="board-cell-more-btn"
                                    onClick={() =>
                                      setExpandedCellLimits((prev) => {
                                        const next = new Map(prev);
                                        next.set(cellKey, cellLimit + 50);
                                        return next;
                                      })
                                    }
                                  >
                                    +{hiddenCount} meer tonen
                                  </button>
                                )}
                                {!expandAllCells && (expandedCellLimits.get(cellKey) ?? 0) > 3 && (
                                  <button
                                    type="button"
                                    className="board-cell-more-btn"
                                    onClick={() =>
                                      setExpandedCellLimits((prev) => {
                                        const next = new Map(prev);
                                        next.delete(cellKey);
                                        return next;
                                      })
                                    }
                                  >
                                    Inklappen
                                  </button>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          ) : (
            <div className="col-gap-7" style={{ flex: 1, minHeight: 0 }}>
              <DataGrid
                rows={sortedCards}
                columns={listColumns}
                rowKey={(c) => c.cardId}
                selectedKey={selectedCard?.cardId ?? null}
                onSelect={(c) => onSelectCard(c.cardId)}
                sortKey={sortKey}
                sortAsc={sortAsc}
                onSortChange={handleSort}
                emptyText="Geen taakkaarten gevonden voor deze selectie."
                pagination={{
                  defaultPageSize: 100,
                  pageSizeOptions: [50, 100, 250, 500],
                  itemLabel: "kaarten",
                  resetKey: `${activeCheckId ?? ""}|${search}|${disciplineFilter}|${phaseFilter}|${workAreaFilter}|${taskTypeFilter}|${materialFilter}|${statusFilter}`,
                }}
              />
            </div>
          )}
        </div>

        {/* Right Detail Inspector Card */}
        <div
          className="section-card"
          style={{ width: 385, minWidth: 320, flexShrink: 0 }}
        >
          <div className="section-card-header">
            <h3 className="section-title">
              <FluentIcon name="notes" size={14} tint="teal" />
              <span>Kaartinspector &amp; Leadreview</span>
            </h3>
            {activeCheckId && !isFrozen && (
              <button
                type="button"
                className="btn btn-teal btn-sm"
                disabled={busy}
                onClick={() => setConfirmFreeze((prev) => !prev)}
              >
                <FluentIcon name="lock" size={12} tint="teal" />
                <span>Rond review af</span>
              </button>
            )}
          </div>

          {confirmFreeze && !isFrozen && (
            <div className="banner banner-warning" style={{ flexDirection: "column" }}>
              <div>
                <strong>Review definitief afronden?</strong> Na bevriezen worden
                verplaatsingen en undo voor deze check geblokkeerd.
              </div>
              <div className="row-gap-6">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => void handleFreeze()}
                >
                  Bevestig afronden
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmFreeze(false)}
                >
                  Annuleren
                </button>
              </div>
            </div>
          )}

          <div className="scroll-area col-gap-7" style={{ gap: 8 }}>
            {!selectedCard ? (
              <div className="readonly-box muted-text">
                Selecteer een taakkaart in de planning om afhankelijkheden,
                mutaties, verplaatsing en Gemini-advies te bekijken.
              </div>
            ) : (
              <>
                {/* Selected Card Overview */}
                <div className="readonly-box col-gap-7" style={{ gap: 5 }}>
                  <div className="row-gap-6" style={{ justifyContent: "space-between" }}>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {selectedCard.taskCode} ({selectedCard.cardId})
                    </span>
                    <div className="row-gap-6">
                      {isCriticalCard(selectedCard) && (
                        <SemanticPill tone="danger">Kritiek pad</SemanticPill>
                      )}
                      {selectedCard.isMoved && (
                        <SemanticPill tone="warning">
                          Verplaatst (S{selectedCard.plannedShift}→S
                          {selectedCard.currentShift})
                        </SemanticPill>
                      )}
                    </div>
                  </div>
                  <strong style={{ fontSize: 13.5 }}>{selectedCard.title}</strong>
                  <div className="kv-grid">
                    <span className="kv-label">Bord / ATA-zone</span>
                    <span>
                      <strong>{selectedCard.discipline}</strong> · Zone {selectedCard.ataZone}
                    </span>
                    <span className="kv-label">Fase / Gebied</span>
                    <span>
                      {selectedCard.phase} · {selectedCard.workArea}
                    </span>
                    <span className="kv-label">Type / Skill</span>
                    <span>
                      {selectedCard.taskType} · {selectedCard.requiredSkill} ({selectedCard.headcount}p)
                    </span>
                    <span className="kv-label">Manuren / Power</span>
                    <span>
                      {selectedCard.estimatedHours} uur · {selectedCard.powerState}
                    </span>
                    <span className="kv-label">Materiaal</span>
                    <span>{selectedCard.materialStatus}</span>
                    <span className="kv-label">Gepland / Huidig</span>
                    <span className="mono">
                      Shift {selectedCard.plannedShift} → Shift{" "}
                      {selectedCard.currentShift} ({selectedCard.durationShifts} shift)
                    </span>
                    <span className="kv-label">Tijdvenster</span>
                    <span className="mono">
                      {selectedCard.startLabel} – {selectedCard.endLabel}
                    </span>
                    {metric && (
                      <>
                        <span className="kv-label">Speling (CPM)</span>
                        {metric.isCritical ? (
                          <span style={{ color: "var(--danger)" }}>0 shifts (Kritiek pad)</span>
                        ) : (
                          <span>+{metric.slackShifts} shifts (+{metric.slackHours}u)</span>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Move to Shift Form */}
                <form
                  onSubmit={(e) => void handleMoveSubmit(e)}
                  className="guide-card"
                  style={{ gap: 7 }}
                >
                  <div className="row-gap-6" style={{ justifyContent: "space-between" }}>
                    <strong style={{ fontSize: 13 }}>Verplaats naar shift</strong>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy || isFrozen || mutations.length === 0}
                      onClick={() => void handleUndo()}
                      title="Draai de laatste mutatie terug"
                    >
                      <FluentIcon name="undo" size={12} />
                      <span>Ongedaan maken</span>
                    </button>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "92px 1fr",
                      gap: 7,
                    }}
                  >
                    <div>
                      <label className="field-label" htmlFor="target-shift-input">
                        Nieuwe shift
                      </label>
                      <input
                        id="target-shift-input"
                        type="number"
                        min={1}
                        max={60}
                        className="input"
                        style={{ width: "100%" }}
                        disabled={isFrozen || busy}
                        value={targetShift}
                        onChange={(e) => setTargetShift(Number(e.target.value))}
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="move-reason-select">
                        Reden
                      </label>
                      <select
                        id="move-reason-select"
                        className="select"
                        style={{ width: "100%" }}
                        disabled={isFrozen || busy}
                        value={moveReason}
                        onChange={(e) => setMoveReason(e.target.value)}
                      >
                        {MOVE_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="related-card-input">
                      Gerelateerde kaart-ID (optioneel)
                    </label>
                    <input
                      id="related-card-input"
                      type="text"
                      className="input mono"
                      style={{ width: "100%" }}
                      placeholder="bijv. CARD-003"
                      disabled={isFrozen || busy}
                      value={relatedCardId}
                      onChange={(e) => setRelatedCardId(e.target.value)}
                    />
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={busy || isFrozen}
                  >
                    Verplaats naar shift {targetShift}
                  </button>

                  {moveError && (
                    <div className="banner banner-danger">
                      <FluentIcon name="warning" size={14} tint="danger" />
                      <div>
                        <strong>Verplaatsing geblokkeerd:</strong> {moveError.message}
                        {moveError.validation?.warningMessage && (
                          <div style={{ marginTop: 2 }}>
                            {moveError.validation.warningMessage}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {moveSuccessMsg && (
                    <div className="banner banner-success">
                      <FluentIcon name="check" size={14} tint="success" />
                      <span>{moveSuccessMsg}</span>
                    </div>
                  )}
                </form>

                {/* Gemini Advice Box */}
                <div className="guide-card" style={{ gap: 7 }}>
                  <strong style={{ fontSize: 13 }}>
                    Gemini-advies voor {selectedCard.taskCode}
                  </strong>
                  <input
                    type="text"
                    className="input"
                    placeholder="Optionele vraag (bijv. risico bij verplaatsen?)"
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-accent"
                    disabled={busy || aiLoading || !activeCheckId}
                    onClick={() => void handleAskAi()}
                  >
                    <FluentIcon name="sparkle" size={14} tint="accent" />
                    <span>
                      {aiLoading ? "Gemini-advies ophalen..." : "Vraag Gemini-advies"}
                    </span>
                  </button>
                  {aiAdvice && aiAdvice.cardId === selectedCard.cardId && (
                    <AiAdviceCard advice={aiAdvice} />
                  )}
                </div>

                {/* Dependencies List */}
                <div className="guide-card" style={{ gap: 5 }}>
                  <strong style={{ fontSize: 13 }}>
                    Voorgangers &amp; Opvolgers ({cardDependencies.length})
                  </strong>
                  {cardDependencies.length === 0 ? (
                    <span className="muted-text" style={{ fontSize: 12 }}>
                      Geen directe afhankelijkheden voor deze taakkaart.
                    </span>
                  ) : (
                    cardDependencies.map((dep) => (
                      <div
                        key={`${dep.direction}-${dep.cardId}`}
                        className="readonly-box"
                        style={{
                          padding: "5px 8px",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 6,
                          cursor: "pointer",
                        }}
                        onClick={() => onSelectCard(dep.cardId)}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="row-gap-6">
                            <SemanticPill
                              tone={
                                dep.direction === "Voorganger" ? "drive" : "imported"
                              }
                            >
                              {dep.direction}
                            </SemanticPill>
                            <span className="mono" style={{ fontWeight: 650 }}>
                              {dep.taskCode}
                            </span>
                            {dep.isTight && (
                              <SemanticPill tone="danger">Krap</SemanticPill>
                            )}
                          </div>
                          <div
                            className="muted-text"
                            style={{
                              fontSize: 11.5,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              marginTop: 2,
                            }}
                          >
                            {dep.title}
                          </div>
                        </div>
                        <span className="mono" style={{ fontSize: 11.5 }}>
                          {dep.shiftLabel}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {/* Mutation History */}
                <div className="guide-card" style={{ gap: 5 }}>
                  <strong style={{ fontSize: 13 }}>
                    Mutatiehistorie kaart ({cardMutations.length})
                  </strong>
                  {cardMutations.length === 0 ? (
                    <span className="muted-text" style={{ fontSize: 12 }}>
                      Nog geen leadreview-mutaties op deze kaart.
                    </span>
                  ) : (
                    cardMutations.map((m) => (
                      <div
                        key={m.id}
                        className="readonly-box"
                        style={{ padding: "5px 8px", fontSize: 12 }}
                      >
                        <div className="row-gap-6" style={{ justifyContent: "space-between" }}>
                          <span className="mono" style={{ fontWeight: 650 }}>
                            Shift {m.oldShift} → Shift {m.newShift}
                          </span>
                          <SemanticPill tone="teal">{m.status}</SemanticPill>
                        </div>
                        <div>
                          Reden: {m.reason}
                          {m.relatedCardId ? ` (ref: ${m.relatedCardId})` : ""}
                        </div>
                        <div className="muted-text mono" style={{ fontSize: 11 }}>
                          {m.createdAt.slice(0, 19).replace("T", " ")}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
