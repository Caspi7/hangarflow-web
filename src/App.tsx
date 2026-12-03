import React, { useCallback, useEffect, useRef, useState } from "react";
import type {
  AiAdviceResponse,
  AiAuditLog,
  AiCheckSummaryResponse,
  CheckDetailPayload,
  CheckSummary,
  CsvPreviewResult,
  HealthStatus,
  ModelVersionSummary,
  ScoredCard,
  SecurityPosture,
  ThemeMode,
  TrainReport,
} from "../shared/types.ts";
import { api } from "./api/client.ts";
import { AppLogo, FluentIcon, type IconName, type IconTint } from "./components/FluentIcon.tsx";
import { AboutModal, HelpGuideModal, SettingsModal } from "./components/Modals.tsx";
import { SemanticPill } from "./components/SemanticPill.tsx";
import { AiSecurityView } from "./views/AiSecurityView.tsx";
import { ChecksView } from "./views/ChecksView.tsx";
import { ModelView } from "./views/ModelView.tsx";
import { PlanningView } from "./views/PlanningView.tsx";
import { ReviewPointsView } from "./views/ReviewPointsView.tsx";

type TabId = "checks" | "planning" | "reviews" | "model" | "ai";

const THEME_ORDER: ThemeMode[] = ["system", "light", "dark", "dark-blue"];
const THEME_LABELS: Record<ThemeMode, string> = {
  system: "Systeem",
  light: "Licht",
  dark: "Donker",
  "dark-blue": "Donkerblauw",
};

const DOMAIN_TABS: {
  id: TabId;
  label: string;
  icon: IconName;
  tint: IconTint;
  hint: string;
}[] = [
  {
    id: "checks",
    label: "Checks",
    icon: "drive",
    tint: "drive",
    hint: "Beheer C-checks, laad de demo (seed=42) of valideer en importeer CSV-bestanden.",
  },
  {
    id: "planning",
    label: "Planning",
    icon: "board",
    tint: "teal",
    hint: "Planning & Leadreview: vergelijk Oorspronkelijk vs. Na leadreview, verplaats kaarten en vraag ChatGPT-advies.",
  },
  {
    id: "reviews",
    label: "Reviewpunten",
    icon: "warning",
    tint: "warning",
    hint: "Bekijk Top-N geprioriteerde reviewpunten met ML-score, baseline en 1-klik ChatGPT-uitleg.",
  },
  {
    id: "model",
    label: "Model & Evaluatie",
    icon: "model",
    tint: "imported",
    hint: "Train server-side ML op PostgreSQL, vergelijk Top-20 Hits & Recall en publiceer versies.",
  },
  {
    id: "ai",
    label: "AI & Security",
    icon: "shield",
    tint: "accent",
    hint: "Genereer check-briefings, inspecteer ai_audit_logs en voer live Security Self-Tests uit.",
  },
];

function readSavedTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem("hangarflow_theme_mode");
    if (
      raw === "system" ||
      raw === "light" ||
      raw === "dark" ||
      raw === "dark-blue"
    ) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return "system";
}

function readSavedRole(): "Planner" | "Lead" {
  try {
    const raw = localStorage.getItem("hangarflow_role");
    if (raw === "Planner" || raw === "Lead") return raw;
  } catch {
    // Ignore storage errors
  }
  return "Lead";
}

function resolveEffectiveTheme(mode: ThemeMode): "light" | "dark" | "dark-blue" {
  if (mode === "system") {
    const prefersDark =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    return prefersDark ? "dark" : "light";
  }
  return mode;
}

