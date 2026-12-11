import { useState } from 'react';
import { createSquadState, resolveSquadRound, type SquadAction } from '../game/multiplayer';

export default function SquadPreview() {
  const [state, setState] = useState(createSquadState);
  const [choice, setChoice] = useState<SquadAction>('infiltrate');

  function resolve() {
    if (state.status === 'finished') return;
    const ai: Record<'cipher' | 'wraith' | 'sentinel', SquadAction> = {
      cipher: state.operators.cipher.shards > 0 ? 'extract' : state.round % 2 === 0 ? 'sabotage' : 'infiltrate',
      wraith: state.operators.wraith.position > 0 ? 'steal' : 'infiltrate',
      sentinel: state.round % 2 === 0 ? 'sabotage' : 'infiltrate',
    };
    setState(resolveSquadRound(state, { ghost: choice, ...ai }));
  }

  function reset() {
    setState(createSquadState());
    setChoice('infiltrate');
  }

  return (
    <section className="squad-preview">
      <div className="squad-heading"><div><span className="kicker">MULTIPLAYER EXPANSION</span><h2>Four-operator squad sandbox</h2></div><span className="squad-round">ROUND {Math.min(state.round, state.maxRounds)} / {state.maxRounds}</span></div>
      <p className="squad-copy">A local four-operator rules preview with distinct class abilities. This is not a four-player on-chain FHE match.</p>
      <div className="squad-grid">
        {Object.values(state.operators).map((operator) => (
          <article className="squad-card" key={operator.id}>
            <span className="squad-class">{operator.class}</span><strong>{operator.name}</strong>
            <div className="squad-stats"><span>{operator.score} PTS</span><span>{operator.health} HP</span><span>{operator.shards} SHARDS</span></div>
            <small>{operator.extracted ? 'EXTRACTED' : operator.health === 0 ? 'DISABLED' : `SECTOR ${operator.position + 1}`}</small>
          </article>
        ))}
      </div>
      <div className="squad-controls">
        <label>GHOST ACTION<select value={choice} onChange={(event) => setChoice(event.target.value as SquadAction)}>{['infiltrate', 'steal', 'sabotage', 'scan', 'evade', 'extract'].map((action) => <option key={action} value={action}>{action.toUpperCase()}</option>)}</select></label>
        <button onClick={resolve} disabled={state.status === 'finished'}>RESOLVE SIMULTANEOUS ROUND</button>
        <button className="squad-reset" onClick={reset}>RESET</button>
      </div>
      <div className="squad-feed" aria-live="polite">{state.history.slice(-4).reverse().map((line, index) => <p key={`${line}-${index}`}>{line}</p>)}</div>
    </section>
  );
}
