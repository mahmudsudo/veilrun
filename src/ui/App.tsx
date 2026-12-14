import { Activity, Crosshair, Eye, LockKeyhole } from 'lucide-react';
import WalletPanel from './WalletPanel';

export default function App() {
  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark"><Eye size={19}/></span><span>VEIL<span className="brand-accent">RUN</span></span></a>
        <div className="network-pill"><span className="pulse"/> SEPOLIA CONFIDENTIAL MULTIPLAYER</div>
        <span className="network-pill">5-ROUND OPERATIONS</span>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><span/> CONFIDENTIAL TACTICAL OPERATIONS</div>
        <h1>THE HEIST<br/><em>NOBODY CAN SEE.</em></h1>
        <p className="hero-copy">Outthink your rival across five encrypted rounds. Your moves, score and personal intel stay private; only the verified winner is revealed.</p>
        <div className="hero-meta"><span><LockKeyhole size={14}/> PRIVATE BY DESIGN</span><span><Crosshair size={14}/> SIMULTANEOUS STRATEGY</span><span><Activity size={14}/> FIVE-ROUND MATCH</span></div>
      </section>

      <WalletPanel />
      <footer><span>VEILRUN © 2026</span><span>BUILT FOR THE ZAMA CONFIDENTIAL GAMING CHALLENGE</span><span>SEPOLIA MULTIPLAYER</span><span className="footer-disclaimer">This project is not audited, endorsed or operated by Zama. Use at your own risk.</span></footer>
    </main>
  );
}
