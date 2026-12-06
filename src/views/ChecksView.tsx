import React, { useMemo, useRef, useState } from "react";
import type {
  CheckSummary,
  CsvPreviewResult,
  ImportErrorDetail,
} from "../../shared/types.ts";
import { DataGrid, type DataGridColumn } from "../components/DataGrid.tsx";
import { FluentIcon } from "../components/FluentIcon.tsx";
import { SemanticPill } from "../components/SemanticPill.tsx";

interface ExampleFiles {
  cardsFileName: string;
  cardsCsv: string;
  depsFileName: string;
  depsCsv: string;
  reviewsFileName: string;
  reviewsCsv: string;
}

interface LoadedDatasetPayload {
  preview: CsvPreviewResult;
  imported: CheckSummary[];
  message: string;
  files?: ExampleFiles;
}

interface ChecksViewProps {
  checks: CheckSummary[];
  activeCheckId: string | null;
  busy: boolean;
  onSelectCheck: (checkId: string) => void;
  onOpenPlanning: (checkId: string) => void;
  onFetchExampleFiles: () => Promise<ExampleFiles | null>;
  onResetDataset: () => Promise<LoadedDatasetPayload | null>;
  onClearDataset: () => Promise<string | null>;
  onImportCsv: (payload: {
    cardsCsv: string;
    depsCsv?: string;
    reviewsCsv?: string;
    source: string;
    dryRun: boolean;
    replaceExisting?: boolean;
  }) => Promise<{ preview: CsvPreviewResult; imported?: CheckSummary[] } | null>;
}

