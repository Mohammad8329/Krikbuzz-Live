import { z } from 'zod';
import type { MatchTeams } from '@krikbuzz/shared';
import type { MatchStatsRepository } from '../repositories/matchStatsRepository.js';
import type { GeminiClient } from './geminiClient.js';

export const REFUSAL_MESSAGE =
  "I can only answer factual questions from the current match data (score, run rate, top scorer, batter stats, bowler figures, best bowler, last wicket, partnership, or boundaries). I can't predict outcomes or answer outside the stored stats.";

const inningsArg = z.union([z.literal(1), z.literal(2)]).optional();

export const askIntentSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('score'), innings: inningsArg }),
  z.object({ intent: z.literal('run_rate'), innings: inningsArg }),
  z.object({ intent: z.literal('top_scorer'), innings: inningsArg }),
  z.object({ intent: z.literal('batter_stats'), playerName: z.string().trim().min(1).max(60) }),
  z.object({ intent: z.literal('bowler_figures'), playerName: z.string().trim().min(1).max(60) }),
  z.object({ intent: z.literal('best_bowler'), innings: inningsArg }),
  z.object({ intent: z.literal('last_wicket'), innings: inningsArg }),
  z.object({ intent: z.literal('partnership'), innings: inningsArg }),
  z.object({ intent: z.literal('boundaries'), innings: inningsArg }),
  z.object({ intent: z.literal('refuse') }),
]);

export type AskIntent = z.infer<typeof askIntentSchema>;

const INTENT_SYSTEM_PROMPT = `You classify a cricket fan's question into EXACTLY ONE JSON object. You NEVER answer the question or output stats/numbers.
Allowed JSON shapes:
- {"intent":"score","innings":1|2 (optional)}
- {"intent":"run_rate","innings":1|2 (optional)}
- {"intent":"top_scorer","innings":1|2 (optional)}
- {"intent":"batter_stats","playerName":"<name>"}
- {"intent":"bowler_figures","playerName":"<name>"}
- {"intent":"best_bowler","innings":1|2 (optional)}
- {"intent":"last_wicket","innings":1|2 (optional)}
- {"intent":"partnership","innings":1|2 (optional)}
- {"intent":"boundaries","innings":1|2 (optional)}
- {"intent":"refuse"}

Use {"intent":"refuse"} for predictions ("who will win", "chance", "odds"), opinions, weather, trivia, historical matches, or anything not in the 9 queries above. Return JSON only.`;

function extractInnings(lower: string): 1 | 2 | undefined {
  if (/\b(first|1st|innings\s*1)\b/.test(lower)) return 1;
  if (/\b(second|2nd|innings\s*2)\b/.test(lower)) return 2;
  return undefined;
}

export function pickIntentFallback(question: string): AskIntent {
  const lower = question.trim().toLowerCase();
  const innings = extractInnings(lower);

  // Refuse predictive, speculative, or off-topic questions.
  if (
    /\b(will win|who wins|gonna win|going to win|predict|prediction|odds|chance|probability|bet|weather|pitch report|better player|goat|should)\b/.test(
      lower,
    )
  ) {
    return { intent: 'refuse' };
  }

  if (/\b(top scorer|highest scorer|most runs|leading scorer|best batter|top batter)\b/.test(lower)) {
    return { intent: 'top_scorer', innings };
  }
  if (/\b(best bowler|top bowler|most wickets|leading wicket)\b/.test(lower)) {
    return { intent: 'best_bowler', innings };
  }
  if (/\b(last wicket|latest wicket|recent wicket|who got out)\b/.test(lower)) {
    return { intent: 'last_wicket', innings };
  }
  if (/\b(partnership|current stand)\b/.test(lower)) {
    return { intent: 'partnership', innings };
  }
  if (/\b(boundaries|fours|sixes|4s|6s)\b/.test(lower)) {
    return { intent: 'boundaries', innings };
  }
  if (/\b(run rate|rpo|scoring rate|\brr\b)\b/.test(lower)) {
    return { intent: 'run_rate', innings };
  }

  const bowlerMatch = lower.match(/\b(?:figures|bowling|wickets)\s+(?:for|of)\s+([a-z.\s]{2,40})/);
  if (bowlerMatch?.[1]) {
    return { intent: 'bowler_figures', playerName: bowlerMatch[1].replace(/[?!.,]+$/g, '').trim() };
  }

  const batterMatch = lower.match(/\b(?:stats|runs|score)\s+(?:for|of|by)\s+([a-z.\s]{2,40})/);
  if (batterMatch?.[1]) {
    const candidate = batterMatch[1].replace(/[?!.,]+$/g, '').trim();
    if (!/\b(match|team|innings|game)\b/.test(candidate)) {
      return { intent: 'batter_stats', playerName: candidate };
    }
  }

  if (/\b(score|total|how many runs|current score)\b/.test(lower)) {
    return { intent: 'score', innings };
  }

  return { intent: 'refuse' };
}

