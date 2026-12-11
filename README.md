# VEILRUN

VEILRUN is a simultaneous-action confidential tactical game prototype built with React, TypeScript, Solidity and Zama FHEVM.

## Current boundaries

- The Solidity coordinator is a two-player FHE match. Actions, score, health, random loot, secret objectives and shard inventory are represented with encrypted values.
- The browser wallet lobby supports Sepolia wallet connection and public match creation/joining. Encrypted action input submission and user decryption through the Zama Relayer SDK are not yet wired into the browser.
- The four-operator squad mode is a local rules preview only. It does not settle a four-player game on-chain or use FHE.

See `packages/contracts/README.md` for contract setup and `submission/` for demo and release preparation notes.


## Sepolia deployment and confidential browser play

The on-chain game is a two-player FHEVM match. The four-operator preview is a local sandbox only.

1. Install the frontend dependencies with `npm install` (the browser uses `@zama-fhe/sdk` and `ethers`).
2. Copy `packages/contracts/.env.example` to `packages/contracts/.env`, set `SEPOLIA_RPC_URL` and a funded Sepolia `PRIVATE_KEY`, then run `cd packages/contracts && npm install && npm test && npm run compile && npm run deploy:sepolia`.
3. The deployment script writes `packages/contracts/deployments/sepolia.json`. Copy its address into the project-root `.env` as `VITE_VEILRUN_CONTRACT_ADDRESS=0x...`.
4. From the project root run `npm run dev`, connect a Sepolia wallet, create a match, and share its ID with the second player. The second player joins using that ID.
5. Each player independently chooses and encrypts an action, then submits it. Once both submissions are recorded, either player can resolve the round. Repeat for five rounds.
6. Each player can request decryption of their own score, health, shard count, and objective bonus. The other player's private values are not exposed by the UI.

The browser encrypts `euint8` actions through the Zama SDK and submits the ciphertext handle plus `inputProof`; plaintext action codes are not sent as transaction calldata. Sepolia deployment and real FHE operations still require a funded wallet, valid RPC access, and confirmation on the live test network. Local Hardhat tests use the mock FHEVM environment and are not proof of live-network behavior.
