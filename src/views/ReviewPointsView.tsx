import React, { useMemo, useState } from "react";
import type {
  AiAdviceResponse,
  CheckSummary,
  ScoredCard,
} from "../../shared/types.ts";
import { AiAdviceCard } from "../components/AiAdviceCard.tsx";
import { DataGrid, type DataGridColumn } from "../components/DataGrid.tsx";
import { FluentIcon } from "../components/FluentIcon.tsx";
import { SemanticPill } from "../components/SemanticPill.tsx";

interface ReviewPointsViewProps {
  checks: CheckSummary[];
  activeCheckId: string | null;
  modelVersion: string | null;
  scores: ScoredCard[];
  busy: boolean;
  onSelectCheck: (checkId: string) => void;
  onRefreshScores: (checkId: string) => void;
  onOpenCardInPlanning: (checkId: string, cardId: string) => void;
  onRequestAiAdvice: (
    checkId: string,
    cardId: string,
    question: string,
  ) => Promise<AiAdviceResponse | null>;
}

const TOP_N_OPTIONS = [10, 20, 30, 50, 100];

function csvEscape(value: string | number | boolean): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ReviewPointsView: React.FC<ReviewPointsViewProps> = ({
  checks,
  activeCheckId,
  modelVersion,
  scores,
  busy,
  onSelectCheck,
  onRefreshScores,
  onOpenCardInPlanning,
  onRequestAiAdvice,
}) => {
  const [topN, setTopN] = useState<number>(20);
  const [sortKey, setSortKey] = useState<string>("mlScore");
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [aiAdvice, setAiAdvice] = useState<AiAdviceResponse | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);

  const sortedTopScores = useMemo(() => {
    const sliced = [...scores]
      .sort((a, b) => b.mlScore - a.mlScore)
      .slice(0, topN);

    sliced.sort((a, b) => {
      const val = (item: ScoredCard): string | number => {
        switch (sortKey) {
          case "taskCode":
            return item.taskCode;
          case "title":
            return item.title;
          case "phase":
            return item.phase;
          case "workArea":
            return item.workArea;
          case "currentShift":
            return item.currentShift;
          case "mlScore":
            return item.mlScore;
          case "baselineRate":
            return item.baselineRate;
          case "isCriticalPath":
            return item.isCriticalPath ? 1 : 0;
          default:
            return item.mlScore;
        }
      };
      const av = val(a);
      const bv = val(b);
      if (av < bv) return sortAsc ? -1 : 1;
      if (av > bv) return sortAsc ? 1 : -1;
      return 0;
    });
    return sliced;
  }, [scores, topN, sortKey, sortAsc]);

  const selectedCard = useMemo(
    () =>
      sortedTopScores.find((c) => c.cardId === selectedCardId) ??
      sortedTopScores[0] ??
      null,
    [sortedTopScores, selectedCardId],
  );

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === "mlScore" || key === "baselineRate" ? false : true);
    }
  };

  const handleSelectRow = (row: ScoredCard) => {
    setSelectedCardId(row.cardId);
    if (aiAdvice && aiAdvice.cardId !== row.cardId) {
      setAiAdvice(null);
    }
  };

  const handleExportCsv = () => {
    if (!activeCheckId || sortedTopScores.length === 0) return;
    const headers = [
      "rang",
      "check_id",
      "card_id",
      "task_code",
      "title",
      "phase",
      "work_area",
      "current_shift",
      "ml_score_niet_gekalibreerd",
      "historical_baseline_rate",
      "is_critical_path",
      "dependencies_summary",
      "historical_note",
    ];
    const lines = [
      headers.join(","),
      ...sortedTopScores.map((row, idx) =>
        [
          idx + 1,
          activeCheckId,
          row.cardId,
          row.taskCode,
          row.title,
          row.phase,
          row.workArea,
          row.currentShift,
          row.mlScore.toFixed(4),
          row.baselineRate.toFixed(4),
          row.isCriticalPath ? 1 : 0,
          row.dependenciesSummary,
          row.historicalNote,
        ]
          .map(csvEscape)
          .join(","),
      ),
    ];
    const blob = new Blob(["\ufeff" + lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reviewpunten-${activeCheckId}-top${topN}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExplainWithChatGpt = async () => {
    if (!activeCheckId || !selectedCard) return;
    setAiLoading(true);
    try {
      const res = await onRequestAiAdvice(
        activeCheckId,
        selectedCard.cardId,
        `Leg uit waarom taakkaart ${selectedCard.taskCode} (${selectedCard.title}) hoog scoort als reviewpunt (ML-score ${(selectedCard.mlScore * 100).toFixed(1)}%, historische baseline ${(selectedCard.baselineRate * 100).toFixed(1)}%) en waarop de lead engineer moet letten.`,
      );
      if (res) {
        setAiAdvice(res);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const columns: DataGridColumn<ScoredCard>[] = [
    {
      key: "rank",
      label: "#",
      width: "40px",
      align: "right",
      render: (_r, idx) => <span className="mono">{idx + 1}</span>,
    },
    {
      key: "taskCode",
      label: "Taakcode",
      width: "110px",
      sortable: true,
      render: (r) => <span className="mono">{r.taskCode}</span>,
    },
    {
      key: "title",
      label: "Omschrijving",
      sortable: true,
      render: (r) => r.title,
    },
    {
      key: "workArea",
      label: "Werkgebied",
      width: "115px",
      sortable: true,
      render: (r) => r.workArea,
    },
    {
      key: "currentShift",
      label: "Shift",
      width: "58px",
      align: "right",
      sortable: true,
      render: (r) => <span className="mono">S{r.currentShift}</span>,
    },
    {
      key: "mlScore",
      label: "ML-score (niet gekalibreerd)",
      width: "165px",
      align: "right",
      sortable: true,
      render: (r) => (
        <span className="mono" style={{ fontWeight: 650 }}>
          {(r.mlScore * 100).toFixed(1)}%
        </span>
      ),
    },
    {
      key: "baselineRate",
      label: "Hist. baseline",
      width: "96px",
      align: "right",
      sortable: true,
      render: (r) => <span className="mono">{(r.baselineRate * 100).toFixed(1)}%</span>,
    },
    {
      key: "dependenciesSummary",
      label: "Afhankelijkheden",
      width: "135px",
      render: (r) => r.dependenciesSummary,
    },
    {
      key: "isCriticalPath",
      label: "Kritiek",
      width: "76px",
      sortable: true,
      render: (r) =>
        r.isCriticalPath ? (
          <SemanticPill tone="danger">Kritiek</SemanticPill>
        ) : (
          <SemanticPill tone="neutral">Normaal</SemanticPill>
        ),
    },
  ];

  return (
    <div className="split-view-col">
      {/* Top Toolbar Card */}
      <div className="section-card">
        <div
          className="row-gap-6"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div className="row-gap-6">
            <FluentIcon name="warning" size={14} tint="warning" />
            <strong style={{ fontSize: 13.5 }}>Prioritaire Reviewpunten</strong>
            <select
              className="select"
              aria-label="Actieve check"
              value={activeCheckId ?? ""}
              onChange={(e) => onSelectCheck(e.target.value)}
              style={{ maxWidth: 280 }}
            >
              {checks.length === 0 && <option value="">Geen checks geladen</option>}
              {checks.map((c) => (
                <option key={c.checkId} value={c.checkId}>
                  {c.checkId} — {c.checkName}
                </option>
              ))}
            </select>

            <label className="muted-text" htmlFor="top-n-select" style={{ fontSize: 12 }}>
              Top-N:
            </label>
            <select
              id="top-n-select"
              className="select"
              value={topN}
              onChange={(e) => setTopN(Number(e.target.value))}
              style={{ width: 78 }}
            >
              {TOP_N_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  Top {n}
                </option>
              ))}
            </select>

            <SemanticPill tone={modelVersion ? "imported" : "warning"}>
              {modelVersion
                ? `Model: ${modelVersion}`
                : "Baseline-scoring (nog geen model gepubliceerd)"}
            </SemanticPill>
          </div>

          <div className="row-gap-6">
            <button
              type="button"
              className="btn"
              disabled={busy || !activeCheckId}
              onClick={() => activeCheckId && onRefreshScores(activeCheckId)}
            >
              <FluentIcon name="refresh" size={14} />
              <span>Herbereken scores</span>
            </button>
            <button
              type="button"
              className="btn btn-teal"
              disabled={sortedTopScores.length === 0}
              onClick={handleExportCsv}
            >
              <FluentIcon name="download" size={14} tint="teal" />
              <span>Exporteer CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Top-N Grid + Explanation Drawer */}
      <div className="split-view" style={{ flex: 1 }}>
        <div className="section-card" style={{ flex: 1 }}>
          <div className="section-card-header">
            <h3 className="section-title">
              Gerangschikte kaarten ({sortedTopScores.length} van {scores.length})
            </h3>
            <span className="muted-text" style={{ fontSize: 12 }}>
              ML-scores zijn niet gekalibreerde rangschikkingskansen
            </span>
          </div>

          <DataGrid
            rows={sortedTopScores}
            columns={columns}
            rowKey={(r) => r.cardId}
            selectedKey={selectedCard?.cardId ?? null}
            onSelect={handleSelectRow}
            onDoubleClick={(r) =>
              activeCheckId && onOpenCardInPlanning(activeCheckId, r.cardId)
            }
            sortKey={sortKey}
            sortAsc={sortAsc}
            onSortChange={handleSort}
            emptyText="Geen gescoorde kaarten beschikbaar. Laad eerst een check of train het model."
          />
        </div>

        {/* 1-Click ChatGPT Explanation Drawer */}
        <div
          className="section-card"
          style={{ width: 370, minWidth: 300, flexShrink: 0 }}
        >
          <div className="section-card-header">
            <h3 className="section-title">
              <FluentIcon name="sparkle" size={14} tint="accent" />
              <span>Review-uitleg &amp; AI-analyse</span>
            </h3>
            {selectedCard && activeCheckId && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenCardInPlanning(activeCheckId, selectedCard.cardId)}
              >
                Open in planning
              </button>
            )}
          </div>

          <div className="scroll-area col-gap-7" style={{ gap: 8 }}>
            {!selectedCard ? (
              <div className="readonly-box muted-text">
                Selecteer een reviewpunt in de tabel om details en ChatGPT-uitleg te
                bekijken.
              </div>
            ) : (
              <>
                <div className="readonly-box col-gap-7" style={{ gap: 5 }}>
                  <div className="row-gap-6" style={{ justifyContent: "space-between" }}>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {selectedCard.taskCode}
                    </span>
                    <div className="row-gap-6">
                      <SemanticPill tone="imported">
                        ML {(selectedCard.mlScore * 100).toFixed(1)}% (niet gekalibreerd)
                      </SemanticPill>
                      {selectedCard.isCriticalPath && (
                        <SemanticPill tone="danger">Kritiek pad</SemanticPill>
                      )}
                    </div>
                  </div>
                  <strong style={{ fontSize: 13.5 }}>{selectedCard.title}</strong>
                  <div className="kv-grid" style={{ marginTop: 2 }}>
                    <span className="kv-label">Fase / Werkgebied</span>
                    <span>
                      {selectedCard.phase} · {selectedCard.workArea}
                    </span>
                    <span className="kv-label">Shift</span>
                    <span className="mono">
                      Gepland S{selectedCard.plannedShift} → Huidig S
                      {selectedCard.currentShift}
                    </span>
                    <span className="kv-label">Hist. baseline</span>
                    <span className="mono">
                      {(selectedCard.baselineRate * 100).toFixed(1)}%
                    </span>
                    <span className="kv-label">Afhankelijkheden</span>
                    <span>{selectedCard.dependenciesSummary}</span>
                    <span className="kv-label">Historische notitie</span>
                    <span>{selectedCard.historicalNote}</span>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || aiLoading || !activeCheckId}
                  onClick={() => void handleExplainWithChatGpt()}
                >
                  <FluentIcon name="sparkle" size={14} />
                  <span>
                    {aiLoading
                      ? "ChatGPT-uitleg ophalen..."
                      : "Vraag 1-klik ChatGPT-uitleg"}
                  </span>
                </button>

                {aiAdvice && aiAdvice.cardId === selectedCard.cardId && (
                  <AiAdviceCard advice={aiAdvice} />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
