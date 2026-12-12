import { useEffect, useRef, useState } from 'react';
import { BrowserProvider, Contract } from 'ethers';
import { getZamaClient } from '../chain/zama';
import type { Eip1193Provider } from '../chain/walletTypes';

const CONTRACT_ADDRESS = import.meta.env.VITE_VEILRUN_CONTRACT_ADDRESS ?? '';
const SEPOLIA_CHAIN_ID = 11155111n;
const ABI = [
  'event MatchCreated(uint256 indexed matchId, address indexed creator)',
  'event PlayerJoined(uint256 indexed matchId, address indexed opponent)',
  'event ActionSubmitted(uint256 indexed matchId, uint8 indexed round, address indexed player)',
  'event RoundAdvanced(uint256 indexed matchId, uint8 newRound)',
  'event RoundResolved(uint256 indexed matchId, uint8 indexed round)',
  'event MatchResolved(uint256 indexed matchId)',
  'event WinnerRevealed(uint256 indexed matchId, uint8 indexed winner)',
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
  'function getWinnerHandle(uint256 matchId) view returns (bytes32)',
  'function winner(uint256 matchId) view returns (uint8)',
  'function finalizeWinner(uint256 matchId, uint8 clearWinner, bytes decryptionProof)',
] as const;

const ACTIONS = [
  ['0', 'Infiltrate'], ['1', 'Steal'], ['2', 'Sabotage'],
  ['3', 'Scan'], ['4', 'Evade'], ['5', 'Extract'],
] as const;

type MatchInfo = {
  creator: string;
  opponent: string;
  currentRound: bigint;
  status: bigint;
  creatorSubmitted: boolean;
  opponentSubmitted: boolean;
};
type LobbyMatch = { id: string; creator: string };

function initialMatchId() {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('match')?.replace(/[^0-9]/g, '') ?? '';
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { shortMessage?: unknown; reason?: unknown; info?: { error?: { message?: string } }; message?: unknown; code?: unknown };
    const message = e.shortMessage ?? e.reason ?? e.info?.error?.message ?? e.message;
    if (message) {
      const raw = String(message);
      if (Number(e.code) === 4001 || /user rejected|user denied/i.test(raw)) return 'The wallet request was rejected. No transaction was sent.';
      if (/insufficient funds/i.test(raw)) return 'This wallet does not have enough Sepolia ETH for gas.';
      if (/matchnotfound/i.test(raw)) return 'That match ID does not exist on this contract. Refresh the lobby and select an open match.';
      if (/invalidmatchstatus/i.test(raw)) return 'This match is no longer waiting for a player. Refresh the lobby.';
      if (/cannotjoinownmatch/i.test(raw)) return 'The creator cannot join their own match. Use a different wallet.';
      if (/ENCRYPT_OFFLOAD_UNAVAILABLE|EncryptOffloadUnavailableError/i.test(raw)) return 'Zama could not start its dedicated encryption worker. Check the browser console for the worker/CSP error, then reload the site after the deployment finishes.';
      if (/already.*(joined|player)|not.*waiting/i.test(raw)) return 'This match may already have an opponent. Refresh the lobby to see its current state.';
      return raw;
    }
  }
  return 'Unexpected wallet or transaction error. Check the wallet and try again.';
}

function shortAddress(address: string) {
  return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '—';
}

