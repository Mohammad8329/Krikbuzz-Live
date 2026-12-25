export interface GeminiGenerateOptions {
  model: string;
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs: number;
  responseMimeType?: 'text/plain' | 'application/json';
}

export interface GeminiClient {
  isConfigured(): boolean;
  generateText(options: GeminiGenerateOptions): Promise<string | null>;
}

interface GeminiResponseBody {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

export function createGeminiClient(
  apiKey?: string,
  fetchFn: typeof fetch = fetch,
): GeminiClient {
  const trimmedKey = apiKey?.trim();

  return {
    isConfigured(): boolean {
      return Boolean(trimmedKey);
    },

    async generateText(options: GeminiGenerateOptions): Promise<string | null> {
      if (!trimmedKey) {
        return null;
      }

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;
      const body: Record<string, unknown> = {
        contents: [
          {
            role: 'user',
            parts: [{ text: options.prompt }],
          },
        ],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxOutputTokens ?? 120,
          ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
        },
      };

      if (options.systemInstruction) {
        body.systemInstruction = {
          parts: [{ text: options.systemInstruction }],
        };
      }

      try {
        const res = await fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': trimmedKey,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(options.timeoutMs),
        });

        if (!res.ok) {
          return null;
        }

        const data = (await res.json()) as GeminiResponseBody;
        const text = data.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? '')
          .join('')
          .trim();

        return text || null;
      } catch {
        // Timeout, abort, network failure, or invalid JSON: caller falls back safely.
        return null;
      }
    },
  };
}
