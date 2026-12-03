import type { Config } from "@netlify/functions";
import { listRecentAiAuditLogs } from "../../db/repository.ts";
import { requireAuth } from "../../shared/auth.ts";
import { SECURITY_POSTURE } from "../../shared/security.ts";
import { handleApiError, jsonResponse } from "./_shared.ts";

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    await requireAuth(req);
    const url = new URL(req.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(limitParam)
      ? Math.min(200, Math.max(1, Math.trunc(limitParam)))
      : 50;
    const logs = await listRecentAiAuditLogs(limit);
    return jsonResponse({ logs, posture: SECURITY_POSTURE }, 200);
  } catch (error) {
    return handleApiError(error);
  }
}

export const config: Config = {
  path: "/api/audit",
};
