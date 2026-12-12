# VEILRUN contracts

This is an isolated Hardhat project so the Vite/React application and contract dependencies remain separate.

## Requirements and verification

- Node.js 20 or 22 LTS
- npm 10+

From this directory:

```bash
npm install
npm test
npm run compile
```

The Hardhat suite uses the FHEVM plugin's local mock environment. It covers match creation/joining, encrypted action submission, round progression, private scoring/state, and the encrypted winner/publication flow. A passing local suite does not replace a live Sepolia test with real wallets, the Zama SDK/Relayer, and the deployed contract.

## Game rules

VEILRUN is a two-player, five-round simultaneous-action game. The action codes are:

| Code | Action |
|---:|---|
| 0 | Infiltrate |
| 1 | Steal |
| 2 | Sabotage |
| 3 | Scan |
| 4 | Evade |
| 5 | Extract |

- Steal earns 10 points unless the rival sabotages.
- Sabotage earns 8 points when it catches a rival stealing.
- Extract earns 15 points when the player has a shard and is not sabotaged.
- A successful Steal secures an encrypted shard.
- Sabotage catching a Steal inflicts 20 encrypted damage; Evade avoids that damage.
- Each player receives a private encrypted objective. Completing it once grants a private +12 bonus.
- A private FHE random loot roll is generated during round resolution. A successful uncontested Steal can receive an additional private loot reward.
- Invalid action codes earn zero points.

## Match and winner lifecycle

1. `createMatch()` creates a waiting match and increments the on-chain match ID.
2. `joinMatch(matchId)` activates the match for a second wallet.
3. Both players submit encrypted action handles with authenticated input proofs.
4. `advanceRound(matchId)` is callable after both submissions. The contract resolves the encrypted state and advances the round.
5. After round five, the contract compares encrypted final totals and makes only the encrypted outcome publicly decryptable.
6. A client obtains the Zama decryption proof and calls `finalizeWinner`. The contract verifies the proof with `FHE.checkSignatures` before publishing winner code 1 (creator), 2 (opponent), or 3 (draw).

## Privacy and public metadata

Player actions, scores, health, shards, objectives, mission bonuses, round points, damage, loot rolls, and loot rewards remain encrypted and are ACL-scoped to the player who owns them (with contract access where needed for homomorphic computation).

Match IDs, participant addresses, round/status metadata, submission flags, transaction timing, and the finalized winner are public. The public archive and leaderboard must not read private handles.

## Current scope and limitations

This is an experimental Sepolia game, not an audited production contract. It implements the core five-round tactical loop and private scoring, not a full real-time facility map, movement simulation, persistent trap system, or elimination mechanic. Random loot is generated in encrypted form with FHEVM; do not describe the random roll itself as publicly revealed or independently inspectable.

## Deployment

```bash
npm run deploy:sepolia
```

The deployment script writes `deployments/sepolia.json`. Configure the frontend's `VITE_VEILRUN_CONTRACT_ADDRESS` with that address. Keep RPC URLs and deployer private keys out of source control.

## Official references

- https://docs.zama.org/protocol/solidity-guides/getting-started/overview
- https://docs.zama.org/protocol/solidity-guides/smart-contract/inputs
- https://docs.zama.org/protocol/solidity-guides/smart-contract/acl
- https://github.com/zama-ai/fhevm-hardhat-template
