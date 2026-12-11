import { describe, expect, it } from 'vitest';
import { createSquadState, resolveSquadRound, type SquadActions } from './multiplayer';

const actions = (ghost: SquadActions['ghost'], cipher: SquadActions['cipher'], wraith: SquadActions['wraith'], sentinel: SquadActions['sentinel']): SquadActions => ({ ghost, cipher, wraith, sentinel });

describe('four-operator local squad mode', () => {
  it('creates four distinct operator classes', () => {
    const state = createSquadState();
    expect(Object.keys(state.operators)).toHaveLength(4);
    expect(new Set(Object.values(state.operators).map((operator) => operator.class)).size).toBe(4);
  });

  it('applies Wraith movement and Ghost steal specialization', () => {
    const state = createSquadState();
    const moved = resolveSquadRound(state, actions('infiltrate', 'infiltrate', 'infiltrate', 'infiltrate'));
    expect(moved.operators.wraith.position).toBe(2);
    const stolen = resolveSquadRound(moved, actions('steal', 'scan', 'steal', 'scan'));
    expect(stolen.operators.ghost.score).toBe(12);
    expect(stolen.operators.wraith.shards).toBe(1);
  });

  it('resolves sabotage simultaneously and applies Sentinel damage mitigation', () => {
    const state = resolveSquadRound(createSquadState(), actions('infiltrate', 'infiltrate', 'infiltrate', 'infiltrate'));
    const resolved = resolveSquadRound(state, actions('steal', 'sabotage', 'steal', 'steal'));
    expect(resolved.operators.ghost.health).toBe(80);
    expect(resolved.operators.wraith.health).toBe(80);
    expect(resolved.operators.sentinel.health).toBe(90);
    expect(resolved.operators.ghost.shards).toBe(0);
    expect(resolved.operators.wraith.shards).toBe(0);
    expect(resolved.operators.sentinel.shards).toBe(0);
    expect(resolved.operators.cipher.score).toBe(30);
  });

  it('prevents extraction without a shard', () => {
    const resolved = resolveSquadRound(createSquadState(), actions('extract', 'scan', 'scan', 'scan'));
    expect(resolved.operators.ghost.extracted).toBe(false);
    expect(resolved.operators.ghost.score).toBe(0);
  });

  it('rejects a round after the operation has finished', () => {
    let state = createSquadState();
    for (let i = 0; i < 5; i += 1) state = resolveSquadRound(state, actions('scan', 'scan', 'scan', 'scan'));
    expect(state.status).toBe('finished');
    expect(() => resolveSquadRound(state, actions('scan', 'scan', 'scan', 'scan'))).toThrow();
  });
});
