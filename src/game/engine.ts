import type { Action, GameState, PlayerId, Resolution } from './types';

export const createInitialState = (): GameState => ({
  round: 1,
  maxRounds: 5,
  status: 'planning',
  players: {
    ghost: { id: 'ghost', name: 'You', class: 'Ghost', position: 0, score: 0, shards: 0, detected: false, extracted: false },
    cipher: { id: 'cipher', name: 'Cipher-09', class: 'Cipher', position: 0, score: 0, shards: 0, detected: false, extracted: false },
  },
  history: ['Operation VEILRUN initiated. Two operators detected at the perimeter.'],
});

/**
 * Deterministic local prototype resolver. This is deliberately NOT a privacy
 * boundary or a source of randomness. The FHEVM resolver replaces it in a
 * later milestone; never use this local engine to settle prizes or assets.
 */
export function resolveRound(state: GameState, actions: Record<PlayerId, Action>): Resolution {
  if (state.status !== 'planning') throw new Error('The round is not accepting actions.');
  if (state.round > state.maxRounds) throw new Error('The match has ended.');

  const next: GameState = structuredClone(state);
  const events: string[] = [];
  const ids: PlayerId[] = ['ghost', 'cipher'];

  for (const id of ids) {
    const player = next.players[id];
    player.detected = false;
    if (player.extracted) continue;
    const action = actions[id];
    if (action === 'infiltrate') {
      player.position = Math.min(4, player.position + 1);
      events.push(`${player.name} moved deeper into sector ${player.position + 1}.`);
    } else if (action === 'steal') {
      if (player.position === 0) {
        events.push(`${player.name} searched the perimeter but found no shard.`);
      } else {
        player.shards += 1;
        player.score += 10;
        events.push(`${player.name} secured a data shard.`);
      }
    } else if (action === 'sabotage') {
      events.push(`${player.name} attempted a sabotage operation.`);
    } else if (action === 'scan') {
      events.push(`${player.name} scanned the facility for signals.`);
    } else if (action === 'evade') {
      events.push(`${player.name} entered an evasive stance.`);
    } else if (action === 'extract') {
      if (player.shards > 0) {
        player.extracted = true;
        player.score += 15;
        events.push(`${player.name} extracted successfully with ${player.shards} shard(s).`);
      } else {
        events.push(`${player.name} attempted extraction without any intelligence.`);
      }
    }
  }

  // Simultaneous-action interactions are resolved only after both choices
  // have been applied, so neither player's action is processed as a reaction.
  if (actions.ghost === 'sabotage' && actions.cipher !== 'evade' && !next.players.cipher.extracted) {
    next.players.cipher.detected = true;
    next.players.cipher.score = Math.max(0, next.players.cipher.score - 3);
    events.push('Cipher-09 was disrupted by an opposing operation.');
  }
  if (actions.cipher === 'sabotage' && actions.ghost !== 'evade' && !next.players.ghost.extracted) {
    next.players.ghost.detected = true;
    next.players.ghost.score = Math.max(0, next.players.ghost.score - 3);
    events.push('You were disrupted by an opposing operation.');
  }

  next.history = [...next.history, ...events];
  next.round += 1;
  next.status = next.round > next.maxRounds || ids.every((id) => next.players[id].extracted)
    ? 'finished'
    : 'planning';
  return { state: next, events };
}

export function getWinner(state: GameState): PlayerId | 'draw' | null {
  if (state.status !== 'finished') return null;
  const [ghost, cipher] = [state.players.ghost.score, state.players.cipher.score];
  return ghost === cipher ? 'draw' : ghost > cipher ? 'ghost' : 'cipher';
}

export function isAction(value: string): value is Action {
  return ['infiltrate', 'steal', 'sabotage', 'scan', 'evade', 'extract'].includes(value);
}

export function assertValidActions(actions: Partial<Record<PlayerId, Action>>): asserts actions is Record<PlayerId, Action> {
  if (!actions.ghost || !actions.cipher) throw new Error('Both operators must lock an action before resolution.');
}
