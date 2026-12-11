import { useMemo, useState } from 'react';
import { Activity, ArrowUpRight, Crosshair, Eye, LockKeyhole, Radar, RotateCcw, Shield, Skull, Sparkles, Vault } from 'lucide-react';
import { createInitialState, getWinner, resolveRound } from '../game/engine';
import { ACTIONS, ACTION_DESCRIPTIONS, ACTION_LABELS, type Action, type GameState } from '../game/types';
import WalletPanel from './WalletPanel';
import SquadPreview from './SquadPreview';

const actionIcons = { infiltrate: ArrowUpRight, steal: Vault, sabotage: Skull, scan: Radar, evade: Shield, extract: LockKeyhole };

export default function App() {
  const [state, setState] = useState<GameState>(createInitialState);
  const [choice, setChoice] = useState<Action>('infiltrate');
  const [locked, setLocked] = useState(false);
  const [feed, setFeed] = useState<string[]>([]);
  const winner = useMemo(() => getWinner(state), [state]);
  const player = state.players.ghost;
  const rival = state.players.cipher;

  function submitAction() {
    if (locked || state.status !== 'planning') return;
    setLocked(true);
    // Local-only opponent policy for the first playable prototype.
    const rivalAction: Action = rival.shards > 0 ? 'extract' : rival.position === 0 ? 'infiltrate' : 'steal';
    const result = resolveRound(state, { ghost: choice, cipher: rivalAction });
    setState(result.state);
    setFeed(result.events);
    setLocked(false);
  }

  function reset() {
    setState(createInitialState());
    setChoice('infiltrate');
    setFeed([]);
    setLocked(false);
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark"><Eye size={19}/></span><span>VEIL<span className="brand-accent">RUN</span></span></a>
        <div className="network-pill"><span className="pulse"/> LOCAL SOLO SANDBOX <span className="divider-dot">·</span> NOT THE ON-CHAIN MATCH</div>
        <button className="icon-button" onClick={reset} aria-label="Restart match" title="Restart match"><RotateCcw size={17}/></button>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><span/> CONFIDENTIAL TACTICAL OPERATIONS</div>
        <h1>THE HEIST<br/><em>NOBODY CAN SEE.</em></h1>
        <p className="hero-copy">Two operators. One secure facility. Every move is a secret — until the round resolves. This board is a local solo simulation; use the Sepolia lobby below for real two-wallet matches.</p>
        <div className="hero-meta"><span><LockKeyhole size={14}/> PRIVATE BY DESIGN</span><span><Crosshair size={14}/> SIMULTANEOUS STRATEGY</span><span><Activity size={14}/> ROUND {Math.min(state.round, state.maxRounds)} / {state.maxRounds}</span></div>
      </section>

      <WalletPanel />
      <section className="game-layout">
        <div className="main-column">
          <div className="section-heading"><div><span className="kicker">LOCAL SANDBOX · SIMULATED OPPONENT</span><h2>Facility overview</h2></div><span className="status-tag">{state.status === 'finished' ? 'MATCH COMPLETE' : 'OPERATION ACTIVE'}</span></div>
          <div className="facility">
            <div className="facility-top"><span>BLACKSITE / SECTOR MAP</span><span>SECURITY LEVEL <b>04</b></span></div>
            <div className="map-grid">
              {Array.from({ length: 15 }, (_, i) => <div key={i} className={`sector ${i === player.position ? 'you-sector' : ''} ${i === rival.position ? 'rival-sector' : ''} ${i === 7 ? 'vault-sector' : ''}`}>
                {i === player.position && <span className="operator-token you-token">Y</span>}
                {i === rival.position && <span className="operator-token rival-token">C</span>}
                {i === 7 && <Vault size={18}/>}
                {i !== 7 && i !== player.position && i !== rival.position && <span className="sector-index">{String(i + 1).padStart(2, '0')}</span>}
                {i === 7 && <small>DATA VAULT</small>}
              </div>)}
            </div>
            <div className="map-legend"><span><i className="legend-you"/> YOUR OPERATOR</span><span><i className="legend-rival"/> RIVAL SIGNAL</span><span><i className="legend-vault"/> DATA VAULT</span></div>
          </div>

          <div className="section-heading action-heading"><div><span className="kicker">YOUR NEXT MOVE</span><h2>Choose an action</h2></div><span className="round-label">ROUND {Math.min(state.round, state.maxRounds)}</span></div>
          <div className="action-grid">
            {ACTIONS.map((action) => { const Icon = actionIcons[action]; return <button key={action} className={`action-card ${choice === action ? 'selected' : ''}`} onClick={() => setChoice(action)} disabled={state.status === 'finished'}>
              <span className="action-icon"><Icon size={19}/></span><strong>{ACTION_LABELS[action]}</strong><small>{ACTION_DESCRIPTIONS[action]}</small><span className="radio-dot"/>
            </button>; })}
          </div>
          <button className="submit-button" onClick={submitAction} disabled={locked || state.status === 'finished'}><LockKeyhole size={17}/>{state.status === 'finished' ? 'OPERATION COMPLETE' : 'LOCK IN SECRET ACTION'}<span>→</span></button>
          <p className="disclaimer">LOCAL SANDBOX ONLY: this board plays against a scripted local opponent. Its actions, scores, winner and restart are not connected to your Sepolia wallet or on-chain match. For multiplayer, create or join a match in the Sepolia confidential match panel above.</p>
        </div>

        <aside className="side-column">
          <div className="panel operator-panel"><div className="panel-title"><span>OPERATORS</span><span className="live-dot"/></div>
            <div className="operator-row"><div className="avatar avatar-you">G</div><div className="operator-info"><strong>YOU / GHOST</strong><small>Stealth specialist</small></div><span className="operator-score">{player.score}<small>PTS</small></span></div>
            <div className="operator-stats"><div><small>SHARDS</small><b>{player.shards}</b></div><div><small>SECTOR</small><b>{player.position + 1}</b></div><div><small>STATUS</small><b>{player.extracted ? 'OUT' : 'ACTIVE'}</b></div></div>
            <div className="operator-row rival-row"><div className="avatar avatar-rival">C</div><div className="operator-info"><strong>CIPHER-09</strong><small>Security manipulator</small></div><span className="operator-score">{rival.score}<small>PTS</small></span></div>
            <div className="operator-stats"><div><small>SHARDS</small><b>{rival.shards}</b></div><div><small>SECTOR</small><b>{rival.position + 1}</b></div><div><small>STATUS</small><b>{rival.extracted ? 'OUT' : 'ACTIVE'}</b></div></div>
          </div>
          <div className="panel feed-panel"><div className="panel-title"><span>INTELLIGENCE FEED</span><span className="feed-count">{feed.length} NEW</span></div>
            <div className="feed-list">{(feed.length ? feed : state.history.slice(-4)).slice().reverse().map((event, i) => <div className="feed-item" key={`${event}-${i}`}><span className="feed-marker"/><p>{event}</p></div>)}</div>
          </div>
          <div className="panel objective-panel"><div className="panel-title"><span>MISSION OBJECTIVE</span><Sparkles size={15}/></div><h3>Secure the intelligence.</h3><p>Collect data shards and extract before the operation window closes. The highest score wins.</p><div className="progress-track"><span style={{ width: `${Math.min(100, ((state.round - 1) / state.maxRounds) * 100)}%` }}/></div><small>OPERATION WINDOW · {Math.min(state.round - 1, state.maxRounds)} / {state.maxRounds} ROUNDS RESOLVED</small></div>
          {winner && <div className="winner-panel"><Sparkles size={18}/><strong>{winner === 'draw' ? 'MATCH DRAW' : winner === 'ghost' ? 'YOU WIN' : 'CIPHER-09 WINS'}</strong><button onClick={reset}>RUN IT BACK</button></div>}
        </aside>
      </section>
      <SquadPreview />
      <footer><span>VEILRUN © 2026</span><span>BUILT FOR THE ZAMA CONFIDENTIAL GAMING CHALLENGE</span><span>PROTOTYPE 0.1.0</span></footer>
    </main>
  );
}
