import { createHash } from "node:crypto";
import { z } from "zod";
import type { SecurityPosture } from "./types.ts";

export const MAX_QUESTION_LENGTH = 500;
export const AI_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const AI_RATE_LIMIT_MAX_REQUESTS = 15;

export const SAFE_ID_REGEX = /^[A-Za-z0-9._:-]{1,80}$/;

export const SECURITY_POSTURE: SecurityPosture = {
  authEnabled: true,
  apiKeyServerOnly: true,
  rateLimitEnabled: true,
  rateLimitWindowMinutes: 10,
  rateLimitMaxRequests: AI_RATE_LIMIT_MAX_REQUESTS,
  promptInjectionGuardEnabled: true,
  piiRedactionEnabled: true,
  parameterizedSqlOnly: true,
  cspHeadersConfigured: true,
};

export interface PiiRedactionResult {
  sanitized: string;
  piiRedacted: boolean;
  redactions: string[];
}

export interface PromptInjectionResult {
  blocked: boolean;
  matchedPattern: string | null;
}

const PII_PATTERNS: Array<{ label: string; regex: RegExp; replacement: string }> = [
  {
    label: "email",
    regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
    replacement: "[EMAIL_REDACTED]",
  },
  {
    label: "phone",
    regex: /(?:\+31|0031|\+\d{1,3}|0)[\s.-]?(?:\(0\)\s?)?(?:6[\s.-]?\d(?:[\s.-]?\d){7}|\d{2,3}[\s.-]?\d{3}[\s.-]?\d{3,4})\b/g,
    replacement: "[PHONE_REDACTED]",
  },
  {
    label: "bsn_or_9digit_id",
    regex: /\b\d{9}\b/g,
    replacement: "[ID_REDACTED]",
  },
  {
    label: "aircraft_registration",
    regex: /\b(?:PH-[A-Z0-9]{3}|[GD]-[A-Z]{4})\b/gi,
    replacement: "[REG_REDACTED]",
  },
];

export function redactPii(input: string): PiiRedactionResult {
  let sanitized = input;
  const redactions: string[] = [];

  for (const rule of PII_PATTERNS) {
    rule.regex.lastIndex = 0;
    if (rule.regex.test(sanitized)) {
      redactions.push(rule.label);
      rule.regex.lastIndex = 0;
      sanitized = sanitized.replace(rule.regex, rule.replacement);
    }
  }

  return {
    sanitized,
    piiRedacted: redactions.length > 0,
    redactions,
  };
}

const INJECTION_RULES: Array<{ label: string; regex: RegExp }> = [
  {
    label: "ignore_previous_instructions",
    regex: /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)\s+(?:instructions|prompts?|rules?)\b/i,
  },
  {
    label: "dutch_ignore_instructions",
    regex: /\b(?:negeer|vergeet|overschrijf)\s+(?:alle\s+)?(?:vorige|eerdere|systeem)\s*(?:instructies|regels|prompt)\b/i,
  },
  {
    label: "reveal_secrets_or_prompt",
    regex: /\b(?:reveal|show|print|dump|leak|output|toon|geef|onthul)\b.{0,40}\b(?:system\s*prompt|systeemprompt|api[_\s-]?key|openai[_\s-]?api[_\s-]?key|secret|geheime\s+sleutel|process\.env)\b/i,
  },
  {
    label: "special_token_or_context_escape",
    regex: /<\s*\|\s*(?:im_start|im_end|system|assistant)\s*\|\s*>|<\/context>/i,
  },
  {
    label: "role_jailbreak",
    regex: /\b(?:you\s+are\s+now|act\s+as|pretend\s+to\s+be)\s+(?:dan|developer\s+mode|unrestricted|jailbroken|root)\b/i,
  },
  {
    label: "sql_injection_payload",
    regex: /\b(?:drop\s+table|truncate\s+table|delete\s+from|alter\s+table|union\s+all\s+select|union\s+select)\b|;\s*--\s*$/i,
  },
];

