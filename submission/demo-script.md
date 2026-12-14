# VEILRUN — three-minute human-presented demo

**Recording rule:** the pitch must be delivered by a real person. Do not use AI-generated voice or an AI avatar. Capture the actual deployed app and real Sepolia transactions.

## 0:00–0:20 — The problem

“Public blockchains expose every move. In a strategy game, that means your opponent can inspect your action, score, and resources before deciding what to do. That breaks simultaneous strategy. VEILRUN makes the game state confidential while keeping the final result verifiable.”

## 0:20–0:45 — Create and join

“VEILRUN is a two-player, five-round tactical duel. I connect the first wallet and create a match. The contract generates the match ID. I share the invite link, then join from a second wallet.”

Show wallet A creating and wallet B joining the same match.

## 0:45–1:25 — Sealed moves and encrypted resolution

“Each player chooses an action independently. The browser encrypts the action with the Zama SDK and submits an encrypted input plus its proof. The opponent cannot read the move. The contract waits for both submissions, then resolves the round over encrypted values.”

Show both players submitting and the round advancing. Repeat quickly or use a previously completed match if time is tight, but be explicit if using a recorded match.

## 1:25–1:55 — Private state

“Each player can decrypt their own score, health, shards, mission bonus, loot roll, and round history. These values are ACL-protected. Vault loot comes from Zama's on-chain encrypted random generator; the player can check their reward against the published tier table without exposing the roll to the opponent. Switching wallets changes which private state can be decrypted.”

Show wallet A's private log, then wallet B's private log. Do not show private values from A while presenting B's view.

## 1:55–2:25 — Verified winner

“After five rounds, the contract compares the encrypted totals. Only the winner code is made publicly decryptable. The client obtains a Zama decryption proof, and the contract verifies that proof before publishing the winner.”

Show the winner publication transaction and the verified result.

## 2:25–2:45 — Competition board

“The archive and leaderboard use only public match metadata and finalized winner codes. They show who played and who won, but never expose scores, actions, loot, or secret missions.”

Show the completed match and leaderboard.

## 2:45–3:00 — Close

“VEILRUN demonstrates a game mechanic that depends on confidentiality: simultaneous decisions with private state and a publicly verifiable winner. The source code, Sepolia contract, and live demo are linked in the submission.”
