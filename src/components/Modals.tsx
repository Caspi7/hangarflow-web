import React, { useEffect, useState } from "react";
import type { AuthUser, HealthStatus, ThemeMode } from "../../shared/types.ts";
import { AppLogo, FluentIcon } from "./FluentIcon.tsx";
import { SemanticPill, type PillTone } from "./SemanticPill.tsx";

interface ModalFrameProps {
  title: string;
  size?: "standard" | "compact";
  onClose: () => void;
  children: React.ReactNode;
}

export const ModalFrame: React.FC<ModalFrameProps> = ({
  title,
  size = "standard",
  onClose,
  children,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className={`modal-frame size-${size}`}>
        <div className="modal-header">
          <h2 className="modal-title">{title}</h2>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Sluiten"
            title="Sluiten (Esc)"
          >
            <FluentIcon name="close" size={14} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
};

interface GuideCardSpec {
  title: string;
  badge?: { label: string; tone: PillTone };
  body: string;
  example?: string;
}

const GUIDE_SECTIONS: {
  id: string;
  label: string;
  subtitle: string;
  cards: GuideCardSpec[];
}[] = [
  {
    id: "starten",
    label: "Starten & Login",
    subtitle: "Aan de slag met HangarFlow Web v2.4.0",
    cards: [
      {
        title: "1. Inloggen & RBAC-rollen (lead / planner)",
        badge: { label: "PostgreSQL Sessie", tone: "teal" },
        body: "HangarFlow Web v2.4.0 gebruikt PostgreSQL-sessiebeveiliging met een HttpOnly sessiecookie, 6 discipline-borden, live CPM kritiek pad met Gantt-weergave, en server-side ML-training.",
        example:
          "Gebruik op het inlogscherm de snelvulknoppen 'Vul Lead in (lead)' en 'Vul Planner in (planner)' om beide rollen direct te testen.",
      },
      {
        title: "2. Voorbeelddata, standaard dataset of eigen CSV laden",
        badge: { label: "100% Fictieve Data", tone: "imported" },
        body: "In het tabblad 'Checks' kunt u per categorie (Taakkaarten, Afhankelijkheden, Leadreviews) of in één keer op 'Laad alle voorbeelddata' klikken om de meegeleverde synthetische CSV's in de invoervelden te zetten, te mixen met eigen bestanden en te importeren. Met 'Reset naar standaard dataset' herstelt u een schone werk-kopie; met 'Dataset wissen' maakt u de werkset en modelversies leeg.",
        example:
          "Tip: gebruik 'Voorbeeld & Valideer' eerst als dry-run om kolom- of rijfouten direct in de foutentabel te zien.",
      },
      {
        title: "3. Thema, Annuleren & Sneltoetsen",
        badge: { label: "4 Thema's", tone: "drive" },
        body: "Met de knop 'Thema' rechtsboven wisselt u met één klik tussen Systeem, Licht, Donker en Donkerblauw. Tijdens netwerkacties wordt de rode 'Annuleren'-knop actief (AbortController).",
        example: "Sneltoets: druk op F1 om deze hulpgids te openen of op Esc om elk venster te sluiten.",
      },
    ],
  },
  {
    id: "planning-ml",
    label: "Planning & ML",
    subtitle: "Planning, Leadreview & Machine Learning",
    cards: [
      {
        title: "Oorspronkelijk vs. Na leadreview",
        badge: { label: "Snapshot", tone: "teal" },
        body: "Schakel in 'Planning' tussen de oorspronkelijke planning en het plan na leadreviewmutaties. Bekijk het resultaat als Bordweergave (Werkgebied × Shift) of als sorteerbare 29px Lijstweergave.",
        example:
          "Kritiek-pad-kaarten krijgen een rode linkeraccentlijn; verplaatste kaarten een gele markering.",
      },
      {
        title: "Volgordecontrole bij verplaatsen",
        badge: { label: "Hard Guard", tone: "warning" },
        body: "Bij 'Verplaats naar shift' controleert de backend alle voorgangers en opvolgers. Een verplaatsing vóór een voorganger of ná een opvolger wordt direct geblokkeerd met een duidelijke foutmelding.",
        example:
          "Elke geldige verplaatsing maakt een mutatierecord aan die u via 'Ongedaan maken' kunt terugdraaien.",
      },
      {
        title: "Server-side ML-training & Reviewpunten",
        badge: { label: "Niet gekalibreerd", tone: "imported" },
        body: "In 'Model' traint de server een logistische regressie op historische reviews met eerlijke chronologische Train/Validatie/Test-splits en vergelijkt Top-20 Hits & Recall@20 tegen de historische baseline.",
        example:
          "Publiceer een getraind modelversie om in 'Reviewpunten' direct de hoogst scorende kaarten te rangschikken.",
      },
    ],
  },
  {
    id: "gemini-security",
    label: "AI-Briefing & Debug",
    subtitle: "Google Gemini, Security Self-Tests & Systeemdiagnostiek",
    cards: [
      {
        title: "Check-brede Gemini-briefing (tabblad AI-Briefing)",
        badge: { label: "Human-in-the-Loop", tone: "teal" },
        body: "Vraag per kaart gestructureerd Gemini-advies of genereer in 'AI-Briefing' een check-brede knelpuntenbriefing. Zonder GEMINI_API_KEY schakelt de backend transparant over op de lokale fallback.",
      },
      {
        title: "Live Security Self-Tests (tabblad Test & Debug)",
        badge: { label: "OWASP LLM01 + RBAC", tone: "success" },
        body: "Het tabblad 'Test & Debug' bundelt drie live zelftests: Prompt Injection (HTTP 400 blokkade), PII-maskering (e-mail/tel/BSN/PH-BVA → piiRedacted: true) en RBAC-rolcontrole (POST /api/model/train → lead 200/201 vs planner 403).",
        example:
          "Bekijk daarnaast direct de live ai_audit_logs tabel, de Security Posture checklist en de /api/health systeemdiagnostiek.",
      },
      {
        title: "Rate Limiting & SQL-veiligheid",
        badge: { label: "PostgreSQL / Drizzle", tone: "drive" },
        body: "Alle SQL-queries gebruiken geparametriseerde Drizzle ORM-statements. AI-endpoints hebben configureerbare rate-limits en strikte Zod-validatie op invoer en JSON-uitvoer.",
      },
    ],
  },
  {
    id: "desktop-tech",
    label: "Desktop & Tech",
    subtitle: "Relatie met HangarFlow Desktop (Rust + Slint)",
    cards: [
      {
        title: "Pariteit met HangarFlow Desktop",
        badge: { label: "JSONB Schema", tone: "accent" },
        body: "HangarFlow Web v2.4.0 deelt de Nederlandse domeinterminologie, het Fluent Desktop UI-ontwerpsysteem (4 thema's, 3-band shell, 29px tabellen) en het portable JSONB-modelartefact (vocab, weights, bias, numMeans/numStds, taskStats, groupStats) met de Rust/Slint desktopversie.",
      },
      {
        title: "Stack & Deployment",
        badge: { label: "v2.4.0", tone: "neutral" },
        body: "React 19 + TypeScript + Vite frontend, Netlify Functions + Node dev API middleware, Drizzle ORM met PostgreSQL (productie) of lokaal embedded PGlite (ontwikkeling zonder externe DB), sessieauthenticatie + RBAC en Google Gemini REST API.",
      },
    ],
  },
];

interface HelpGuideModalProps {
  onClose: () => void;
}

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({ onClose }) => {
  const [sectionIdx, setSectionIdx] = useState(0);
  const current = GUIDE_SECTIONS[sectionIdx] ?? GUIDE_SECTIONS[0];

  return (
    <ModalFrame title="Hulpgids — HangarFlow Web v2.4.0" size="standard" onClose={onClose}>
      <div className="row-gap-6" role="tablist" aria-label="Hulpgids secties">
        {GUIDE_SECTIONS.map((sec, idx) => (
          <button
            key={sec.id}
            type="button"
            role="tab"
            aria-selected={idx === sectionIdx}
            className={`btn${idx === sectionIdx ? " btn-primary" : ""}`}
            onClick={() => setSectionIdx(idx)}
          >
            {sec.label}
          </button>
        ))}
      </div>

      <div className="guide-panel">
        <h3 className="guide-subtitle">{current.subtitle}</h3>
        {current.cards.map((card) => (
          <div key={card.title} className="guide-card">
            <div className="guide-card-title">
              <span>{card.title}</span>
              {card.badge && (
                <SemanticPill tone={card.badge.tone}>{card.badge.label}</SemanticPill>
              )}
            </div>
            <p className="guide-card-body">{card.body}</p>
            {card.example && <p className="guide-card-example">{card.example}</p>}
          </div>
        ))}
      </div>
    </ModalFrame>
  );
};

interface AboutModalProps {
  initialTab?: "about" | "tech";
  health: HealthStatus | null;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({
  initialTab = "about",
  health,
  onClose,
}) => {
  const [tab, setTab] = useState<"about" | "tech">(initialTab);

  return (
    <ModalFrame
      title={tab === "about" ? "Over & Versienotities" : "Gebruikte Technologieën"}
      size="standard"
      onClose={onClose}
    >
      <div className="row-gap-6">
        <button
          type="button"
          className={`btn${tab === "about" ? " btn-primary" : ""}`}
          onClick={() => setTab("about")}
        >
          Over &amp; Versienotities
        </button>
        <button
          type="button"
          className={`btn${tab === "tech" ? " btn-primary" : ""}`}
          onClick={() => setTab("tech")}
        >
          Gebruikte Technologieën
        </button>
      </div>

      {tab === "about" ? (
        <div className="col-gap-7" style={{ gap: 10 }}>
          <div
            className="readonly-box"
            style={{ display: "flex", alignItems: "center", gap: 14 }}
          >
            <AppLogo size={56} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 700 }}>
                HangarFlow Web v2.4.0
              </div>
              <div className="muted-text" style={{ marginTop: 2 }}>
                C-check &amp; Leadreview werkbank — volledige web-port met PostgreSQL,
                sessieauthenticatie &amp; RBAC, server-side ML-training en beveiligde Google Gemini API-integratie.
              </div>
              <div className="row-gap-6" style={{ marginTop: 6 }}>
                <SemanticPill tone="imported">100% Fictieve Data</SemanticPill>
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
                  {health?.aiConfigured
                    ? `Gemini (${health.aiModel})`
                    : "Lokale AI-fallback"}
                </SemanticPill>
              </div>
            </div>
          </div>

          <div className="guide-card">
            <div className="guide-card-title">
              <span>Versie 2.4.0 — Belangrijkste vernieuwingen</span>
              <SemanticPill tone="success">Huidig</SemanticPill>
            </div>
            <ul style={{ margin: "4px 0 0 18px", padding: 0, display: "grid", gap: 4 }}>
              <li>
                <strong>RBAC-handhaving:</strong> strikte rolcontrole (
                <span className="mono">lead</span> vs. <span className="mono">planner</span>) op
                mutaties, datasetbeheer en modelpublicatie.
              </li>
              <li>
                <strong>Gebatchte DB-queries:</strong> geoptimaliseerde bulk-queries in PostgreSQL
                en lokaal PGlite voor snellere import, scoring en check-lading.
              </li>
              <li>
                <strong>Lazy chunk-splitting:</strong> alle 6 domeintabbladen en modale vensters
                worden via <span className="mono">React.lazy()</span> +{" "}
                <span className="mono">Suspense</span> on-demand geladen voor een kleinere
                initiële bundel.
              </li>
              <li>
                <strong>Paginering &amp; windowing voor grote datasets:</strong> snelle filtering,
                sortering en paginering in tabellen en planbord voor 2.400+ taakkaarten zonder
                verlies van directe 1-klik selectie.
              </li>
            </ul>
          </div>

          <div className="guide-card">
            <div className="guide-card-title">
              <span>Versie 2.3.2 — Vorige release</span>
              <SemanticPill tone="neutral">Vorige</SemanticPill>
            </div>
            <ul style={{ margin: "4px 0 0 18px", padding: 0, display: "grid", gap: 4 }}>
              <li>
                Eén standaard voorbeeldset (<span className="mono">seed=2026</span>) met individuele{" "}
                <strong>Laad voorbeelddata</strong>-knoppen per CSV-categorie, plus{" "}
                <strong>Reset naar standaard dataset</strong> en <strong>Dataset wissen</strong>.
              </li>
              <li>
                Nieuw Fluent Inlog- &amp; Registratiescherm met PostgreSQL-sessiebeveiliging
                (HttpOnly cookie), RBAC-rollen (<span className="mono">lead</span> vs.{" "}
                <span className="mono">planner</span>) en 1-klik demo-inlogknoppen.
              </li>
              <li>
                Gescheiden tabbladen: <strong>AI-Briefing</strong> (check-brede
                Gemini-briefing &amp; human-in-the-loop overzicht) en{" "}
                <strong>Test &amp; Debug</strong> (live Security Self-Tests, RBAC-test,{" "}
                <span className="mono">ai_audit_logs</span>, Security Posture en{" "}
                <span className="mono">/api/health</span> diagnostiek).
              </li>
              <li>
                Volledige 3-band Fluent Desktop UI met 4 thema&apos;s (Systeem, Licht, Donker,
                Donkerblauw) en compacte commandobar zonder horizontale clipping op 1280×800.
              </li>
              <li>
                PostgreSQL + Drizzle ORM schema met automatische fallback naar lokaal embedded
                PGlite, interactieve Bord-/Lijstweergave en server-side ML-training.
              </li>
            </ul>
          </div>
        </div>
      ) : (
        <div className="guide-panel" style={{ padding: 12 }}>
          <div className="guide-card">
            <div className="guide-card-title">
              <span>Frontend &amp; Design System</span>
              <SemanticPill tone="drive">React 19 + TypeScript</SemanticPill>
            </div>
            <p className="guide-card-body">
              React 19.1, TypeScript 5.8 (strict), Vite 6, en het Fluent Desktop UI tokensysteem
              met CSS custom properties voor 4 consistente kleurenthema&apos;s.
            </p>
          </div>
          <div className="guide-card">
            <div className="guide-card-title">
              <span>Database &amp; Backend</span>
              <SemanticPill tone="success">Drizzle ORM + PostgreSQL / PGlite</SemanticPill>
            </div>
            <p className="guide-card-body">
              Geparametriseerde queries via Drizzle ORM op PostgreSQL (Neon/Supabase) of embedded
              PGlite, geserveerd via Netlify Functions en lokale Vite dev middleware.
            </p>
          </div>
          <div className="guide-card">
            <div className="guide-card-title">
              <span>AI, ML &amp; Validatie</span>
              <SemanticPill tone="teal">Gemini REST API + Zod + PapaParse</SemanticPill>
            </div>
            <p className="guide-card-body">
              Server-side Google Gemini API-integratie met Zod-schema&apos;s, OWASP LLM01 prompt-injection
              bescherming, PII-redactie, audit logging en deterministische lokale ML-scoring.
            </p>
          </div>
        </div>
      )}
    </ModalFrame>
  );
};

