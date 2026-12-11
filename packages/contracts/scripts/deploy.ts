import { ethers } from 'hardhat';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error('No deployer configured. Set PRIVATE_KEY in packages/contracts/.env.');
  console.log(`Deploying VeilrunGame with ${deployer.address}`);
  const factory = await ethers.getContractFactory('VeilrunGame');
  const game = await factory.deploy();
  await game.waitForDeployment();
  const address = await game.getAddress();
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 11155111n) throw new Error(`Refusing to save deployment for unexpected chain ${network.chainId}.`);
  const deployment = { network: 'sepolia', chainId: Number(network.chainId), address, deployer: deployer.address, transactionHash: game.deploymentTransaction()?.hash ?? null };
  const outputDir = resolve(__dirname, '../deployments');
  await mkdir(outputDir, { recursive: true });
  await writeFile(resolve(outputDir, 'sepolia.json'), `${JSON.stringify(deployment, null, 2)}\n`, { flag: 'w' });
  console.log(`VeilrunGame deployed at: ${address}`);
  console.log(`Explorer: https://sepolia.etherscan.io/address/${address}`);
  console.log('Deployment saved to packages/contracts/deployments/sepolia.json.');
  console.log(`Set VITE_VEILRUN_CONTRACT_ADDRESS=${address} in the project root .env file.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
