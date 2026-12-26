export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isBanned?: boolean;
}

export interface AdminFanEntry {
  id: string;
  email: string;
  name: string;
  role: 'fan';
  isBanned: boolean;
  bannedAt: string | null;
}

export interface AdminFansResponse {
  fans: AdminFanEntry[];
}

export interface BanFanResponse {
  fan: AdminFanEntry;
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

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface PredictionRecord {
  userId: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
}

export interface PredictionResponse {
  prediction: PredictionRecord;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
}

export interface LeaderboardResponse {
  leaderboard: LeaderboardEntry[];
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface ChatResponse {
  message: ChatMessage;
}

export interface AskResponse {
  answer: string;
}

export interface CommentaryItem {
  matchId: string;
  seq: number;
  text: string;
  isAi: boolean;
}

export interface InningsSummary {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  title: string;
  highlights: [string, string, string];
}

export interface WsBallMessage {
  type: 'ball';
  matchId: string;
  seq: number;
  ball: BallRecord;
  producedAt?: number;
}

export interface WsCommentaryMessage {
  type: 'commentary';
  matchId: string;
  seq: number;
  text: string;
  isAi: boolean;
}

export interface WsChatMessage {
  type: 'chat';
  matchId: string;
  message: ChatMessage;
}

export interface WsLeaderboardMessage {
  type: 'leaderboard';
  matchId: string;
  leaderboard: LeaderboardEntry[];
}

export interface WsSummaryMessage {
  type: 'summary';
  matchId: string;
  summary: InningsSummary;
}

export type WsServerMessage =
  | WsBallMessage
  | WsCommentaryMessage
  | WsChatMessage
  | WsLeaderboardMessage
  | WsSummaryMessage;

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

export {
  ADJACENT_PREDICTION_POINTS,
  EXACT_PREDICTION_POINTS,
  MISS_PREDICTION_POINTS,
  PREDICTION_BUCKETS,
  getNextOpenOver,
  hasOverStarted,
  runsToBucket,
  scorePrediction,
} from './predictions.js';