interface SettingsModalProps {
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  authUser?: AuthUser | null;
  health: HealthStatus | null;
  onClose: () => void;
}

const THEME_OPTIONS: { mode: ThemeMode; label: string; desc: string }[] = [
  { mode: "system", label: "Systeem", desc: "Volgt automatisch Windows/macOS voorkeur" },
  { mode: "light", label: "Licht", desc: "Helder Fluent Light palet" },
  { mode: "dark", label: "Donker", desc: "Neutraal donker Fluent palet" },
  { mode: "dark-blue", label: "Donkerblauw", desc: "Diep midnight-slate hangar palet" },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  themeMode,
  onThemeChange,
  authUser,
  health,
  onClose,
}) => {
  return (
    <ModalFrame title="Instellingen" size="compact" onClose={onClose}>
      <div className="col-gap-7" style={{ gap: 10 }}>
        <div className="guide-card">
          <div className="guide-card-title">Kleurenthema</div>
          <div className="row-gap-6">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.mode}
                type="button"
                className={`btn${themeMode === opt.mode ? " btn-primary" : ""}`}
                onClick={() => onThemeChange(opt.mode)}
                title={opt.desc}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="muted-text" style={{ fontSize: 12 }}>
            {THEME_OPTIONS.find((o) => o.mode === themeMode)?.desc}
          </div>
        </div>

        <div className="readonly-box">
          <div className="kv-grid">
            <span className="kv-label">Applicatie</span>
            <span>{health ? `${health.appName} v${health.version}` : "HangarFlow Web v2.4.0"}</span>
            <span className="kv-label">Ingelogde gebruiker</span>
            <span className="mono">
              {authUser ? `${authUser.username} (${authUser.role})` : "Niet ingelogd"}
            </span>
            <span className="kv-label">Database</span>
            <span>
              {health?.dbMode === "postgres"
                ? "PostgreSQL (extern)"
                : "Lokaal embedded PGlite"}
            </span>
            <span className="kv-label">AI-status</span>
            <span>
              {health?.aiConfigured
                ? `Gemini API actief (${health.aiModel})`
                : "Lokale deterministische fallback"}
            </span>
            <span className="kv-label">Actief ML-model</span>
            <span className="mono">{health?.activeModelVersion ?? "Geen gepubliceerd model"}</span>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
};
