import type {
  AiAdviceResponse,
  AiAuditLog,
  AiCheckSummaryResponse,
  AuthStatusResponse,
  CheckDetailPayload,
  CheckSummary,
  CsvPreviewResult,
  HealthStatus,
  ModelVersionSummary,
  MoveValidationResult,
  MutationRecord,
  ScoredCard,
  SecurityPosture,
  TrainReport,
} from "../../shared/types.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly validation?: MoveValidationResult;

  constructor(message: string, status: number, validation?: MoveValidationResult) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.validation = validation;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });

  const text = await response.text();
  let parsed: Record<string, unknown> | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const fallbackMsg =
      response.status === 401
        ? "Sessie verlopen of niet ingelogd."
        : `Serverfout (${response.status})`;
    const message =
      (parsed && typeof parsed.error === "string" && parsed.error) || fallbackMsg;
    const validation =
      parsed && typeof parsed.validation === "object" && parsed.validation !== null
        ? (parsed.validation as MoveValidationResult)
        : undefined;
    throw new ApiError(message, response.status, validation);
  }

  return (parsed ?? {}) as T;
}

export const api = {
  getMe(signal?: AbortSignal): Promise<AuthStatusResponse> {
    return requestJson<AuthStatusResponse>("/api/auth/me", { signal });
  },

  login(
    body: { username: string; password: string },
    signal?: AbortSignal,
  ): Promise<AuthStatusResponse> {
    return requestJson<AuthStatusResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    });
  },

  register(
    body: {
      username: string;
      displayName: string;
      password: string;
      role: "lead" | "planner";
    },
    signal?: AbortSignal,
  ): Promise<AuthStatusResponse> {
    return requestJson<AuthStatusResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    });
  },

  logout(signal?: AbortSignal): Promise<{ authenticated: boolean }> {
    return requestJson<{ authenticated: boolean }>("/api/auth/logout", {
      method: "POST",
      body: "{}",
      signal,
    });
  },

  getHealth(signal?: AbortSignal): Promise<HealthStatus> {
    return requestJson<HealthStatus>("/api/health", { signal });
  },

  listChecks(signal?: AbortSignal): Promise<{ checks: CheckSummary[] }> {
    return requestJson<{ checks: CheckSummary[] }>("/api/checks", { signal });
  },

  getExampleFiles(
    signal?: AbortSignal,
  ): Promise<{
    files: {
      cardsFileName: string;
      cardsCsv: string;
      depsFileName: string;
      depsCsv: string;
      reviewsFileName: string;
      reviewsCsv: string;
    };
  }> {
    return requestJson("/api/checks/example-files", { signal });
  },

  clearDataset(
    signal?: AbortSignal,
  ): Promise<{ cleared: boolean; message: string }> {
    return requestJson("/api/checks/clear", {
      method: "POST",
      body: "{}",
      signal,
    });
  },

  resetDataset(
    signal?: AbortSignal,
  ): Promise<{
    imported: CheckSummary[];
    message: string;
    preview: CsvPreviewResult;
    files: {
      cardsFileName: string;
      cardsCsv: string;
      depsFileName: string;
      depsCsv: string;
      reviewsFileName: string;
      reviewsCsv: string;
    };
  }> {
    return requestJson("/api/checks/reset", { method: "POST", body: "{}", signal });
  },

  importCsv(
    body: {
      cardsCsv: string;
      depsCsv?: string;
      reviewsCsv?: string;
      source?: string;
      dryRun?: boolean;
      replaceExisting?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<{ preview: CsvPreviewResult; imported?: CheckSummary[] }> {
    return requestJson<{ preview: CsvPreviewResult; imported?: CheckSummary[] }>(
      "/api/checks/import",
      {
        method: "POST",
        body: JSON.stringify(body),
        signal,
      },
    );
  },

  getCheckDetail(
    checkId: string,
    postReview: boolean,
    signal?: AbortSignal,
  ): Promise<CheckDetailPayload> {
    const encoded = encodeURIComponent(checkId);
    return requestJson<CheckDetailPayload>(
      `/api/checks/${encoded}?postReview=${postReview ? "true" : "false"}`,
      { signal },
    );
  },

  moveCard(
    checkId: string,
    body: {
      cardId: string;
      newShift: number;
      reason: string;
      relatedCardId?: string | null;
    },
    signal?: AbortSignal,
  ): Promise<{ mutation: MutationRecord; check: CheckDetailPayload }> {
    const encoded = encodeURIComponent(checkId);
    return requestJson<{ mutation: MutationRecord; check: CheckDetailPayload }>(
      `/api/checks/${encoded}/move`,
      {
        method: "POST",
        body: JSON.stringify(body),
        signal,
      },
    );
  },

  undoMove(
    checkId: string,
    mutationId?: number,
    signal?: AbortSignal,
  ): Promise<{ undone: boolean; check: CheckDetailPayload }> {
    const encoded = encodeURIComponent(checkId);
    return requestJson<{ undone: boolean; check: CheckDetailPayload }>(
      `/api/checks/${encoded}/undo`,
      {
        method: "POST",
        body: JSON.stringify(mutationId !== undefined ? { mutationId } : {}),
        signal,
      },
    );
  },

  freezeCheck(
    checkId: string,
    signal?: AbortSignal,
  ): Promise<{ frozen: boolean; check: CheckDetailPayload }> {
    const encoded = encodeURIComponent(checkId);
    return requestJson<{ frozen: boolean; check: CheckDetailPayload }>(
      `/api/checks/${encoded}/freeze`,
      {
        method: "POST",
        body: "{}",
        signal,
      },
    );
  },

  applyModelToCheck(
    checkId: string,
    signal?: AbortSignal,
  ): Promise<{
    appliedCount: number;
    directCount: number;
    cascadeCount: number;
    modelVersion: string;
    check: CheckDetailPayload;
  }> {
    const encoded = encodeURIComponent(checkId);
    return requestJson(`/api/checks/${encoded}/apply-model`, {
      method: "POST",
      body: "{}",
      signal,
    });
  },

  revertModelFromCheck(
    checkId: string,
    signal?: AbortSignal,
  ): Promise<{ revertedCount: number; check: CheckDetailPayload }> {
    const encoded = encodeURIComponent(checkId);
    return requestJson(`/api/checks/${encoded}/revert-model`, {
      method: "POST",
      body: "{}",
      signal,
    });
  },

  getModels(
    signal?: AbortSignal,
  ): Promise<{ versions: ModelVersionSummary[]; activeVersion: string | null }> {
    return requestJson<{
      versions: ModelVersionSummary[];
      activeVersion: string | null;
    }>("/api/model", { signal });
  },

  trainModel(
    signal?: AbortSignal,
  ): Promise<{ model: ModelVersionSummary; report: TrainReport }> {
    return requestJson<{ model: ModelVersionSummary; report: TrainReport }>(
      "/api/model/train",
      {
        method: "POST",
        body: "{}",
        signal,
      },
    );
  },

  publishModel(
    version: string,
    signal?: AbortSignal,
  ): Promise<{ published: string }> {
    return requestJson<{ published: string }>("/api/model/publish", {
      method: "POST",
      body: JSON.stringify({ version }),
      signal,
    });
  },

  scoreCheck(
    checkId: string,
    signal?: AbortSignal,
  ): Promise<{ modelVersion: string | null; scores: ScoredCard[] }> {
    const encoded = encodeURIComponent(checkId);
    return requestJson<{ modelVersion: string | null; scores: ScoredCard[] }>(
      `/api/checks/${encoded}/score`,
      { signal },
    );
  },

  adviseCard(
    body: { checkId: string; cardId: string; question?: string },
    signal?: AbortSignal,
  ): Promise<AiAdviceResponse> {
    return requestJson<AiAdviceResponse>("/api/ai/advise", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    });
  },

  summarizeCheck(
    body: { checkId: string; question?: string },
    signal?: AbortSignal,
  ): Promise<AiCheckSummaryResponse> {
    return requestJson<AiCheckSummaryResponse>("/api/ai/check-summary", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    });
  },

  getAudit(
    signal?: AbortSignal,
  ): Promise<{ logs: AiAuditLog[]; posture: SecurityPosture }> {
    return requestJson<{ logs: AiAuditLog[]; posture: SecurityPosture }>(
      "/api/audit",
      { signal },
    );
  },
};
