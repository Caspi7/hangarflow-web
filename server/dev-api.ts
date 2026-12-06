import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect } from "vite";
import { resolveApiHandler } from "./api-router.ts";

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
    const handler = resolveApiHandler(pathname);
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
