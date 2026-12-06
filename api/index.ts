import { resolveApiHandler } from "../server/api-router.ts";

/**
 * Reconstructs the original `/api/...` URL when Vercel rewrites `/api/:path*`
 * to `/api/index?__path=:path*`.
 */
function normalizeApiRequest(request: Request): Request {
  const url = new URL(request.url);
  const rewrittenPath = url.searchParams.get("__path");
  if (rewrittenPath !== null) {
    url.pathname = `/api/${rewrittenPath.replace(/^\/+/, "")}`;
    url.searchParams.delete("__path");
    return new Request(url.toString(), request);
  }
  return request;
}

async function dispatch(request: Request): Promise<Response> {
  const normalized = normalizeApiRequest(request);
  const pathname = new URL(normalized.url).pathname;
  const handler = resolveApiHandler(pathname);
  if (!handler) {
    return new Response(
      JSON.stringify({ error: `Onbekend API-endpoint: ${pathname}` }),
      {
        status: 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }
  try {
    return await handler(normalized);
  } catch (error) {
    console.error("[vercel-api] unhandled error:", error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : "Onbekende serverfout",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }
}

export async function GET(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function POST(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function PUT(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function PATCH(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return dispatch(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return dispatch(request);
}
