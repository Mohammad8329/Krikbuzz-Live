import type { MatchPlayers, MatchTeams } from '@krikbuzz/shared';

export const DEMO_MATCH_ID = 'demo';
export const DEFAULT_SIMULATOR_INTERVAL_MS = 2500;
export const DEFAULT_SIMULATOR_SEED = 20261224;
export const MAX_CYCLES_TO_KEEP = 3;

export const DEMO_MATCH_TEAMS: MatchTeams = {
  home: 'Mumbai Mavericks',
  away: 'Bengaluru Strikers',
};

export const DEMO_MATCH_PLAYERS: MatchPlayers = {
  home: [
    'R. Sharma',
    'I. Kishan',
    'S. Yadav',
    'T. Varma',
    'H. Pandya',
    'T. David',
    'M. Nabi',
    'G. Coetzee',
    'P. Chawla',
    'J. Bumrah',
    'N. Thushara',
  ],
  away: [
    'V. Kohli',
    'F. du Plessis',
    'W. Jacks',
    'R. Patidar',
    'G. Maxwell',
    'C. Green',
    'D. Karthik',
    'K. Sharma',
    'L. Ferguson',
    'M. Siraj',
    'Y. Dayal',
  ],
};
