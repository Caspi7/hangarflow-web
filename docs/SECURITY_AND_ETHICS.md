# HangarFlow Web v2.1.0 — AI-risicoanalyse

Bewijsstuk 5 voor Exploring AI Blok 2.

## Privacy & AVG

De demo gebruikt **100% fictieve planningsdata (seed=42)**. Gebruik voor de demonstratie uitsluitend deze dataset en houd vrije vragen vrij van persoonsgegevens. De kaartadviesfunctie stuurt geselecteerde kaartinformatie en de optionele vraag naar Google Gemini. De briefing gebruikt samengevatte planningsinformatie. Beide functies maskeren herkenbare gevoelige gegevens op de server vóór de Gemini-call. Zonder geconfigureerde API-sleutel verwerkt de lokale fallback het verzoek.

De tabel `ai_audit_logs` bewaart metadata zoals actietype, model, tokengebruik, responstijd, status en vlaggen voor maskering en blokkering. Waar van toepassing worden ook check- en kaart-ID’s vastgelegd. De auditlog bevat geen ruwe prompts. De voormalige weergave `AiSecurityView.tsx` is vervangen door **AI-Briefing** voor checkbriefings en **Test & Debug** voor handmatige controles op promptinjectie, PII-maskering en RBAC, systeemdiagnostiek, de auditlog en de beveiligingsstatus. [Databaseschema](../db/migrations/0001_initial.sql) · [AiBriefingView.tsx](../src/views/AiBriefingView.tsx) · [DebugView.tsx](../src/views/DebugView.tsx)

## Beveiliging

### 1. Blootstelling van de API-sleutel en kostenmisbruik

De AI-handlers lezen `GEMINI_API_KEY` uitsluitend uit de serveromgeving. Een teller in `rate_limits` begrenst de AI-endpoints samen tot **15 verzoeken per 10 minuten** per gehashte clientidentificatie. Bij overschrijding volgt HTTP `429` met `Retry-After`. De optionele vraag telt maximaal 500 tekens. `maxOutputTokens` begrenst de uitvoer op 500 tokens voor kaartadvies en 600 voor de briefing. De limiet geldt per client en vormt daardoor geen totaalbudget voor alle clients samen. [Limieten en validatie](../shared/security.ts) · [Kaartadvies](../netlify/functions/ai-advise.ts) · [Briefing](../netlify/functions/ai-check-summary.ts)

### 2. Promptinjectie en onveilige AI-uitvoer

`detectPromptInjection` controleert de vrije vraag op bekende patronen en blokkeert treffers vóór de Gemini-call. De auditlog registreert `injection_blocked`. De handlers plaatsen de meegestuurde gegevens binnen `<context>` en instrueren het model om deze als data te behandelen. Gemini levert gestructureerde JSON en de server valideert die met Zod. React rendert de AI-tekst als tekst en ontsnapt HTML-tekens, zodat de weergegeven tekst geen uitvoerbare HTML wordt. Patroonherkenning is beperkt tot bekende formuleringen en schemavalidatie controleert de vorm van het advies. De lead beoordeelt de inhoud. [Detectie en uitvoerschema’s](../shared/security.ts) · [React-weergave](../src/components/AiAdviceCard.tsx)

### 3. PII-lekkage en SQL-injectie

`redactPii` maskeert herkenbare e-mailadressen, telefoonnummers, negencijferige nummers zoals een BSN en ondersteunde vliegtuigregistratieformaten. De dekking hangt af van de tekenpatronen in de invoer. Alle gebruikerswaarden in Drizzle ORM-query’s worden als parameters doorgegeven. `SafeIdSchema` valideert ID’s in requestbody’s en `assertSafeId` valideert route-ID’s. Netlify configureert daarnaast CSP, HSTS en `X-Content-Type-Options: nosniff`. [Maskering en ID-validatie](../shared/security.ts) · [Databasequery’s](../db/repository.ts) · [Netlify-headers](../netlify.toml)

### 4. Authenticatie, Sessiebeveiliging, RBAC & Brute-Force Bescherming

`0003_auth_tables.sql` maakt de PostgreSQL-tabellen `users` en `sessions` aan. `users` bewaart de rol en een wachtwoordhash met scrypt en een willekeurige salt per wachtwoord. `sessions` bewaart de SHA-256-hash van het willekeurige sessietoken, de gebruikers-ID en de vervaltijd. De bijgewerkte `0002_supabase_rls.sql` draait na de auth-migratie, activeert RLS op alle 13 tabellen en trekt directe tabelrechten van `PUBLIC`, `anon` en `authenticated` in. [Auth-tabellen](../db/migrations/0003_auth_tables.sql) · [Supabase RLS](../db/migrations/0002_supabase_rls.sql) · [Wachtwoord- en sessiecode](../shared/auth.ts)

