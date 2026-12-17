import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import type {
  AiAdviceResponse,
  AiAuditLog,
  AiCheckSummaryResponse,
  AuthUser,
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
import { api, ApiError } from "./api/client.ts";
import { AppLogo, FluentIcon, type IconName, type IconTint } from "./components/FluentIcon.tsx";
import { LoginView } from "./components/LoginView.tsx";
import { SemanticPill } from "./components/SemanticPill.tsx";
import { ModalFallback, ViewFallback } from "./components/SuspenseFallback.tsx";

const ChecksView = lazy(() =>
  import("./views/ChecksView.tsx").then((m) => ({ default: m.ChecksView })),
);
const PlanningView = lazy(() =>
  import("./views/PlanningView.tsx").then((m) => ({ default: m.PlanningView })),
);
const ReviewPointsView = lazy(() =>
  import("./views/ReviewPointsView.tsx").then((m) => ({ default: m.ReviewPointsView })),
);
const ModelView = lazy(() =>
  import("./views/ModelView.tsx").then((m) => ({ default: m.ModelView })),
);
const AiBriefingView = lazy(() =>
  import("./views/AiBriefingView.tsx").then((m) => ({ default: m.AiBriefingView })),
);
const DebugView = lazy(() =>
  import("./views/DebugView.tsx").then((m) => ({ default: m.DebugView })),
);
const AboutModal = lazy(() =>
  import("./components/Modals.tsx").then((m) => ({ default: m.AboutModal })),
);
const SettingsModal = lazy(() =>
  import("./components/Modals.tsx").then((m) => ({ default: m.SettingsModal })),
);
const HelpGuideModal = lazy(() =>
  import("./components/Modals.tsx").then((m) => ({ default: m.HelpGuideModal })),
);

type TabId = "checks" | "planning" | "reviews" | "model" | "ai" | "debug";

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
    hint: "Beheer C-checks, laad voorbeelddata (per categorie of alles), reset de werkset of importeer eigen CSV-bestanden.",
  },
  {
    id: "planning",
    label: "Planning",
    icon: "board",
    tint: "teal",
    hint: "Planning & Leadreview: vergelijk Oorspronkelijk vs. Na leadreview, verplaats kaarten en vraag Gemini-advies.",
  },
  {
    id: "reviews",
    label: "Reviewpunten",
    icon: "warning",
    tint: "warning",
    hint: "Bekijk Top-N geprioriteerde reviewpunten met ML-score, baseline en 1-klik Gemini-uitleg.",
  },
  {
    id: "model",
    label: "Model",
    icon: "model",
    tint: "imported",
    hint: "Train server-side ML op PostgreSQL, vergelijk Top-20 Hits & Recall en publiceer versies.",
  },
  {
    id: "ai",
    label: "AI-Briefing",
    icon: "sparkle",
    tint: "accent",
    hint: "Genereer check-brede Google Gemini briefings en bekijk human-in-the-loop waarborgen.",
  },
  {
    id: "debug",
    label: "Test & Debug",
    icon: "shield",
    tint: "success",
    hint: "Voer live Security & RBAC Self-Tests uit, inspecteer ai_audit_logs en systeemdiagnostiek.",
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
  const [activeTab, setActiveTab] = useState<TabId>("checks");

  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [checks, setChecks] = useState<CheckSummary[]>([]);
  const [activeCheckId, setActiveCheckId] = useState<string | null>(null);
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
    "Gereed · Verbinden met HangarFlow Web v2.5.3 backend...",
  );

  const [hoverHint, setHoverHint] = useState<string | null>(null);
  const [postReview, setPostReview] = useState<boolean>(true);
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

  const handleUnauthorized = useCallback((message?: string) => {
    abortRef.current?.abort();
    setAuthUser(null);
    setMoreOpen(false);
    setHelpOpen(false);
    setAboutModalTab(null);
    setSettingsOpen(false);
    setSessionMessage(
      message || "Uw sessie is verlopen of niet meer actief. Log opnieuw in.",
    );
  }, []);

  const startOperation = useCallback(
    async <T,>(
      label: string,
      _estimatedEta: string,
      fn: (signal: AbortSignal, setPct: (pct: number, stepLabel?: string) => void) => Promise<T>,
    ): Promise<T | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const startedAt = Date.now();
      let explicitPct = 10;
      setBusy(true);
      setProgressPct(10);
      setEtaLabel("0.0s bezig");
      setStatusText(label);

      const timer = setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        setEtaLabel(`${elapsed.toFixed(1)}s bezig`);
        // Vloeiende benadering richting 88% zolang server nog rekent
        const autoPct = Math.min(88, Math.round(10 + 78 * (1 - Math.exp(-elapsed / 3.5))));
        setProgressPct((prev) => Math.max(prev, explicitPct, autoPct));
      }, 200);

      const updateStep = (pct: number, stepLabel?: string) => {
        explicitPct = Math.max(explicitPct, pct);
        setProgressPct((prev) => Math.max(prev, pct));
        if (stepLabel) setStatusText(stepLabel);
      };

      try {
        const result = await fn(controller.signal, updateStep);
        setProgressPct(100);
        setEtaLabel("");
        return result;
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          setStatusText("Bewerking geannuleerd door gebruiker.");
          return null;
        }
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized(err.message);
          return null;
        }
        const msg = err instanceof Error ? err.message : "Onbekende fout opgetreden.";
        setStatusText(`Fout: ${msg}`);
        throw err;
      } finally {
        clearInterval(timer);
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
    [handleUnauthorized],
  );

  const handleCancelOperation = () => {
    abortRef.current?.abort();
  };

  const fetchCheckData = useCallback(
    async (checkId: string, signal?: AbortSignal) => {
      const detail = await api.getCheckDetail(checkId, postReview, signal, true);
      if (signal?.aborted) return;
      setCheckDetail(detail);
      setScoresModelVersion(detail.scoring?.modelVersion ?? null);
      setScores(detail.scoring?.scores ?? []);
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
    [postReview],
  );

  const refreshAll = useCallback(
    async (preferredCheckId?: string | null) => {
      try {
        await startOperation("Gegevens vernieuwen...", "~1s", async (signal, setPct) => {
          const loadChecks = async () => {
            const checksRes = await api.listChecks(signal);
            if (signal.aborted) return checksRes;
            setChecks(checksRes.checks);
            setPct(45);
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
              await fetchCheckData(targetId, signal);
            } else {
              setCheckDetail(null);
              setScores([]);
            }
            return checksRes;
          };

          const [healthRes, checksRes, modelsRes, auditRes] = await Promise.all([
            api.getHealth(signal),
            loadChecks(),
            api.getModels(signal),
            api.getAudit(signal),
          ]);
          if (signal.aborted) return;
          setHealth(healthRes);
          setModelVersions(modelsRes.versions);
          setActiveModelVersion(modelsRes.activeVersion);
          setAuditLogs(auditRes.logs);
          setSecurityPosture(auditRes.posture);

          setPct(100);
          setStatusText(
            checksRes.checks.length > 0
              ? `Gereed · ${checksRes.checks.length} C-check(s) geladen.`
              : "Gereed · Laad voorbeelddata of importeer eigen CSV-bestanden in het tabblad 'Checks'.",
          );
        });
      } catch {
        // Status already updated in startOperation
      }
    },
    [activeCheckId, fetchCheckData, startOperation],
  );

  // Initial session check (guard against StrictMode double-invocation)
  useEffect(() => {
    if (didBootRef.current) return;
    didBootRef.current = true;

    const boot = async () => {
      try {
        const me = await api.getMe();
        if (me.authenticated && me.user) {
          setAuthUser(me.user);
          setAuthChecked(true);
          await refreshAll(null);
          return;
        }
      } catch {
        // Not authenticated or backend booting
      }
      setAuthUser(null);
      setAuthChecked(true);
    };

    void boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthenticated = async (user: AuthUser) => {
    setSessionMessage(null);
    setAuthUser(user);
    setActiveTab("checks");
    await refreshAll(null);
  };

  const handleLogout = async () => {
    setMoreOpen(false);
    abortRef.current?.abort();
    try {
      await api.logout();
    } catch {
      // Ignore logout network errors
    }
    setAuthUser(null);
    setChecks([]);
    setActiveCheckId(null);
    setCheckDetail(null);
    setSelectedCardId(null);
    setScores([]);
    setAuditLogs([]);
    setSessionMessage(null);
  };

  const handleFetchExampleFiles = async () => {
    try {
      return await startOperation(
        "Standaard voorbeelddata (seed=2026) ophalen...",
        "~1s",
        async (signal) => {
          const res = await api.getExampleFiles(signal);
          setStatusText("Voorbeelddata klaar in invoerveld(en). Valideer of importeer naar PostgreSQL.");
          return res.files;
        },
      );
    } catch {
      return null;
    }
  };

  const handleResetDataset = async () => {
    try {
      return await startOperation(
        "Werkset resetten naar standaard dataset (seed=2026)...",
        "~2s",
        async (signal, setPct) => {
          const res = await api.resetDataset(signal);
          setPct(65);
          setLatestTrainReport(null);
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
            await fetchCheckData(firstId, signal);
          } else {
            setCheckDetail(null);
            setScores([]);
          }
          setStatusText(
            res.message ||
              `Standaard dataset hersteld: ${checksRes.checks.length} C-checks geladen.`,
          );
          return {
            preview: res.preview,
            imported: res.imported,
            message: res.message,
          };
        },
      );
    } catch {
      return null;
    }
  };

  const handleClearDataset = async (): Promise<string | null> => {
    try {
      return await startOperation(
        "Actieve dataset en modelversies wissen...",
        "~1s",
        async (signal, setPct) => {
          const res = await api.clearDataset(signal);
          setPct(65);
          setChecks([]);
          setActiveCheckId(null);
          setCheckDetail(null);
          setSelectedCardId(null);
          setScores([]);
          setScoresModelVersion(null);
          setModelVersions([]);
          setActiveModelVersion(null);
          setLatestTrainReport(null);
          const healthRes = await api.getHealth(signal);
          setHealth(healthRes);
          setStatusText(res.message);
          return res.message;
        },
      );
    } catch {
      return null;
    }
  };

  const handleHardResetDataset = async (): Promise<string | null> => {
    try {
      return await startOperation(
        "Harde reset uitvoeren (alle geconfigureerde data wissen)...",
        "~1s",
        async (signal, setPct) => {
          const res = await api.hardResetDataset(signal);
          setPct(65);
          setChecks([]);
          setActiveCheckId(null);
          setCheckDetail(null);
          setSelectedCardId(null);
          setScores([]);
          setScoresModelVersion(null);
          setModelVersions([]);
          setActiveModelVersion(null);
          setLatestTrainReport(null);
          setAuditLogs([]);
          const [healthRes, auditRes] = await Promise.all([
            api.getHealth(signal),
            api.getAudit(signal),
          ]);
          setHealth(healthRes);
          setAuditLogs(auditRes.logs);
          setSecurityPosture(auditRes.posture);
          setStatusText(res.message);
          return res.message;
        },
      );
    } catch {
      return null;
    }
  };

  const handleSelectCheck = async (checkId: string) => {
    setActiveCheckId(checkId);
    try {
      await startOperation(`Check ${checkId} laden...`, "~1s", async (signal, setPct) => {
        setPct(45);
        await fetchCheckData(checkId, signal);
        setStatusText(`Check ${checkId} geladen.`);
      });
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
    replaceExisting?: boolean;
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
            if (payload.replaceExisting) {
              setLatestTrainReport(null);
            }
            const [healthRes, checksRes, modelsRes] = await Promise.all([
              api.getHealth(signal),
              api.listChecks(signal),
              api.getModels(signal),
            ]);
            setHealth(healthRes);
            setChecks(checksRes.checks);
            setModelVersions(modelsRes.versions);
            setActiveModelVersion(modelsRes.activeVersion);
            const firstImported = res.imported?.[0]?.checkId ?? checksRes.checks[0]?.checkId ?? null;
            setActiveCheckId(firstImported);
            if (firstImported) {
              await fetchCheckData(firstImported, signal);
            } else {
              setCheckDetail(null);
              setScores([]);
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
    await startOperation("Planning vastzetten (bevriezen)...", "~1s", async (signal) => {
      const res = await api.freezeCheck(checkId, signal);
      setCheckDetail(res.check);
      const checksRes = await api.listChecks(signal);
      setChecks(checksRes.checks);
      setStatusText(`Check ${checkId} is bevroren en vastgezet.`);
    });
  };

  const handleApplyModel = async (
    checkId: string,
  ): Promise<{
    appliedCount: number;
    directCount: number;
    cascadeCount: number;
    modelVersion: string;
  } | null> => {
    try {
      return await startOperation(
        `Model toepassen op planning (${checkId})...`,
        "",
        async (signal, setPct) => {
          setPct(25, `Risicoscores & afhankelijkheden berekenen (${checkId})...`);
          const res = await api.applyModelToCheck(checkId, signal);
          setPct(75, `${res.appliedCount} mutatie(s) verwerkt; planbord & scores vernieuwen...`);
          setCheckDetail(res.check);
          const scoreRes = await api.scoreCheck(checkId, signal).catch(() => null);
          if (scoreRes) {
            setScoresModelVersion(scoreRes.modelVersion);
            setScores(scoreRes.scores);
          }
          setPct(95);
          setStatusText(
            res.appliedCount > 0
              ? `Model ${res.modelVersion} toegepast: ${res.appliedCount} kaart(en) verplaatst (${res.directCount} ML-risico, ${res.cascadeCount} cascade).`
              : `Model ${res.modelVersion} toegepast: geen verschuivingen nodig.`,
          );
          return {
            appliedCount: res.appliedCount,
            directCount: res.directCount,
            cascadeCount: res.cascadeCount,
            modelVersion: res.modelVersion,
          };
        },
      );
    } catch {
      return null;
    }
  };

  const handleRevertModel = async (checkId: string) => {
    await startOperation("Modelaanpassingen ongedaan maken...", "~1s", async (signal) => {
      const res = await api.revertModelFromCheck(checkId, signal);
      setCheckDetail(res.check);
      const scoreRes = await api.scoreCheck(checkId, signal).catch(() => null);
      if (scoreRes) {
        setScoresModelVersion(scoreRes.modelVersion);
        setScores(scoreRes.scores);
      }
      setStatusText(`${res.revertedCount} modelaanpassing(en) ongedaan gemaakt.`);
    });
  };

  const handleTrainModel = async () => {
    try {
      await startOperation(
        "ML-model trainen op PostgreSQL-data...",
        "",
        async (signal, setPct) => {
          setPct(25, "Historische trainingsdata laden en LogisticRegression trainen...");
          const res = await api.trainModel(signal);
          setPct(75, "Modelversie opgeslagen; actieve C-check scoren...");
          setLatestTrainReport(res.report);
          const modelsRes = await api.getModels(signal);
          setModelVersions(modelsRes.versions);
          setActiveModelVersion(modelsRes.activeVersion);
          if (activeCheckId) {
            const scoreRes = await api.scoreCheck(activeCheckId, signal);
            setScoresModelVersion(scoreRes.modelVersion);
            setScores(scoreRes.scores);
          }
          setPct(95, "Status verversen...");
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
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized(err.message);
        return;
      }
      setStatusText(
        err instanceof Error ? `Auditfout: ${err.message}` : "Auditlog laden mislukt.",
      );
    }
  };

  const handleRefreshHealth = async () => {
    try {
      const healthRes = await api.getHealth();
      setHealth(healthRes);
      setStatusText(`Systeemstatus vernieuwd (v${healthRes.version}, ${healthRes.dbMode}).`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized(err.message);
        return;
      }
      setStatusText(
        err instanceof Error ? `Statusfout: ${err.message}` : "Health ophalen mislukt.",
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
        `Gemini-advies ophalen voor ${cardId}...`,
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
    try {
      return await api.adviseCard({ checkId, cardId, question });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized(err.message);
      }
      throw err;
    }
  };

  if (!authChecked) {
    return (
      <div className="login-shell">
        <div className="login-card" style={{ alignItems: "center", textAlign: "center" }}>
          <AppLogo size={36} />
          <div style={{ fontWeight: 650 }}>HangarFlow Web v2.5.3</div>
          <div className="muted-text" style={{ fontSize: 12.5 }}>
            Sessie controleren...
          </div>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <LoginView
        themeMode={themeMode}
        themeLabel={THEME_LABELS[themeMode]}
        initialMessage={sessionMessage}
        onCycleTheme={cycleTheme}
        onAuthenticated={(user) => void handleAuthenticated(user)}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Band 1: Top Command Bar (46px, fits comfortably at 1280x800) */}
      <header className="command-bar" aria-label="Hoofdbalk">
        <div className="cmd-brand-badge" title={`HangarFlow Web v${health?.version ?? "2.5.3"}`}>
          <AppLogo size={18} />
          <span>HangarFlow Web</span>
          <span className="cmd-brand-version">v{health?.version ?? "2.5.3"}</span>
        </div>

        {/* 1. Primary CTA: Reset naar standaard dataset */}
        <button
          type="button"
          className="cmd-tab is-primary"
          disabled={busy}
          onClick={() => void handleResetDataset()}
          onMouseEnter={() =>
            setHoverHint(
              "Laad een schone werk-kopie van de standaard voorbeelddata (seed=2026) in PostgreSQL.",
            )
          }
          onMouseLeave={() => setHoverHint(null)}
        >
          <FluentIcon name="plane" size={14} />
          <span>Laad Voorbeelddata</span>
        </button>

        {/* 2. 6 Domain Tabs */}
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

        {/* 3. Vernieuwen (icon-only) */}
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

        {/* 4. Annuleren (icon-only compact, danger tone, enabled only when busy) */}
        <button
          type="button"
          className="cmd-tab icon-only is-danger"
          aria-label="Annuleren"
          title="Annuleren"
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
        </button>

        <div className="cmd-spacer" />

        {/* Right Utility Cluster: User pill + Uitloggen + Thema -> Meer -> Help */}
        <div
          className="cmd-user-pill"
          title={`Ingelogd als ${authUser.displayName} (${authUser.username})`}
        >
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {authUser.username}
          </span>
        </div>

        <button
          type="button"
          className="cmd-tab icon-only"
          aria-label="Uitloggen"
          title="Uitloggen"
          onClick={() => void handleLogout()}
          onMouseEnter={() => setHoverHint(`Uitloggen (${authUser.username}).`)}
          onMouseLeave={() => setHoverHint(null)}
        >
          <FluentIcon name="lock" size={14} tint="danger" />
        </button>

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
              "Meer opties: Over & Versienotities, Gebruikte Technologieën, Instellingen en Uitloggen.",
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
          style={{ padding: "0 9px" }}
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
            ? `${Math.round(progressPct)}%${etaLabel ? ` · ${etaLabel}` : ""} — ${statusText}`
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
            tone={health?.aiConfigured ? "teal" : "warning"}
            dot
          >
            {health?.aiConfigured ? "Gemini API actief" : "Lokale fallback"}
          </SemanticPill>
          <SemanticPill tone="imported">100% Fictieve Data</SemanticPill>
        </div>
      </div>

      {/* Band 3: Split-Card Workspace */}
      <main className="workspace">
        <Suspense fallback={<ViewFallback label="Tabblad laden..." />}>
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
              onFetchExampleFiles={handleFetchExampleFiles}
              onResetDataset={handleResetDataset}
              onClearDataset={handleClearDataset}
              onImportCsv={handleImportCsv}
            />
          )}

          {activeTab === "planning" && (
            <PlanningView
              checks={checks}
              activeCheckId={activeCheckId}
              checkDetail={checkDetail}
              activeModelVersion={activeModelVersion}
              selectedCardId={selectedCardId}
              postReview={postReview}
              busy={busy}
              onTogglePostReview={async (next) => {
                setPostReview(next);
                if (!activeCheckId) return;
                const detail = await api.getCheckDetail(activeCheckId, next);
                setCheckDetail(detail);
              }}
              onSelectCheck={(id) => void handleSelectCheck(id)}
              onSelectCard={(cardId) => setSelectedCardId(cardId)}
              onMoveCard={handleMoveCard}
              onUndoMove={handleUndoMove}
              onFreezeCheck={handleFreezeCheck}
              onApplyModel={handleApplyModel}
              onRevertModel={handleRevertModel}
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
            <AiBriefingView
              key={activeCheckId}
              checks={checks}
              activeCheckId={activeCheckId}
              health={health}
              busy={busy}
              onSelectCheck={(id) => void handleSelectCheck(id)}
              onGenerateBriefing={handleGenerateBriefing}
            />
          )}

          {activeTab === "debug" && (
            <DebugView
              checks={checks}
              activeCheckId={activeCheckId}
              defaultCardId={selectedCardId ?? checkDetail?.cards[0]?.cardId ?? null}
              auditLogs={auditLogs}
              posture={securityPosture}
              health={health}
              authUser={authUser}
              themeMode={themeMode}
              busy={busy}
              onRefreshAudit={handleRefreshAudit}
              onRefreshHealth={handleRefreshHealth}
              onRunSecurityTestAdvice={handleRunSecurityTestAdvice}
              onResetDataset={async () => {
                await handleResetDataset();
              }}
              onClearDataset={handleClearDataset}
              onHardResetDataset={handleHardResetDataset}
            />
          )}
        </Suspense>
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
            <div className="more-menu-divider" />
            <button
              type="button"
              role="menuitem"
              className="more-menu-item"
              onClick={() => void handleLogout()}
            >
              <FluentIcon name="lock" size={14} tint="danger" />
              <span>Uitloggen ({authUser.username})</span>
            </button>
          </div>
        </>
      )}

      {/* Modals */}
      <Suspense fallback={<ModalFallback />}>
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
            authUser={authUser}
            health={health}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </Suspense>
    </div>
  );
};
