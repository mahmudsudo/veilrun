# VEILRUN — X thread draft

**Post 1**

Introducing VEILRUN: a confidential tactical game built with Zama FHEVM.

Two players. Five rounds. Sealed moves. Private scores. One publicly verifiable winner.

Because strategy games should not reveal your next move before it resolves. 🧵

**Post 2**

On a transparent chain, every move is visible. That lets opponents inspect actions and game state before making their own decision.

VEILRUN encrypts each player's action in the browser and submits the ciphertext with its input proof. The contract resolves both moves without exposing either one.

**Post 3**

The private state goes beyond actions: scores, health, shards, secret objectives, mission bonuses, round points, damage, and loot outcomes stay encrypted and player-scoped. Vault loot uses Zama's on-chain encrypted randomness; each player can verify their own reward without revealing the roll to their rival.

Each player can decrypt their own stats and round history.

**Post 4**

After five rounds, the contract compares the encrypted totals. Only the winner code is made publicly decryptable.

A Zama decryption proof is checked on-chain before the winner is published. The public competition board shows verified outcomes, not private gameplay data.

**Post 5**

Built with React, TypeScript, Solidity, Hardhat, ethers, and the Zama FHE SDK. Deployed to Ethereum Sepolia.

Try the live game: https://veilrun.onrender.com
Contract: https://sepolia.etherscan.io/address/0x54dd9FEa2259E402c36A81b53d577b51AdBF8Bd8
Code: https://github.com/mahmudsudo/veilrun

#Zama #FHE #ConfidentialComputing #Web3Gaming
