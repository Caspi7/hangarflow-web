import type { Config } from "@netlify/functions";
import {
  checkAndIncrementRateLimit,
  createUser,
  findUserByUsername,
} from "../../db/repository.ts";
import {
  AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  AUTH_RATE_LIMIT_WINDOW_MS,
  buildClearSessionCookie,
  buildSessionCookie,
  ensureDemoUsersSeeded,
  getAuthenticatedUser,
  hashPassword,
  issueUserSession,
  LoginSchema,
  RegisterSchema,
  revokeRequestSession,
  verifyPassword,
} from "../../shared/auth.ts";
import { extractClientIdentifier } from "../../shared/security.ts";
import type { AuthStatusResponse, AuthUser } from "../../shared/types.ts";
import { handleApiError, HttpError, jsonResponse, parseJsonBody } from "./_shared.ts";

export default async function handler(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, "");

    await ensureDemoUsersSeeded();

    if (req.method === "GET" && pathname === "/api/auth/me") {
      const user = await getAuthenticatedUser(req);
      const payload: AuthStatusResponse = {
        authenticated: Boolean(user),
        user,
      };
      return jsonResponse(payload, 200);
    }

    if (req.method === "POST" && pathname === "/api/auth/login") {
      const clientHash = `auth:${extractClientIdentifier(req)}`;
      const rate = await checkAndIncrementRateLimit(
        clientHash,
        AUTH_RATE_LIMIT_WINDOW_MS,
        AUTH_RATE_LIMIT_MAX_ATTEMPTS,
      );
      if (!rate.allowed) {
        const retryAfterSec = Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000));
        return jsonResponse(
          {
            error: `Te veel inlogpogingen. Probeer het over ${retryAfterSec} seconden opnieuw.`,
            retryAfterSec,
          },
          429,
          { "Retry-After": String(retryAfterSec) },
        );
      }

      const body = LoginSchema.parse(await parseJsonBody(req));
      const userRow = await findUserByUsername(body.username);
      if (!userRow || !verifyPassword(body.password, userRow.passwordHash)) {
        throw new HttpError(401, "Ongeldige gebruikersnaam of wachtwoord.");
      }

      const { rawToken } = await issueUserSession(userRow.id);
      const user: AuthUser = {
        id: userRow.id,
        username: userRow.username,
        displayName: userRow.displayName,
        role: userRow.role === "lead" || userRow.role === "admin" ? userRow.role : "planner",
      };

      return jsonResponse(
        { authenticated: true, user } satisfies AuthStatusResponse,
        200,
        { "Set-Cookie": buildSessionCookie(rawToken, req) },
      );
    }

    if (req.method === "POST" && pathname === "/api/auth/register") {
      const clientHash = `auth-reg:${extractClientIdentifier(req)}`;
      const rate = await checkAndIncrementRateLimit(
        clientHash,
        AUTH_RATE_LIMIT_WINDOW_MS,
        AUTH_RATE_LIMIT_MAX_ATTEMPTS,
      );
      if (!rate.allowed) {
        const retryAfterSec = Math.max(1, Math.ceil((rate.resetAt - Date.now()) / 1000));
        return jsonResponse(
          { error: "Te veel registratiepogingen. Probeer het later opnieuw.", retryAfterSec },
          429,
          { "Retry-After": String(retryAfterSec) },
        );
      }

      const body = RegisterSchema.parse(await parseJsonBody(req));
      const existing = await findUserByUsername(body.username);
      if (existing) {
        throw new HttpError(409, `Gebruikersnaam '${body.username}' bestaat al.`);
      }

      const caller = await getAuthenticatedUser(req);
      const created = await createUser({
        username: body.username,
        displayName: body.displayName,
        role: caller?.role === "lead" || caller?.role === "admin" ? body.role : "planner",
        passwordHash: hashPassword(body.password),
      });

      const { rawToken } = await issueUserSession(created.id);
      const user: AuthUser = {
        id: created.id,
        username: created.username,
        displayName: created.displayName,
        role: created.role === "lead" || created.role === "admin" ? created.role : "planner",
      };

      return jsonResponse(
        { authenticated: true, user } satisfies AuthStatusResponse,
        201,
        { "Set-Cookie": buildSessionCookie(rawToken, req) },
      );
    }

    if (req.method === "POST" && pathname === "/api/auth/logout") {
      await revokeRequestSession(req);
      return jsonResponse(
        { authenticated: false, user: null } satisfies AuthStatusResponse,
        200,
        { "Set-Cookie": buildClearSessionCookie(req) },
      );
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (error) {
    return handleApiError(error);
  }
}

export const config: Config = {
  path: [
    "/api/auth/me",
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/logout",
  ],
};
