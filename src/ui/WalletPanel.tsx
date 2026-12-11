import { useState } from 'react';
import { BrowserProvider, Contract } from 'ethers';
import { getZamaClient } from '../chain/zama';
import type { Eip1193Provider } from '../chain/walletTypes';

const CONTRACT_ADDRESS = import.meta.env.VITE_VEILRUN_CONTRACT_ADDRESS ?? '';
const SEPOLIA_CHAIN_ID = 11155111n;
const ABI = [
  'function createMatch() returns (uint256)',
  'function joinMatch(uint256 matchId)',
  'function submitAction(uint256 matchId, bytes32 encryptedAction, bytes inputProof)',
  'function advanceRound(uint256 matchId)',
  'function nextMatchId() view returns (uint256)',
  'function getMatchInfo(uint256 matchId) view returns (tuple(address creator,address opponent,uint8 currentRound,uint8 status,bool creatorSubmitted,bool opponentSubmitted))',
  'function getMyTotalScore(uint256 matchId) view returns (bytes32)',
  'function getMyHealth(uint256 matchId) view returns (bytes32)',
  'function getMyShardCount(uint256 matchId) view returns (bytes32)',
  'function getMyObjectiveBonus(uint256 matchId) view returns (bytes32)',
] as const;

const ACTIONS = [
  ['0', 'Infiltrate'], ['1', 'Steal'], ['2', 'Sabotage'],
  ['3', 'Scan'], ['4', 'Evade'], ['5', 'Extract'],
] as const;

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'shortMessage' in error) return String((error as { shortMessage: unknown }).shortMessage);
  return error instanceof Error ? error.message : 'Unexpected wallet or transaction error.';
}

