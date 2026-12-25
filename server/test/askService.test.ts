import { describe, expect, it, vi } from 'vitest';
import type { MatchStatsRepository } from '../src/repositories/matchStatsRepository.js';
import { createAskService, REFUSAL_MESSAGE } from '../src/services/askService.js';
import type { GeminiClient } from '../src/services/geminiClient.js';
import { buildInningsSummary } from '../src/services/summaryService.js';

const TEAMS = { home: 'Mumbai Mavericks', away: 'Bengaluru Strikers' };

function createFakeStatsRepo(): MatchStatsRepository {
  return {
    async getCurrentInnings() {
      return 1;
    },
    async getScore(_m, _c, innings) {
      return { innings, runs: 84, wickets: 2, legalBalls: 54, overs: '9.0', runRate: 9.33 };
    },
    async getTopScorer() {
      return {
        batter: 'S. Yadav',
        innings: 1,
        runs: 46,
        ballsFaced: 24,
        fours: 5,
        sixes: 2,
        out: false,
      };
    },
    async getBatterStats(_m, _c, name) {
      if (name.toLowerCase().includes('sharma')) {
        return {
          batter: 'R. Sharma',
          innings: 1,
          runs: 22,
          ballsFaced: 14,
          fours: 3,
          sixes: 1,
          out: true,
        };
      }
      return null;
    },
    async getBowlerFigures(_m, _c, name) {
      if (name.toLowerCase().includes('siraj')) {
        return {
          bowler: 'M. Siraj',
          innings: 1,
          runsConceded: 24,
          wickets: 2,
          legalBalls: 18,
          overs: '3.0',
        };
      }
      return null;
    },
    async getBestBowler() {
      return {
        bowler: 'M. Siraj',
        innings: 1,
        runsConceded: 24,
        wickets: 2,
        legalBalls: 18,
        overs: '3.0',
      };
    },
    async getLastWicket() {
      return { innings: 1, over: 7, ball: 3, batter: 'R. Sharma', bowler: 'M. Siraj' };
    },
    async getPartnership() {
      return { innings: 1, runs: 31, balls: 15, batters: ['S. Yadav', 'T. Varma'] };
    },
    async getBoundaries() {
      return { innings: 1, fours: 8, sixes: 4, totalBoundaries: 12 };
    },
    async getBestOver() {
      return { over: 6, runs: 18 };
    },
  };
}

describe('askService', () => {
  it('answers "who is the top scorer?" strictly from DB stats', async () => {
    const geminiClient: GeminiClient = {
      isConfigured: () => true,
      generateText: vi.fn(async () => '{"intent":"top_scorer"}'),
    };
    const service = createAskService({
      geminiClient,
      model: 'gemini-3.1-flash-lite',
      statsRepository: createFakeStatsRepo(),
    });

    const answer = await service.answerQuestion('demo', 1, TEAMS, 'Who is the top scorer?');
    expect(answer).toContain('S. Yadav');
    expect(answer).toContain('46 runs');
    expect(answer).toContain('24 balls');
  });

  it('refuses "who will win?" both with Gemini and with fallback router', async () => {
    const offlineClient: GeminiClient = {
      isConfigured: () => false,
      generateText: vi.fn(async () => null),
    };
    const offlineService = createAskService({
      geminiClient: offlineClient,
      model: 'gemini-3.1-flash-lite',
      statsRepository: createFakeStatsRepo(),
    });
    expect(await offlineService.answerQuestion('demo', 1, TEAMS, 'Who will win?')).toBe(
      REFUSAL_MESSAGE,
    );

    const aiClient: GeminiClient = {
      isConfigured: () => true,
      generateText: vi.fn(async () => '{"intent":"refuse"}'),
    };
    const aiService = createAskService({
      geminiClient: aiClient,
      model: 'gemini-3.1-flash-lite',
      statsRepository: createFakeStatsRepo(),
    });
    expect(await aiService.answerQuestion('demo', 1, TEAMS, 'Who will win?')).toBe(REFUSAL_MESSAGE);
  });

  it('ignores hallucinated numbers from the LLM and uses only DB values', async () => {
    const geminiClient: GeminiClient = {
      isConfigured: () => true,
      generateText: vi.fn(async () => '{"intent":"score","runs":99999,"wickets":0}'),
    };
    const service = createAskService({
      geminiClient,
      model: 'gemini-3.1-flash-lite',
      statsRepository: createFakeStatsRepo(),
    });

    const answer = await service.answerQuestion('demo', 1, TEAMS, 'What is the score?');
    expect(answer).toContain('84/2');
    expect(answer).not.toContain('99999');
  });

  it('supports all fixed query intents via fallback when Gemini fails', async () => {
    const brokenClient: GeminiClient = {
      isConfigured: () => true,
      generateText: vi.fn(async () => null),
    };
    const service = createAskService({
      geminiClient: brokenClient,
      model: 'gemini-3.1-flash-lite',
      statsRepository: createFakeStatsRepo(),
    });

    expect(await service.answerQuestion('demo', 1, TEAMS, 'What is the run rate?')).toContain('9.33');
    expect(await service.answerQuestion('demo', 1, TEAMS, 'Who is the best bowler?')).toContain('2/24');
    expect(await service.answerQuestion('demo', 1, TEAMS, 'Stats for Sharma')).toContain('22 runs');
    expect(await service.answerQuestion('demo', 1, TEAMS, 'Figures for Siraj')).toContain('3.0 overs');
    expect(await service.answerQuestion('demo', 1, TEAMS, 'Last wicket?')).toContain('R. Sharma');
    expect(await service.answerQuestion('demo', 1, TEAMS, 'Current partnership?')).toContain('31 runs');
    expect(await service.answerQuestion('demo', 1, TEAMS, 'How many boundaries?')).toContain('12 total');
  });
});

describe('buildInningsSummary', () => {
  it('builds a summary with exactly 3 factual highlights from DB stats', async () => {
    const summary = await buildInningsSummary('demo', 2, 1, TEAMS, createFakeStatsRepo());
    expect(summary.title).toContain('Mumbai Mavericks 84/2 (9.0 ov)');
    expect(summary.highlights).toHaveLength(3);
    expect(summary.highlights[0]).toContain('S. Yadav');
    expect(summary.highlights[1]).toContain('M. Siraj');
    expect(summary.highlights[2]).toContain('Over 6');
  });
});
