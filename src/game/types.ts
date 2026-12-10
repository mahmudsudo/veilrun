export const ACTIONS = ['infiltrate', 'steal', 'sabotage', 'scan', 'evade', 'extract'] as const;
export type Action = (typeof ACTIONS)[number];

export type PlayerId = 'ghost' | 'cipher';
export type PlayerClass = 'Ghost' | 'Cipher';

export interface PlayerState {
  id: PlayerId;
  name: string;
  class: PlayerClass;
  position: number;
  score: number;
  shards: number;
  detected: boolean;
  extracted: boolean;
}

export interface TurnOrder {
  round: number;
  actions: Record<PlayerId, Action>;
}

export interface GameState {
  round: number;
  maxRounds: number;
  players: Record<PlayerId, PlayerState>;
  status: 'planning' | 'resolved' | 'finished';
  history: string[];
}

export interface Resolution {
  state: GameState;
  events: string[];
}

export const ACTION_LABELS: Record<Action, string> = {
  infiltrate: 'Infiltrate',
  steal: 'Steal data',
  sabotage: 'Sabotage',
  scan: 'Scan',
  evade: 'Evade',
  extract: 'Extract',
};

export const ACTION_DESCRIPTIONS: Record<Action, string> = {
  infiltrate: 'Move one sector deeper into the facility.',
  steal: 'Attempt to secure a data shard at your current sector.',
  sabotage: 'Disrupt your rival and contest their position.',
  scan: 'Reveal a public signal about the facility.',
  evade: 'Avoid detection this round.',
  extract: 'Escape with the intelligence you have collected.',
};
