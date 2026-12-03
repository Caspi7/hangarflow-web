import React, { useMemo, useState } from "react";
import type {
  EvalCheckDisplayRow,
  ModelVersionSummary,
  TrainReport,
} from "../../shared/types.ts";
import { DataGrid, type DataGridColumn } from "../components/DataGrid.tsx";
import { FluentIcon } from "../components/FluentIcon.tsx";
import { SemanticPill, type PillTone } from "../components/SemanticPill.tsx";

interface ModelViewProps {
  versions: ModelVersionSummary[];
  activeVersion: string | null;
  latestReport: TrainReport | null;
  busy: boolean;
  onTrainModel: () => void;
  onPublishModel: (version: string) => void;
  onRefreshModels: () => void;
}

const SPLIT_TONE: Record<EvalCheckDisplayRow["splitLabel"], PillTone> = {
  Train: "drive",
  Validatie: "warning",
  Test: "teal",
};

export const ModelView: React.FC<ModelViewProps> = ({
  versions,
  activeVersion,
  latestReport,
  busy,
  onTrainModel,
  onPublishModel,
  onRefreshModels,
}) => {
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);

  const displayedModel = useMemo(() => {
    if (selectedVersion) {
      return versions.find((v) => v.version === selectedVersion) ?? null;
    }
    return versions.find((v) => v.version === activeVersion) ?? versions[0] ?? null;
  }, [versions, selectedVersion, activeVersion]);

  const report = latestReport ?? displayedModel?.report ?? null;

  const evalColumns: DataGridColumn<EvalCheckDisplayRow>[] = [
    {
      key: "checkId",
      label: "Check ID",
      width: "110px",
      render: (r) => <span className="mono">{r.checkId}</span>,
    },
    {
      key: "checkName",
      label: "Checknaam",
      render: (r) => r.checkName,
    },
    {
      key: "splitLabel",
      label: "Split",
      width: "92px",
      render: (r) => (
        <SemanticPill tone={SPLIT_TONE[r.splitLabel]}>{r.splitLabel}</SemanticPill>
      ),
    },
    {
      key: "histHits20",
      label: "Hist. Hits@20",
      width: "96px",
      align: "right",
      render: (r) => <span className="mono">{r.histHits20}</span>,
    },
    {
      key: "mlHits20",
      label: "ML Hits@20",
      width: "92px",
      align: "right",
      render: (r) => (
        <span className="mono" style={{ fontWeight: 650 }}>
          {r.mlHits20}
        </span>
      ),
    },
    {
      key: "histRecall20",
      label: "Hist. Recall@20",
      width: "108px",
      align: "right",
      render: (r) => (
        <span className="mono">{(r.histRecall20 * 100).toFixed(1)}%</span>
      ),
    },
    {
      key: "mlRecall20",
      label: "ML Recall@20",
      width: "104px",
      align: "right",
      render: (r) => (
        <span className="mono" style={{ fontWeight: 650 }}>
          {(r.mlRecall20 * 100).toFixed(1)}%
        </span>
      ),
    },
    {
      key: "delta",
      label: "Delta Hits",
      width: "92px",
      align: "right",
      render: (r) => {
        const diff = r.mlHits20 - r.histHits20;
        return (
          <SemanticPill tone={diff > 0 ? "success" : diff < 0 ? "danger" : "neutral"}>
            {diff > 0 ? `+${diff}` : String(diff)}
          </SemanticPill>
        );
      },
    },
  ];

  const versionColumns: DataGridColumn<ModelVersionSummary>[] = [
    {
      key: "version",
      label: "Versie",
      width: "130px",
      render: (v) => <span className="mono">{v.version}</span>,
    },
    {
      key: "trainedAt",
      label: "Getraind op",
      width: "165px",
      render: (v) => (
        <span className="mono">{v.trainedAt.slice(0, 19).replace("T", " ")}</span>
      ),
    },
    {
      key: "trainRows",
      label: "Rijen",
      width: "68px",
      align: "right",
      render: (v) => v.trainRows,
    },
    {
      key: "accuracy",
      label: "Acc.",
      width: "68px",
      align: "right",
      render: (v) => `${(v.accuracy * 100).toFixed(1)}%`,
    },
    {
      key: "f1Score",
      label: "F1",
      width: "66px",
      align: "right",
      render: (v) => `${(v.f1Score * 100).toFixed(1)}%`,
    },
    {
      key: "isActive",
      label: "Status",
      width: "110px",
      render: (v) =>
        v.isActive || v.version === activeVersion ? (
          <SemanticPill tone="success" dot>
            Gepubliceerd
          </SemanticPill>
        ) : (
          <SemanticPill tone="neutral">Opgeslagen</SemanticPill>
        ),
    },
    {
      key: "notes",
      label: "Notities",
      render: (v) => v.notes,
    },
  ];

  return (
    <div className="split-view-col">
      {/* Top Action & Split Summary Card */}
      <div className="section-card">
        <div
          className="row-gap-6"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div className="row-gap-6">
            <FluentIcon name="model" size={14} tint="imported" />
            <strong style={{ fontSize: 13.5 }}>
              Server-side ML-training &amp; Evaluatie
            </strong>
            <SemanticPill tone={activeVersion ? "success" : "warning"} dot>
              {activeVersion
                ? `Actief model: ${activeVersion}`
                : "Nog geen actief model gepubliceerd"}
            </SemanticPill>
          </div>

          <div className="row-gap-6">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={onRefreshModels}
            >
              <FluentIcon name="refresh" size={14} />
              <span>Vernieuwen</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={onTrainModel}
            >
              <FluentIcon name="model" size={14} />
              <span>Train model op PostgreSQL</span>
            </button>
            {displayedModel && displayedModel.version !== activeVersion && (
              <button
                type="button"
                className="btn btn-success"
                disabled={busy}
                onClick={() => onPublishModel(displayedModel.version)}
              >
                <FluentIcon name="check" size={14} tint="success" />
                <span>Publiceer actief model ({displayedModel.version})</span>
              </button>
            )}
          </div>
        </div>

        {/* Chronological Split Summary + Aggregate Baseline vs ML */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: 8,
          }}
        >
          <div className="readonly-box">
            <div className="field-label">Train-split</div>
            <div style={{ fontSize: 12.5 }}>
              {report ? report.trainSummary : "Nog niet getraind"}
            </div>
          </div>
          <div className="readonly-box">
            <div className="field-label">Validatie-split</div>
            <div style={{ fontSize: 12.5 }}>
              {report ? report.valSummary : "Nog niet getraind"}
            </div>
          </div>
          <div className="readonly-box">
            <div className="field-label">Test-split</div>
            <div style={{ fontSize: 12.5 }}>
              {report ? report.testSummary : "Nog niet getraind"}
            </div>
          </div>
          <div className="readonly-box">
            <div className="field-label">Gem. Top-20 (ML vs. Baseline)</div>
            <div style={{ fontSize: 12.5, fontWeight: 650 }}>
              {report
                ? `ML ${report.mlAvgHits20.toFixed(1)} hits (${(
                    report.mlAvgRecall20 * 100
                  ).toFixed(1)}%) vs. Hist ${report.histAvgHits20.toFixed(
                    1,
                  )} hits (${(report.histAvgRecall20 * 100).toFixed(1)}%)`
                : "Train model om resultaten te berekenen"}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Split: Top-20 Comparison Table + Saved Model Versions + Desktop JSONB Card */}
      <div className="split-view" style={{ flex: 1 }}>
        <div className="section-card" style={{ flex: 1.25 }}>
          <div className="section-card-header">
            <h3 className="section-title">
              Top-20 Hits &amp; Recall vergelijking per check (ML vs. Historische
              baseline)
            </h3>
            {report && (
              <SemanticPill tone="imported">Versie {report.version}</SemanticPill>
            )}
          </div>
          <DataGrid
            rows={report?.checkRows ?? []}
            columns={evalColumns}
            rowKey={(r) => `${r.checkId}-${r.splitLabel}`}
            emptyText="Nog geen evaluatierapport beschikbaar. Klik op 'Train model op PostgreSQL'."
          />
        </div>

        <div className="split-view-col" style={{ flex: 1 }}>
          <div className="section-card" style={{ flex: 1 }}>
            <div className="section-card-header">
              <h3 className="section-title">
                Opgeslagen modelversies (`model_versions`)
              </h3>
              {displayedModel && (
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  disabled={busy || displayedModel.version === activeVersion}
                  onClick={() => onPublishModel(displayedModel.version)}
                >
                  Publiceer actief model
                </button>
              )}
            </div>
            <DataGrid
              rows={versions}
              columns={versionColumns}
              rowKey={(v) => v.version}
              selectedKey={displayedModel?.version ?? null}
              onSelect={(v) => setSelectedVersion(v.version)}
              emptyText="Nog geen modelversies opgeslagen."
            />
          </div>

          <div className="section-card" style={{ flexShrink: 0 }}>
            <div className="section-card-header">
              <h3 className="section-title">
                <FluentIcon name="notes" size={14} tint="drive" />
                <span>Web-training &amp; JSONB-compatibiliteit met Desktop Rust</span>
              </h3>
              <SemanticPill tone="drive">Portable ModelArtifact</SemanticPill>
            </div>
            <div className="readonly-box" style={{ fontSize: 12.5 }}>
              De server traint een geregulariseerde logistische regressie rechtstreeks op
              de PostgreSQL/PGlite-tabellen <span className="mono">task_cards</span>,{" "}
              <span className="mono">dependencies</span> en{" "}
              <span className="mono">reviews</span>. Het getrainde artefact wordt als
              gestandaardiseerd JSONB-object (<span className="mono">vocab</span>,{" "}
              <span className="mono">weights</span>, <span className="mono">bias</span>,{" "}
              <span className="mono">numMeans</span>,{" "}
              <span className="mono">numStds</span>,{" "}
              <span className="mono">taskStats</span>,{" "}
              <span className="mono">groupStats</span>) opgeslagen in{" "}
              <span className="mono">model_versions</span>, volledig uitwisselbaar met
              de Rust-engine in <span className="mono">kp04-c-check-desktop</span>.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
