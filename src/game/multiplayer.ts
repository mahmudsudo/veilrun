export const SQUAD_ACTIONS = ['infiltrate', 'steal', 'sabotage', 'scan', 'evade', 'extract'] as const;
export type SquadAction = (typeof SQUAD_ACTIONS)[number];
export type OperatorClass = 'Ghost' | 'Cipher' | 'Wraith' | 'Sentinel';
export type OperatorId = 'ghost' | 'cipher' | 'wraith' | 'sentinel';

export interface SquadOperator {
  id: OperatorId;
  name: string;
  class: OperatorClass;
  position: number;
  score: number;
  shards: number;
  health: number;
  extracted: boolean;
}

export interface SquadState {
  round: number;
  maxRounds: number;
  operators: Record<OperatorId, SquadOperator>;
  history: string[];
  status: 'planning' | 'finished';
}

export type SquadActions = Record<OperatorId, SquadAction>;
export const OPERATOR_IDS: OperatorId[] = ['ghost', 'cipher', 'wraith', 'sentinel'];

export function createSquadState(): SquadState {
  return {
    round: 1,
    maxRounds: 5,
    status: 'planning',
    operators: {
      ghost: { id: 'ghost', name: 'Ghost', class: 'Ghost', position: 0, score: 0, shards: 0, health: 100, extracted: false },
      cipher: { id: 'cipher', name: 'Cipher-09', class: 'Cipher', position: 0, score: 0, shards: 0, health: 100, extracted: false },
      wraith: { id: 'wraith', name: 'Wraith', class: 'Wraith', position: 0, score: 0, shards: 0, health: 100, extracted: false },
      sentinel: { id: 'sentinel', name: 'Sentinel', class: 'Sentinel', position: 0, score: 0, shards: 0, health: 100, extracted: false },
    },
    history: ['Four-operator squad initialized. All choices resolve simultaneously in this local sandbox.'],
  };
}

/** Local-only four-player rules preview; it is not an FHE or on-chain settlement engine. */
export function resolveSquadRound(state: SquadState, actions: SquadActions): SquadState {
  if (state.status !== 'planning') throw new Error('The squad operation has ended.');
  const next: SquadState = structuredClone(state);
  const events: string[] = [];
  const active = OPERATOR_IDS.filter((id) => !state.operators[id].extracted && state.operators[id].health > 0);
  const caught = new Set<OperatorId>();

  // Determine all catches from the same pre-resolution snapshot.
  for (const targetId of active) {
    if (actions[targetId] !== 'steal') continue;
    if (active.some((attackerId) => attackerId !== targetId && actions[attackerId] === 'sabotage')) {
      caught.add(targetId);
    }
  }

  // Apply movement and scoring after simultaneous interactions are known.
  for (const id of active) {
    const operator = next.operators[id];
    const action = actions[id];
    if (action === 'infiltrate') {
      const distance = operator.class === 'Wraith' ? 2 : 1;
      operator.position = Math.min(14, operator.position + distance);
      events.push(`${operator.name} advanced ${distance} sector(s).`);
    } else if (action === 'steal') {
      if (operator.position === 0) events.push(`${operator.name} found no data at the perimeter.`);
      else if (caught.has(id)) events.push(`${operator.name}'s Steal was caught; no shard or steal points awarded.`);
      else {
        operator.shards += 1;
        operator.score += operator.class === 'Ghost' ? 12 : 10;
        events.push(`${operator.name} secured a shard.`);
      }
    } else if (action === 'sabotage') {
      const catches = [...caught].filter((targetId) => targetId !== id && actions[targetId] === 'steal').length;
      if (catches > 0) {
        operator.score += (operator.class === 'Cipher' ? 10 : 8) * catches;
        events.push(`${operator.name} disrupted ${catches} rival operation(s).`);
      } else events.push(`${operator.name} found no rival Steal to disrupt.`);
    } else if (action === 'scan') events.push(`${operator.name} scanned the facility.`);
    else if (action === 'evade') events.push(`${operator.name} entered an evasive stance.`);
    else if (action === 'extract') {
      if (operator.shards > 0) {
        operator.extracted = true;
        operator.score += 15;
        events.push(`${operator.name} extracted with ${operator.shards} shard(s).`);
      } else events.push(`${operator.name} cannot extract without a shard.`);
    }
  }

  for (const targetId of caught) {
    const target = next.operators[targetId];
    const attackerCount = active.filter((attackerId) => attackerId !== targetId && actions[attackerId] === 'sabotage').length;
    const damage = (target.class === 'Sentinel' ? 10 : 20) * attackerCount;
    target.health = Math.max(0, target.health - damage);
    events.push(`${target.name} took ${damage} damage from sabotage.`);
  }

  next.history = [...next.history, ...events];
  next.round += 1;
  next.status = next.round > next.maxRounds || OPERATOR_IDS.every((id) => {
    const operator = next.operators[id];
    return operator.extracted || operator.health === 0;
  }) ? 'finished' : 'planning';
  return next;
}
