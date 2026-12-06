import React, { useMemo, useRef, useState } from "react";
import type {
  CheckSummary,
  CsvPreviewResult,
  ImportErrorDetail,
} from "../../shared/types.ts";
import { DataGrid, type DataGridColumn } from "../components/DataGrid.tsx";
import { FluentIcon } from "../components/FluentIcon.tsx";
import { SemanticPill } from "../components/SemanticPill.tsx";

interface LoadedDatasetPayload {
  preview: CsvPreviewResult;
  imported: CheckSummary[];
  message: string;
  files: {
    cardsFileName: string;
    cardsCsv: string;
    depsFileName: string;
    depsCsv: string;
    reviewsFileName: string;
    reviewsCsv: string;
  };
}

interface ChecksViewProps {
  checks: CheckSummary[];
  activeCheckId: string | null;
  busy: boolean;
  onSelectCheck: (checkId: string) => void;
  onOpenPlanning: (checkId: string) => void;
  onLoadDemo: () => Promise<LoadedDatasetPayload | null>;
  onLoadGenerated: () => Promise<LoadedDatasetPayload | null>;
  onImportCsv: (payload: {
    cardsCsv: string;
    depsCsv?: string;
    reviewsCsv?: string;
    source: string;
    dryRun: boolean;
  }) => Promise<{ preview: CsvPreviewResult; imported?: CheckSummary[] } | null>;
}