export default function WalletPanel() {
  const [account, setAccount] = useState('');
  const [network, setNetwork] = useState('Not connected');
  const [matchId, setMatchId] = useState(initialMatchId);
  const [action, setAction] = useState('0');
  const [matchInfo, setMatchInfo] = useState<MatchInfo>();
  const [openMatches, setOpenMatches] = useState<LobbyMatch[]>([]);
  const [privateResult, setPrivateResult] = useState('Not decrypted yet. Only your wallet can request your private values.');
  const [status, setStatus] = useState('Connect a wallet to create or join a Sepolia match.');
  const [busy, setBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [lastSynced, setLastSynced] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [publicWinner, setPublicWinner] = useState(0);
  const [encryptionReady, setEncryptionReady] = useState(false);
  const syncInFlight = useRef(false);

  useEffect(() => {
    const onPopState = () => setMatchId(initialMatchId());
    const ethereum = window.ethereum;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = Array.isArray(args[0]) ? args[0].map(String) : [];
      setAccount(accounts[0] ?? '');
      setMatchInfo(undefined);
      setStatus(accounts[0] ? 'Wallet account changed. Refresh the match before continuing.' : 'Wallet disconnected. Connect a wallet to continue.');
    };
    const onChainChanged = (...args: unknown[]) => {
      const chainId = String(args[0] ?? '').toLowerCase();
      setNetwork(chainId === '0xaa36a7' ? 'Sepolia' : 'Wrong network');
      setMatchInfo(undefined);
      setStatus(chainId === '0xaa36a7' ? 'Network changed to Sepolia. Refresh the match before continuing.' : 'Wrong network selected. Switch MetaMask to Sepolia.');
    };
    window.addEventListener('popstate', onPopState);
    ethereum?.on?.('accountsChanged', onAccountsChanged);
    ethereum?.on?.('chainChanged', onChainChanged);
    return () => {
      window.removeEventListener('popstate', onPopState);
      ethereum?.removeListener?.('accountsChanged', onAccountsChanged);
      ethereum?.removeListener?.('chainChanged', onChainChanged);
    };
  }, []);

  // Keep both players' views in sync without requiring a manual page refresh.
  // Contract events provide fast updates; polling is the recovery path for missed events.
  useEffect(() => {
    if (!account || !/^\d+$/.test(matchId) || BigInt(matchId) < 1n || !window.ethereum) return;
    let active = true;
    let interval: ReturnType<typeof setInterval> | undefined;
    const id = BigInt(matchId);
    const provider = new BrowserProvider(window.ethereum as never);
    const readContract = new Contract(CONTRACT_ADDRESS, ABI, provider);
    const sync = async () => {
      if (!active || syncInFlight.current) return;
      syncInFlight.current = true;
      setIsSyncing(true);
      try {
        const [chain, info, winnerCode] = await Promise.all([provider.getNetwork(), readContract.getMatchInfo(id), readContract.winner(id)]);
        if (!active || chain.chainId !== SEPOLIA_CHAIN_ID) return;
        const next = readMatch(info);
        setPublicWinner(Number(winnerCode));
        setMatchInfo((previous) => {
          // Avoid needless renders while preserving a newly selected match.
          if (previous && previous.creator === next.creator && previous.opponent === next.opponent &&
              previous.currentRound === next.currentRound && previous.status === next.status &&
              previous.creatorSubmitted === next.creatorSubmitted && previous.opponentSubmitted === next.opponentSubmitted) return previous;
          return next;
        });
        setLastSynced(new Date().toLocaleTimeString());
      } catch {
        // The match may not exist on this network yet, or the RPC may be temporarily unavailable.
      } finally {
        syncInFlight.current = false;
        if (active) setIsSyncing(false);
      }
    };
    const onChainEvent = (eventName: string) => {
      void sync();
      if (eventName === 'RoundResolved') setStatus('Round resolved on-chain. Both players are being synchronized; the next round is ready when the match state updates.');
      if (eventName === 'MatchResolved') setStatus('Final round confirmed. The encrypted totals are being compared; only the winner will be made public.');
      if (eventName === 'WinnerRevealed') setStatus('Winner verified on-chain. Both players can now see the match outcome; individual scores remain private.');
    };
    const eventNames = ['PlayerJoined', 'ActionSubmitted', 'RoundAdvanced', 'RoundResolved', 'MatchResolved', 'WinnerRevealed'];
    for (const eventName of eventNames) {
      try {
        const filter = (readContract.filters as any)[eventName](id);
        void readContract.on(filter, () => onChainEvent(eventName));
      } catch { /* Polling remains available if an RPC does not support subscriptions. */ }
    }
    void sync();
    interval = setInterval(() => { void sync(); }, 5000);
    return () => {
      active = false;
      if (interval) clearInterval(interval);
      void readContract.removeAllListeners().catch(() => undefined);
    };
  }, [account, matchId]);

  function updateMatchUrl(id: string) {
    const url = new URL(window.location.href);
    url.searchParams.set('match', id);
    window.history.replaceState({}, '', url.toString());
    setShareUrl(url.toString());
  }

  async function ensureSepolia() {
    const ethereum = window.ethereum as Eip1193Provider | undefined;
    if (!ethereum) throw new Error('No injected wallet found. Open this app inside MetaMask or another EIP-1193 wallet.');
    const sepoliaHex = '0xaa36a7';
    let chainId = String(await ethereum.request({ method: 'eth_chainId' })).toLowerCase();
    if (chainId !== sepoliaHex) {
      try {
        await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: sepoliaHex }] });
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? Number((error as { code: unknown }).code) : undefined;
        if (code !== 4902) {
          if (code === 4001) throw new Error('Network switch was rejected. Select Sepolia in MetaMask and try again.');
          throw error;
        }
        await ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [{ chainId: sepoliaHex, chainName: 'Sepolia', nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://ethereum-sepolia.publicnode.com'], blockExplorerUrls: ['https://sepolia.etherscan.io'] }],
        });
        await ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: sepoliaHex }] });
      }
    }
    chainId = String(await ethereum.request({ method: 'eth_chainId' })).toLowerCase();
    if (chainId !== sepoliaHex) throw new Error(`Wrong network (chain ${chainId}). Sepolia (11155111) is required.`);
    setNetwork('Sepolia');
  }

  async function getContract() {
    if (!/^0x[0-9a-fA-F]{40}$/.test(CONTRACT_ADDRESS)) throw new Error('The deployed contract address is missing. Check VITE_VEILRUN_CONTRACT_ADDRESS in Render.');
    await ensureSepolia();
    const provider = new BrowserProvider(window.ethereum as never);
    const signer = await provider.getSigner();
    const [networkInfo, signerAddress] = await Promise.all([provider.getNetwork(), signer.getAddress()]);
    if (networkInfo.chainId !== SEPOLIA_CHAIN_ID) throw new Error(`Signer is on chain ${networkInfo.chainId}; Sepolia (11155111) is required.`);
    if (account && signerAddress.toLowerCase() !== account.toLowerCase()) {
      setAccount(signerAddress);
      throw new Error('The active wallet account changed. Please retry with the newly selected account.');
    }
    return new Contract(CONTRACT_ADDRESS, ABI, signer);
  }

  function readMatch(info: any): MatchInfo {
    return {
      creator: String(info.creator),
      opponent: String(info.opponent),
      currentRound: BigInt(info.currentRound),
      status: BigInt(info.status),
      creatorSubmitted: Boolean(info.creatorSubmitted),
      opponentSubmitted: Boolean(info.opponentSubmitted),
    };
  }

  async function refreshMatch(id = matchId) {
    if (!/^\d+$/.test(id) || BigInt(id) < 1n) throw new Error('Enter a valid positive match ID.');
    const contract = await getContract();
    const [info, winnerCode] = await Promise.all([contract.getMatchInfo(BigInt(id)), contract.winner(BigInt(id))]);
    setMatchInfo(readMatch(info));
    setPublicWinner(Number(winnerCode));
    setMatchId(id);
    updateMatchUrl(id);
    return readMatch(info);
  }

  async function refreshLobby() {
    const contract = await getContract();
    setStatus('Checking the latest open matches on Sepolia…');
    const nextId = BigInt(await contract.nextMatchId());
    const firstId = nextId > 51n ? nextId - 50n : 1n;
    const ids: bigint[] = [];
    for (let id = nextId - 1n; id >= firstId; id--) ids.push(id);
    const found = await Promise.all(ids.map(async (id) => {
      try {
        const info = await contract.getMatchInfo(id);
        if (BigInt(info.status) !== 1n) return null;
        return { id: id.toString(), creator: String(info.creator) } as LobbyMatch;
      } catch { return null; }
    }));
    const available = found.filter((item): item is LobbyMatch => item !== null).reverse();
    setOpenMatches(available);
    setStatus(available.length ? `Lobby refreshed: ${available.length} open match(es) found in the latest 50 IDs.` : 'Lobby refreshed: no open matches found in the latest 50 IDs. Create a new match.');
  }

  async function connectWallet() {
    if (!window.ethereum) { setStatus('No injected wallet found. Open VEILRUN in MetaMask browser.'); return; }
    setBusy(true);
    try {
      const provider = new BrowserProvider(window.ethereum as never);
      const accounts = await provider.send('eth_requestAccounts', []) as string[];
      if (!accounts[0]) throw new Error('Wallet did not return an account.');
      await ensureSepolia();
      setAccount(accounts[0]);
      await getZamaClient(window.ethereum as Eip1193Provider);
      setStatus(`Connected ${shortAddress(accounts[0])} on Sepolia. Zama client is ready; the FHE worker will initialize on your first action and be reused for later rounds.`);
      if (matchId) {
        try { await refreshMatch(matchId); } catch (error) { setMatchInfo(undefined); setStatus(`Wallet connected. ${errorMessage(error)}`); }
      }
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function createMatch() {
    setBusy(true);
    setMatchInfo(undefined);
    setShareUrl('');
    try {
      if (!account) throw new Error('Connect your wallet first.');
      const contract = await getContract();
      setStatus('Create match: waiting for wallet approval…');
      const tx = await contract.createMatch();
      setStatus(`Create match transaction submitted (${tx.hash}). Waiting for Sepolia confirmation…`);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error('The create-match transaction was not successful.');
      let createdId = '';
      for (const log of receipt.logs) {
        if (String(log.address).toLowerCase() !== CONTRACT_ADDRESS.toLowerCase()) continue;
        try {
          const parsed = contract.interface.parseLog(log);
          if (parsed?.name !== 'MatchCreated') continue;
          const eventCreator = String(parsed.args.creator);
          if (eventCreator.toLowerCase() !== account.toLowerCase()) throw new Error('The MatchCreated event creator does not match the connected wallet.');
          createdId = BigInt(parsed.args.matchId).toString();
          break;
        } catch (error) {
          if (error instanceof Error && error.message.includes('creator does not match')) throw error;
        }
      }
      if (!createdId) throw new Error(`Transaction confirmed (${tx.hash}), but its MatchCreated event could not be verified. Your match ID was not guessed. Open the transaction on Sepolia Etherscan and retry loading the match from its event.`);
      // Preserve the confirmed, event-derived ID even if the follow-up RPC read is flaky.
      setMatchId(createdId);
      updateMatchUrl(createdId);
      const info = readMatch(await contract.getMatchInfo(BigInt(createdId)));
      if (info.creator.toLowerCase() !== account.toLowerCase() || info.status !== 1n) {
        throw new Error(`Match #${createdId} was emitted but its on-chain creator/status did not validate. Transaction: ${tx.hash}`);
      }
      setMatchInfo(info);
      setStatus(`Match #${createdId} created successfully in block ${receipt.blockNumber}. Share the match link with your opponent.`);
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function joinMatch(id = matchId) {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      if (!/^\d+$/.test(id) || BigInt(id) < 1n) throw new Error('Enter a valid match ID or choose an open match from the lobby.');
      const contract = await getContract();
      setStatus(`Checking match #${id} on Sepolia…`);
      const info = readMatch(await contract.getMatchInfo(BigInt(id)));
      if (info.status !== 1n) throw new Error('This match is not waiting for an opponent. Refresh the lobby and choose another match.');
      if (info.creator.toLowerCase() === account.toLowerCase()) throw new Error('You created this match. Connect a different wallet to join it.');
      setMatchInfo(info);
      setStatus(`Match #${id} is open. Waiting for wallet approval to join…`);
      const tx = await contract.joinMatch(BigInt(id));
      setStatus(`Join transaction submitted (${tx.hash}). Waiting for Sepolia confirmation…`);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error('The join transaction was not successful.');
      const updated = readMatch(await contract.getMatchInfo(BigInt(id)));
      setMatchId(id);
      updateMatchUrl(id);
      setMatchInfo(updated);
      setStatus(`Joined match #${id} successfully in block ${receipt.blockNumber}. Both players can now submit encrypted actions.`);
      await refreshLobby().catch(() => undefined);
    } catch (error) { setStatus(`Join match failed: ${errorMessage(error)}`); }
    finally { setBusy(false); }
  }

  async function advanceRound() {
    setBusy(true);
    try {
      if (!account) throw new Error("Connect your wallet first.");
      if (!/^\d+$/.test(matchId) || BigInt(matchId) < 1n) throw new Error("Enter a valid positive match ID.");
      const contract = await getContract();
      const info = readMatch(await contract.getMatchInfo(BigInt(matchId)));
      setMatchInfo(info);
      if (info.status !== 2n) throw new Error("This match is not active.");
      if (!info.creatorSubmitted || !info.opponentSubmitted) throw new Error("Both players must submit an encrypted action before the round can be resolved.");
      const tx = await contract.advanceRound(BigInt(matchId));
      setStatus("Resolve round transaction submitted (" + tx.hash + "). Waiting for Sepolia confirmation…");
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error("Resolve round transaction failed.");
      const updated = readMatch(await contract.getMatchInfo(BigInt(matchId)));
      setMatchInfo(updated);
      if (updated.status === 3n) {
        setStatus("Final round confirmed. Comparing encrypted total scores and preparing a verifiable public winner…");
        try {
          await publishWinner();
        } catch (error) {
          setStatus("Match resolved. Winner publication is pending: " + errorMessage(error) + " Either player can retry with PUBLISH RESULT.");
        }
      } else {
        setStatus("Round resolved on-chain. Match #" + matchId + " advanced to round " + updated.currentRound + ". Both players can submit their next encrypted action.");
      }
    } catch (error) { setStatus("Resolve round failed: " + errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function submitEncryptedAction() {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      if (!/^\d+$/.test(matchId) || BigInt(matchId) < 1n) throw new Error('Enter a valid positive match ID.');
      const contract = await getContract();
      const info = readMatch(await contract.getMatchInfo(BigInt(matchId)));
      setMatchInfo(info);
      if (info.status !== 2n) throw new Error("The match is not active yet. The second player must join before actions can be submitted.");
      const isCreator = info.creator.toLowerCase() === account.toLowerCase();
      const isOpponent = info.opponent.toLowerCase() === account.toLowerCase();
      if (!isCreator && !isOpponent) throw new Error("The connected wallet is not a player in this match.");
      if ((isCreator && info.creatorSubmitted) || (isOpponent && info.opponentSubmitted)) throw new Error("You have already submitted an action for this round. Wait for the other player and round resolution.");
      const sdk = await getZamaClient(window.ethereum as Eip1193Provider);
      setStatus(encryptionReady
        ? 'Encrypting this round with your existing Zama FHE session…'
        : 'First action: starting the Zama FHE worker and loading its public encryption key. This setup is reused for later rounds; keep this tab open…');
      // Zama's per-request timeout does not cover its one-time initialization
      // (chain metadata, ~50 MB public key download, and WASM startup). Do not
      // race that initialization with an application-level timeout: doing so
      // abandons a live SDK operation and makes a healthy first run look failed.
      const slowNoticeTimer = window.setTimeout(() => {
        setStatus('Zama is still initializing or generating the encrypted proof. No transaction has been sent yet. Check the browser console for [RelayerAsyncRequest] diagnostics; do not refresh while this is running.');
      }, 90000);
      let encrypted: Awaited<ReturnType<typeof sdk.encrypt>>;
      try {
        encrypted = await sdk.encrypt(
          { values: [{ value: BigInt(action), type: 'euint8' }], contractAddress: CONTRACT_ADDRESS, userAddress: account },
          { timeout: 120000 },
        );
      } finally {
        window.clearTimeout(slowNoticeTimer);
      }
      if (!encrypted?.encryptedValues?.[0] || !encrypted.inputProof) throw new Error('The encryption service returned an incomplete ciphertext/proof. No transaction was sent.');
      setEncryptionReady(true);
      setStatus('Encryption complete. Waiting for wallet approval to submit the encrypted action…');
      const tx = await contract.submitAction(BigInt(matchId), encrypted.encryptedValues[0], encrypted.inputProof);
      setStatus(`Encrypted action submitted (${tx.hash}). Waiting for Sepolia confirmation…`);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error('Encrypted action transaction failed.');
      setStatus(`Encrypted action confirmed in block ${receipt.blockNumber}. Your action was not sent in plaintext.`);
      await refreshMatch(matchId);
    } catch (error) { setStatus(`Submit action failed: ${errorMessage(error)}`); }
    finally { setBusy(false); }
  }

  async function publishWinner() {
    if (!/^\\d+$/.test(matchId) || BigInt(matchId) < 1n) throw new Error('Enter a valid match ID.');
    const contract = await getContract();
    const id = BigInt(matchId);
    const alreadyPublished = Number(await contract.winner(id));
    if (alreadyPublished !== 0) {
      setPublicWinner(alreadyPublished);
      setStatus('Winner already verified on-chain. Individual scores remain private.');
      return;
    }
    setStatus('Requesting Zama public decryption of the encrypted winner bit…');
    const sdk = await getZamaClient(window.ethereum as Eip1193Provider);
    const handle = String(await contract.getWinnerHandle(id));
    const result = await sdk.decryption.decryptPublicValues([handle]);
    const clear = result.clearValues[handle] ?? result.clearValues[handle.toLowerCase()];
    if (typeof clear !== 'bigint' || clear < 1n || clear > 3n) {
      throw new Error('Zama returned an invalid winner result. No result was published.');
    }
    const code = Number(clear);
    setStatus('Zama proof received. Waiting for wallet approval to verify and publish the winner…');
    const tx = await contract.finalizeWinner(id, code, result.decryptionProof);
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error('Winner verification transaction failed.');
    setPublicWinner(code);
    setStatus('Winner cryptographically verified and published on-chain. The players’ exact scores remain private.');
  }

  async function decryptPrivateState() {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      if (!/^\d+$/.test(matchId) || BigInt(matchId) < 1n) throw new Error('Enter a valid positive match ID.');
      const contract = await getContract();
      const sdk = await getZamaClient(window.ethereum as Eip1193Provider);
      const id = BigInt(matchId);
      const [score, health, shards, objectiveBonus] = await Promise.all([
        contract.getMyTotalScore(id), contract.getMyHealth(id), contract.getMyShardCount(id), contract.getMyObjectiveBonus(id),
      ]);
      const decrypted = await sdk.decryption.decryptValues([
        { encryptedValue: score, contractAddress: CONTRACT_ADDRESS },
        { encryptedValue: health, contractAddress: CONTRACT_ADDRESS },
        { encryptedValue: shards, contractAddress: CONTRACT_ADDRESS },
        { encryptedValue: objectiveBonus, contractAddress: CONTRACT_ADDRESS },
      ]);
      setPrivateResult(`Your private state — score ${decrypted[score] ?? 'unavailable'}, health ${decrypted[health] ?? 'unavailable'}, shards ${decrypted[shards] ?? 'unavailable'}, mission bonus ${decrypted[objectiveBonus] ?? 'unavailable'}.`);
      setStatus('Private state decrypted for the connected player.');
    } catch (error) { setStatus(`Private decryption failed: ${errorMessage(error)}`); }
    finally { setBusy(false); }
  }

  async function copyShareLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatus('Match invitation link copied. Send it to your opponent.');
    } catch {
      setStatus(`Copy unavailable in this browser. Share this link manually: ${shareUrl}`);
    }
  }

  const statusLabel = !matchInfo ? 'Not loaded' : matchInfo.status === 1n ? 'Waiting for opponent' : matchInfo.status === 2n ? 'Active' : matchInfo.status === 3n ? 'Resolved' : 'Unknown';

  return (
    <section className="wallet-panel">
      <div className="wallet-panel-heading">
        <div><span className="kicker">ON-CHAIN LOBBY</span><h2>Sepolia confidential match</h2></div>
        <span className={`wallet-network ${network === 'Sepolia' ? 'wallet-network-live' : ''}`}>{network}</span>
      </div>
      <div className="wallet-controls">
        <button className="wallet-connect" onClick={connectWallet} disabled={busy}>{busy ? 'PLEASE WAIT…' : account ? shortAddress(account) : 'CONNECT WALLET'}</button>
        <label className="wallet-match-input">MATCH ID<input value={matchId} onChange={(event) => { setMatchId(event.target.value.replace(/[^0-9]/g, '')); setMatchInfo(undefined); setShareUrl(''); }} placeholder="Enter or select ID" inputMode="numeric" /></label>
        <button className="wallet-action" onClick={createMatch} disabled={busy || !account}>CREATE MATCH</button>
        <button className="wallet-action secondary" onClick={() => joinMatch()} disabled={busy || !account || !matchId}>JOIN MATCH</button>
        <button className="wallet-action secondary" onClick={() => refreshMatch().then(() => setStatus(`Match #${matchId} refreshed from Sepolia.`)).catch((error) => setStatus(errorMessage(error)))} disabled={busy || !account || !matchId}>REFRESH MATCH</button>
        <button className="wallet-action secondary" onClick={() => refreshLobby().catch((error) => setStatus(`Lobby refresh failed: ${errorMessage(error)}`))} disabled={busy || !account}>REFRESH LOBBY</button>
      </div>
      {shareUrl && <div className="wallet-match-info"><span>Invitation: {shareUrl}</span><button className="wallet-action secondary" onClick={copyShareLink} disabled={busy}>COPY MATCH LINK</button></div>}
      <div className="wallet-lobby">
        <div className="wallet-match-info"><b>OPEN MATCHES</b><span>Latest 50 match IDs</span></div>
        {openMatches.length ? openMatches.map((item) => (
          <div className="wallet-match-info" key={item.id}>
            <span>Match #{item.id}</span><span>Creator {shortAddress(item.creator)}</span>
            <button className="wallet-action secondary" onClick={() => { setMatchId(item.id); updateMatchUrl(item.id); }} disabled={busy}>SELECT</button>
            <button className="wallet-action" onClick={() => joinMatch(item.id)} disabled={busy || !account || item.creator.toLowerCase() === account.toLowerCase()}>JOIN</button>
          </div>
        )) : <p className="wallet-note">No open matches loaded yet. Connect your wallet and select REFRESH LOBBY.</p>}
      </div>
      <div className="wallet-controls wallet-controls-game">
        <label className="wallet-match-input">SECRET ACTION<select value={action} onChange={(event) => setAction(event.target.value)}>{ACTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button className="wallet-action" onClick={submitEncryptedAction} disabled={busy || !account || !matchId}>ENCRYPT & SUBMIT</button>
        <button className="wallet-action secondary" onClick={advanceRound} disabled={busy || !account || !matchId || !matchInfo || matchInfo.status !== 2n || !matchInfo.creatorSubmitted || !matchInfo.opponentSubmitted}>RESOLVE ROUND</button>
        <button className="wallet-action secondary" onClick={decryptPrivateState} disabled={busy || !account || !matchId}>DECRYPT MY STATS</button>
      </div>
      {matchInfo && <div className="wallet-match-info"><b>{statusLabel}</b><span>Match #{matchId}</span><span>{isSyncing ? 'Syncing…' : lastSynced ? `Updated ${lastSynced}` : 'Live sync starting…'}</span><span>Creator: {shortAddress(matchInfo.creator)}</span><span>Opponent: {shortAddress(matchInfo.opponent)}</span><span>Round {matchInfo.currentRound.toString()} / 5</span><span>Creator submitted: {matchInfo.creatorSubmitted ? 'yes' : 'no'}</span><span>Opponent submitted: {matchInfo.opponentSubmitted ? 'yes' : 'no'}</span><span>{matchInfo.status === 3n ? 'Final scores remain private to each player.' : matchInfo.status === 2n && matchInfo.creatorSubmitted && matchInfo.opponentSubmitted ? 'Both actions submitted — resolve this round.' : matchInfo.status === 2n ? 'Waiting for both encrypted actions.' : 'Waiting for second player to join.'}</span></div>}
      <p className="wallet-status" role="status" aria-live="polite">{status}</p>
      <p className="wallet-status" role="status">{privateResult}</p>
      <p className="wallet-note">On-chain matches are two-player. Match IDs are generated by the contract. Create a match, copy its invitation link, and share it; the second player can also find open matches in the lobby. Actions are encrypted in the browser and submitted with their proof. The four-operator sandbox remains local-only.</p>
    </section>
  );
}
