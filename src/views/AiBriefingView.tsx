import React, { useMemo, useState } from "react";
import type {
  AiCheckSummaryResponse,
  CheckSummary,
  HealthStatus,
} from "../../shared/types.ts";
import { FluentIcon } from "../components/FluentIcon.tsx";
import { SemanticPill, type PillTone } from "../components/SemanticPill.tsx";

interface AiBriefingViewProps {
  checks: CheckSummary[];
  activeCheckId: string | null;
  health: HealthStatus | null;
  busy: boolean;
  onSelectCheck: (checkId: string) => void;
  onGenerateBriefing: (
    checkId: string,
    question?: string,
  ) => Promise<AiCheckSummaryResponse | null>;
}

const SEVERITY_TONE: Record<"laag" | "middel" | "hoog", PillTone> = {
  laag: "success",
  middel: "warning",
  hoog: "danger",
};

export const AiBriefingView: React.FC<AiBriefingViewProps> = ({
  checks,
  activeCheckId,
  health,
  busy,
  onSelectCheck,
  onGenerateBriefing,
}) => {
  const [briefingQuestion, setBriefingQuestion] = useState<string>("");
  const [asked, setAsked] = useState("");
  const [briefing, setBriefing] = useState<AiCheckSummaryResponse | null>(null);
  const [briefingLoading, setBriefingLoading] = useState<boolean>(false);

  const activeCheck = useMemo(
    () => checks.find((c) => c.checkId === activeCheckId) ?? checks[0] ?? null,
    [checks, activeCheckId],
  );

  const handleGenerateBriefing = async () => {
    if (!activeCheckId) return;
    setBriefing(null);
    setAsked(briefingQuestion.trim());
    setBriefingLoading(true);
    try {
      const res = await onGenerateBriefing(
        activeCheckId,
        briefingQuestion.trim() || undefined,
      );
      if (res) setBriefing(res);
    } finally {
      setBriefingLoading(false);
    }
  };

  return (
    <div className="split-view">
      {/* Left: Check-Level Google Gemini Briefing */}
      <div className="section-card" style={{ flex: 1.45 }}>
        <div className="section-card-header">
          <h3 className="section-title">
            <FluentIcon name="sparkle" size={14} tint="accent" />
            <span>Check-brede Gemini-briefing</span>
          </h3>
          <select
            className="select"
            aria-label="Check voor briefing"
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
        </div>

        <div className="row-gap-6">
          <input
            type="text"
            className="input"
            style={{ flex: 1 }}
            placeholder="Optionele briefing-vraag (bijv. waar zitten shiftknelpunten?)"
            value={briefingQuestion}
            onChange={(e) => setBriefingQuestion(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || briefingLoading || !activeCheckId}
            onClick={() => void handleGenerateBriefing()}
          >
            <FluentIcon name="sparkle" size={14} />
            <span>
              {briefingLoading ? "Genereren..." : briefingQuestion.trim() ? "Stel vraag" : "Genereer Gemini-briefing"}
            </span>
          </button>
        </div>

        <div className="scroll-area col-gap-7" style={{ gap: 8 }}>
          {!briefing ? (
            <div className="readonly-box muted-text">
              Selecteer een C-check en klik op <strong>Genereer Gemini-briefing</strong>{" "}
              om de belangrijkste shift- en werkgebiedknelpunten, afhankelijkheden en
              leadreview-aanbevelingen samen te vatten.
            </div>
          ) : (
            <div className="guide-card" style={{ background: "var(--surface-readonly)" }}>
              <div className="row-gap-6" style={{ justifyContent: "space-between" }}>
                <strong>{asked || `Managementbriefing ${briefing.checkId}`}</strong>
                <div className="row-gap-6">
                  <SemanticPill
                    tone={briefing.mode === "gemini" ? "teal" : "warning"}
                    dot
                  >
                    {briefing.mode === "gemini" ? "Gemini API" : "Lokale fallback"}
                  </SemanticPill>
                  {briefing.piiRedacted && (
                    <SemanticPill tone="imported">PII Gemaskeerd</SemanticPill>
                  )}
                  <span className="mono muted-text" style={{ fontSize: 11.5 }}>
                    {briefing.latencyMs} ms
                  </span>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 12.5 }}>{briefing.briefing}</p>

              {!asked && briefing.knelpunten.length > 0 && (
                <div className="col-gap-7" style={{ gap: 5 }}>
                  <div className="field-label">Geïdentificeerde knelpunten</div>
                  {briefing.knelpunten.map((k, idx) => (
                    <div
                      key={idx}
                      className="readonly-box"
                      style={{ padding: "6px 9px", background: "var(--surface)" }}
                    >
                      <div className="row-gap-6" style={{ justifyContent: "space-between" }}>
                        <span style={{ fontWeight: 650, fontSize: 12.5 }}>
                          {k.werkgebied} · {k.shiftVenster}
                        </span>
                        <SemanticPill tone={SEVERITY_TONE[k.ernst]}>
                          {k.ernst}
                        </SemanticPill>
                      </div>
                      <div style={{ fontSize: 12, marginTop: 2 }}>{k.toelichting}</div>
                    </div>
                  ))}
                </div>
              )}

              {!asked && <div className="banner banner-info" style={{ padding: "6px 9px" }}>
                <div>
                  <strong>Aanbeveling:</strong>{" "}
                  <span style={{ color: "var(--fg)" }}>{briefing.aanbeveling}</span>
                </div>
              </div>}
              <div className="muted-text" style={{ fontSize: 11.5 }}>
                Beperkingen: {briefing.beperkingen}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: AI Transparency & Human-in-the-Loop Summary + Active Check Context */}
      <div
        className="section-card"
        style={{ width: 375, minWidth: 290, flexShrink: 0 }}
      >
        <div className="section-card-header">
          <h3 className="section-title">
            <FluentIcon name="shield" size={14} tint="teal" />
            <span>AI-transparantie &amp; Regie</span>
          </h3>
          <SemanticPill tone={health?.aiConfigured ? "teal" : "warning"} dot>
            {health?.aiConfigured ? "Gemini actief" : "Lokale fallback"}
          </SemanticPill>
        </div>

        <div className="scroll-area col-gap-7" style={{ gap: 8 }}>
          <div className="guide-card">
            <div className="guide-card-title">
              <span>Human-in-the-Loop besluitvorming</span>
              <SemanticPill tone="success">Lead-regie</SemanticPill>
            </div>
            <p className="guide-card-body">
              Gemini beantwoordt vragen en geeft adviserende briefings. Alleen een
              ingelogde gebruiker (<span className="mono">planner</span>) kan
              taakkaarten verplaatsen of de definitieve C-check planning bevriezen.
            </p>
          </div>

          <div className="guide-card">
            <div className="guide-card-title">
              <span>PII-maskering &amp; Prompt Guard</span>
              <SemanticPill tone="imported">OWASP LLM01</SemanticPill>
            </div>
            <p className="guide-card-body">
              Elke gebruikersvraag wordt server-side gescand op prompt-injection en
              automatisch ontdaan van e-mailadressen, telefoonnummers, BSN/ID&apos;s en
              vliegtuigregistraties voordat de context naar Google Gemini gaat.
            </p>
          </div>

          <div className="guide-card">
            <div className="guide-card-title">
              <span>Actieve Check Context</span>
              {activeCheck && (
                <SemanticPill tone={activeCheck.isFrozen ? "success" : "drive"}>
                  {activeCheck.isFrozen ? "Bevroren" : "Actief"}
                </SemanticPill>
              )}
            </div>
            {activeCheck ? (
              <div className="kv-grid">
                <span className="kv-label">Check ID</span>
                <span className="mono">{activeCheck.checkId}</span>
                <span className="kv-label">Naam</span>
                <span>{activeCheck.checkName}</span>
                <span className="kv-label">Startdatum</span>
                <span className="mono">{activeCheck.startDate}</span>
                <span className="kv-label">Taakkaarten</span>
                <span className="mono">{activeCheck.cardCount}</span>
                <span className="kv-label">Kritiek pad</span>
                <span className="mono">{activeCheck.criticalCount}</span>
                <span className="kv-label">AI-model</span>
                <span className="mono">{health?.aiModel ?? "gemini-3.5-flash-lite"}</span>
              </div>
            ) : (
              <div className="muted-text" style={{ fontSize: 12 }}>
                Geen actieve check geselecteerd. Klik op &apos;Laad Demo&apos; of kies
                een check in de keuzelijst.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