export const ChecksView: React.FC<ChecksViewProps> = ({
  checks,
  activeCheckId,
  busy,
  onSelectCheck,
  onOpenPlanning,
  onLoadDemo,
  onLoadGenerated,
  onImportCsv,
}) => {
  const [sortKey, setSortKey] = useState<string>("startDate");
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const [cardsCsv, setCardsCsv] = useState<string>("");
  const [cardsFileName, setCardsFileName] = useState<string>("");
  const [depsCsv, setDepsCsv] = useState<string>("");
  const [depsFileName, setDepsFileName] = useState<string>("");
  const [reviewsCsv, setReviewsCsv] = useState<string>("");
  const [reviewsFileName, setReviewsFileName] = useState<string>("");
  const [preview, setPreview] = useState<CsvPreviewResult | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  const cardsInputRef = useRef<HTMLInputElement>(null);
  const depsInputRef = useRef<HTMLInputElement>(null);
  const reviewsInputRef = useRef<HTMLInputElement>(null);

  const activeCheck = useMemo(
    () => checks.find((c) => c.checkId === activeCheckId) ?? checks[0] ?? null,
    [checks, activeCheckId],
  );

  const sortedChecks = useMemo(() => {
    const copy = [...checks];
    copy.sort((a, b) => {
      const val = (c: CheckSummary): string | number => {
        switch (sortKey) {
          case "checkId":
            return c.checkId;
          case "checkName":
            return c.checkName;
          case "startDate":
            return c.startDate;
          case "cardCount":
            return c.cardCount;
          case "dependencyCount":
            return c.dependencyCount;
          case "reviewCount":
            return c.reviewCount;
          case "criticalCount":
            return c.criticalCount;
          case "source":
            return c.source;
          default:
            return c.startDate;
        }
      };
      const av = val(a);
      const bv = val(b);
      if (av < bv) return sortAsc ? -1 : 1;
      if (av > bv) return sortAsc ? 1 : -1;
      return 0;
    });
    return copy;
  }, [checks, sortKey, sortAsc]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const handleFilePick = async (
    file: File | undefined,
    setContent: (val: string) => void,
    setName: (val: string) => void,
  ) => {
    if (!file) return;
    const text = await file.text();
    setContent(text);
    setName(file.name);
    setPreview(null);
    setImportMessage(null);
  };

  const runValidateOrImport = async (dryRun: boolean) => {
    if (!cardsCsv.trim()) return;
    setImportMessage(null);
    const res = await onImportCsv({
      cardsCsv,
      depsCsv: depsCsv.trim() ? depsCsv : undefined,
      reviewsCsv: reviewsCsv.trim() ? reviewsCsv : undefined,
      source: "CSV",
      dryRun,
    });
    if (res) {
      setPreview(res.preview);
      if (!dryRun && res.imported && res.imported.length > 0) {
        setImportMessage(
          `${res.imported.length} check(s) succesvol geïmporteerd naar de database.`,
        );
      }
    }
  };

  const assignSyntheticInputFile = (
    input: HTMLInputElement | null,
    fileName: string,
    contents: string,
  ) => {
    if (!input || typeof DataTransfer === "undefined" || typeof File === "undefined") return;
    try {
      const dt = new DataTransfer();
      dt.items.add(new File([contents], fileName, { type: "text/csv" }));
      input.files = dt.files;
    } catch {
      // Ignore if browser blocks programmatic FileList assignment
    }
  };

  const applyLoadedDataset = (res: LoadedDatasetPayload | null) => {
    if (!res) return;
    setCardsCsv(res.files.cardsCsv);
    setCardsFileName(res.files.cardsFileName);
    setDepsCsv(res.files.depsCsv);
    setDepsFileName(res.files.depsFileName);
    setReviewsCsv(res.files.reviewsCsv);
    setReviewsFileName(res.files.reviewsFileName);
    assignSyntheticInputFile(cardsInputRef.current, res.files.cardsFileName, res.files.cardsCsv);
    assignSyntheticInputFile(depsInputRef.current, res.files.depsFileName, res.files.depsCsv);
    assignSyntheticInputFile(reviewsInputRef.current, res.files.reviewsFileName, res.files.reviewsCsv);
    setPreview(res.preview);
    setImportMessage(res.message);
  };

  const runLoadDemo = async () => {
    setImportMessage(null);
    applyLoadedDataset(await onLoadDemo());
  };

  const runLoadGenerated = async () => {
    setImportMessage(null);
    applyLoadedDataset(await onLoadGenerated());
  };

  const checkColumns: DataGridColumn<CheckSummary>[] = [
    {
      key: "checkId",
      label: "Check ID",
      width: "115px",
      sortable: true,
      render: (c) => <span className="mono">{c.checkId}</span>,
    },
    {
      key: "checkName",
      label: "Checknaam",
      sortable: true,
      render: (c) => c.checkName,
    },
    {
      key: "startDate",
      label: "Startdatum",
      width: "96px",
      sortable: true,
      render: (c) => <span className="mono">{c.startDate}</span>,
    },
    {
      key: "cardCount",
      label: "Kaarten",
      width: "70px",
      align: "right",
      sortable: true,
      render: (c) => c.cardCount,
    },
    {
      key: "dependencyCount",
      label: "Afh.",
      width: "62px",
      align: "right",
      sortable: true,
      render: (c) => c.dependencyCount,
    },
    {
      key: "reviewCount",
      label: "Reviews",
      width: "70px",
      align: "right",
      sortable: true,
      render: (c) => c.reviewCount,
    },
    {
      key: "criticalCount",
      label: "Kritiek",
      width: "68px",
      align: "right",
      sortable: true,
      render: (c) => c.criticalCount,
    },
    {
      key: "source",
      label: "Bron",
      width: "84px",
      sortable: true,
      render: (c) => (
        <SemanticPill tone={c.source.toLowerCase().includes("demo") ? "drive" : "imported"}>
          {c.source}
        </SemanticPill>
      ),
    },
    {
      key: "status",
      label: "Status",
      width: "102px",
      render: (c) =>
        c.isFrozen ? (
          <SemanticPill tone="success" dot>
            Bevroren
          </SemanticPill>
        ) : (
          <SemanticPill tone="warning" dot>
            Open (v{c.activeVersion})
          </SemanticPill>
        ),
    },
  ];

  const errorColumns: DataGridColumn<ImportErrorDetail>[] = [
    {
      key: "file",
      label: "Bestand",
      width: "130px",
      render: (e) => <span className="mono">{e.file}</span>,
    },
    {
      key: "row",
      label: "Regel",
      width: "70px",
      align: "right",
      render: (e) => e.row,
    },
    {
      key: "column",
      label: "Kolom",
      width: "140px",
      render: (e) => <span className="mono">{e.column}</span>,
    },
    {
      key: "message",
      label: "Melding",
      render: (e) => e.message,
    },
  ];

  return (
    <div className="split-view">
      {/* Left Sidebar (~280px): Check List + Details Box */}
      <div
        className="section-card"
        style={{ width: 290, minWidth: 260, flexShrink: 0 }}
      >
        <div className="section-card-header">
          <h3 className="section-title">
            <FluentIcon name="folder" size={14} />
            <span>Checks ({checks.length})</span>
          </h3>
          {activeCheck && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onOpenPlanning(activeCheck.checkId)}
            >
              Open planning
            </button>
          )}
        </div>

        <div className="scroll-area col-gap-7" style={{ gap: 6 }}>
          {checks.length === 0 ? (
            <div className="readonly-box muted-text">
              Nog geen checks in de database. Klik rechts op{" "}
              <strong>Laad Demo (seed=42)</strong>,{" "}
              <strong>Laad Standaard Dataset (seed=2026)</strong> of importeer
              CSV-bestanden.
            </div>
          ) : (
            checks.map((c) => {
              const selected = activeCheck?.checkId === c.checkId;
              return (
                <div
                  key={c.checkId}
                  className={`sidebar-check-item${selected ? " is-selected" : ""}`}
                  onClick={() => onSelectCheck(c.checkId)}
                  onDoubleClick={() => onOpenPlanning(c.checkId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCheck(c.checkId);
                    }
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span className="mono" style={{ fontWeight: 650 }}>
                      {c.checkId}
                    </span>
                    <SemanticPill tone={c.isFrozen ? "success" : "warning"}>
                      {c.isFrozen ? "Bevroren" : `v${c.activeVersion}`}
                    </SemanticPill>
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {c.checkName}
                  </div>
                  <div className="muted-text" style={{ fontSize: 11.5 }}>
                    {c.startDate} · {c.cardCount} kaarten · {c.reviewCount} reviews
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Details Box */}
        <div className="readonly-box">
          <div className="section-title" style={{ fontSize: 12.5, marginBottom: 6 }}>
            Checkdetails
          </div>
          {activeCheck ? (
            <div className="kv-grid">
              <span className="kv-label">Check ID</span>
              <span className="mono">{activeCheck.checkId}</span>
              <span className="kv-label">Naam</span>
              <span>{activeCheck.checkName}</span>
              <span className="kv-label">Startdatum</span>
              <span className="mono">{activeCheck.startDate}</span>
              <span className="kv-label">Basisplan</span>
              <span className="mono">{activeCheck.basePlanId ?? "-"}</span>
              <span className="kv-label">Bron</span>
              <span>{activeCheck.source}</span>
              <span className="kv-label">Actieve versie</span>
              <span>v{activeCheck.activeVersion}</span>
              <span className="kv-label">Kaarten / Kritiek</span>
              <span>
                {activeCheck.cardCount} ({activeCheck.criticalCount} kritiek)
              </span>
              <span className="kv-label">Afhankelijkheden</span>
              <span>{activeCheck.dependencyCount}</span>
              <span className="kv-label">Reviews</span>
              <span>{activeCheck.reviewCount}</span>
            </div>
          ) : (
            <span className="muted-text">Geen check geselecteerd.</span>
          )}
        </div>
      </div>

      {/* Right Main Card: Demo Loader, CSV Import + Error Table, Check Metadata Grid */}
      <div className="split-view-col">
        <div className="section-card">
          <div className="section-card-header">
            <h3 className="section-title">
              <FluentIcon name="upload" size={14} tint="drive" />
              <span>Dataset laden &amp; CSV-import</span>
            </h3>
            <div className="row-gap-6">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void runLoadDemo()}
              >
                <FluentIcon name="drive" size={14} />
                <span>Laad Demo (seed=42)</span>
              </button>
              <button
                type="button"
                className="btn btn-teal"
                disabled={busy}
                title="Importeert de meegeleverde synthetische CSV's uit data/generated/ (6 checks, 216 taakkaarten, 5 afgerond + 1 open) via dezelfde importpipeline."
                onClick={() => void runLoadGenerated()}
              >
                <FluentIcon name="model" size={14} tint="teal" />
                <span>Laad Standaard Dataset (seed=2026)</span>
              </button>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 8,
            }}
          >
            <div className="readonly-box">
              <label className="field-label" htmlFor="csv-cards-input">
                1. Taakkaarten CSV (verplicht)
              </label>
              <input
                ref={cardsInputRef}
                id="csv-cards-input"
                type="file"
                accept=".csv,text/csv"
                style={{ width: "100%", fontSize: 12 }}
                onChange={(e) =>
                  void handleFilePick(
                    e.target.files?.[0],
                    setCardsCsv,
                    setCardsFileName,
                  )
                }
              />
              <div className="muted-text" style={{ fontSize: 11.5, marginTop: 3 }}>
                {cardsFileName || "Nog geen cards.csv gekozen"}
              </div>
            </div>

            <div className="readonly-box">
              <label className="field-label" htmlFor="csv-deps-input">
                2. Afhankelijkheden CSV (optioneel)
              </label>
              <input
                ref={depsInputRef}
                id="csv-deps-input"
                type="file"
                accept=".csv,text/csv"
                style={{ width: "100%", fontSize: 12 }}
                onChange={(e) =>
                  void handleFilePick(
                    e.target.files?.[0],
                    setDepsCsv,
                    setDepsFileName,
                  )
                }
              />
              <div className="muted-text" style={{ fontSize: 11.5, marginTop: 3 }}>
                {depsFileName || "Optioneel: dependencies.csv"}
              </div>
            </div>

            <div className="readonly-box">
              <label className="field-label" htmlFor="csv-reviews-input">
                3. Leadreviews CSV (optioneel)
              </label>
              <input
                ref={reviewsInputRef}
                id="csv-reviews-input"
                type="file"
                accept=".csv,text/csv"
                style={{ width: "100%", fontSize: 12 }}
                onChange={(e) =>
                  void handleFilePick(
                    e.target.files?.[0],
                    setReviewsCsv,
                    setReviewsFileName,
                  )
                }
              />
              <div className="muted-text" style={{ fontSize: 11.5, marginTop: 3 }}>
                {reviewsFileName || "Optioneel: reviews.csv"}
              </div>
            </div>
          </div>

          <div className="row-gap-6" style={{ justifyContent: "space-between" }}>
            <div className="row-gap-6">
              <button
                type="button"
                className="btn btn-accent"
                disabled={busy || !cardsCsv.trim()}
                onClick={() => void runValidateOrImport(true)}
              >
                <FluentIcon name="check" size={14} tint="accent" />
                <span>Voorbeeld &amp; Valideer</span>
              </button>
              <button
                type="button"
                className="btn btn-success"
                disabled={busy || !cardsCsv.trim() || (preview !== null && !preview.isValid)}
                onClick={() => void runValidateOrImport(false)}
              >
                <FluentIcon name="upload" size={14} tint="success" />
                <span>Importeer naar PostgreSQL</span>
              </button>
            </div>

            {preview && (
              <div className="row-gap-6">
                <SemanticPill tone={preview.isValid ? "success" : "danger"} dot>
                  {preview.isValid
                    ? "Validatie geslaagd"
                    : `${preview.errors.length} validatiefout(en)`}
                </SemanticPill>
                <SemanticPill tone="drive">
                  {preview.totalCards} kaarten
                </SemanticPill>
                <SemanticPill tone="teal">
                  {preview.totalDependencies} afh.
                </SemanticPill>
                <SemanticPill tone="imported">
                  {preview.totalReviews} reviews
                </SemanticPill>
              </div>
            )}
          </div>

          {importMessage && (
            <div className="banner banner-success">
              <FluentIcon name="check" size={14} tint="success" />
              <span>{importMessage}</span>
            </div>
          )}

          {preview && preview.errors.length > 0 && (
            <div style={{ height: 150, display: "flex", flexDirection: "column" }}>
              <DataGrid
                rows={preview.errors}
                columns={errorColumns}
                rowKey={(err, i) => `${err.file}-${err.row}-${err.column}-${i}`}
              />
            </div>
          )}
        </div>

        {/* Check Metadata Grid */}
        <div className="section-card" style={{ flex: 1, minHeight: 180 }}>
          <div className="section-card-header">
            <h3 className="section-title">
              <FluentIcon name="list" size={14} tint="teal" />
              <span>Alle checks in database (dubbelklik om te openen)</span>
            </h3>
            <span className="muted-text" style={{ fontSize: 12 }}>
              {checks.length} check(s)
            </span>
          </div>

          <DataGrid
            rows={sortedChecks}
            columns={checkColumns}
            rowKey={(c) => c.checkId}
            selectedKey={activeCheck?.checkId ?? null}
            onSelect={(c) => onSelectCheck(c.checkId)}
            onDoubleClick={(c) => onOpenPlanning(c.checkId)}
            sortKey={sortKey}
            sortAsc={sortAsc}
            onSortChange={handleSort}
            emptyText="Nog geen checks geladen. Klik op 'Laad Demo (seed=42)' of 'Laad Standaard Dataset (seed=2026)'."
          />
        </div>
      </div>
    </div>
  );
};
