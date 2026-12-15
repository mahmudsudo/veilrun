import { useEffect, useRef, useState } from 'react';
import { BrowserProvider, Contract } from 'ethers';
import { Activity, Copy, LockKeyhole, RefreshCw, ShieldCheck, Swords, Trophy, Wallet, Zap } from 'lucide-react';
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
  'function getMyAction(uint256 matchId, uint8 round) view returns (bytes32)',
  'function getMyRoundPoints(uint256 matchId, uint8 round) view returns (bytes32)',
  'function getMyRoundDamage(uint256 matchId, uint8 round) view returns (bytes32)',
  'function getMyRoundLootRoll(uint256 matchId, uint8 round) view returns (bytes32)',
  'function getMyRoundLootReward(uint256 matchId, uint8 round) view returns (bytes32)',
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
type PrivateRoundResult = { round: number; action: string; points: string; damage: string; lootRoll: string; lootReward: string };
type CompetitionMatch = { id: string; creator: string; opponent: string; winner: number };
type LeaderboardEntry = { address: string; wins: number; draws: number; matches: number };
function decryptedValue(values: Record<string, bigint>, handle: string): bigint | undefined {
  if (values[handle] !== undefined) return values[handle];
  return Object.entries(values).find(([key]) => key.toLowerCase() === handle.toLowerCase())?.[1];
}
function winnerCodeFrom(value: bigint | boolean | number | string | undefined): number {
  if (typeof value === 'boolean' || value === undefined) return 0;
  try {
    let parsed: bigint;
    if (typeof value === 'bigint') parsed = value;
    else if (typeof value === 'number') {
      if (!Number.isSafeInteger(value)) return 0;
      parsed = BigInt(value);
    } else {
      const normalized = value.trim();
      if (!normalized) return 0;
      parsed = BigInt(normalized);
    }
    return parsed >= 1n && parsed <= 3n ? Number(parsed) : 0;
  } catch {
    return 0;
  }
}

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