De browser ontvangt `hf_session` met `HttpOnly`, `SameSite=Lax`, een looptijd van 24 uur en `Secure` bij HTTPS. Bij uitloggen verwijdert de server de sessie en krijgt de browser een wis-cookie. Beschermde endpoints geven HTTP `401` bij een ontbrekende of ongeldige sessie. Een ingelogde `planner` kan checks bekijken en de demo laden. De server reserveert bevriezen, modeltraining en publicatie voor `lead` en `admin`. Een `planner` krijgt op deze acties HTTP `403`. [Auth-endpoints](../netlify/functions/auth.ts) · [Checkmutaties](../netlify/functions/mutations.ts) · [Modelbeheer](../netlify/functions/model.ts)

De loginlimiet telt alle pogingen per gehashte clientidentificatie en staat 10 pogingen per venster van 10 minuten toe. Vanaf de elfde poging volgt HTTP `429` met `Retry-After`. Dit prototype maakt op een lege gebruikersdatabase twee demo-accounts aan. Bij registratie kan een gebruiker zelf `planner` of `lead` kiezen. [Limieten en registratie](../netlify/functions/auth.ts)

### Geautomatiseerde controles en testdekking

- **Risico 1 · Geheimen en AI-verzoeklimiet.** De browsertest zoekt in gebouwde JavaScript-bundels naar sleutelpatronen, ingevulde servervariabelen en PostgreSQL-inloggegevens. De API-test accepteert 15 adviesvragen per client, verwacht bij de 16e HTTP `429` met `Retry-After` en auditstatus `rate_limited`, en verwacht HTTP `200` voor een tweede client. [tests/security.test.ts](../tests/security.test.ts)
- **Risico 2 · Promptinjectie.** Drie invoervarianten voor `POST /api/ai/advise` leveren HTTP `400` met `injectionBlocked: true` op. Voor elk verzoek controleert de test de auditstatus `blocked:<patroon>`, nul verbruikte tokens en ongewijzigde checks, kaarten en mutaties. [tests/security.test.ts](../tests/security.test.ts)
- **Risico 3 · PII-maskering en SQL-injectie.** De unit-test controleert de exacte vervangingen voor e-mail, Nederlands mobiel nummer, negencijferig ID en vliegtuigregistratie. De adviestest vergelijkt een controlevraag met een vraag die PII bevat en verifieert de vlag `piiRedacted` in de fallback-respons en auditlog. Ongeldige body-ID’s bij advies en verplaatsen geven HTTP `400`. Ongeldige route-ID’s worden afgewezen en alle planningsrijen blijven gelijk. Voor twee route-ID’s is de vereiste HTTP `400` een verwachte testmislukking, omdat de handlers momenteel HTTP `500` sturen. [tests/security.test.ts](../tests/security.test.ts)
- **Risico 4 · Authenticatie, sessies, RBAC en inloglimiet.** Zonder cookie geven `POST /api/ai/advise` en `POST /api/checks/demo` HTTP `401`. De logintest controleert `HttpOnly` en `SameSite=Lax`. Tien pogingen met een verkeerd wachtwoord geven HTTP `401` en de elfde geeft HTTP `429` met `Retry-After`. De logouttest ziet met dezelfde cookie eerst HTTP `200` en na logout HTTP `401` op `GET /api/checks`. [tests/security.test.ts](../tests/security.test.ts)
- **Risico 4 · Integratie van login en rollen.** `GET /api/checks` geeft zonder sessie HTTP `401`. `GET /api/auth/me` maakt de demoaccounts aan en retourneert aanvankelijk `{ authenticated: false, user: null }`. Login als `lead` geeft HTTP `200` met een `hf_session`-cookie met de verwachte attributen. Die sessie wordt gebruikt voor health (versie `2.1.0`), demo-import, het blokkeren van een voorgangerschending, verplaatsen, ongedaan maken, bevriezen, trainen, publiceren, scoren, AI-advies, checkbriefing en audit (`posture.authEnabled: true`). Login als `planner` geeft toegang tot de checklijst met HTTP `200`, terwijl `POST /api/model/train` en `POST /api/checks/CHK-2025-06/freeze` HTTP `403` geven. [tests/api.test.ts](../tests/api.test.ts)

## Transparantie, bias & verantwoord gebruik

- **Human-in-the-loop.** De AI geeft kaartadvies en briefings. Alleen een gebruiker kan via **Verplaats** een planningswijziging aanmaken. De lead beoordeelt het advies aan de hand van de planning en de afhankelijkheden. [Mutatie-endpoint](../netlify/functions/mutations.ts)
- **Scores.** De interface markeert ML-scores expliciet als **niet gekalibreerd**. Ze rangschikken kaarten voor review. Een score van 80% geeft geen vastgestelde kans van 80% op een verplaatsing. [Reviewpunten](../src/views/ReviewPointsView.tsx)
- **Historische leadreview-bias.** Het model leert van beoordeelde kaarten uit afgeronde leadreviews. De labels volgen eerdere verplaatsingsbesluiten. Daardoor kunnen wisselende reviewgewoonten, selectieve aandacht voor bepaalde taken en ondervertegenwoordigde werkgebieden doorwerken in de rangschikking. De chronologische split houdt varianten van één basisplan bijeen. Ze beperkt overlap tussen splits, terwijl de historische selectie van beoordelingen blijft doorwerken. [Trainingscode](../shared/ml.ts)
