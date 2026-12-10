import { describe, expect, it } from 'vitest';
import { assertValidActions, createInitialState, getWinner, resolveRound } from './engine';

describe('VEILRUN local rules prototype', () => {
  it('starts with two operators and five rounds', () => {
    const state = createInitialState();
    expect(state.round).toBe(1);
    expect(state.maxRounds).toBe(5);
    expect(Object.keys(state.players)).toHaveLength(2);
  });

  it('requires both players to lock an action', () => {
    expect(() => assertValidActions({ ghost: 'scan' })).toThrow(/Both operators/);
  });

  it('awards a shard only after entering the facility', () => {
    const start = createInitialState();
    const first = resolveRound(start, { ghost: 'infiltrate', cipher: 'infiltrate' }).state;
    const second = resolveRound(first, { ghost: 'steal', cipher: 'scan' }).state;
    expect(second.players.ghost.shards).toBe(1);
    expect(second.players.ghost.score).toBe(10);
    expect(second.players.cipher.shards).toBe(0);
  });

  it('allows an evade action to avoid sabotage', () => {
    const start = createInitialState();
    const next = resolveRound(start, { ghost: 'sabotage', cipher: 'evade' }).state;
    expect(next.players.cipher.detected).toBe(false);
    expect(next.players.cipher.score).toBe(0);
  });

  it('finishes after five rounds and reports a winner', () => {
    let state = createInitialState();
    for (let i = 0; i < 5; i += 1) {
      state = resolveRound(state, { ghost: 'infiltrate', cipher: 'scan' }).state;
    }
    expect(state.status).toBe('finished');
    expect(getWinner(state)).toBe('draw');
  });
});
