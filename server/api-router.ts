import aiAdviseHandler from "../netlify/functions/ai-advise.ts";
import aiCheckSummaryHandler from "../netlify/functions/ai-check-summary.ts";
import auditHandler from "../netlify/functions/audit.ts";
import authHandler from "../netlify/functions/auth.ts";
import checksHandler from "../netlify/functions/checks.ts";
import healthHandler from "../netlify/functions/health.ts";
import modelHandler from "../netlify/functions/model.ts";
import mutationsHandler from "../netlify/functions/mutations.ts";

export type ApiHandler = (req: Request) => Promise<Response>;

/**
 * Resolves an `/api/*` pathname to the corresponding serverless handler.
 */
export function resolveApiHandler(pathname: string): ApiHandler | null {
  const clean = pathname.replace(/\/+$/, "");
  if (clean === "/api/health") return healthHandler;
  if (clean.startsWith("/api/auth/")) return authHandler;
  if (clean === "/api/audit") return auditHandler;
  if (clean === "/api/ai/advise") return aiAdviseHandler;
  if (clean === "/api/ai/check-summary") return aiCheckSummaryHandler;
  if (clean === "/api/model" || clean === "/api/model/train" || clean === "/api/model/publish") {
    return modelHandler;
  }
  if (/^\/api\/checks\/[^/]+\/score$/.test(clean)) return modelHandler;
  if (/^\/api\/checks\/[^/]+\/(move|undo|freeze|apply-model|revert-model)$/.test(clean)) return mutationsHandler;
  if (clean === "/api/checks" || clean.startsWith("/api/checks/")) return checksHandler;
  return null;
}
