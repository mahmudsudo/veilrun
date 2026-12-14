# VEILRUN

**VEILRUN is a two-player confidential tactical game on Sepolia.** Both players choose actions without revealing them to the opponent. Zama FHEVM evaluates the encrypted actions and scores, and the game publishes only the final winner (with a verifiable decryption proof).

## Disclaimer

This project is not audited, endorsed or operated by Zama. Use at your own risk.

- **Frontend:** React 19, TypeScript, Vite, ethers v6, Zama FHE SDK
- **Contracts:** Solidity 0.8.28, Hardhat, Zama FHEVM
- **Network:** Ethereum Sepolia (chain ID 11155111)
- **Deployed contract:** [0x54dd9FEa2259E402c36A81b53d577b51AdBF8Bd8](https://sepolia.etherscan.io/address/0x54dd9FEa2259E402c36A81b53d577b51AdBF8Bd8)
- **Live frontend:** https://veilrun.onrender.com/

## How a match works

1. Player 1 connects a Sepolia wallet and creates a match. The contract generates the match ID.
2. Player 1 shares the match link/ID. Player 2 connects a different wallet and joins.
3. Each player independently chooses one of six actions. The browser encrypts the action with the Zama SDK and submits the ciphertext handle plus input proof; the action is not sent as plaintext calldata.
4. Once both players have sealed an action, either player can resolve the round. The contract evaluates the encrypted actions and updates encrypted player state.
5. The players repeat the process for five rounds.
6. At the end, the contract compares encrypted totals, including private mission bonuses. Only an encrypted winner code is made publicly decryptable. A Zama decryption proof is checked on-chain before the public winner is finalized.
7. Each player can separately decrypt their own private stats and round-by-round results. Those values are not exposed to the opponent or the public competition board.

## Tactical actions and counterplay

- **Infiltrate** and **Scan** can complete the matching private mission; the mission assignment is encrypted and unique to each player.
- **Steal** earns 10 base points and secures a shard unless the rival chooses Sabotage.
- **Sabotage** deals 20 encrypted damage to a rival who does not Evade. It also earns 8 points when it catches a Steal.
- **Evade** is the explicit counter to Sabotage and prevents its damage.
- **Extract** earns 15 points when the player has a shard and the rival is not sabotaging.
- A completed private mission grants a one-time +12 bonus. Scores, health, inventory, mission state, and round outcomes remain encrypted.

## Randomness and fairness

Vault loot and private mission assignments use Zama FHEVM's on-chain encrypted random-number generator inside state-changing transactions. No browser RNG or external randomness oracle determines these values. Loot uses a bounded 0–15 roll: 0–7 grants +5, 8–11 grants +10, 12–14 grants +20, and 15 grants +40. The player can decrypt their own roll and verify the reward against this fixed table; the opponent and public archive do not receive the roll. Zama's encrypted computation keeps the random value private while the contract computes the corresponding reward. See the [Zama random-number guide](https://docs.zama.org/protocol/solidity-guides/smart-contract/operations/random).

## ERC-7984 confidential tokens

ERC-7984 is not applicable to the current VEILRUN prototype: the game has no token-denominated wagers, balances, transfers, or prize pool. Adding a token solely to claim ERC-7984 support would introduce an unnecessary asset and security surface. The game uses encrypted FHEVM state directly for its core mechanics.

## Confidentiality model

**Private per player:** submitted action, score, health, shard inventory, secret objective, objective completion and bonus, round points, damage, random loot roll, and loot reward.

**Public match metadata:** match ID, creator/opponent addresses, match status, round number, whether each player has submitted, transaction timing, and the finalized winner/draw.

The completed-match archive and leaderboard read only participant addresses, match status, and the public winner code. They do not decrypt or query private gameplay handles.

VEILRUN is a testnet prototype, not an audited production game. Wallet addresses and transaction metadata remain public. The contract and FHE operations must be tested against the live Sepolia deployment; local mock-FHE tests alone are not evidence of live-network correctness.

## Local development

### Frontend

From the repository root:

```bash
npm install
npm run build
npm test
npm run dev
```

Set the deployed contract address in the root `.env`:

```dotenv
VITE_VEILRUN_CONTRACT_ADDRESS=0x54dd9FEa2259E402c36A81b53d577b51AdBF8Bd8
```

### Smart contracts

From `packages/contracts`:

```bash
npm install
npm test
npm run compile
```

For a new deployment, configure `SEPOLIA_RPC_URL` and a funded Sepolia `PRIVATE_KEY` in `packages/contracts/.env`, then run `npm run deploy:sepolia`. Update the frontend environment variable and Render configuration if the contract address changes.

## Deployment

Render builds the frontend with `npm install && npm run build` and publishes `dist`. The Render configuration sets COOP/COEP headers required for browser isolation and the Zama WASM worker. Verify these headers and complete a full two-wallet, five-round match after each production deployment.

## Submission materials

See [submission/README.md](submission/README.md), [the three-minute demo script](submission/demo-script.md), [the X thread draft](submission/x-thread.md), and [the final checklist](submission/final-checklist.md).
