import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect } from "vite";
import aiAdviseHandler from "../netlify/functions/ai-advise.ts";
import aiCheckSummaryHandler from "../netlify/functions/ai-check-summary.ts";
import auditHandler from "../netlify/functions/audit.ts";
import authHandler from "../netlify/functions/auth.ts";
import checksHandler from "../netlify/functions/checks.ts";
import healthHandler from "../netlify/functions/health.ts";
import modelHandler from "../netlify/functions/model.ts";
import mutationsHandler from "../netlify/functions/mutations.ts";

type ApiHandler = (req: Request) => Promise<Response>;

function resolveHandler(pathname: string): ApiHandler | null {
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
  if (/^\/api\/checks\/[^/]+\/(move|undo|freeze)$/.test(clean)) return mutationsHandler;
  if (clean === "/api/checks" || clean.startsWith("/api/checks/")) return checksHandler;
  return null;
}

async function readIncomingBody(req: IncomingMessage): Promise<Uint8Array | undefined> {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

async function toWebRequest(req: IncomingMessage, pathnameWithQuery: string): Promise<Request> {
  const host = req.headers.host ?? "localhost:5173";
  const url = `http://${host}${pathnameWithQuery}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      headers.set(key, value.join(", "));
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }
  const bodyBytes = await readIncomingBody(req);
  const body = bodyBytes ? Buffer.from(bodyBytes) : undefined;
  return new Request(url, {
    method: req.method ?? "GET",
    headers,
    body,
  });
}

async function writeWebResponse(res: ServerResponse, webRes: Response): Promise<void> {
  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const buf = Buffer.from(await webRes.arrayBuffer());
  res.end(buf);
}

export function createDevApiMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    const rawUrl = req.url ?? "/";
    if (!rawUrl.startsWith("/api/")) {
      next();
      return;
    }

    const pathname = rawUrl.split("?")[0] ?? rawUrl;
    const handler = resolveHandler(pathname);
    if (!handler) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: `Onbekend API-endpoint: ${pathname}` }));
      return;
    }

    try {
      const webReq = await toWebRequest(req, rawUrl);
      const webRes = await handler(webReq);
      await writeWebResponse(res, webRes);
    } catch (error) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : "Onbekende dev-API fout",
        }),
      );
    }
  };
}