export const ChecksView: React.FC<ChecksViewProps> = ({
  checks,
  activeCheckId,
  busy,
  onSelectCheck,
  onOpenPlanning,
  onFetchExampleFiles,
  onResetDataset,
  onClearDataset,
  onImportCsv,
}) => {
  const [sortKey, setSortKey] = useState<string>("startDate");
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [sidebarLimit, setSidebarLimit] = useState<number>(50);

  const [cardsCsv, setCardsCsv] = useState<string>("");
  const [cardsFileName, setCardsFileName] = useState<string>("");
  const [depsCsv, setDepsCsv] = useState<string>("");
  const [depsFileName, setDepsFileName] = useState<string>("");
  const [reviewsCsv, setReviewsCsv] = useState<string>("");
  const [reviewsFileName, setReviewsFileName] = useState<string>("");
  const [preview, setPreview] = useState<CsvPreviewResult | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);

  const cardsInputRef = useRef<HTMLInputElement>(null);
  const depsInputRef = useRef<HTMLInputElement>(null);
  const reviewsInputRef = useRef<HTMLInputElement>(null);

  const activeCheck = useMemo(
    () => checks.find((c) => c.checkId === activeCheckId) ?? checks[0] ?? null,
    [checks, activeCheckId],
  );

  const visibleSidebarChecks = useMemo(() => {
    const sliced = checks.slice(0, sidebarLimit);
    if (activeCheck && !sliced.some((c) => c.checkId === activeCheck.checkId)) {
      return [activeCheck, ...sliced];
    }
    return sliced;
  }, [checks, sidebarLimit, activeCheck]);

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
      replaceExisting: dryRun ? false : replaceExisting,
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

  const clearInputs = () => {
    setCardsCsv("");
    setCardsFileName("");
    setDepsCsv("");
    setDepsFileName("");
    setReviewsCsv("");
    setReviewsFileName("");
    if (cardsInputRef.current) cardsInputRef.current.value = "";
    if (depsInputRef.current) depsInputRef.current.value = "";
    if (reviewsInputRef.current) reviewsInputRef.current.value = "";
    setPreview(null);
  };

  const applyCategoryExample = async (category: "cards" | "deps" | "reviews" | "all") => {
    setImportMessage(null);
    setPreview(null);
    const files = await onFetchExampleFiles();
    if (!files) return;
    if (category === "cards" || category === "all") {
      setCardsCsv(files.cardsCsv);
      setCardsFileName(files.cardsFileName);
      assignSyntheticInputFile(cardsInputRef.current, files.cardsFileName, files.cardsCsv);
    }
    if (category === "deps" || category === "all") {
      setDepsCsv(files.depsCsv);
      setDepsFileName(files.depsFileName);
      assignSyntheticInputFile(depsInputRef.current, files.depsFileName, files.depsCsv);
    }
    if (category === "reviews" || category === "all") {
      setReviewsCsv(files.reviewsCsv);
      setReviewsFileName(files.reviewsFileName);
      assignSyntheticInputFile(reviewsInputRef.current, files.reviewsFileName, files.reviewsCsv);
    }
  };

  const runResetDataset = async () => {
    setImportMessage(null);
    const res = await onResetDataset();
    if (!res) return;
    if (res.files) {
      setCardsCsv(res.files.cardsCsv);
      setCardsFileName(res.files.cardsFileName);
      setDepsCsv(res.files.depsCsv);
      setDepsFileName(res.files.depsFileName);
      setReviewsCsv(res.files.reviewsCsv);
      setReviewsFileName(res.files.reviewsFileName);
      assignSyntheticInputFile(cardsInputRef.current, res.files.cardsFileName, res.files.cardsCsv);
      assignSyntheticInputFile(depsInputRef.current, res.files.depsFileName, res.files.depsCsv);
      assignSyntheticInputFile(reviewsInputRef.current, res.files.reviewsFileName, res.files.reviewsCsv);
    }
    setPreview(res.preview);
    setImportMessage(res.message);
  };

  const runClearDataset = async () => {
    const msg = await onClearDataset();
    if (msg) {
      clearInputs();
      setImportMessage(msg);
    }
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
              Nog geen checks in de database. Laad rechts{" "}
              <strong>Voorbeelddata</strong> of importeer eigen CSV-bestanden.
            </div>
          ) : (
            <>
              {visibleSidebarChecks.map((c) => {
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
              })}
              {checks.length > sidebarLimit && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setSidebarLimit((n) => n + 50)}
                >
                  Meer checks tonen ({checks.length - visibleSidebarChecks.length} over)
                </button>
              )}
            </>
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
                className="btn btn-teal"
                disabled={busy}
                title="Zet alle 3 de standaard voorbeeld-CSV's in de invoervelden hieronder (nog niet geïmporteerd)."
                onClick={() => void applyCategoryExample("all")}
              >
                <FluentIcon name="drive" size={14} tint="teal" />
                <span>Laad alle voorbeelddata</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                title="Wist oude aanpassingen en laadt een schone werk-kopie van de standaard voorbeelddata (seed=2026) in PostgreSQL."
                onClick={() => void runResetDataset()}
              >
                <FluentIcon name="refresh" size={14} />
                <span>Reset naar standaard dataset</span>
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy || checks.length === 0}
                title="Wist alle actieve checks, taakkaarten, mutaties en modelversies uit de database."
                onClick={() => void runClearDataset()}
              >
                <FluentIcon name="close" size={14} tint="danger" />
                <span>Dataset wissen</span>
              </button>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
              gap: 8,
            }}
          >
            <div className="readonly-box">
              <div
                className="row-gap-6"
                style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}
              >
                <label className="field-label" htmlFor="csv-cards-input" style={{ marginBottom: 0 }}>
                  1. Taakkaarten CSV (verplicht)
                </label>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => void applyCategoryExample("cards")}
                >
                  Laad voorbeelddata
                </button>
              </div>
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
                {cardsFileName || "Nog geen taakkaarten.csv gekozen"}
              </div>
            </div>

            <div className="readonly-box">
              <div
                className="row-gap-6"
                style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}
              >
                <label className="field-label" htmlFor="csv-deps-input" style={{ marginBottom: 0 }}>
                  2. Afhankelijkheden CSV (optioneel)
                </label>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => void applyCategoryExample("deps")}
                >
                  Laad voorbeelddata
                </button>
              </div>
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
                {depsFileName || "Optioneel: afhankelijkheden.csv"}
              </div>
            </div>

            <div className="readonly-box">
              <div
                className="row-gap-6"
                style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}
              >
                <label className="field-label" htmlFor="csv-reviews-input" style={{ marginBottom: 0 }}>
                  3. Leadreviews CSV (optioneel)
                </label>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => void applyCategoryExample("reviews")}
                >
                  Laad voorbeelddata
                </button>
              </div>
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
                {reviewsFileName || "Optioneel: leadreviews.csv"}
              </div>
            </div>
          </div>

          <div className="row-gap-6" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <div className="row-gap-6" style={{ flexWrap: "wrap" }}>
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
              <label
                className="row-gap-6 muted-text"
                style={{ fontSize: 12, cursor: "pointer", userSelect: "none" }}
              >
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                />
                <span>Vervang bestaande werkset bij import</span>
              </label>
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
            <div style={{ minHeight: 170, maxHeight: 240, display: "flex", flexDirection: "column" }}>
              <DataGrid
                rows={preview.errors}
                columns={errorColumns}
                rowKey={(err, i) => `${err.file}-${err.row}-${err.column}-${i}`}
                pagination={{
                  defaultPageSize: 50,
                  pageSizeOptions: [25, 50, 100, 250],
                  itemLabel: "fouten",
                }}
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
            emptyText="Nog geen checks geladen. Klik op 'Laad alle voorbeelddata' + 'Importeer naar PostgreSQL' of 'Reset naar standaard dataset'."
            pagination={{
              defaultPageSize: 50,
              pageSizeOptions: [25, 50, 100, 250],
              itemLabel: "checks",
            }}
          />
        </div>
      </div>
    </div>
  );
};
