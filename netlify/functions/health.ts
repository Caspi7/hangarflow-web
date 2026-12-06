import type { Config } from "@netlify/functions";
import { ensureSchema, getDbMode } from "../../db/index.ts";
import { getActiveModelVersion } from "../../db/repository.ts";
import type { HealthStatus } from "../../shared/types.ts";
import { APP_NAME, APP_VERSION, handleApiError, jsonResponse } from "./_shared.ts";

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    await ensureSchema();
    const activeModel = await getActiveModelVersion();
    const payload: HealthStatus = {
      appName: APP_NAME,
      version: APP_VERSION,
      dbMode: getDbMode(),
      aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      aiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
      activeModelVersion: activeModel?.version ?? null,
    };
    return jsonResponse(payload, 200);
  } catch (error) {
    return handleApiError(error);
  }
}

export const config: Config = {
  path: "/api/health",
};