export const App: React.FC = () => {
  const [themeMode, setThemeMode] = useState<ThemeMode>(readSavedTheme);
  const [role, setRole] = useState<"Planner" | "Lead">(readSavedRole);
  const [activeTab, setActiveTab] = useState<TabId>("checks");

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [checks, setChecks] = useState<CheckSummary[]>([]);
  const [activeCheckId, setActiveCheckId] = useState<string | null>(null);
  const [postReview, setPostReview] = useState<boolean>(() => readSavedRole() === "Lead");
  const [checkDetail, setCheckDetail] = useState<CheckDetailPayload | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  const [scoresModelVersion, setScoresModelVersion] = useState<string | null>(null);
  const [scores, setScores] = useState<ScoredCard[]>([]);

  const [modelVersions, setModelVersions] = useState<ModelVersionSummary[]>([]);
  const [activeModelVersion, setActiveModelVersion] = useState<string | null>(null);
  const [latestTrainReport, setLatestTrainReport] = useState<TrainReport | null>(null);

  const [auditLogs, setAuditLogs] = useState<AiAuditLog[]>([]);
  const [securityPosture, setSecurityPosture] = useState<SecurityPosture | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [etaLabel, setEtaLabel] = useState<string>("");
  const [statusText, setStatusText] = useState<string>(
    "Gereed · Verbinden met HangarFlow Web v2.0.0 backend...",
  );

  const [hoverHint, setHoverHint] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState<boolean>(false);
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  const [aboutModalTab, setAboutModalTab] = useState<"about" | "tech" | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const didBootRef = useRef<boolean>(false);

  const anyModalOpen = helpOpen || aboutModalTab !== null || settingsOpen || moreOpen;

  // Apply theme & listen to system prefers-color-scheme
  useEffect(() => {
    const applyTheme = () => {
      const resolved = resolveEffectiveTheme(themeMode);
      document.documentElement.setAttribute("data-theme", resolved);
    };
    applyTheme();
    try {
      localStorage.setItem("hangarflow_theme_mode", themeMode);
    } catch {
      // Ignore storage errors
    }
    if (themeMode !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", applyTheme);
    return () => mq.removeEventListener("change", applyTheme);
  }, [themeMode]);

  // Global F1 shortcut for HelpGuideModal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F1") {
        e.preventDefault();
        setMoreOpen(false);
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const cycleTheme = () => {
    const idx = THEME_ORDER.indexOf(themeMode);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    setThemeMode(next);
  };

  const handleRoleChange = (nextRole: "Planner" | "Lead") => {
    setRole(nextRole);
    setPostReview(nextRole === "Lead");
    try {
      localStorage.setItem("hangarflow_role", nextRole);
    } catch {
      // Ignore storage errors
    }
  };

  const startOperation = useCallback(
    async <T,>(
      label: string,
      estimatedEta: string,
      fn: (signal: AbortSignal, setPct: (pct: number) => void) => Promise<T>,
    ): Promise<T | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      setProgressPct(18);
      setEtaLabel(estimatedEta);
      setStatusText(label);
      try {
        const result = await fn(controller.signal, (pct) => setProgressPct(pct));
        setProgressPct(100);
        setEtaLabel("");
        return result;
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          setStatusText("Bewerking geannuleerd door gebruiker.");
          return null;
        }
        const msg = err instanceof Error ? err.message : "Onbekende fout opgetreden.";
        setStatusText(`Fout: ${msg}`);
        throw err;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setBusy(false);
          setEtaLabel("");
          setTimeout(() => {
            setProgressPct(0);
          }, 450);
        }
      }
    },
    [],
  );

  const handleCancelOperation = () => {
    abortRef.current?.abort();
  };

  const fetchCheckData = useCallback(
    async (checkId: string, usePostReview: boolean, signal?: AbortSignal) => {
      const [detail, scoreRes] = await Promise.all([
        api.getCheckDetail(checkId, usePostReview, signal),
        api.scoreCheck(checkId, signal).catch(() => ({
          modelVersion: null,
          scores: [] as ScoredCard[],
        })),
      ]);
      setCheckDetail(detail);
      setScoresModelVersion(scoreRes.modelVersion);
      setScores(scoreRes.scores);
      if (detail.cards.length > 0) {
        setSelectedCardId((prev) =>
          prev && detail.cards.some((c) => c.cardId === prev)
            ? prev
            : detail.cards[0].cardId,
        );
      } else {
        setSelectedCardId(null);
      }
    },
    [],
  );

  const refreshAll = useCallback(
    async (preferredCheckId?: string | null) => {
      try {
        await startOperation("Gegevens vernieuwen...", "~1s", async (signal, setPct) => {
          const [healthRes, checksRes, modelsRes, auditRes] = await Promise.all([
            api.getHealth(signal),
            api.listChecks(signal),
            api.getModels(signal),
            api.getAudit(signal),
          ]);
          setPct(60);
          setHealth(healthRes);
          setChecks(checksRes.checks);
          setModelVersions(modelsRes.versions);
          setActiveModelVersion(modelsRes.activeVersion);
          setAuditLogs(auditRes.logs);
          setSecurityPosture(auditRes.posture);

          const targetId =
            preferredCheckId &&
            checksRes.checks.some((c) => c.checkId === preferredCheckId)
              ? preferredCheckId
              : activeCheckId &&
                  checksRes.checks.some((c) => c.checkId === activeCheckId)
                ? activeCheckId
                : checksRes.checks[0]?.checkId ?? null;

          setActiveCheckId(targetId);
          if (targetId) {
            await fetchCheckData(targetId, postReview, signal);
          } else {
            setCheckDetail(null);
            setScores([]);
          }
          setPct(100);
          setStatusText(
            checksRes.checks.length > 0
              ? `Gereed · ${checksRes.checks.length} C-check(s) geladen (100% fictieve data).`
              : "Gereed · Klik op 'Laad Demo' om de fictieve C-check dataset (seed=42) te laden.",
          );
        });
      } catch {
        // Status already updated in startOperation
      }
    },
    [activeCheckId, fetchCheckData, postReview, startOperation],
  );

  // Initial startup load (guard against StrictMode double-invocation aborting PGlite bootstrap)
  useEffect(() => {
    if (didBootRef.current) return;
    didBootRef.current = true;
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLoadDemo = async () => {
    try {
      await startOperation(
        "Demodata (seed=42) laden in database...",
        "~2s",
        async (signal, setPct) => {
          const res = await api.loadDemo(signal);
          setPct(65);
          const [healthRes, checksRes, modelsRes] = await Promise.all([
            api.getHealth(signal),
            api.listChecks(signal),
            api.getModels(signal),
          ]);
          setHealth(healthRes);
          setChecks(checksRes.checks);
          setModelVersions(modelsRes.versions);
          setActiveModelVersion(modelsRes.activeVersion);
          const firstId =
            res.imported[0]?.checkId ?? checksRes.checks[0]?.checkId ?? null;
          setActiveCheckId(firstId);
          if (firstId) {
            await fetchCheckData(firstId, postReview, signal);
          }
          setStatusText(
            res.message ||
              `Demodata geladen: ${checksRes.checks.length} fictieve C-checks beschikbaar.`,
          );
        },
      );
    } catch {
      // Handled by startOperation
    }
  };

  const handleSelectCheck = async (checkId: string) => {
    setActiveCheckId(checkId);
    try {
      await startOperation(`Check ${checkId} laden...`, "~1s", async (signal, setPct) => {
        setPct(45);
        await fetchCheckData(checkId, postReview, signal);
        setStatusText(`Check ${checkId} geladen.`);
      });
    } catch {
      // Handled by startOperation
    }
  };

  const handleTogglePostReview = async (nextPostReview: boolean) => {
    setPostReview(nextPostReview);
    if (!activeCheckId) return;
    try {
      await startOperation(
        nextPostReview
          ? "Snapshot 'Na leadreview' laden..."
          : "Snapshot 'Oorspronkelijk' laden...",
        "~1s",
        async (signal) => {
          await fetchCheckData(activeCheckId, nextPostReview, signal);
          setStatusText(
            nextPostReview
              ? `Weergave: Na leadreview (${activeCheckId}).`
              : `Weergave: Oorspronkelijke planning (${activeCheckId}).`,
          );
        },
      );
    } catch {
      // Handled by startOperation
    }
  };

  const handleImportCsv = async (payload: {
    cardsCsv: string;
    depsCsv?: string;
    reviewsCsv?: string;
    source: string;
    dryRun: boolean;
  }): Promise<{ preview: CsvPreviewResult; imported?: CheckSummary[] } | null> => {
    try {
      return await startOperation(
        payload.dryRun
          ? "CSV-bestanden valideren..."
          : "CSV-bestanden importeren naar database...",
        "~2s",
        async (signal, setPct) => {
          const res = await api.importCsv(payload, signal);
          setPct(75);
          if (!payload.dryRun) {
            const checksRes = await api.listChecks(signal);
            setChecks(checksRes.checks);
            const firstImported = res.imported?.[0]?.checkId;
            if (firstImported) {
              setActiveCheckId(firstImported);
              await fetchCheckData(firstImported, postReview, signal);
            }
            setStatusText(
              `CSV-import voltooid: ${res.imported?.length ?? 0} check(s) opgeslagen.`,
            );
          } else {
            setStatusText(
              res.preview.isValid
                ? `Validatie geslaagd (${res.preview.totalCards} kaarten).`
                : `Validatie vond ${res.preview.errors.length} fout(en).`,
            );
          }
          return res;
        },
      );
    } catch {
      return null;
    }
  };

  const handleMoveCard = async (payload: {
    checkId: string;
    cardId: string;
    newShift: number;
    reason: string;
    relatedCardId?: string | null;
  }) => {
    const res = await startOperation(
      `Kaart ${payload.cardId} verplaatsen naar shift ${payload.newShift}...`,
      "~1s",
      async (signal) => {
        const moved = await api.moveCard(
          payload.checkId,
          {
            cardId: payload.cardId,
            newShift: payload.newShift,
            reason: payload.reason,
            relatedCardId: payload.relatedCardId,
          },
          signal,
        );
        setCheckDetail(moved.check);
        const checksRes = await api.listChecks(signal);
        setChecks(checksRes.checks);
        setStatusText(
          `Kaart ${payload.cardId} verplaatst van shift ${moved.mutation.oldShift} naar ${moved.mutation.newShift}.`,
        );
        return moved;
      },
    );
    void res;
  };

  const handleUndoMove = async (checkId: string, mutationId?: number) => {
    await startOperation("Laatste mutatie ongedaan maken...", "~1s", async (signal) => {
      const res = await api.undoMove(checkId, mutationId, signal);
      setCheckDetail(res.check);
      setStatusText(
        res.undone
          ? "Laatste leadreviewmutatie ongedaan gemaakt."
          : "Geen mutatie gevonden om terug te draaien.",
      );
    });
  };

  const handleFreezeCheck = async (checkId: string) => {
    await startOperation("Leadreview afronden & bevriezen...", "~1s", async (signal) => {
      const res = await api.freezeCheck(checkId, signal);
      setCheckDetail(res.check);
      const checksRes = await api.listChecks(signal);
      setChecks(checksRes.checks);
      setStatusText(`Check ${checkId} is bevroren en afgerond.`);
    });
  };

  const handleTrainModel = async () => {
    try {
      await startOperation(
        "ML-model trainen op PostgreSQL-data...",
        "~3s",
        async (signal, setPct) => {
          const res = await api.trainModel(signal);
          setPct(75);
          setLatestTrainReport(res.report);
          const modelsRes = await api.getModels(signal);
          setModelVersions(modelsRes.versions);
          setActiveModelVersion(modelsRes.activeVersion);
          if (activeCheckId) {
            const scoreRes = await api.scoreCheck(activeCheckId, signal);
            setScoresModelVersion(scoreRes.modelVersion);
            setScores(scoreRes.scores);
          }
          const healthRes = await api.getHealth(signal);
          setHealth(healthRes);
          setStatusText(
            `Model ${res.model.version} getraind (ML Avg Hits@20: ${res.report.mlAvgHits20.toFixed(1)}).`,
          );
        },
      );
    } catch {
      // Handled by startOperation
    }
  };

  const handlePublishModel = async (version: string) => {
    try {
      await startOperation(
        `Modelversie ${version} publiceren...`,
        "~1s",
        async (signal, setPct) => {
          await api.publishModel(version, signal);
          setPct(60);
          const [modelsRes, healthRes] = await Promise.all([
            api.getModels(signal),
            api.getHealth(signal),
          ]);
          setModelVersions(modelsRes.versions);
          setActiveModelVersion(modelsRes.activeVersion);
          setHealth(healthRes);
          if (activeCheckId) {
            const scoreRes = await api.scoreCheck(activeCheckId, signal);
            setScoresModelVersion(scoreRes.modelVersion);
            setScores(scoreRes.scores);
          }
          setStatusText(`Model ${version} gepubliceerd als actief model.`);
        },
      );
    } catch {
      // Handled by startOperation
    }
  };

  const handleRefreshModels = async () => {
    try {
      await startOperation("Modelversies ophalen...", "~1s", async (signal) => {
        const res = await api.getModels(signal);
        setModelVersions(res.versions);
        setActiveModelVersion(res.activeVersion);
        setStatusText(`${res.versions.length} modelversie(s) geladen.`);
      });
    } catch {
      // Handled by startOperation
    }
  };

  const handleRefreshScores = async (checkId: string) => {
    try {
      await startOperation(`Reviewpunten scoren voor ${checkId}...`, "~1s", async (signal) => {
        const res = await api.scoreCheck(checkId, signal);
        setScoresModelVersion(res.modelVersion);
        setScores(res.scores);
        setStatusText(`${res.scores.length} reviewpunten berekend.`);
      });
    } catch {
      // Handled by startOperation
    }
  };

  const handleRefreshAudit = async () => {
    try {
      const res = await api.getAudit();
      setAuditLogs(res.logs);
      setSecurityPosture(res.posture);
    } catch (err) {
      setStatusText(
        err instanceof Error ? `Auditfout: ${err.message}` : "Auditlog laden mislukt.",
      );
    }
  };

  const handleRequestAiAdvice = async (
    checkId: string,
    cardId: string,
    question?: string,
  ): Promise<AiAdviceResponse | null> => {
    try {
      return await startOperation(
        `ChatGPT-advies ophalen voor ${cardId}...`,
        "~4s",
        async (signal) => {
          const advice = await api.adviseCard({ checkId, cardId, question }, signal);
          const auditRes = await api.getAudit(signal).catch(() => null);
          if (auditRes) {
            setAuditLogs(auditRes.logs);
            setSecurityPosture(auditRes.posture);
          }
          setStatusText(
            `AI-advies ontvangen (${advice.mode}, ${advice.latencyMs} ms).`,
          );
          return advice;
        },
      );
    } catch {
      return null;
    }
  };

  const handleGenerateBriefing = async (
    checkId: string,
    question?: string,
  ): Promise<AiCheckSummaryResponse | null> => {
    try {
      return await startOperation(
        `Check-briefing genereren voor ${checkId}...`,
        "~5s",
        async (signal) => {
          const summary = await api.summarizeCheck({ checkId, question }, signal);
          const auditRes = await api.getAudit(signal).catch(() => null);
          if (auditRes) {
            setAuditLogs(auditRes.logs);
            setSecurityPosture(auditRes.posture);
          }
          setStatusText(
            `Briefing voor ${checkId} gereed (${summary.mode}, ${summary.latencyMs} ms).`,
          );
          return summary;
        },
      );
    } catch {
      return null;
    }
  };

  const handleRunSecurityTestAdvice = async (
    checkId: string,
    cardId: string,
    question: string,
  ): Promise<AiAdviceResponse> => {
    return api.adviseCard({ checkId, cardId, question });
  };

  return (
    <div className="app-shell">
      {/* Band 1: Top Command Bar (46px) */}
      <header className="command-bar" aria-label="Hoofdbalk">
        <div className="cmd-brand-badge" title="HangarFlow Web v2.0.0">
          <AppLogo size={20} />
          <span>HangarFlow Web</span>
          <span className="cmd-brand-version">v2.0.0</span>
        </div>

        {/* 1. Primary CTA: Laad Demo */}
        <button
          type="button"
          className="cmd-tab is-primary"
          disabled={busy}
          onClick={() => void handleLoadDemo()}
          onMouseEnter={() =>
            setHoverHint(
              "Laad de volledige fictieve C-check dataset (seed=42) in PostgreSQL / PGlite.",
            )
          }
          onMouseLeave={() => setHoverHint(null)}
        >
          <FluentIcon name="plane" size={14} />
          <span>Laad Demo</span>
        </button>

        {/* 2. Domain Tabs */}
        {DOMAIN_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`cmd-tab${isActive ? " is-active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
              onMouseEnter={() => setHoverHint(tab.hint)}
              onMouseLeave={() => setHoverHint(null)}
            >
              <FluentIcon name={tab.icon} size={14} tint={tab.tint} />
              <span>{tab.label}</span>
            </button>
          );
        })}

        {/* 3. Vernieuwen */}
        <button
          type="button"
          className="cmd-tab icon-only"
          aria-label="Vernieuwen"
          title="Vernieuwen"
          disabled={busy}
          onClick={() => void refreshAll()}
          onMouseEnter={() =>
            setHoverHint("Ververs checks, planning, modelversies en auditlogs.")
          }
          onMouseLeave={() => setHoverHint(null)}
        >
          <FluentIcon name="refresh" size={14} tint="current" />
        </button>

        {/* 4. Annuleren (always last before spacer, danger tone, enabled only when busy) */}
        <button
          type="button"
          className="cmd-tab is-danger"
          disabled={!busy}
          onClick={handleCancelOperation}
          onMouseEnter={() =>
            setHoverHint("Breek de lopende netwerkbewerking af via AbortController.")
          }
          onMouseLeave={() => setHoverHint(null)}
        >
          <FluentIcon
            name="close"
            size={14}
            tint={busy ? "danger" : "muted"}
          />
          <span>Annuleren</span>
        </button>

        <div className="cmd-spacer" />

        {/* Right Utility Cluster (FIXED order: Thema -> Meer -> Help) */}
        <button
          type="button"
          className="cmd-tab"
          onClick={cycleTheme}
          onMouseEnter={() =>
            setHoverHint(
              "Wissel met één klik tussen Systeem, Licht, Donker en Donkerblauw.",
            )
          }
          onMouseLeave={() => setHoverHint(null)}
          title="Thema wisselen"
        >
          <FluentIcon name="theme" size={14} tint="folder" />
          <span>{THEME_LABELS[themeMode]}</span>
        </button>

        <button
          type="button"
          className="cmd-tab icon-only"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          aria-label="Meer opties"
          onClick={() => setMoreOpen((o) => !o)}
          onMouseEnter={() =>
            setHoverHint(
              "Meer opties: Over & Versienotities, Gebruikte Technologieën en Instellingen.",
            )
          }
          onMouseLeave={() => setHoverHint(null)}
        >
          <FluentIcon name="more" size={14} />
        </button>

        <button
          type="button"
          className="cmd-tab icon-only"
          aria-label="Help (F1)"
          onClick={() => {
            setMoreOpen(false);
            setHelpOpen(true);
          }}
          onMouseEnter={() =>
            setHoverHint("Open de kaartgebaseerde Hulpgids (sneltoets F1).")
          }
          onMouseLeave={() => setHoverHint(null)}
          style={{ padding: "0 10px" }}
        >
          <FluentIcon name="help" size={14} tint="drive" />
        </button>
      </header>

      {/* Contextual Floating Hover Hint Pill */}
      {hoverHint && !anyModalOpen && (
        <div className="hover-hint-pill" role="status">
          {hoverHint}
        </div>
      )}

      {/* Band 2: Status & Progress Strip (31px) */}
      <div className="status-strip">
        <div className="meter-track" aria-label="Voortgang">
          <div
            className={`meter-fill${busy && progressPct < 25 ? " is-indeterminate" : ""}`}
            style={{ width: `${busy ? Math.max(12, progressPct) : progressPct}%` }}
          />
        </div>

        <div className="status-label">
          {busy
            ? `${progressPct}%${etaLabel ? ` · ~${etaLabel} resterend` : ""} — ${statusText}`
            : statusText}
        </div>

        <div className="status-pills">
          <SemanticPill
            tone={health?.dbMode === "postgres" ? "success" : "drive"}
            dot
          >
            {health?.dbMode === "postgres" ? "PostgreSQL" : "Lokaal PGlite"}
          </SemanticPill>
          <SemanticPill
            tone={health?.openaiConfigured ? "teal" : "warning"}
            dot
          >
            {health?.openaiConfigured ? "ChatGPT API actief" : "Lokale fallback"}
          </SemanticPill>
          <SemanticPill tone="imported">100% Fictieve Data</SemanticPill>
        </div>
      </div>

      {/* Band 3: Split-Card Workspace */}
      <main className="workspace">
        {activeTab === "checks" && (
          <ChecksView
            checks={checks}
            activeCheckId={activeCheckId}
            busy={busy}
            onSelectCheck={(id) => void handleSelectCheck(id)}
            onOpenPlanning={(id) => {
              void handleSelectCheck(id);
              setActiveTab("planning");
            }}
            onLoadDemo={() => void handleLoadDemo()}
            onImportCsv={handleImportCsv}
          />
        )}

        {activeTab === "planning" && (
          <PlanningView
            checks={checks}
            activeCheckId={activeCheckId}
            checkDetail={checkDetail}
            postReview={postReview}
            selectedCardId={selectedCardId}
            busy={busy}
            onSelectCheck={(id) => void handleSelectCheck(id)}
            onTogglePostReview={(pr) => void handleTogglePostReview(pr)}
            onSelectCard={(cardId) => setSelectedCardId(cardId)}
            onMoveCard={handleMoveCard}
            onUndoMove={handleUndoMove}
            onFreezeCheck={handleFreezeCheck}
            onRequestAiAdvice={handleRequestAiAdvice}
          />
        )}

        {activeTab === "reviews" && (
          <ReviewPointsView
            checks={checks}
            activeCheckId={activeCheckId}
            modelVersion={scoresModelVersion}
            scores={scores}
            busy={busy}
            onSelectCheck={(id) => void handleSelectCheck(id)}
            onRefreshScores={(id) => void handleRefreshScores(id)}
            onOpenCardInPlanning={(checkId, cardId) => {
              if (checkId !== activeCheckId) {
                void handleSelectCheck(checkId);
              }
              setSelectedCardId(cardId);
              setActiveTab("planning");
            }}
            onRequestAiAdvice={handleRequestAiAdvice}
          />
        )}

        {activeTab === "model" && (
          <ModelView
            versions={modelVersions}
            activeVersion={activeModelVersion}
            latestReport={latestTrainReport}
            busy={busy}
            onTrainModel={() => void handleTrainModel()}
            onPublishModel={(v) => void handlePublishModel(v)}
            onRefreshModels={() => void handleRefreshModels()}
          />
        )}

        {activeTab === "ai" && (
          <AiSecurityView
            checks={checks}
            activeCheckId={activeCheckId}
            defaultCardId={selectedCardId ?? checkDetail?.cards[0]?.cardId ?? null}
            auditLogs={auditLogs}
            posture={securityPosture}
            busy={busy}
            onSelectCheck={(id) => void handleSelectCheck(id)}
            onRefreshAudit={handleRefreshAudit}
            onGenerateBriefing={handleGenerateBriefing}
            onRunSecurityTestAdvice={handleRunSecurityTestAdvice}
          />
        )}
      </main>

      {/* Anchored Top-Right More (…) Popover */}
      {moreOpen && (
        <>
          <div
            className="popover-backdrop"
            onClick={() => setMoreOpen(false)}
          />
          <div className="more-popover" role="menu" aria-label="Meer menu">
            <button
              type="button"
              role="menuitem"
              className="more-menu-item"
              onClick={() => {
                setMoreOpen(false);
                setAboutModalTab("about");
              }}
            >
              <FluentIcon name="notes" size={14} tint="drive" />
              <span>Over &amp; Versienotities</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="more-menu-item"
              onClick={() => {
                setMoreOpen(false);
                setAboutModalTab("tech");
              }}
            >
              <FluentIcon name="model" size={14} tint="teal" />
              <span>Gebruikte Technologieën</span>
            </button>
            <div className="more-menu-divider" />
            <button
              type="button"
              role="menuitem"
              className="more-menu-item"
              onClick={() => {
                setMoreOpen(false);
                setSettingsOpen(true);
              }}
            >
              <FluentIcon name="settings" size={14} tint="accent" />
              <span>Instellingen</span>
            </button>
          </div>
        </>
      )}

      {/* Modals */}
      {helpOpen && <HelpGuideModal onClose={() => setHelpOpen(false)} />}

      {aboutModalTab && (
        <AboutModal
          initialTab={aboutModalTab}
          health={health}
          onClose={() => setAboutModalTab(null)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          themeMode={themeMode}
          onThemeChange={setThemeMode}
          role={role}
          onRoleChange={handleRoleChange}
          health={health}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};
