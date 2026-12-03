import React from "react";
import type { AiAdviceResponse } from "../../shared/types.ts";
import { FluentIcon } from "./FluentIcon.tsx";
import { SemanticPill, type PillTone } from "./SemanticPill.tsx";

const RISK_TONE: Record<AiAdviceResponse["risicoNiveau"], PillTone> = {
  laag: "success",
  middel: "warning",
  hoog: "danger",
};

interface AiAdviceCardProps {
  advice: AiAdviceResponse;
}

export const AiAdviceCard: React.FC<AiAdviceCardProps> = ({ advice }) => {
  return (
    <div
      className="guide-card"
      style={{
        background: "var(--surface-readonly)",
        borderColor: "var(--border-strong)",
      }}
    >
      <div
        className="row-gap-6"
        style={{ justifyContent: "space-between", alignItems: "center" }}
      >
        <div className="row-gap-6">
          <FluentIcon name="sparkle" size={14} tint="accent" />
          <strong style={{ fontSize: 13 }}>ChatGPT Kaartadvies</strong>
          <SemanticPill tone={RISK_TONE[advice.risicoNiveau]}>
            Risico: {advice.risicoNiveau}
          </SemanticPill>
        </div>
        <div className="row-gap-6">
          <SemanticPill tone={advice.mode === "openai" ? "teal" : "warning"} dot>
            {advice.mode === "openai" ? "ChatGPT API" : "Lokale fallback"}
          </SemanticPill>
          {advice.piiRedacted && (
            <SemanticPill tone="imported">PII Gemaskeerd</SemanticPill>
          )}
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 12.5 }}>{advice.samenvatting}</p>

      <div
        className="banner banner-info"
        style={{ padding: "6px 8px", flexDirection: "column", gap: 2 }}
      >
        <strong style={{ fontSize: 12 }}>Aanbevolen actie</strong>
        <span style={{ color: "var(--fg)", fontSize: 12.5 }}>
          {advice.aanbevolenActie}
        </span>
      </div>

      {advice.aandachtspunten.length > 0 && (
        <div>
          <div className="field-label" style={{ marginBottom: 2 }}>
            Aandachtspunten
          </div>
          <ul
            style={{
              margin: "0 0 0 16px",
              padding: 0,
              fontSize: 12.5,
              display: "grid",
              gap: 2,
            }}
          >
            {advice.aandachtspunten.map((pt, i) => (
              <li key={i}>{pt}</li>
            ))}
          </ul>
        </div>
      )}

      <div
        className="muted-text"
        style={{
          fontSize: 11.5,
          borderTop: "1px solid var(--border)",
          paddingTop: 5,
          display: "flex",
          flexDirection: "column",
          gap: 2,
        }}
      >
        <span>Beperkingen: {advice.beperkingen}</span>
        <span className="mono" style={{ fontSize: 11 }}>
          Model: {advice.model} · {advice.latencyMs} ms · Tokens:{" "}
          {advice.promptTokens}/{advice.completionTokens}
        </span>
      </div>
    </div>
  );
};
