# HangarFlow Web v2.1.0 — C-check & Leadreview Prototype

Webprototype voor C-checkplanning en leadreview. Je kunt taakkaarten beoordelen, wijzigingen vastleggen, reviewpunten rangschikken en AI-advies opvragen. Dit README dient als Bewijsstuk 4 voor Exploring AI Blok 2.

## Eén startcommando

```sh
npm install && npm run dev
```

Open `http://localhost:5173`, log in als `lead` of `planner` met demowachtwoord `HangarFlow2026!` en kies **Laad Demo (seed=42)**. De server maakt beide accounts aan bij de eerste auth-aanvraag op een lege gebruikersdatabase. Lokaal zijn nul cloudaccounts nodig. Zonder `DATABASE_URL` gebruikt de backend ingebouwde PGlite (PostgreSQL) in `.data/pglite`. Zonder `GEMINI_API_KEY` geeft de backend deterministisch advies op basis van regels.

- `npm test` voert de Vitest-suite uit.
- `npm run build` controleert de TypeScript-types en bouwt de frontend naar `dist`.

## Gebruikte technologieën & Architectuur

| Onderdeel | Implementatie |
| --- | --- |
| Frontend | React 19, TypeScript en Vite. De interface volgt de Fluent Desktop UI-stijl met vier thema’s: System, Light, Dark en Dark Blue. |
| Backend-API | Netlify Functions v2 in `netlify/functions/*`. De lokale Vite-middleware roept dezelfde handlers aan. [Lokale middleware](server/dev-api.ts) |
| Database | PostgreSQL via Drizzle ORM, met `pg` voor Supabase/Postgres en `@electric-sql/pglite` lokaal. Het schema telt 13 tabellen, waaronder `users`, `sessions`, `ai_audit_logs` en `rate_limits`. De bijgewerkte Supabase-migratie past Row Level Security (RLS) ook toe op de auth-tabellen. [Databaselaag](db/index.ts) · [Initieel schema](db/migrations/0001_initial.sql) · [Auth-tabellen](db/migrations/0003_auth_tables.sql) · [RLS-migratie](db/migrations/0002_supabase_rls.sql) |
| AI via API | De server gebruikt Google Gemini (`gemini-2.5-flash` standaard, gratis tier beschikbaar) via de REST API voor kaartadvies en checkbriefings. De handlers detecteren promptinjectie in de vraag, maskeren herkende gevoelige gegevens vóór verzending en valideren de gestructureerde JSON-uitvoer met Zod. [Kaartadvies](netlify/functions/ai-advise.ts) · [Checkbriefing](netlify/functions/ai-check-summary.ts) |
| Modeltraining op de website | **Train model op PostgreSQL** start de server-side TypeScript-port van de logistische regressie (`LogisticRegression`) uit de Rust-desktopapp `kp04-c-check-desktop`. De chronologische train-, validatie- en testsplit groepeert varianten per `base_plan_id`. Het modelartefact met gewichten en evaluatierapport wordt als JSONB opgeslagen in `model_versions.artifact_json`. [ML-code](shared/ml.ts) · [Trainingsendpoint](netlify/functions/model.ts) |

## Inloggen, sessies en rollen

`users` bewaart de gebruikersnaam, weergavenaam, rol en een wachtwoordhash met scrypt en een unieke salt. `sessions` koppelt de SHA-256-hash van het sessietoken aan de gebruiker en een vervaltijd. Bij login krijgt de browser de `hf_session`-cookie met `HttpOnly`, `SameSite=Lax`, een looptijd van 24 uur en `Secure` bij HTTPS. Uitloggen trekt de sessie op de server in. [Auth-implementatie](shared/auth.ts) · [Auth-endpoints](netlify/functions/auth.ts)

De API controleert rollen server-side (RBAC). Zowel `planner` als `lead` kan checks bekijken en de demo laden. De rol `lead` mag daarnaast checks bevriezen en modellen trainen en publiceren. Voor deze acties krijgt een ingelogde `planner` HTTP `403`. [Checkmutaties](netlify/functions/mutations.ts) · [Modelbeheer](netlify/functions/model.ts)

## AI-Briefing en Test & Debug

De voormalige weergave `AiSecurityView.tsx` is vervangen door [AiBriefingView.tsx](src/views/AiBriefingView.tsx) en [DebugView.tsx](src/views/DebugView.tsx). **AI-Briefing** toont het AI-advies voor de geselecteerde check. Het eigen tabblad **Test & Debug** bevat handmatige controles voor promptinjectie, PII-maskering en RBAC, naast systeemdiagnostiek, de AI-auditlog en een overzicht van actieve beveiligingsmaatregelen. [Geautomatiseerde API-tests](tests/api.test.ts) · [Geautomatiseerde beveiligingstests](tests/security.test.ts)

## Publiceren op Supabase + Netlify

1. Maak een Supabase-project aan.
2. Voer in de SQL-editor eerst [0001_initial.sql](db/migrations/0001_initial.sql) uit, daarna [0003_auth_tables.sql](db/migrations/0003_auth_tables.sql) en als laatste [0002_supabase_rls.sql](db/migrations/0002_supabase_rls.sql). Bij een upgrade bestaan de oorspronkelijke tabellen al en voer je alleen de auth-migratie en de bijgewerkte RLS-migratie uit, in diezelfde volgorde.
3. Koppel de repository aan Netlify. Stel voor de Functions `DATABASE_URL` in op de PostgreSQL-verbindingsstring van Supabase, `GEMINI_API_KEY` op je gratis Google AI Studio API-sleutel voor live advies en `GEMINI_MODEL` op `gemini-2.5-flash`. Met een lege Gemini-sleutel blijft de fallback actief. [Voorbeeldvariabelen](.env.example)
4. Deploy de site. [netlify.toml](netlify.toml) configureert `npm run build`, publicatiemap `dist` en functiemap `netlify/functions`. Open de site, log in en laad de demo.

## Terug naar Desktop-applicatie

De React-interface spreekt de backend via `/api` aan. Daardoor is de Vite-build later als Tauri-frontend te verpakken, met een lokale backend die hetzelfde API-contract aanbiedt en de TypeScript-training kan draaien. Een andere route is een aparte desktopbuild naast `kp04-c-check-desktop`, de bestaande native Windows-app in Rust en Slint met SQLite. Bij uitwisseling met Rust kan het JSONB-modelartefact als JSON dienen, met een importlaag die de velden en modelversie controleert.

## Aannames, Beperkingen & Fictieve Data

Alle meegeleverde demo- en planningsdata zijn **100% fictief (seed=42)** en komen niet uit echte KLM-registratie- of onderhoudsgegevens. Registratieachtige labels in de CSV’s kunnen samenvallen met bestaande registraties. Voor dit portfolio wordt uitsluitend de demo gebruikt.

AI-advies ondersteunt de leadreview. Verplaatsingen vereisen een actie van de gebruiker. De ML-score is een niet-gekalibreerde rangschikkingsscore. Bij minder dan drie basisplannen gebruikt de training alle beschikbare voorbeelden, waardoor een onafhankelijke evaluatiesplit ontbreekt. [Bewijsstuk 5 · AI-risicoanalyse](docs/SECURITY_AND_ETHICS.md)
