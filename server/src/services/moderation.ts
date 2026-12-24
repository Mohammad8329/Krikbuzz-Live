export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  source: 'wordlist' | 'llm' | 'none';
}

export type LlmModerationCheck = (text: string) => Promise<{ allowed: boolean; reason?: string }>;

const BANNED_TERMS: readonly string[] = [
  'fuck',
  'fucking',
  'motherfucker',
  'shit',
  'bitch',
  'bastard',
  'asshole',
  'dickhead',
  'cunt',
  'slut',
  'whore',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'kys',
  'kill yourself',
  'chutiya',
  'madarchod',
  'bhenchod',
  'bhosdike',
  'harami',
  'gandu',
];

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BANNED_PATTERNS = BANNED_TERMS.map(
  (term) => new RegExp(`\\b${escapeRegex(term)}\\b`, 'i'),
);

export function checkWordList(text: string): ModerationResult {
  const normalized = normalizeForMatch(text);
  if (!normalized) {
    return { allowed: true, source: 'none' };
  }

  for (const pattern of BANNED_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'Message contains prohibited language',
        source: 'wordlist',
      };
    }
  }

  return { allowed: true, source: 'none' };
}

export async function moderateMessage(
  text: string,
  llmCheck?: LlmModerationCheck,
): Promise<ModerationResult> {
  // Always run the word list first so moderation holds even if the LLM is unavailable.
  const wordListResult = checkWordList(text);
  if (!wordListResult.allowed) {
    return wordListResult;
  }

  if (llmCheck) {
    try {
      const llmResult = await llmCheck(text);
      if (!llmResult.allowed) {
        return {
          allowed: false,
          reason: llmResult.reason ?? 'Message rejected by moderation',
          source: 'llm',
        };
      }
    } catch {
      // Fallback: if LLM moderation fails or times out, allow the word-list result to stand.
      return { allowed: true, source: 'none' };
    }
  }

  return { allowed: true, source: 'none' };
}
