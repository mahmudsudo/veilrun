# VEILRUN — Zama Season 5 submission brief

## Official application

- Application form: https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming
- Published deadline: December 14, 2026, 23:59 AOE (December 15, 2026, 12:59 WAT / Nigeria time).

## Project

VEILRUN is a two-player simultaneous-action tactical game on Ethereum Sepolia. It uses Zama FHEVM to keep each player's moves and game state encrypted while the match is played. The contract evaluates the encrypted state and publishes only the final winner after a Zama decryption proof is verified on-chain.

**The point of confidentiality:** if actions and scores were public before a round resolves, a player could adapt their move after seeing the opponent's choice or infer the opponent's strategy and private objective. VEILRUN seals both moves and computes the result without exposing them.

## Links to include in the application

- Source code: https://github.com/mahmudsudo/veilrun
- Contract: https://sepolia.etherscan.io/address/0x54dd9FEa2259E402c36A81b53d577b51AdBF8Bd8
- Live demo: https://veilrun.onrender.com/
- Demo video: **INSERT VIDEO URL**
- X introduction: **INSERT PUBLISHED X POST URL**

Do not submit until the live website URL has been opened in a private browser window and the complete game has been tested with two independent wallets.

## End-to-end demo flow

1. Open the deployed site and connect wallet A on Sepolia.
2. Create a match. Show that the contract generates the match ID.
3. Copy/share the invitation link.
4. Open the link in a second browser/device and connect wallet B.
5. Join the same match.
6. Show the six action choices. Both players select and seal an action without revealing it to the other player.
7. Resolve the round only after both submissions are confirmed. Repeat through all five rounds.
8. Show the private round log and private stats on wallet A, then switch to wallet B and show that B can decrypt only B's own private state.
9. Publish the final winner using the Zama decryption proof and show the verified winner on-chain.
10. Load the public competition board. Show that the completed match and winner appear, while scores, moves, loot, and secret missions remain private.

## What is confidential, and what is public

**Encrypted:** each player's submitted action; personal score and health; shard inventory; secret objective and completion; objective bonus; per-round points and damage; loot roll and loot reward.

**Public:** match ID; creator and opponent addresses; match status and round number; whether each player has submitted; transaction metadata/timing; final winner or draw after proof verification.

## Fairness and verification

- Each action is submitted as an encrypted input with an authenticated input proof, not as a plaintext action argument.
- Both actions must be submitted before a round can be resolved.
- The contract computes scoring and compares final totals over encrypted values.
- The contract accepts a public winner only after verifying the Zama decryption proof.
- Vault loot and private mission assignments use `FHE.randEuint8` in state-changing transactions; no client RNG or external oracle is used. The player decrypts their own roll and verifies the reward against the published 0–15 tier table. The roll itself remains private, so it is not independently inspectable by the public.
- Sabotage deals 20 encrypted damage to a rival who does not Evade; Evade is the explicit counter. Sabotage earns 8 points when it catches a Steal.
- ERC-7984 is not applicable because this version has no confidential token balances, wagers, transfers, or token-denominated prizes.

## Known prototype limitations

- Sepolia testnet prototype; not an audited production game.
- Two-player tactical loop, five rounds; not a full map/movement simulator.
- Wallet addresses, match lifecycle metadata, and transaction timing are public.
- The public leaderboard is based only on matches with a finalized on-chain winner. Completed matches awaiting proof publication appear as pending and are not counted in player records.
