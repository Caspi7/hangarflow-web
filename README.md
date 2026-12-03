# HangarFlow Web v2.0.0 — C-check & Leadreview Prototype

Webprototype voor C-checkplanning en leadreview. Je kunt taakkaarten beoordelen, wijzigingen vastleggen, reviewpunten rangschikken en AI-advies opvragen. Dit README dient als Bewijsstuk 4 voor Exploring AI Blok 2.

## Eén startcommando

```sh
npm install && npm run dev
```

Open [http://localhost:5173](http://localhost:5173) en kies **Laad Demo (seed=42)**. Lokaal zijn nul cloudaccounts nodig. Zonder `DATABASE_URL` gebruikt de backend ingebouwde PGlite (PostgreSQL) in `.data/pglite`. Zonder `GEMINI_API_KEY` geeft de backend deterministisch advies op basis van regels.

- `npm test` voert de Vitest-suite uit.
- `npm run build` controleert de TypeScript-types en bouwt de frontend naar `dist`.

## Gebruikte technologieën & Architectuur

| Onderdeel | Implementatie |
| --- | --- |
| Frontend | React 19, TypeScript en Vite. De interface volgt de Fluent Desktop UI-stijl met vier thema’s: System, Light, Dark en Dark Blue. |
| Backend-API | Netlify Functions v2 in `netlify/functions/*`. De lokale Vite-middleware roept dezelfde handlers aan. [Lokale middleware](server/dev-api.ts) |
| Database | PostgreSQL via Drizzle ORM, met `pg` voor Supabase/Postgres en `@electric-sql/pglite` lokaal. Het schema telt 11 tabellen, waaronder `ai_audit_logs` en `rate_limits`. De tweede migratie regelt Supabase Row Level Security (RLS). [Databaselaag](db/index.ts) · [Initieel schema](db/migrations/0001_initial.sql) · [RLS-migratie](db/migrations/0002_supabase_rls.sql) |
| AI via API | De server gebruikt Google Gemini (`gemini-2.5-flash` standaard, gratis tier beschikbaar) via de REST API voor kaartadvies en checkbriefings. De handlers detecteren promptinjectie in de vraag, maskeren herkende gevoelige gegevens vóór verzending en valideren de gestructureerde JSON-uitvoer met Zod. [Kaartadvies](netlify/functions/ai-advise.ts) · [Checkbriefing](netlify/functions/ai-check-summary.ts) |
| Modeltraining op de website | **Train model op PostgreSQL** start de server-side TypeScript-port van de logistische regressie (`LogisticRegression`) uit de Rust-desktopapp `kp04-c-check-desktop`. De chronologische train-, validatie- en testsplit groepeert varianten per `base_plan_id`. Het modelartefact met gewichten en evaluatierapport wordt als JSONB opgeslagen in `model_versions.artifact_json`. [ML-code](shared/ml.ts) · [Trainingsendpoint](netlify/functions/model.ts) |

## Publiceren op Supabase + Netlify

1. Maak een Supabase-project aan.
2. Voer in de SQL-editor eerst [0001_initial.sql](db/migrations/0001_initial.sql) uit en daarna [0002_supabase_rls.sql](db/migrations/0002_supabase_rls.sql).
3. Koppel de repository aan Netlify. Stel voor de Functions `DATABASE_URL` in op de PostgreSQL-verbindingsstring van Supabase, `GEMINI_API_KEY` op je gratis Google AI Studio API-sleutel voor live advies en `GEMINI_MODEL` op `gemini-2.5-flash`. Met een lege Gemini-sleutel blijft de fallback actief. [Voorbeeldvariabelen](.env.example)
4. Deploy de site. [netlify.toml](netlify.toml) configureert `npm run build`, publicatiemap `dist` en functiemap `netlify/functions`. Open de site en laad de demo.

## Terug naar Desktop-applicatie

De React-interface spreekt de backend via `/api` aan. Daardoor is de Vite-build later als Tauri-frontend te verpakken, met een lokale backend die hetzelfde API-contract aanbiedt en de TypeScript-training kan draaien. Een andere route is een aparte desktopbuild naast `kp04-c-check-desktop`, de bestaande native Windows-app in Rust en Slint met SQLite. Bij uitwisseling met Rust kan het JSONB-modelartefact als JSON dienen, met een importlaag die de velden en modelversie controleert.

## Aannames, Beperkingen & Fictieve Data

Alle meegeleverde demo- en planningsdata zijn **100% fictief (seed=42)** en komen niet uit echte KLM-registratie- of onderhoudsgegevens. Registratieachtige labels in de CSV’s kunnen samenvallen met bestaande registraties. Voor dit portfolio wordt uitsluitend de demo gebruikt.

AI-advies ondersteunt de leadreview. Verplaatsingen vereisen een actie van de gebruiker. De ML-score is een niet-gekalibreerde rangschikkingsscore. Bij minder dan drie basisplannen gebruikt de training alle beschikbare voorbeelden, waardoor een onafhankelijke evaluatiesplit ontbreekt. [Bewijsstuk 5 · AI-risicoanalyse](docs/SECURITY_AND_ETHICS.md)
