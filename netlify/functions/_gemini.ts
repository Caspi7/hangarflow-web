export interface GeminiCallResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  error?: {
    message?: string;
    status?: string;
  };
}

export async function callGeminiJson(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  userContent: string;
  responseSchema: Record<string, unknown>;
  maxOutputTokens?: number;
}): Promise<GeminiCallResult> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model,
  )}:generateContent`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: params.systemInstruction }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: params.userContent }],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: params.maxOutputTokens ?? 550,
        responseMimeType: "application/json",
        responseSchema: params.responseSchema,
      },
    }),
  });

  const data = (await res.json()) as GeminiApiResponse;
  if (!res.ok) {
    const detail = data.error?.message ?? `HTTP ${res.status}`;
    throw new Error(`Gemini API fout: ${detail}`);
  }

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
  return {
    text,
    promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
    completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
  };
}
