export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface HealthResponse {
  status: 'ok';
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface ErrorResponse {
  error: string;
  details?: string[];
}

export type SimulateAction = 'start' | 'stop' | 'step';

export type ExtraType = 'wide' | 'no_ball' | 'bye' | 'leg_bye';

export type MatchStatus = 'live' | 'paused';

export interface MatchTeams {
  home: string;
  away: string;
}

export interface MatchPlayers {
  home: string[];
  away: string[];
}

export interface BallRecord {
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  wicket: boolean;
  legal: boolean;
}

export interface InningsScore {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

export interface Scoreboard {
  cycle: number;
  currentInnings: 1 | 2;
  target: number | null;
  innings: [InningsScore] | [InningsScore, InningsScore];
}

export interface MatchSummary {
  id: string;
  teams: MatchTeams;
  players: MatchPlayers;
  status: MatchStatus;
  cycle: number;
  lastSeq: number;
  scoreboard: Scoreboard;
}

export interface MatchesResponse {
  matches: MatchSummary[];
}

export interface BallsResponse {
  balls: BallRecord[];
}

export interface SimulateResponse {
  matchId: string;
  action: SimulateAction;
  running: boolean;
  ball?: BallRecord;
}

export interface WsBallMessage {
  type: 'ball';
  matchId: string;
  seq: number;
  ball: BallRecord;
  producedAt?: number;
}

export type WsServerMessage = WsBallMessage;

export {
  BALLS_PER_OVER,
  MAX_OVERS_T20,
  MAX_WICKETS,
  calculateRunRate,
  computeInningsScore,
  computeScoreboard,
  formatOvers,
  isInningsComplete,
  isLegalDelivery,
} from './scoring.js';
