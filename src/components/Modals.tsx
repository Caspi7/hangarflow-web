import React, { useEffect, useState } from "react";
import type { HealthStatus, ThemeMode } from "../../shared/types.ts";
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
    label: "Starten",
    subtitle: "Aan de slag met HangarFlow Web v2.0.0",
    cards: [
      {
        title: "1. Demodata of eigen CSV laden",
        badge: { label: "100% Fictieve Data", tone: "imported" },
        body: "Klik op 'Laad Demo' in de bovenbalk om direct een complete fictieve C-check dataset (seed=42) in PostgreSQL of lokaal PGlite te laden. In het tabblad 'Checks' kunt u ook eigen cards-, dependencies- en reviews-CSV's valideren en importeren.",
        example:
          "Tip: gebruik 'Voorbeeld & Valideer' eerst als dry-run om kolom- of rijfouten direct in de foutentabel te zien.",
      },
      {
        title: "2. Thema & Weergave kiezen",
        badge: { label: "4 Thema's", tone: "drive" },
        body: "Met de knop 'Thema' rechtsboven wisselt u met één klik tussen Systeem, Licht, Donker en Donkerblauw. De keuze wordt lokaal opgeslagen in hangarflow_theme_mode.",
        example: "Sneltoets: druk op F1 om deze hulpgids te openen of op Esc om elk venster te sluiten.",
      },
      {
        title: "3. Annuleren bij lange acties",
        badge: { label: "AbortController", tone: "danger" },
        body: "Tijdens netwerkverzoeken (demo laden, ML-training of ChatGPT-advies) wordt 'Annuleren' actief en toont de statusbalk voortgang en geschatte resterende tijd.",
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
        body: "Schakel in 'Planning & Leadreview' tussen de oorspronkelijke planning en het plan na leadreviewmutaties. Bekijk het resultaat als Bordweergave (Werkgebied × Shift) of als sorteerbare 29px Lijstweergave.",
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
        body: "In 'Model & Evaluatie' traint de server een logistische regressie op historische reviews met eerlijke chronologische Train/Validatie/Test-splits en vergelijkt Top-20 Hits & Recall@20 tegen de historische baseline.",
        example:
          "Publiceer een getraind modelversie om in 'Reviewpunten' direct de hoogst scorende kaarten te rangschikken.",
      },
    ],
  },
  {
    id: "gemini-security",
    label: "Gemini & Security",
    subtitle: "Google Gemini API-integratie & Beveiligingsarchitectuur",
    cards: [
      {
        title: "Gestructureerd kaartadvies & Check-briefing",
        badge: { label: "Server-Only Key", tone: "teal" },
        body: "Vraag per kaart gestructureerd Gemini-advies (samenvatting, risiconiveau, aanbevolen actie, aandachtspunten en beperkingen) of genereer een check-brede knelpuntenbriefing. Zonder GEMINI_API_KEY schakelt de backend transparant over op de lokale fallback.",
      },
      {
        title: "Prompt Injection Guard & PII-redactie",
        badge: { label: "OWASP LLM01", tone: "success" },
        body: "Alle gebruikersvragen worden server-side gecontroleerd op prompt-injection patronen en ontdaan van PII (e-mailadressen, telefoonnummers, BSN/ID's) voordat een prompt naar Google Gemini gaat. Elke aanroep wordt gelogd in ai_audit_logs.",
        example:
          "Probeer in 'AI & Security' de interactieve Security Self-Test om injection-blokkering en PII-maskering live te testen.",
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
        body: "HangarFlow Web v2.0.0 deelt de Nederlandse domeinterminologie, het Fluent Desktop UI-ontwerpsysteem (4 thema's, 3-band shell, 29px tabellen) en het portable JSONB-modelartefact (vocab, weights, bias, numMeans/numStds, taskStats, groupStats) met de Rust/Slint desktopversie.",
      },
      {
        title: "Stack & Deployment",
        badge: { label: "v2.0.0", tone: "neutral" },
        body: "React 19 + TypeScript + Vite frontend, Netlify Functions + Node dev API middleware, Drizzle ORM met PostgreSQL (productie) of lokaal embedded PGlite (ontwikkeling zonder externe DB), en Google Gemini REST API.",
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
    <ModalFrame title="Hulpgids — HangarFlow Web v2.0.0" size="standard" onClose={onClose}>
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
                HangarFlow Web v2.0.0
              </div>
              <div className="muted-text" style={{ marginTop: 2 }}>
                C-check &amp; Leadreview werkbank — volledige web-port met PostgreSQL,
                server-side ML-training en beveiligde Google Gemini API-integratie.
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
              <span>Versie 2.0.0 — Belangrijkste vernieuwingen</span>
              <SemanticPill tone="success">Huidig</SemanticPill>
            </div>
            <ul style={{ margin: "4px 0 0 18px", padding: 0, display: "grid", gap: 4 }}>
              <li>
                Volledige 3-band Fluent Desktop UI met 4 thema&apos;s (Systeem, Licht, Donker,
                Donkerblauw) en opgeslagen voorkeur.
              </li>
              <li>
                PostgreSQL + Drizzle ORM schema met automatische fallback naar lokaal embedded
                PGlite voor offline/dev gebruik.
              </li>
              <li>
                Interactieve Bordweergave (Werkgebied × Shift) en Lijstweergave met
                voorganger/opvolger-blokkade en mutatiehistorie.
              </li>
              <li>
                Server-side ML-training met chronologische Train/Validatie/Test-evaluatie en
                JSONB-compatibiliteit met HangarFlow Desktop.
              </li>
              <li>
                Beveiligde Google Gemini-integratie met PII-redactie, prompt-injection detectie,
                rate-limiting en live auditlog + Security Self-Test.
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
  role: "Planner" | "Lead";
  onRoleChange: (role: "Planner" | "Lead") => void;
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
  role,
  onRoleChange,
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

        <div className="guide-card">
          <div className="guide-card-title">Werkrol</div>
          <div className="row-gap-6">
            {(["Planner", "Lead"] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={`btn${role === r ? " btn-primary" : ""}`}
                onClick={() => onRoleChange(r)}
              >
                {r === "Lead" ? "Lead Engineer (Review)" : "Onderhoudsplanner"}
              </button>
            ))}
          </div>
          <div className="muted-text" style={{ fontSize: 12 }}>
            Bepaalt standaardweergave bij openen van een check ({role === "Lead" ? "Na leadreview" : "Oorspronkelijk"}).
          </div>
        </div>

        <div className="readonly-box">
          <div className="kv-grid">
            <span className="kv-label">Applicatie</span>
            <span>{health ? `${health.appName} v${health.version}` : "HangarFlow Web v2.0.0"}</span>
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
