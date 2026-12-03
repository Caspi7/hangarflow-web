import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  countUsers,
  createSession,
  createUser,
  deleteExpiredSessions,
  deleteSession,
  findSessionWithUser,
  findUserByUsername,
} from "../db/repository.ts";
import type { AuthUser, UserRole } from "./types.ts";

export const SESSION_COOKIE_NAME = "hf_session";
export const SESSION_TTL_SECONDS = 24 * 60 * 60;
export const AUTH_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const AUTH_RATE_LIMIT_MAX_ATTEMPTS = 10;

export class AuthError extends Error {
  status: number;

  constructor(status: 401 | 403, message: string) {
    super(message);
    this.status = status;
  }
}

export const LoginSchema = z.object({
  username: z.string().trim().min(2, "Gebruikersnaam is verplicht.").max(40),
  password: z.string().min(4, "Wachtwoord is verplicht.").max(200),
});

export const RegisterSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Gebruikersnaam moet minimaal 3 tekens zijn.")
    .max(32, "Gebruikersnaam mag maximaal 32 tekens zijn.")
    .regex(/^[a-zA-Z0-9._-]+$/, "Alleen letters, cijfers en . _ - toegestaan."),
  displayName: z
    .string()
    .trim()
    .min(2, "Weergavenaam moet minimaal 2 tekens zijn.")
    .max(60),
  password: z
    .string()
    .min(8, "Wachtwoord moet minimaal 8 tekens bevatten.")
    .max(200),
  role: z.enum(["planner", "lead"]).default("planner"),
});

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashSessionToken(rawToken) };
}

export function parseCookieHeader(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, decodeURIComponent(val));
  }
  return map;
}

export function extractSessionToken(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.get("cookie"));
  const token = cookies.get(SESSION_COOKIE_NAME);
  return token && token.length >= 16 ? token : null;
}

function isHttpsRequest(req: Request): boolean {
  if (req.url.startsWith("https://")) return true;
  const proto = req.headers.get("x-forwarded-proto");
  return proto?.split(",")[0]?.trim() === "https";
}

export function buildSessionCookie(rawToken: string, req: Request): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookie(req: Request): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isHttpsRequest(req)) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export async function ensureDemoUsersSeeded(): Promise<void> {
  const total = await countUsers();
  if (total > 0) return;

  const demoAccounts: Array<{
    username: string;
    displayName: string;
    role: UserRole;
    password: string;
  }> = [
    {
      username: "lead",
      displayName: "Lead Engineer (Demo)",
      role: "lead",
      password: process.env.DEMO_LEAD_PASSWORD?.trim() || "HangarFlow2026!",
    },
    {
      username: "planner",
      displayName: "Check Planner (Demo)",
      role: "planner",
      password: process.env.DEMO_PLANNER_PASSWORD?.trim() || "HangarFlow2026!",
    },
  ];

  for (const acc of demoAccounts) {
    const existing = await findUserByUsername(acc.username);
    if (!existing) {
      await createUser({
        username: acc.username,
        displayName: acc.displayName,
        role: acc.role,
        passwordHash: hashPassword(acc.password),
      });
    }
  }
}

export async function issueUserSession(userId: number): Promise<{ rawToken: string; expiresAt: string }> {
  const { rawToken, tokenHash } = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  await createSession({ tokenHash, userId, expiresAt });
  // Opportunistic cleanup of stale sessions
  await deleteExpiredSessions().catch(() => 0);
  return { rawToken, expiresAt };
}

export async function revokeRequestSession(req: Request): Promise<void> {
  const rawToken = extractSessionToken(req);
  if (!rawToken) return;
  await deleteSession(hashSessionToken(rawToken));
}

function normalizeRole(role: string): UserRole {
  if (role === "lead" || role === "admin") return role;
  return "planner";
}

export async function getAuthenticatedUser(req: Request): Promise<AuthUser | null> {
  const rawToken = extractSessionToken(req);
  if (!rawToken) return null;

  const session = await findSessionWithUser(hashSessionToken(rawToken));
  if (!session) return null;

  return {
    id: session.user.id,
    username: session.user.username,
    displayName: session.user.displayName,
    role: normalizeRole(session.user.role),
  };
}

export async function requireAuth(req: Request, allowedRoles?: UserRole[]): Promise<AuthUser> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    throw new AuthError(401, "Niet ingelogd. Log eerst in om deze actie uit te voeren.");
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new AuthError(
      403,
      `Onvoldoende rechten (${user.role}): deze actie vereist rol ${allowedRoles.join(" of ")}.`,
    );
  }
  return user;
}
