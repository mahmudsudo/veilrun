# VEILRUN — final submission checklist

## Required by Zama Season 5

- [ ] Submit through the [official Season 5 application form](https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming) by December 14, 2026, 23:59 AOE (December 15, 2026, 12:59 WAT).

- [ ] Working game with smart contract and frontend deployed on Sepolia.
- [ ] Live demo website opens successfully in a private/incognito browser: https://veilrun.onrender.com/
- [ ] Full two-wallet match completed end-to-end on the deployed site.
- [ ] Clear documentation (root README and contract README reviewed).
- [ ] Three-minute video pitch recorded and presented by a real person.
- [ ] X thread/article published introducing the project.
- [ ] Official application form submitted before the deadline.
- [ ] Save confirmation or submission receipt.

## Technical release checks

- [ ] Merge the completed-match/leaderboard PR after reviewing its CI/build status.
- [ ] Run root `npm ci && npm run build && npm test`.
- [ ] Run `cd packages/contracts && npm ci && npm test && npm run compile`.
- [ ] Confirm Render deploy completed and the deployed frontend contains the latest commit.
- [ ] Confirm Render serves COOP: `same-origin` and COEP: `require-corp` headers.
- [ ] Confirm Render's `VITE_VEILRUN_CONTRACT_ADDRESS` equals the deployed Sepolia address.
- [ ] Confirm the contract address and transaction on Sepolia Etherscan.
- [ ] If the sabotage/Evade gameplay update is merged and deployed, update the app's contract address and re-run the full two-wallet match before submitting.
- [ ] Confirm the Zama encrypted random loot roll is generated during `advanceRound`, and each player can decrypt and verify their own reward against the published tier table.
- [ ] ERC-7984: mark not applicable for this version because it has no token balances, wagers, transfers, or token-denominated prizes.
- [ ] Test create/join with two distinct wallets and devices/browsers.
- [ ] Play and resolve all five rounds; confirm both players can decrypt their own private stats and round log.
- [ ] Confirm winner proof publication succeeds and the result is visible on-chain.
- [ ] Confirm completed match appears in the archive and leaderboard after refresh.
- [ ] Confirm pending/unpublished winner results are excluded from rankings.
- [ ] Confirm no private score/action/mission appears in public UI, logs, X posts, or video.
- [ ] Record the exact live demo URL and paste it into the application and project README.
- [ ] Remove test wallet balances/private keys and personal information from screen recordings. Never show seed phrases or private keys.

## Submission links

- Source: https://github.com/mahmudsudo/veilrun
- Contract: https://sepolia.etherscan.io/address/0x54dd9FEa2259E402c36A81b53d577b51AdBF8Bd8
- Live demo: **FILL IN AFTER VERIFYING**
- Video: **FILL IN**
- X post: **FILL IN**
- Application confirmation: **FILL IN**
