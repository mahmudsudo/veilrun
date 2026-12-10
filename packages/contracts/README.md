# VEILRUN contracts

This is an isolated Hardhat 2 project so the existing Vite/React application and its dependencies remain unchanged.

## Requirements

- Node.js 20 or 22 LTS (Node 22 is suitable)
- npm 10+

## Install and verify

From this directory:

```bash
npm install
npm test
npm run compile
```

The test suite uses the FHEVM Hardhat plugin's local mock environment. It verifies encrypted input submission and the match lifecycle; this is not a substitute for a Sepolia test with real FHE encryption.

## Current contract scope

Patch 002 establishes match creation, joining, encrypted action submission, player-scoped access to a player's own action, and a five-round lifecycle. Patch 003 adds encrypted action comparisons and private scoring. Patch 006 adds per-player encrypted secret objectives (Infiltrate, successful Steal, successful Sabotage, or Scan), a one-time private +12 mission bonus included in `getMyTotalScore`, encrypted shard inventory, and encrypted extraction eligibility. Extract scores only when the player already has at least one shard and is not sabotaged. Patch 005 adds encrypted random vault rolls (0-15) and private loot bonuses: successful uncontested Steals receive +5 for rolls 0-7, +10 for 8-11, +20 for 12-14, or +40 for 15. The roll and reward are only decryptable by the player who earned them. Random generation uses `FHE.randEuint8(16)` during round resolution; it must run in a transaction, not an `eth_call`. Patch 004 adds an encrypted 100-point health pool per player: choosing Steal while the opponent chooses Sabotage inflicts 20 encrypted damage; choosing Evade avoids this damage. Health and per-round damage are only decryptable by the player concerned. Action codes are `0` Infiltrate, `1` Steal, `2` Sabotage, `3` Scan, `4` Evade, and `5` Extract. Steal earns 10 points unless the rival sabotages; Sabotage earns 8 points when it catches a rival stealing; Extract earns 15 points unless the rival sabotages. Other valid actions earn zero. Encrypted action values outside 0-5 earn zero points for their submitter. Scores and per-round points are encrypted and only the corresponding player is granted decryption permission.

The current scoring rules are a small, testable foundation for the game. They are not yet the complete facility-map, movement, persistent trap-placement, or full extraction simulation. Shard inventory and extraction eligibility are now represented confidentially, but extraction does not yet move an operator across a simulated map. Health is currently a private score-like resource and reaching zero does not yet eliminate a player.

## Security notes

- Action values are accepted as `externalEuint8` plus the FHEVM input proof; there is no plaintext action parameter.
- The contract receives persistent ACL permission for later homomorphic computation.
- Only the submitting player receives direct ACL permission for their action handle.
- Match participants, round number, and submission timing remain public metadata. Transaction timing and player identity are not hidden by this contract.
- Do not treat the current lifecycle as production-ready game logic. Later patches will add encrypted action validation, simultaneous resolution, anti-stalling rules, and score handling.

## Official references

- https://docs.zama.org/protocol/solidity-guides/getting-started/overview
- https://docs.zama.org/protocol/solidity-guides/smart-contract/inputs
- https://docs.zama.org/protocol/solidity-guides/smart-contract/acl
- https://github.com/zama-ai/fhevm-hardhat-template