export default function WalletPanel() {
  const [account, setAccount] = useState('');
  const [network, setNetwork] = useState('Not connected');
  const [matchId, setMatchId] = useState('1');
  const [action, setAction] = useState('0');
  const [matchInfo, setMatchInfo] = useState<{ creator: string; opponent: string; currentRound: bigint; status: bigint; creatorSubmitted: boolean; opponentSubmitted: boolean }>();
  const [privateResult, setPrivateResult] = useState('Not decrypted yet. Only your wallet can request your private values.');
  const [status, setStatus] = useState('Connect a wallet to create or join a Sepolia match.');
  const [busy, setBusy] = useState(false);

  async function ensureSepolia() {
    const ethereum = window.ethereum as Eip1193Provider | undefined;
    if (!ethereum) throw new Error('No injected wallet found. Open this app in MetaMask or another EIP-1193 wallet.');

    const sepoliaHex = '0xaa36a7';
    let chainId = String(await ethereum.request({ method: 'eth_chainId' })).toLowerCase();
    if (chainId !== sepoliaHex) {
      try {
        await ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: sepoliaHex }],
        });
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error
          ? Number((error as { code: unknown }).code)
          : undefined;
        if (code !== 4902) {
          if (code === 4001) throw new Error('Network switch was rejected. Select Sepolia in MetaMask and try again.');
          throw error;
        }
        await ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: sepoliaHex,
            chainName: 'Sepolia',
            nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://ethereum-sepolia.publicnode.com'],
            blockExplorerUrls: ['https://sepolia.etherscan.io'],
          }],
        });
        await ethereum.request({
          method: 'wallet_switchEthereumChain',
          params: [{ chainId: sepoliaHex }],
        });
      }
    }

    chainId = String(await ethereum.request({ method: 'eth_chainId' })).toLowerCase();
    if (chainId !== sepoliaHex) throw new Error(`Wrong network (chain ${chainId}). Switch MetaMask to Sepolia before continuing.`);
    setNetwork('Sepolia');
  }

  async function getContract() {
    if (!/^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS)) throw new Error('Set VITE_VEILRUN_CONTRACT_ADDRESS after deploying VeilrunGame.');
    await ensureSepolia();
    // Create a fresh provider only after MetaMask confirms the Sepolia switch.
    const provider = new BrowserProvider(window.ethereum as never);
    const signer = await provider.getSigner();
    const networkInfo = await provider.getNetwork();
    if (networkInfo.chainId !== SEPOLIA_CHAIN_ID) throw new Error(`Signer is on chain ${networkInfo.chainId}; Sepolia (11155111) is required.`);
    return new Contract(CONTRACT_ADDRESS, ABI, signer);
  }

  async function refreshMatch(id = matchId) {
    const contract = await getContract();
    const info = await contract.getMatchInfo(BigInt(id));
    setMatchInfo({
      creator: info.creator,
      opponent: info.opponent,
      currentRound: BigInt(info.currentRound),
      status: BigInt(info.status),
      creatorSubmitted: Boolean(info.creatorSubmitted),
      opponentSubmitted: Boolean(info.opponentSubmitted),
    });
  }

  async function connectWallet() {
    if (!window.ethereum) { setStatus('No injected wallet found.'); return; }
    setBusy(true);
    try {
      const provider = new BrowserProvider(window.ethereum as never);
      const accounts = await provider.send('eth_requestAccounts', []) as string[];
      if (!accounts[0]) throw new Error('Wallet did not return an account.');
      setAccount(accounts[0]);
      await ensureSepolia();
      await getZamaClient(window.ethereum as Eip1193Provider);
      setStatus('Wallet connected. Zama encryption client initialized on Sepolia.');
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function runTransaction(label: string, operation: (contract: Contract) => Promise<{ wait: () => Promise<unknown> }>) {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      const contract = await getContract();
      const tx = await operation(contract);
      setStatus(`${label}: transaction submitted. Waiting for Sepolia confirmation…`);
      const receipt = await tx.wait();
      setStatus(`${label}: confirmed in block ${String((receipt as { blockNumber?: number }).blockNumber ?? 'unknown')}.`);
      await refreshMatch().catch(() => undefined);
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function createMatch() {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      const contract = await getContract();
      const newMatchId = await contract.nextMatchId();
      const tx = await contract.createMatch();
      setStatus('Create match: transaction submitted. Waiting for Sepolia confirmation…');
      const receipt = await tx.wait();
      const id = BigInt(newMatchId).toString();
      setMatchId(id);
      setStatus(`Match ${id} created in block ${String(receipt.blockNumber)}.`);
      await refreshMatch(id);
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function joinMatch() {
    await runTransaction('Join match', (contract) => contract.joinMatch(BigInt(matchId)));
  }

  async function submitEncryptedAction() {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      if (!/^\d+$/.test(matchId) || BigInt(matchId) < 1n) throw new Error('Enter a valid positive match ID.');
      const contract = await getContract();
      const sdk = await getZamaClient(window.ethereum as Eip1193Provider);
      setStatus('Encrypting your selected action locally…');
      const encrypted = await sdk.encrypt({
        values: [{ value: Number(action), type: 'euint8' }],
        contractAddress: CONTRACT_ADDRESS,
        userAddress: account,
      });
      const tx = await contract.submitAction(BigInt(matchId), encrypted.encryptedValues[0], encrypted.inputProof);
      setStatus('Encrypted action submitted. Waiting for confirmation…');
      const receipt = await tx.wait();
      setStatus(`Encrypted action confirmed in block ${String(receipt.blockNumber)}. Your action value was not sent in plaintext.`);
      await refreshMatch();
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function advanceRound() {
    await runTransaction('Advance round', (contract) => contract.advanceRound(BigInt(matchId)));
  }

  async function decryptPrivateState() {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      const contract = await getContract();
      const sdk = await getZamaClient(window.ethereum as Eip1193Provider);
      const id = BigInt(matchId);
      const [score, health, shards, objectiveBonus] = await Promise.all([
        contract.getMyTotalScore(id), contract.getMyHealth(id),
        contract.getMyShardCount(id), contract.getMyObjectiveBonus(id),
      ]);
      const decrypted = await sdk.decryption.decryptValues([
        { encryptedValue: score, contractAddress: CONTRACT_ADDRESS },
        { encryptedValue: health, contractAddress: CONTRACT_ADDRESS },
        { encryptedValue: shards, contractAddress: CONTRACT_ADDRESS },
        { encryptedValue: objectiveBonus, contractAddress: CONTRACT_ADDRESS },
      ]);
      setPrivateResult(`Your private state — score ${decrypted[score] ?? 'unavailable'}, health ${decrypted[health] ?? 'unavailable'}, shards ${decrypted[shards] ?? 'unavailable'}, mission bonus ${decrypted[objectiveBonus] ?? 'unavailable'}.`);
      setStatus('Private state decrypted for the connected player.');
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }

  const statusLabel = matchInfo ? (matchInfo.status === 1n ? 'Waiting for opponent' : matchInfo.status === 2n ? 'Active' : matchInfo.status === 3n ? 'Resolved' : 'Unknown') : 'Not loaded';

  return (
    <section className="wallet-panel">
      <div className="wallet-panel-heading">
        <div><span className="kicker">ON-CHAIN LOBBY</span><h2>Sepolia confidential match</h2></div>
        <span className={`wallet-network ${network === 'Sepolia' ? 'wallet-network-live' : ''}`}>{network}</span>
      </div>
      <div className="wallet-controls">
        <button className="wallet-connect" onClick={connectWallet} disabled={busy}>{busy ? 'PLEASE WAIT…' : account ? `${account.slice(0, 6)}…${account.slice(-4)}` : 'CONNECT WALLET'}</button>
        <label className="wallet-match-input">MATCH ID<input value={matchId} onChange={(event) => setMatchId(event.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" /></label>
        <button className="wallet-action" onClick={createMatch} disabled={busy || !account}>CREATE MATCH</button>
        <button className="wallet-action secondary" onClick={joinMatch} disabled={busy || !account || !matchId}>JOIN MATCH</button>
        <button className="wallet-action secondary" onClick={() => refreshMatch().catch((error) => setStatus(errorMessage(error)))} disabled={busy || !account || !matchId}>REFRESH MATCH</button>
      </div>
      <div className="wallet-controls wallet-controls-game">
        <label className="wallet-match-input">SECRET ACTION<select value={action} onChange={(event) => setAction(event.target.value)}>{ACTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button className="wallet-action" onClick={submitEncryptedAction} disabled={busy || !account || !matchId}>ENCRYPT & SUBMIT</button>
        <button className="wallet-action secondary" onClick={advanceRound} disabled={busy || !account || !matchId}>RESOLVE ROUND</button>
        <button className="wallet-action secondary" onClick={decryptPrivateState} disabled={busy || !account || !matchId}>DECRYPT MY STATS</button>
      </div>
      {matchInfo && <div className="wallet-match-info"><b>{statusLabel}</b><span>Round {matchInfo.currentRound.toString()} / 5</span><span>Creator submitted: {matchInfo.creatorSubmitted ? 'yes' : 'no'}</span><span>Opponent submitted: {matchInfo.opponentSubmitted ? 'yes' : 'no'}</span></div>}
      <p className="wallet-status" role="status">{status}</p>
      <p className="wallet-status" role="status">{privateResult}</p>
      <p className="wallet-note">On-chain matches are two-player. Actions are encrypted in the browser and submitted with their proof; only the connected player can request decryption of their own score, health, shards, and mission bonus. The four-operator sandbox remains local-only.</p>
    </section>
  );
}
