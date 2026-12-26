import type { GeminiClient } from './geminiClient.js';
import type { LlmModerationCheck } from './moderation.js';

const MODERATION_SYSTEM_PROMPT = `You moderate live cricket fan chat. Reply with JSON only: {"allowed":true} or {"allowed":false,"reason":"short reason"}.
Block hate speech, severe profanity, threats, harassment, or slurs. Allow friendly cricket banter and cheering.`;

export function createGeminiModerationCheck(
  geminiClient: GeminiClient,
  model: string,
  timeoutMs = 2_500,
): LlmModerationCheck {
  return async (text: string) => {
    if (!geminiClient.isConfigured()) {
      return { allowed: true };
    }

    const raw = await geminiClient.generateText({
      model,
      systemInstruction: MODERATION_SYSTEM_PROMPT,
      prompt: text,
      temperature: 0,  
      maxOutputTokens: 40,
      timeoutMs,
      responseMimeType: 'application/json',
    });

    if (!raw) {
      return { allowed: true };
    }

    try {
      const cleaned = raw
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
      const parsed = JSON.parse(cleaned) as { allowed?: unknown; reason?: unknown };
      if (parsed.allowed === false) {
        return {
          allowed: false,
          reason:
            typeof parsed.reason === 'string' && parsed.reason.trim()
              ? parsed.reason.trim()
              : 'Message rejected by moderation',
        };
      }
      return { allowed: true };
    } catch {
      return { allowed: true };
    }
  };
}
