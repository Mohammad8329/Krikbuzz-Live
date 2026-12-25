import { formatOvers, type BallRecord } from '@krikbuzz/shared';

export interface ActiveBatterRow {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: string;
  onStrike: boolean;
}

export interface ActiveBowlerRow {
  name: string;
  wickets: number;
  runsConceded: number;
  overs: string;
  economy: string;
}

export interface MiniScorecardStats {
  batters: ActiveBatterRow[];
  bowler: ActiveBowlerRow | null;
  partnershipRuns: number;
  partnershipBalls: number;
  lastWicket: { name: string; runs: number; balls: number } | null;
  overRuns: number;
  legalBallsInOver: number;
  lastBall: BallRecord | null;
}

export function computeMiniScorecard(
  cycleBalls: readonly BallRecord[],
  currentInnings: 1 | 2,
  currentOverNumber: number,
): MiniScorecardStats {
  const inningsBalls = cycleBalls.filter((b) => b.innings === currentInnings);
  const lastBall = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1]! : null;

  const overBalls = inningsBalls.filter((b) => b.over === currentOverNumber);
  const overRuns = overBalls.reduce((sum, b) => sum + b.runsBat + b.extras, 0);
  const legalBallsInOver = overBalls.filter((b) => b.legal).length;

  const batterMap = new Map<
    string,
    { runs: number; balls: number; fours: number; sixes: number; out: boolean }
  >();
  let lastWicketIdx = -1;
  let lastWicketName: string | null = null;

  for (let i = 0; i < inningsBalls.length; i++) {
    const b = inningsBalls[i]!;
    const entry = batterMap.get(b.batter) ?? { runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
    entry.runs += b.runsBat;
    if (b.extraType !== 'wide') {
      entry.balls += 1;
    }
    if (b.runsBat === 4) entry.fours += 1;
    if (b.runsBat === 6) entry.sixes += 1;
    if (b.wicket) {
      entry.out = true;
      lastWicketIdx = i;
      lastWicketName = b.batter;
    }
    batterMap.set(b.batter, entry);
  }

  // Partnership since last wicket
  const sinceWicket = lastWicketIdx >= 0 ? inningsBalls.slice(lastWicketIdx + 1) : inningsBalls;
  const partnershipRuns = sinceWicket.reduce((sum, b) => sum + b.runsBat + b.extras, 0);
  const partnershipBalls = sinceWicket.filter((b) => b.legal).length;

  // Pick up to 2 most recent not-out batters (current striker + partner)
  const activeNames: string[] = [];
  for (let i = inningsBalls.length - 1; i >= 0 && activeNames.length < 2; i--) {
    const name = inningsBalls[i]!.batter;
    const stats = batterMap.get(name);
    if (stats && !stats.out && !activeNames.includes(name)) {
      activeNames.push(name);
    }
  }
  activeNames.reverse();

  const batters: ActiveBatterRow[] = activeNames.map((name) => {
    const s = batterMap.get(name)!;
    const sr = s.balls > 0 ? ((s.runs / s.balls) * 100).toFixed(1) : '0.0';
    return {
      name,
      runs: s.runs,
      balls: s.balls,
      fours: s.fours,
      sixes: s.sixes,
      strikeRate: sr,
      onStrike: lastBall?.batter === name && !lastBall.wicket,
    };
  });

  // Current bowler figures
  let bowler: ActiveBowlerRow | null = null;
  if (lastBall) {
    const bowlerName = lastBall.bowler;
    let wickets = 0;
    let runsConceded = 0;
    let legalBalls = 0;
    for (const b of inningsBalls) {
      if (b.bowler !== bowlerName) continue;
      if (b.wicket) wickets += 1;
      if (b.extraType !== 'bye' && b.extraType !== 'leg_bye') {
        runsConceded += b.runsBat + b.extras;
      }
      if (b.legal) legalBalls += 1;
    }
    const economy = legalBalls > 0 ? (runsConceded / (legalBalls / 6)).toFixed(2) : '0.00';
    bowler = {
      name: bowlerName,
      wickets,
      runsConceded,
      overs: formatOvers(legalBalls),
      economy,
    };
  }

  let lastWicket: MiniScorecardStats['lastWicket'] = null;
  if (lastWicketName) {
    const w = batterMap.get(lastWicketName);
    if (w) {
      lastWicket = { name: lastWicketName, runs: w.runs, balls: w.balls };
    }
  }

  return {
    batters,
    bowler,
    partnershipRuns,
    partnershipBalls,
    lastWicket,
    overRuns,
    legalBallsInOver,
    lastBall,
  };
}
