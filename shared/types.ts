export type ThemeMode = "system" | "light" | "dark" | "dark-blue";

export interface CheckSummary {
  checkId: string;
  checkName: string;
  startDate: string;
  basePlanId: string | null;
  simulationVariant: string | null;
  activeVersion: number;
  source: string;
  createdAt: string;
  updatedAt: string;
  cardCount: number;
  dependencyCount: number;
  reviewCount: number;
  criticalCount: number;
  isFrozen?: boolean;
}

export const DISCIPLINE_BOARDS = [
  "Langs",
  "Dwars",
  "Cockpit",
  "Elektro",
  "Metaal",
  "Cabine",
] as const;

export type DisciplineBoard = (typeof DISCIPLINE_BOARDS)[number];

export interface TaskCard {
  checkId: string;
  version: number;
  cardId: string;
  taskCode: string;
  title: string;
  phase: string;
  workArea: string;
  plannedStart: string;
  plannedEnd: string;
  isCriticalPath: boolean;
  discipline?: string;
  ataZone?: string;
  taskType?: string;
  estimatedHours?: number;
  headcount?: number;
  requiredSkill?: string;
  powerState?: string;
  materialStatus?: string;
  basePlanId: string | null;
  simulationVariant: string | null;
}

export interface LeadTrainingSample {
  id?: number;
  reviewId: string;
  checkId: string;
  cardId: string;
  taskCode: string;
  phase: string;
  discipline: string;
  workArea: string;
  ataZone: string;
  taskType: string;
  estimatedHours: number;
  headcount: number;
  requiredSkill: string;
  powerState: string;
  materialStatus: string;
  isCriticalPath: boolean;
  durationShifts: number;
  predecessorCount: number;
  successorCount: number;
  oldShift: number;
  newShift: number;
  movedFlag: boolean;
  reason: string;
  status: string;
}

export interface Dependency {
  checkId: string;
  version: number;
  predecessorCardId: string;
  successorCardId: string;
  origin: string;
}

export interface MutationRecord {
  id: number;
  checkId: string;
  version: number;
  cardId: string;
  oldShift: number;
  newShift: number;
  reason: string;
  relatedCardId: string | null;
  status: string;
  createdAt: string;
}

export interface ReviewAdvice {
  id?: number;
  reviewId: string;
  checkId: string;
  version?: number;
  cardId: string;
  oldShift: number;
  newShift: number;
  reason: string;
  relatedCardId: string | null;
  status: string;
  confidence: number;
  suggestedDeltaShifts: number;
  rationale: string;
}

export interface ImportErrorDetail {
  file: string;
  row: number;
  column: string;
  message: string;
}

export interface CsvPreviewResult {
  isValid: boolean;
  totalCards: number;
  totalDependencies: number;
  totalReviews: number;
  checkIds: string[];
  previewRows: TaskCard[];
  errors: ImportErrorDetail[];
}

export interface EffectiveCardState {
  plannedShift: number;
  currentShift: number;
  isMoved: boolean;
  isReviewed: boolean;
}

export interface BoardCardView {
  cardId: string;
  taskCode: string;
  title: string;
  phase: string;
  workArea: string;
  plannedShift: number;
  currentShift: number;
  displayedShift: number;
  durationShifts: number;
  startLabel: string;
  endLabel: string;
  isCriticalPath: boolean;
  discipline: string;
  ataZone: string;
  taskType: string;
  estimatedHours: number;
  headcount: number;
  requiredSkill: string;
  powerState: string;
  materialStatus: string;
  isMoved: boolean;
  isReviewed: boolean;
}

export interface DependencyDetailView {
  direction: "Voorganger" | "Opvolger";
  cardId: string;
  taskCode: string;
  title: string;
  shiftLabel: string;
  origin: string;
  isTight: boolean;
}

export interface MutationDetailView {
  id?: number;
  timestamp: string;
  actor: string;
  oldShift: number;
  newShift: number;
  reason: string;
  relatedCardId: string | null;
  status: string;
}

export interface MoveValidationResult {
  blocked: boolean;
  blockMessage: string | null;
  warningMessage: string | null;
  targetWindow: string | null;
}

export interface EvalCheckDisplayRow {
  checkId: string;
  checkName: string;
  splitLabel: "Train" | "Validatie" | "Test";
  histHits20: number;
  mlHits20: number;
  histRecall20: number;
  mlRecall20: number;
}

export interface TrainReport {
  version: string;
  trainSummary: string;
  valSummary: string;
  testSummary: string;
  histAvgHits20: number;
  histAvgRecall20: number;
  mlAvgHits20: number;
  mlAvgRecall20: number;
  checkRows: EvalCheckDisplayRow[];
}

export interface ModelArtifact {
  version: string;
  vocab: Record<string, number>;
  weights: number[];
  bias: number;
  numMeans: [number, number, number, number, number];
  numStds: [number, number, number, number, number];
  taskStats: Record<string, [number, number]>;
  groupStats: Record<string, [number, number]>;
  globalMoved: number;
  globalTotal: number;
  report: TrainReport;
}

export interface ModelVersionSummary {
  version: string;
  trainedAt: string;
  trainRows: number;
  accuracy: number;
  f1Score: number;
  notes: string;
  isActive: boolean;
  report: TrainReport;
}

export interface ScoredCard {
  cardId: string;
  taskCode: string;
  title: string;
  phase: string;
  workArea: string;
  plannedShift: number;
  currentShift: number;
  mlScore: number;
  baselineRate: number;
  historicalNote: string;
  dependenciesSummary: string;
  isCriticalPath: boolean;
}

export interface CheckDetailPayload {
  scoring?: { modelVersion: string | null; scores: ScoredCard[] };
  check: CheckSummary;
  isFrozen: boolean;
  cards: BoardCardView[];
  dependencies: Dependency[];
  reviews: ReviewAdvice[];
  mutations: MutationRecord[];
}

export interface AiAdviceResponse {
  mode: "gemini" | "local-fallback";
  model: string;
  checkId: string;
  cardId: string;
  samenvatting: string;
  risicoNiveau: "laag" | "middel" | "hoog";
  aanbevolenActie: string;
  aandachtspunten: string[];
  beperkingen: string;
  piiRedacted: boolean;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
}

export interface AiCheckSummaryResponse {
  mode: "gemini" | "local-fallback";
  model: string;
  checkId: string;
  briefing: string;
  knelpunten: {
    werkgebied: string;
    shiftVenster: string;
    ernst: "laag" | "middel" | "hoog";
    toelichting: string;
  }[];
  aanbeveling: string;
  beperkingen: string;
  piiRedacted: boolean;
  latencyMs: number;
}

export interface AiAuditLog {
  id: number;
  checkId: string | null;
  cardId: string | null;
  actionType: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  piiRedacted: boolean;
  injectionBlocked: boolean;
  status: string;
  createdAt: string;
}

export type UserRole = "planner";

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  user: AuthUser | null;
}

export interface SecurityPosture {
  authEnabled: boolean;
  apiKeyServerOnly: boolean;
  rateLimitEnabled: boolean;
  rateLimitWindowMinutes: number;
  rateLimitMaxRequests: number;
  promptInjectionGuardEnabled: boolean;
  piiRedactionEnabled: boolean;
  parameterizedSqlOnly: boolean;
  cspHeadersConfigured: boolean;
}

export interface HealthStatus {
  appName: string;
  version: string;
  dbMode: "postgres" | "pglite";
  aiConfigured: boolean;
  aiModel: string;
  activeModelVersion: string | null;
}

export interface UserSettings {
  themeMode: string;
  role: string;
  autoUpdateCheck: boolean;
}