function parseJsonIntent(raw: string): AskIntent | null {
  try {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    const parsed = askIntentSchema.safeParse(JSON.parse(cleaned));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface AskServiceOptions {
  geminiClient: GeminiClient;
  model: string;
  statsRepository: MatchStatsRepository;
  timeoutMs?: number;
}

export interface AskService {
  answerQuestion(
    matchId: string,
    cycle: number,
    teams: MatchTeams,
    question: string,
  ): Promise<string>;
}

export function createAskService(options: AskServiceOptions): AskService {
  const timeoutMs = options.timeoutMs ?? 5_000;

  async function pickIntent(question: string): Promise<AskIntent> {
    if (options.geminiClient.isConfigured()) {
      const raw = await options.geminiClient.generateText({
        model: options.model,
        systemInstruction: INTENT_SYSTEM_PROMPT,
        prompt: question,
        temperature: 0,
        maxOutputTokens: 80,
        timeoutMs,
        responseMimeType: 'application/json',
      });
      if (raw) {
        const parsed = parseJsonIntent(raw);
        if (parsed) {
          return parsed;
        }
      }
    }
    return pickIntentFallback(question);
  }

  return {
    async answerQuestion(matchId, cycle, teams, question): Promise<string> {
      const intent = await pickIntent(question);
      if (intent.intent === 'refuse') {
        return REFUSAL_MESSAGE;
      }

      const currentInnings = await options.statsRepository.getCurrentInnings(matchId, cycle);

      switch (intent.intent) {
        case 'score': {
          const innings = intent.innings ?? currentInnings;
          const score = await options.statsRepository.getScore(matchId, cycle, innings);
          const team = innings === 1 ? teams.home : teams.away;
          return `${team} are ${score.runs}/${score.wickets} in ${score.overs} overs (innings ${innings}, cycle ${cycle}).`;
        }

        case 'run_rate': {
          const innings = intent.innings ?? currentInnings;
          const score = await options.statsRepository.getScore(matchId, cycle, innings);
          const team = innings === 1 ? teams.home : teams.away;
          return `${team}'s current run rate is ${score.runRate.toFixed(2)} (${score.runs} runs in ${score.overs} overs).`;
        }

        case 'top_scorer': {
          const top = await options.statsRepository.getTopScorer(matchId, cycle, intent.innings);
          if (!top) {
            return 'No batting stats are recorded yet for this cycle.';
          }
          return `${top.batter} is the top scorer with ${top.runs} runs off ${top.ballsFaced} balls (${top.fours} fours, ${top.sixes} sixes).`;
        }

        case 'batter_stats': {
          const stats = await options.statsRepository.getBatterStats(
            matchId,
            cycle,
            intent.playerName,
          );
          if (!stats) {
            return `No batting stats found for "${intent.playerName}" in the current cycle.`;
          }
          return `${stats.batter} has ${stats.runs} runs off ${stats.ballsFaced} balls (${stats.fours} fours, ${stats.sixes} sixes, ${stats.out ? 'out' : 'not out'}).`;
        }

        case 'bowler_figures': {
          const figures = await options.statsRepository.getBowlerFigures(
            matchId,
            cycle,
            intent.playerName,
          );
          if (!figures) {
            return `No bowling figures found for "${intent.playerName}" in the current cycle.`;
          }
          return `${figures.bowler} has figures of ${figures.wickets}/${figures.runsConceded} in ${figures.overs} overs.`;
        }

        case 'best_bowler': {
          const best = await options.statsRepository.getBestBowler(matchId, cycle, intent.innings);
          if (!best) {
            return 'No bowling stats are recorded yet for this cycle.';
          }
          return `${best.bowler} is the best bowler with ${best.wickets}/${best.runsConceded} in ${best.overs} overs.`;
        }

        case 'last_wicket': {
          const wicket = await options.statsRepository.getLastWicket(matchId, cycle, intent.innings);
          if (!wicket) {
            return 'No wickets have fallen yet in the current cycle.';
          }
          return `Last wicket: ${wicket.batter}, dismissed by ${wicket.bowler} at ${wicket.over}.${wicket.ball} (innings ${wicket.innings}).`;
        }

        case 'partnership': {
          const innings = intent.innings ?? currentInnings;
          const part = await options.statsRepository.getPartnership(matchId, cycle, innings);
          if (part.balls === 0 && part.runs === 0) {
            return 'No runs or balls recorded yet in the current partnership.';
          }
          const pair = part.batters.length > 0 ? part.batters.join(' and ') : 'the current pair';
          return `Current partnership (${pair}): ${part.runs} runs off ${part.balls} legal balls.`;
        }

        case 'boundaries': {
          const bounds = await options.statsRepository.getBoundaries(matchId, cycle, intent.innings);
          const scope = intent.innings ? `Innings ${intent.innings}` : 'Current cycle';
          return `${scope} boundaries: ${bounds.totalBoundaries} total (${bounds.fours} fours, ${bounds.sixes} sixes).`;
        }
      }
    },
  };
}