function logTransactionError(operation: 'CREATE MATCH' | 'JOIN MATCH', error: unknown, account: string) {
  const value = error && typeof error === 'object' ? error as Record<string, unknown> : { message: String(error) };
  const nested = (item: unknown) => {
    if (!item || typeof item !== 'object') return item;
    const record = item as Record<string, unknown>;
    return {
      name: record.name,
      message: record.message,
      shortMessage: record.shortMessage,
      reason: record.reason,
      code: record.code,
      data: record.data,
      error: record.error,
      info: record.info,
      payload: record.payload,
      transaction: record.transaction,
      receipt: record.receipt,
      stack: record.stack,
    };
  };

  console.groupCollapsed(`[VEILRUN] ${operation} failed`);
  console.error('Original error:', error);
  console.error('Transaction diagnostic context:', {
    operation,
    contractAddress: CONTRACT_ADDRESS,
    expectedChainId: SEPOLIA_CHAIN_ID.toString(),
    connectedAccount: account || '(not connected)',
  });
  console.error('Top-level ethers/provider fields:', nested(value));
  if (value.info) console.error('Nested error.info:', nested(value.info));
  if (value.error) console.error('Nested error.error:', nested(value.error));
  if (value.data) console.error('Nested error.data:', nested(value.data));
  if (value.payload) console.error('Nested error.payload:', nested(value.payload));
  console.groupEnd();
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
  const [roundHistory, setRoundHistory] = useState<PrivateRoundResult[]>([]);
  const [roundHistoryStatus, setRoundHistoryStatus] = useState('Decrypt your completed rounds to review your private results.');
  const [competitionMatches, setCompetitionMatches] = useState<CompetitionMatch[]>([]);
  const [competitionStatus, setCompetitionStatus] = useState('Load the public match archive to see completed operations and verified winners.');
  const [competitionLoaded, setCompetitionLoaded] = useState(false);
  const [competitionBusy, setCompetitionBusy] = useState(false);
  const [visibleCompletedCount, setVisibleCompletedCount] = useState(10);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const [status, setStatus] = useState('Connect a wallet to create or join a Sepolia match.');
  const [busy, setBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState('');
  const [lastSynced, setLastSynced] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [publicWinner, setPublicWinner] = useState(0);
  const [encryptionReady, setEncryptionReady] = useState(false);

  useEffect(() => {
    const onPopState = () => setMatchId(initialMatchId());
    const ethereum = window.ethereum;
    const onAccountsChanged = (...args: unknown[]) => {
      const accounts = Array.isArray(args[0]) ? args[0].map(String) : [];
      setAccount(accounts[0] ?? '');
      setMatchInfo(undefined);
      setRoundHistory([]);
      setPrivateResult('Connect and refresh the match to decrypt this wallet’s private stats.');
      setStatus(accounts[0] ? 'Wallet account changed. Refresh the match before continuing.' : 'Wallet disconnected. Connect a wallet to continue.');
    };
    const onChainChanged = (...args: unknown[]) => {
      const chainId = String(args[0] ?? '').toLowerCase();
      setNetwork(chainId === '0xaa36a7' ? 'Sepolia' : 'Wrong network');
      setMatchInfo(undefined);
      setRoundHistory([]);
      setPrivateResult('Reconnect on Sepolia to decrypt private stats.');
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

  // Poll state with direct eth_call requests. Avoid persistent JSON-RPC filters:
  // load-balanced Sepolia RPC backends may not share filter IDs, causing "filter not found".
  useEffect(() => {
    if (!account || !/^\\d+$/.test(matchId) || BigInt(matchId) < 1n || !window.ethereum) return;
    let active = true;
    let interval: ReturnType<typeof setInterval> | undefined;
    let syncing = false;
    let previousSnapshot: MatchInfo | undefined;
    const id = BigInt(matchId);
    const provider = new BrowserProvider(window.ethereum as never);
    const readContract = new Contract(CONTRACT_ADDRESS, ABI, provider);
    const sync = async () => {
      if (!active || syncing || document.visibilityState === 'hidden') return;
      syncing = true;
      setIsSyncing(true);
      try {
        const [chain, info, winnerCode] = await Promise.all([
          provider.getNetwork(), readContract.getMatchInfo(id), readContract.winner(id),
        ]);
        if (!active || chain.chainId !== SEPOLIA_CHAIN_ID) return;
        const next = readMatch(info);
        setPublicWinner(Number(winnerCode));
        if (previousSnapshot) {
          const zeroAddress = '0x0000000000000000000000000000000000000000';
          if (previousSnapshot.opponent.toLowerCase() === zeroAddress && next.opponent.toLowerCase() !== zeroAddress) {
            setStatus('Your rival has joined the match. Both players can now submit encrypted actions.');
          } else if (!previousSnapshot.creatorSubmitted && next.creatorSubmitted) {
            setStatus('Creator has sealed an encrypted action. Waiting for the challenger.');
          } else if (!previousSnapshot.opponentSubmitted && next.opponentSubmitted) {
            setStatus('Challenger has sealed an encrypted action. Waiting for the creator.');
          } else if (next.currentRound > previousSnapshot.currentRound) {
            setStatus(next.status === 3n
              ? 'The final round has been resolved on-chain. The match is complete.'
              : 'Round resolved on-chain. Round ' + next.currentRound.toString() + ' is now active.');
          } else if (previousSnapshot.status !== 3n && next.status === 3n) {
            setStatus('Match resolved on-chain. The final result is being prepared.');
          }
        }
        previousSnapshot = next;
        setMatchInfo((previous) => {
          if (previous && previous.creator === next.creator && previous.opponent === next.opponent &&
              previous.currentRound === next.currentRound && previous.status === next.status &&
              previous.creatorSubmitted === next.creatorSubmitted && previous.opponentSubmitted === next.opponentSubmitted) return previous;
          return next;
        });
        setLastSynced(new Date().toLocaleTimeString());
      } catch (error) {
        if (active) console.warn('[VEILRUN] Match state polling failed:', errorMessage(error));
      } finally {
        syncing = false;
        if (active) setIsSyncing(false);
      }
    };
    const refreshWhenActive = () => { if (document.visibilityState === 'visible') void sync(); };
    void sync();
    interval = setInterval(() => { void sync(); }, 2000);
    window.addEventListener('focus', refreshWhenActive);
    window.addEventListener('online', refreshWhenActive);
    document.addEventListener('visibilitychange', refreshWhenActive);
    return () => {
      active = false;
      if (interval) clearInterval(interval);
      window.removeEventListener('focus', refreshWhenActive);
      window.removeEventListener('online', refreshWhenActive);
      document.removeEventListener('visibilitychange', refreshWhenActive);
    };
  }, [account, matchId]);

  function playSound(kind: 'select' | 'success' | 'resolve') {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioContextConstructor = window.AudioContext;
      if (!AudioContextConstructor) return;
      const context = audioContextRef.current ?? new AudioContextConstructor();
      audioContextRef.current = context;
      if (context.state === 'suspended') void context.resume();
      const notes = kind === 'success' ? [523.25, 659.25, 783.99] : kind === 'resolve' ? [392, 523.25, 659.25, 783.99] : [660];
      const start = context.currentTime;
      notes.forEach((frequency, index) => {
        const oscillator = context.createOscillator(), gain = context.createGain();
        const at = start + index * (kind === 'select' ? 0 : 0.095);
        oscillator.type = 'triangle'; oscillator.frequency.setValueAtTime(frequency, at);
        gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(0.055, at + 0.012); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
        oscillator.connect(gain); gain.connect(context.destination); oscillator.start(at); oscillator.stop(at + 0.17);
      });
    } catch { /* Optional audio never blocks gameplay. */ }
  }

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

  async function loadCompetitionData() {
    setCompetitionBusy(true);
    try {
      if (!account) throw new Error('Connect a Sepolia wallet to read the public match archive.');
      const contract = await getContract();
      const nextId = BigInt(await contract.nextMatchId());
      const total = Number(nextId - 1n);
      if (total < 1) {
        setCompetitionMatches([]);
        setCompetitionLoaded(true);
        setCompetitionStatus('No matches have been created on this deployment yet.');
        return;
      }
      const indexed: CompetitionMatch[] = [];
      const batchSize = 20;
      for (let start = 1; start < Number(nextId); start += batchSize) {
        const end = Math.min(start + batchSize, Number(nextId));
        const batch = await Promise.all(Array.from({ length: end - start }, async (_, offset) => {
          const id = BigInt(start + offset);
          try {
            const info = await contract.getMatchInfo(id);
            if (BigInt(info.status) !== 3n) return null;
            const winnerCode = Number(await contract.winner(id));
            return { id: id.toString(), creator: String(info.creator), opponent: String(info.opponent), winner: winnerCode >= 0 && winnerCode <= 3 ? winnerCode : 0 } satisfies CompetitionMatch;
          } catch { return null; }
        }));
        indexed.push(...batch.filter((item): item is CompetitionMatch => item !== null));
        setCompetitionStatus(`Reading public match records: ${Math.min(end - 1, total)} / ${total} IDs checked…`);
      }
      indexed.sort((a, b) => Number(b.id) - Number(a.id));
      setCompetitionMatches(indexed);
      setVisibleCompletedCount(10);
      setCompetitionLoaded(true);
      const verified = indexed.filter((item) => item.winner > 0).length;
      const pending = indexed.length - verified;
      setCompetitionStatus(`Archive updated: ${indexed.length} completed matches · ${verified} verified results${pending ? ` · ${pending} awaiting winner publication` : ''}. Private scores and actions are not indexed.`);
    } catch (error) { setCompetitionStatus(`Archive unavailable: ${errorMessage(error)}`); }
    finally { setCompetitionBusy(false); }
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
    } catch (error) {
      setStatus(errorMessage(error));
    }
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
      playSound('success');
    } catch (error) {
      logTransactionError('CREATE MATCH', error, account);
      setStatus(errorMessage(error));
    }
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
      setStatus(`Checking join permissions and FHE initialization for match #${id}…`);
      // Preflight catches Solidity reverts before the wallet sends a transaction.
      await contract.joinMatch.staticCall(BigInt(id));
      const estimatedGas = await contract.joinMatch.estimateGas(BigInt(id));
      const gasLimit = estimatedGas + estimatedGas / 5n;
      setStatus(`Preflight passed. Estimated gas: ${estimatedGas.toString()}. Waiting for wallet approval…`);
      const tx = await contract.joinMatch(BigInt(id), { gasLimit });
      setStatus(`Join transaction submitted (${tx.hash}). Waiting for Sepolia confirmation…`);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw new Error('The join transaction was not successful.');
      const updated = readMatch(await contract.getMatchInfo(BigInt(id)));
      setMatchId(id);
      updateMatchUrl(id);
      setMatchInfo(updated);
      setStatus(`Joined match #${id} successfully in block ${receipt.blockNumber}. Both players can now submit encrypted actions.`);
      playSound('success');
      await refreshLobby().catch(() => undefined);
    } catch (error) {
      logTransactionError('JOIN MATCH', error, account);
      setStatus(`Join match failed: ${errorMessage(error)}`);
    }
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
      playSound('resolve');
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
      playSound('success');
      await refreshMatch(matchId);
    } catch (error) { setStatus(`Submit action failed: ${errorMessage(error)}`); }
    finally { setBusy(false); }
  }

  async function publishWinner() {
    if (!/^\d+$/.test(matchId) || BigInt(matchId) < 1n) throw new Error('Enter a valid match ID.');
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
    const clear = result.clearValues[handle] ?? result.clearValues[handle.toLowerCase()] ?? Object.entries(result.clearValues).find(([key]) => key.toLowerCase() === handle.toLowerCase())?.[1];
    const code = winnerCodeFrom(clear);
    const proof = result.decryptionProof;
    const proofIsValidHex = typeof proof === 'string' && /^0x(?:[0-9a-fA-F]{2})+$/.test(proof);
    if (code === 0 || !proofIsValidHex) {
      console.error('[VEILRUN] Winner publication precheck failed:', {
        handle,
        clear,
        clearType: typeof clear,
        parsedWinnerCode: code,
        clearValues: result.clearValues,
        proofType: typeof proof,
        proofPresent: Boolean(proof),
        proofLength: typeof proof === 'string' ? proof.length : null,
        proofPrefix: typeof proof === 'string' ? proof.slice(0, 12) : null,
        proofIsValidHex,
      });
      if (code === 0) throw new Error('Zama decrypted the winner, but the returned winner code was outside the supported range 1–3.');
      throw new Error('Zama returned the winner value, but its decryption proof is empty or malformed. No result was published. Check the browser console diagnostics.');
    }
    setStatus('Zama proof received. Waiting for wallet approval to verify and publish the winner…');
    const tx = await contract.finalizeWinner(id, code, proof);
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
      setPrivateResult(`Your private state — score ${decryptedValue(decrypted, score) ?? 'unavailable'}, health ${decryptedValue(decrypted, health) ?? 'unavailable'}, shards ${decryptedValue(decrypted, shards) ?? 'unavailable'}, mission bonus ${decryptedValue(decrypted, objectiveBonus) ?? 'unavailable'}.`);
      setStatus('Private state decrypted for the connected player.');
    } catch (error) { setStatus(`Private decryption failed: ${errorMessage(error)}`); }
    finally { setBusy(false); }
  }

  async function decryptRoundHistory() {
    setBusy(true);
    try {
      if (!account) throw new Error('Connect your wallet first.');
      if (!/^\d+$/.test(matchId) || BigInt(matchId) < 1n) throw new Error('Enter a valid match ID.');
      if (!matchInfo || (matchInfo.status !== 2n && matchInfo.status !== 3n) || !isPlayer) throw new Error('Join an active match before decrypting your private round history.');
      const resolvedRounds = matchInfo.status === 3n ? 5 : Number(matchInfo.currentRound - 1n);
      if (resolvedRounds < 1) { setRoundHistory([]); setRoundHistoryStatus('No rounds have been resolved yet. Your private round log will appear after round 1.'); return; }
      const contract = await getContract();
      const sdk = await getZamaClient(window.ethereum as Eip1193Provider);
      setRoundHistoryStatus('Decrypting your own action and round outcomes…');
      const rows = await Promise.all(Array.from({ length: resolvedRounds }, async (_, index) => {
        const round = index + 1;
        const handles = await Promise.all([contract.getMyAction(BigInt(matchId), round), contract.getMyRoundPoints(BigInt(matchId), round), contract.getMyRoundDamage(BigInt(matchId), round), contract.getMyRoundLootRoll(BigInt(matchId), round), contract.getMyRoundLootReward(BigInt(matchId), round)]);
        return { round, handles: handles.map(String) };
      }));
      const decrypted = await sdk.decryption.decryptValues(rows.flatMap((row) => row.handles).map((encryptedValue) => ({ encryptedValue, contractAddress: CONTRACT_ADDRESS })));
      const actionNames = ['Infiltrate', 'Steal', 'Sabotage', 'Scan', 'Evade', 'Extract'];
      const history = rows.map(({ round, handles }) => {
        const [actionHandle, pointsHandle, damageHandle, lootRollHandle, lootRewardHandle] = handles;
        const actionCode = decryptedValue(decrypted, actionHandle);
        const lootRoll = decryptedValue(decrypted, lootRollHandle);
        return { round, action: actionCode !== undefined && actionCode >= 0n && actionCode <= 5n ? actionNames[Number(actionCode)] : 'Unavailable', points: String(decryptedValue(decrypted, pointsHandle) ?? '—'), damage: String(decryptedValue(decrypted, damageHandle) ?? '—'), lootRoll: lootRoll === undefined ? '—' : String(lootRoll), lootReward: String(decryptedValue(decrypted, lootRewardHandle) ?? '—') };
      });
      setRoundHistory(history);
      setRoundHistoryStatus('Your private history for ' + history.length + ' resolved round(s). Only this connected player can decrypt these values.');
      setStatus('Private round history decrypted successfully.');
    } catch (error) { setRoundHistoryStatus(errorMessage(error)); setStatus('Round history decryption failed: ' + errorMessage(error)); }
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

  const leaderboard = (() => {
    const table = new Map<string, LeaderboardEntry>();
    const getEntry = (address: string) => {
      const key = address.toLowerCase();
      let entry = table.get(key);
      if (!entry) { entry = { address, wins: 0, draws: 0, matches: 0 }; table.set(key, entry); }
      return entry;
    };
    for (const match of competitionMatches) {
      if (match.winner < 1 || match.winner > 3) continue;
      const creator = getEntry(match.creator), opponent = getEntry(match.opponent);
      creator.matches += 1; opponent.matches += 1;
      if (match.winner === 1) creator.wins += 1;
      else if (match.winner === 2) opponent.wins += 1;
      else { creator.draws += 1; opponent.draws += 1; }
    }
    return [...table.values()].sort((a, b) => b.wins - a.wins || (b.wins / Math.max(1, b.matches)) - (a.wins / Math.max(1, a.matches)) || b.matches - a.matches || a.address.localeCompare(b.address));
  })();
  const visibleCompletedMatches = competitionMatches.slice(0, visibleCompletedCount);
  const statusLabel = !matchInfo ? 'Awaiting match' : matchInfo.status === 1n ? 'Waiting for rival' : matchInfo.status === 2n ? 'In progress' : matchInfo.status === 3n ? 'Match complete' : 'Unknown';
  const bothSubmitted = Boolean(matchInfo?.creatorSubmitted && matchInfo?.opponentSubmitted);
  const isPlayer = Boolean(account && matchInfo && (account.toLowerCase() === matchInfo.creator.toLowerCase() || account.toLowerCase() === matchInfo.opponent.toLowerCase()));
  const roleLabel = account && matchInfo ? account.toLowerCase() === matchInfo.creator.toLowerCase() ? 'CREATOR' : account.toLowerCase() === matchInfo.opponent.toLowerCase() ? 'CHALLENGER' : 'SPECTATOR' : 'WALLET NOT CONNECTED';
  const winnerLabel = publicWinner === 1 ? 'CREATOR WINS' : publicWinner === 2 ? 'CHALLENGER WINS' : publicWinner === 3 ? 'DRAW — EVEN MATCH' : '';
  const actionDetails: Record<string, string> = {
    '0': 'Advance your private Infiltrate mission.',
    '1': 'Attempt to steal a data shard.',
    '2': 'Deal 20 damage unless the rival Evades; catch Steal for 8 points.',
    '3': 'Pursue your private Scan mission.',
    '4': 'Avoid 20 damage if your rival chooses Sabotage.',
    '5': 'Convert a secured shard into points.',
  };

  return (
    <section className="wallet-panel command-panel">
      <div className="command-header">
        <div className="command-brand">
          <span className="command-emblem"><ShieldCheck size={22}/></span>
          <div><span className="kicker">VEILRUN // SECURE OPERATIONS</span><h2>Multiplayer command center</h2><p>Two operators. Five rounds. One public winner. Every move stays encrypted.</p></div>
        </div>
        <div className="command-header-actions">
          <span className={`command-network ${network === 'Sepolia' ? 'is-online' : ''}`}><i/>{network}</span>
          <button className="command-button command-sound-toggle" onClick={() => setSoundEnabled((enabled) => !enabled)} aria-pressed={soundEnabled} title={soundEnabled ? 'Mute interface sounds' : 'Enable interface sounds'}>{soundEnabled ? 'SOUND ON' : 'SOUND OFF'}</button>
          <button className="command-connect" onClick={connectWallet} disabled={busy}><Wallet size={15}/>{busy ? 'CONNECTING…' : account ? shortAddress(account) : 'CONNECT WALLET'}</button>
        </div>
      </div>

      <div className="command-toolbar">
        <label className="command-field"><span>MATCH ID</span><input value={matchId} onChange={(event) => { setMatchId(event.target.value.replace(/[^0-9]/g, '')); setMatchInfo(undefined); setPublicWinner(0); setShareUrl(''); setRoundHistory([]); setPrivateResult('Not decrypted yet. Only your wallet can request your private values.'); }} placeholder="Enter match ID" inputMode="numeric"/></label>
        <button className="command-button primary" onClick={createMatch} disabled={busy || !account}><Swords size={15}/> CREATE MATCH</button>
        <button className="command-button" onClick={() => joinMatch()} disabled={busy || !account || !matchId}>JOIN MATCH</button>
        <button className="command-button" onClick={() => refreshMatch().then(() => setStatus(`Match #${matchId} refreshed from Sepolia.`)).catch((error) => setStatus(errorMessage(error)))} disabled={busy || !account || !matchId}><RefreshCw size={14}/> SYNC</button>
        <button className="command-button" onClick={() => refreshLobby().catch((error) => setStatus(`Lobby refresh failed: ${errorMessage(error)}`))} disabled={busy || !account}>FIND OPEN MATCHES</button>
      </div>

      {shareUrl && <div className="command-invite"><div><span>INVITATION LINK</span><strong>{shareUrl}</strong></div><button className="command-button" onClick={copyShareLink} disabled={busy}><Copy size={14}/> COPY LINK</button></div>}

      {openMatches.length > 0 && <div className="command-lobby">
        <div className="command-section-label"><span>OPEN OPERATIONS</span><small>{openMatches.length} MATCHES AVAILABLE</small></div>
        <div className="command-lobby-grid">{openMatches.map((item) => <div className="command-lobby-card" key={item.id}>
          <div><small>OPERATION #{item.id}</small><strong>{shortAddress(item.creator)}</strong></div>
          <button className="command-button primary" onClick={() => joinMatch(item.id)} disabled={busy || !account || item.creator.toLowerCase() === account.toLowerCase()}>JOIN <span>↗</span></button>
          <button className="command-button" onClick={() => { setMatchId(item.id); updateMatchUrl(item.id); }} disabled={busy}>VIEW</button>
        </div>)}</div>
      </div>}

      <div className="command-matchboard">
        <div className="command-board-head">
          <div><span className="kicker">LIVE MATCH // SEPOLIA</span><h3>{matchInfo ? `OPERATION #${matchId.padStart(3, '0')}` : 'NO ACTIVE OPERATION'}</h3></div>
          <span className={`command-status-pill ${matchInfo?.status === 3n ? 'is-complete' : matchInfo?.status === 2n ? 'is-live' : ''}`}><i/>{statusLabel}</span>
        </div>
        <div className="command-rounds" aria-label="Match progress">
          {Array.from({ length: 5 }, (_, index) => {
            const round = index + 1;
            const resolved = Boolean(matchInfo && (matchInfo.status === 3n || matchInfo.currentRound > BigInt(round)));
            const current = Boolean(matchInfo && matchInfo.status === 2n && matchInfo.currentRound === BigInt(round));
            return <div key={round} className={`command-round ${resolved ? 'is-resolved' : ''} ${current ? 'is-current' : ''}`}><span>{String(round).padStart(2, '0')}</span><small>ROUND</small></div>;
          })}
        </div>
        <div className="command-players">
          <div className={`command-player ${roleLabel === 'CREATOR' ? 'is-you' : ''}`}>
            <div className="command-player-avatar creator-avatar">G</div>
            <div className="command-player-copy"><small>PLAYER 01 // CREATOR</small><strong>{matchInfo ? shortAddress(matchInfo.creator) : 'Awaiting creator'}</strong><span>{matchInfo?.creatorSubmitted ? 'ACTION SEALED' : matchInfo?.status === 2n ? 'AWAITING ACTION' : 'NOT IN MATCH'}</span></div>
            <div className={`command-player-state ${matchInfo?.creatorSubmitted ? 'is-ready' : ''}`}>{matchInfo?.creatorSubmitted ? <ShieldCheck size={18}/> : <Activity size={18}/>}</div>
          </div>
          <div className="command-versus">VS</div>
          <div className={`command-player ${roleLabel === 'CHALLENGER' ? 'is-you' : ''}`}>
            <div className="command-player-avatar rival-avatar">C</div>
            <div className="command-player-copy"><small>PLAYER 02 // CHALLENGER</small><strong>{matchInfo?.opponent && matchInfo.opponent !== '0x0000000000000000000000000000000000000000' ? shortAddress(matchInfo.opponent) : 'Waiting for opponent'}</strong><span>{matchInfo?.opponentSubmitted ? 'ACTION SEALED' : matchInfo?.status === 2n ? 'AWAITING ACTION' : 'NOT IN MATCH'}</span></div>
            <div className={`command-player-state ${matchInfo?.opponentSubmitted ? 'is-ready' : ''}`}>{matchInfo?.opponentSubmitted ? <ShieldCheck size={18}/> : <Activity size={18}/>}</div>
          </div>
        </div>
        <div className="command-board-foot"><span><i/> {isSyncing ? 'SYNCING BLOCKCHAIN STATE' : lastSynced ? `LAST SYNC ${lastSynced}` : 'WAITING FOR MATCH DATA'}</span><span>YOU ARE: {roleLabel}</span></div>
      </div>

      {matchInfo?.status === 3n && publicWinner > 0 && <div className="command-winner">
        <div className="command-winner-icon"><Trophy size={26}/></div>
        <div><span>OFFICIAL RESULT // VERIFIED ON-CHAIN</span><h3>{winnerLabel}</h3><p>Final totals were compared under FHE. Individual scores and private stats were not revealed.</p></div>
        <span className="command-verified"><ShieldCheck size={15}/> VERIFIED</span>
      </div>}
      {matchInfo?.status === 3n && publicWinner === 0 && <div className="command-pending-result"><span><Zap size={17}/> FINAL ROUND COMPLETE</span><p>The encrypted scores are ready. Either player can publish the winner using Zama's cryptographic decryption proof.</p><button className="command-button primary" onClick={() => { setBusy(true); publishWinner().catch((error) => setStatus(`Winner publication failed: ${errorMessage(error)}`)).finally(() => setBusy(false)); }} disabled={busy || !account || !isPlayer}>PUBLISH VERIFIED RESULT</button></div>}

      <div className="command-play-grid">
        <div className="command-action-zone">
          <div className="command-section-label"><span>01 // SELECT YOUR MOVE</span><small>ONLY YOU CAN SEE YOUR SELECTION</small></div>
          <div className="command-action-grid">
            {ACTIONS.map(([value, label], index) => <button key={value} className={`command-action-card ${action === value ? 'is-selected' : ''}`} onClick={() => { setAction(value); playSound('select'); }} disabled={busy || !isPlayer || matchInfo?.status !== 2n || (roleLabel === 'CREATOR' ? matchInfo?.creatorSubmitted : matchInfo?.opponentSubmitted)}>
              <span className="command-action-index">0{index + 1}</span><strong>{label}</strong><small>{actionDetails[value]}</small><span className="command-action-check">{action === value ? '✓' : '+'}</span>
            </button>)}
          </div>
          <div className="command-action-controls">
            <button className="command-button primary command-submit" onClick={submitEncryptedAction} disabled={busy || !account || !isPlayer || !matchInfo || matchInfo.status !== 2n || (roleLabel === 'CREATOR' ? matchInfo.creatorSubmitted : matchInfo.opponentSubmitted)}><LockKeyhole size={16}/>{busy ? 'PROCESSING…' : 'ENCRYPT & SEAL ACTION'}<span>→</span></button>
            <button className="command-button command-resolve" onClick={advanceRound} disabled={busy || !account || !isPlayer || !matchInfo || matchInfo.status !== 2n || !bothSubmitted}><Zap size={15}/> RESOLVE ROUND</button>
          </div>
          <p className="command-privacy-note"><LockKeyhole size={13}/> Your move is encrypted in your browser. Neither your opponent nor the contract can read it.</p>
        </div>
        <aside className="command-side-actions">
          <div className="command-section-label"><span>02 // PRIVATE INTEL</span><small>WALLET-ONLY DECRYPTION</small></div>
          <div className="command-private-card"><div className="command-private-icon"><LockKeyhole size={20}/></div><strong>Your stats stay yours.</strong><p>Decrypt your score, health, shards and mission bonus. These values are never shown to your opponent.</p><button className="command-button" onClick={decryptPrivateState} disabled={busy || !account || !isPlayer || !matchInfo || (matchInfo.status !== 2n && matchInfo.status !== 3n)}>DECRYPT MY STATS</button><button className="command-button command-history-button" onClick={decryptRoundHistory} disabled={busy || !account || !isPlayer || !matchInfo || (matchInfo.status !== 2n && matchInfo.status !== 3n)}>DECRYPT MY ROUND LOG</button>{privateResult && <div className="command-private-result">{privateResult}</div>}</div>
          <div className="command-rules"><span>WIN CONDITION</span><p>Highest final total wins, including the secret mission bonus. Equal totals produce a draw.</p><small>PUBLIC: WINNER ONLY · PRIVATE: ALL SCORES & STATS</small></div>
        </aside>
      </div>

      <section className="command-round-log">
        <div className="command-section-label"><span>03 // YOUR ROUND-BY-ROUND INTEL</span><small>PRIVATE TO YOUR WALLET</small></div>
        <p className="command-round-log-status">{roundHistoryStatus}</p>
        {roundHistory.length > 0 && <div className="command-round-log-grid">
          {roundHistory.map((item) => <article className="command-round-log-card" key={item.round}>
            <div className="command-round-log-heading"><strong>ROUND {String(item.round).padStart(2, '0')}</strong><span>{item.action}</span></div>
            <div className="command-round-log-stats">
              <div><small>POINTS</small><b>{item.points}</b></div><div><small>DAMAGE</small><b>{item.damage}</b></div>
              <div><small>LOOT ROLL</small><b>{item.lootRoll}</b></div><div><small>LOOT BONUS</small><b>{item.lootReward}</b></div>
            </div>
          </article>)}
        </div>}
      </section>

      <section className="command-competition">
        <div className="command-competition-heading">
          <div><span className="kicker">PUBLIC INTELLIGENCE // SEPOLIA</span><h3>THE COMPETITION BOARD</h3><p>Verified outcomes are public. Private round data stays encrypted.</p></div>
          <button className="command-button primary" onClick={loadCompetitionData} disabled={competitionBusy || !account}><RefreshCw size={14}/>{competitionBusy ? 'INDEXING…' : competitionLoaded ? 'REFRESH ARCHIVE' : 'LOAD ARCHIVE'}</button>
        </div>
        <p className="command-competition-status" aria-live="polite">{competitionStatus}</p>
        {competitionLoaded && <>
          <div className="command-competition-grid">
            <section className="command-leaderboard">
              <div className="command-section-label"><span><Trophy size={13}/> OPERATORS LEADERBOARD</span><small>{leaderboard.length} RANKED OPERATORS</small></div>
              {leaderboard.length === 0 ? <p className="command-empty">No verified results yet. A match enters the rankings after its Zama proof is published on-chain.</p> :
                <div className="command-leaderboard-list">{leaderboard.slice(0, 10).map((entry, index) => <article className="command-leaderboard-row" key={entry.address.toLowerCase()}>
                  <span className="command-rank">{String(index + 1).padStart(2, '0')}</span><div className="command-operator"><strong>{shortAddress(entry.address)}</strong><small>{entry.matches} MATCHES · {entry.draws} DRAWS</small></div>
                  <div className="command-record"><strong>{entry.wins} W</strong><small>{(entry.wins / Math.max(1, entry.matches) * 100).toFixed(1)}% WIN RATE</small></div>
                </article>)}</div>}
              <p className="command-board-footnote">Ranked by wins, then win rate, then matches played. Draws count as matches but not wins.</p>
            </section>
            <section className="command-completed">
              <div className="command-section-label"><span><Activity size={13}/> COMPLETED OPERATIONS</span><small>{competitionMatches.length} TOTAL</small></div>
              {competitionMatches.length === 0 ? <p className="command-empty">No completed matches found on this deployment.</p> :
                <div className="command-completed-list">{visibleCompletedMatches.map((match) => <article className="command-completed-card" key={match.id}>
                  <div className="command-completed-top"><strong>OPERATION #{match.id}</strong><span className={match.winner ? 'is-verified' : 'is-pending'}>{match.winner ? 'VERIFIED' : 'RESULT PENDING'}</span></div>
                  <div className="command-completed-players"><span>{shortAddress(match.creator)}</span><b>VS</b><span>{shortAddress(match.opponent)}</span></div>
                  <div className="command-completed-result">{match.winner === 1 ? 'CREATOR WINS' : match.winner === 2 ? 'CHALLENGER WINS' : match.winner === 3 ? 'DRAW' : 'AWAITING ZAMA PROOF'}</div>
                  <button className="command-button" onClick={() => { setMatchId(match.id); updateMatchUrl(match.id); void refreshMatch(match.id).catch((error) => setStatus(errorMessage(error))); }}>VIEW MATCH</button>
                </article>)}</div>}
              {competitionMatches.length > visibleCompletedCount && <button className="command-button command-load-more" onClick={() => setVisibleCompletedCount((count) => count + 10)}>LOAD 10 MORE MATCHES</button>}
            </section>
          </div>
          <p className="command-privacy-footnote"><LockKeyhole size={12}/> This board reads only match participants, completion status and the contract's public winner code. It never reads encrypted scores, actions, loot rolls or secret missions.</p>
        </>}
      </section>

      <div className={`command-activity ${busy ? 'is-busy' : ''}`} role="status" aria-live="polite"><span className="command-activity-icon">{busy ? <RefreshCw size={16}/> : <Activity size={16}/>}</span><div><small>OPERATIONS FEED</small><p>{status}</p></div></div>
      <div className="command-footer-note"><span>FHE ENCRYPTION ACTIVE</span><span> · </span><span>SEPOLIA TESTNET</span><span> · </span><span>MATCH IDS GENERATED ON-CHAIN</span></div>
    </section>
  );
}