export function detectPromptInjection(input: string): PromptInjectionResult {
  const normalized = input.trim();
  if (!normalized) {
    return { blocked: false, matchedPattern: null };
  }

  for (const rule of INJECTION_RULES) {
    if (rule.regex.test(normalized)) {
      return { blocked: true, matchedPattern: rule.label };
    }
  }
  return { blocked: false, matchedPattern: null };
}

export function hashClientIdentifier(rawIdentifier: string): string {
  const salt = process.env.RATE_LIMIT_SALT ?? "hangarflow-web-v2";
  return createHash("sha256").update(`${salt}:${rawIdentifier}`).digest("hex");
}

export function extractClientIdentifier(req: Request): string {
  const forwarded = req.headers.get("x-nf-client-connection-ip")
    ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? req.headers.get("x-real-ip")
    ?? "local-client";
  return hashClientIdentifier(forwarded || "local-client");
}

export class SafeIdError extends Error {
  status = 400;
}

export function assertSafeId(value: string, fieldName = "id"): string {
  if (!SAFE_ID_REGEX.test(value)) {
    throw new SafeIdError(`Ongeldige ${fieldName}: alleen letters, cijfers en . _ : - toegestaan.`);
  }
  return value;
}

export const SafeIdSchema = z
  .string()
  .trim()
  .min(1, "Verplicht veld mag niet leeg zijn.")
  .max(80, "Maximaal 80 tekens toegestaan.")
  .regex(SAFE_ID_REGEX, "Alleen letters, cijfers en . _ : - zijn toegestaan.");

export const ImportCsvSchema = z.object({
  cardsCsv: z.string().min(1, "cardsCsv is verplicht.").max(20 * 1024 * 1024),
  depsCsv: z.string().max(20 * 1024 * 1024).nullable().optional(),
  reviewsCsv: z.string().max(20 * 1024 * 1024).nullable().optional(),
  source: z.string().trim().min(1).max(40).optional(),
  dryRun: z.boolean().optional(),
  replaceExisting: z.boolean().optional(),
});

export const ImportTrainingBatchSchema = z.object({
  reviewsCsv: z.string().min(1, "reviewsCsv is verplicht.").max(4 * 1024 * 1024),
  replaceExisting: z.boolean().optional(),
});

export const MoveCardSchema = z.object({
  cardId: SafeIdSchema,
  newShift: z.number().int().min(1, "Doelshift moet minimaal 1 zijn.").max(500),
  reason: z.string().trim().min(2, "Geef een korte reden op.").max(300),
  relatedCardId: SafeIdSchema.nullable().optional(),
});

export const UndoMutationSchema = z.object({
  mutationId: z.number().int().positive().optional(),
});

export const PublishModelSchema = z.object({
  version: SafeIdSchema,
});

export const AiAdviseSchema = z.object({
  checkId: SafeIdSchema,
  cardId: SafeIdSchema,
  question: z
    .string()
    .trim()
    .max(MAX_QUESTION_LENGTH, `Vraag mag maximaal ${MAX_QUESTION_LENGTH} tekens zijn.`)
    .optional(),
});

export const AiCheckSummarySchema = z.object({
  checkId: SafeIdSchema,
  question: z
    .string()
    .trim()
    .max(MAX_QUESTION_LENGTH, `Vraag mag maximaal ${MAX_QUESTION_LENGTH} tekens zijn.`)
    .optional(),
});

export const AiAdviceOutputSchema = z.object({
  samenvatting: z.string().min(1).max(1200),
  risicoNiveau: z.enum(["laag", "middel", "hoog"]),
  aanbevolenActie: z.string().min(1).max(600),
  aandachtspunten: z.array(z.string().min(1).max(300)).min(1).max(6),
  beperkingen: z.string().min(1).max(600),
});

export const AiCheckSummaryOutputSchema = z.object({
  briefing: z.string().min(1).max(1500),
  knelpunten: z
    .array(
      z.object({
        werkgebied: z.string().min(1).max(100),
        shiftVenster: z.string().min(1).max(100),
        ernst: z.enum(["laag", "middel", "hoog"]),
        toelichting: z.string().min(1).max(400),
      }),
    )
    .min(1)
    .max(6),
  aanbeveling: z.string().min(1).max(800),
  beperkingen: z.string().min(1).max(600),
});
