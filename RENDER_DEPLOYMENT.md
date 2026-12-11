# Deploy VEILRUN to Render

VEILRUN's browser application is a Vite static site. The Solidity contract is already deployed separately to Ethereum Sepolia; Render only builds and serves the frontend.

## Deploy with the Blueprint

1. Push this repository, including `render.yaml`, to GitHub.
2. In Render, choose **New + → Blueprint** and connect the repository.
3. Render reads `render.yaml` and creates the `veilrun` Static Site.
4. Wait for the first build to finish, then open the generated `onrender.com` URL.

The Blueprint uses:

- Build command: `npm install && npm run build`
- Publish directory: `dist`
- `VITE_VEILRUN_CONTRACT_ADDRESS`: `0x9b3673260606376f62982313B4538D650DFCE768`

The contract address is public blockchain data. It is safe to include in a frontend build. Never put a wallet private key, seed phrase, RPC credential, or other secret in a `VITE_` variable: Vite embeds these values in browser assets.

## Manual Static Site setup

If you do not use Blueprint, create a **Static Site** in Render and set:

| Setting | Value |
|---|---|
| Root Directory | *(leave blank; repository root)* |
| Build Command | `npm install && npm run build` |
| Publish Directory | `dist` |

Add the environment variable `VITE_VEILRUN_CONTRACT_ADDRESS` with the deployed Sepolia address above. Trigger a new deploy after changing build-time environment variables.

## Network and wallet checks

- Open the site with a browser wallet installed.
- Switch the wallet to **Ethereum Sepolia** (chain ID `11155111`).
- Connect using a wallet funded with Sepolia test ETH for transaction gas.
- The frontend is a static site; no Render web service, persistent disk, or backend secret is required for this deployment.
- The contract remains a two-player on-chain game. The local multiplayer sandbox does not change the deployed contract's player limit.

## Updating the contract address

If the contract is redeployed, update `VITE_VEILRUN_CONTRACT_ADDRESS` in `render.yaml` (or the Render dashboard environment settings), commit the change, and redeploy. Vite reads `VITE_` variables at build time, so changing the value requires a new build.
