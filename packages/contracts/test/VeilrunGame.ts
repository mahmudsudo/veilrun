import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers } from "ethers";
import * as hre from "hardhat";

async function deployGame(account: HardhatEthersSigner) {
  const factory = await hre.ethers.getContractFactory("VeilrunGame");
  const game = await factory.connect(account).deploy();
  await game.waitForDeployment();
  return game as unknown as ethers.Contract;
}

describe("VeilrunGame — confidential match foundation", function () {
  let game: ethers.Contract;
  let gameAddress: string;

  before(async function () {
    const [alice] = await hre.ethers.getSigners();
    game = await deployGame(alice);
    gameAddress = await game.getAddress();
    await hre.fhevm.assertCoprocessorInitialized(game, "VeilrunGame");
  });

  it("creates a waiting match and allows a second player to join", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait();

    const info = await game.getMatchInfo(1);
    expect(info.creator).to.equal(alice.address);
    expect(info.currentRound).to.equal(1);
    expect(info.status).to.equal(1);

    await (await game.connect(bob).joinMatch(1)).wait();
    const joined = await game.getMatchInfo(1);
    expect(joined.opponent).to.equal(bob.address);
    expect(joined.status).to.equal(2);
  });

  it("stores encrypted actions and advances only after both players submit", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    const inputA = hre.fhevm.createEncryptedInput(gameAddress, alice.address);
    inputA.add8(2);
    const encryptedA = await inputA.encrypt();
    await (await game.connect(alice).submitAction(1, encryptedA.handles[0], encryptedA.inputProof)).wait();

    await expect(game.advanceRound(1)).to.be.reverted;

    const inputB = hre.fhevm.createEncryptedInput(gameAddress, bob.address);
    inputB.add8(5);
    const encryptedB = await inputB.encrypt();
    await (await game.connect(bob).submitAction(1, encryptedB.handles[0], encryptedB.inputProof)).wait();

    const aliceHandle = await game.connect(alice).getMyAction(1, 1);
    const aliceAction = await hre.fhevm.userDecryptEuint(
      FhevmType.euint8,
      aliceHandle,
      gameAddress,
      alice as unknown as ethers.Signer,
    );
    expect(aliceAction).to.equal(2);

    await (await game.advanceRound(1)).wait();
    const info = await game.getMatchInfo(1);
    expect(info.currentRound).to.equal(2);
    expect(info.creatorSubmitted).to.equal(false);
    expect(info.opponentSubmitted).to.equal(false);
  });

  it("rejects a player who is not part of the match", async function () {
    const [alice, bob, mallory] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait();
    await (await game.connect(bob).joinMatch(2)).wait();

    const input = hre.fhevm.createEncryptedInput(gameAddress, mallory.address);
    input.add8(1);
    const encrypted = await input.encrypt();

    await expect(
      game.connect(mallory).submitAction(2, encrypted.handles[0], encrypted.inputProof),
    ).to.be.reverted;
  });

  async function submitEncryptedAction(matchId: number, player: HardhatEthersSigner, action: number) {
    const input = hre.fhevm.createEncryptedInput(gameAddress, player.address);
    input.add8(action);
    const encrypted = await input.encrypt();
    await (await game.connect(player).submitAction(matchId, encrypted.handles[0], encrypted.inputProof)).wait();
  }

  async function decryptScore(matchId: number, player: HardhatEthersSigner): Promise<bigint> {
    const handle = await game.connect(player).getMyScore(matchId);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint16,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  async function decryptHealth(matchId: number, player: HardhatEthersSigner): Promise<bigint> {
    const handle = await game.connect(player).getMyHealth(matchId);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint16,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  async function decryptRoundDamage(
    matchId: number,
    round: number,
    player: HardhatEthersSigner,
  ): Promise<bigint> {
    const handle = await game.connect(player).getMyRoundDamage(matchId, round);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint16,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  async function decryptLootRoll(
    matchId: number,
    round: number,
    player: HardhatEthersSigner,
  ): Promise<bigint> {
    const handle = await game.connect(player).getMyRoundLootRoll(matchId, round);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint8,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  async function decryptLootReward(
    matchId: number,
    round: number,
    player: HardhatEthersSigner,
  ): Promise<bigint> {
    const handle = await game.connect(player).getMyRoundLootReward(matchId, round);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint16,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  function expectedLootReward(roll: bigint): bigint {
    if (roll < 8n) return 5n;
    if (roll < 12n) return 10n;
    if (roll < 15n) return 20n;
    return 40n;
  }

  it("resolves steal versus sabotage without revealing either action", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 3
    await (await game.connect(bob).joinMatch(3)).wait();

    await submitEncryptedAction(3, alice, 1); // Steal
    await submitEncryptedAction(3, bob, 2); // Sabotage
    await (await game.connect(alice).advanceRound(3)).wait();

    expect(await decryptScore(3, alice)).to.equal(0n);
    expect(await decryptScore(3, bob)).to.equal(8n);

    const alicePointsHandle = await game.connect(alice).getMyRoundPoints(3, 1);
    const alicePoints = await hre.fhevm.userDecryptEuint(
      FhevmType.euint16,
      alicePointsHandle,
      gameAddress,
      alice as unknown as ethers.Signer,
    );
    expect(BigInt(alicePoints)).to.equal(0n);
  });

  it("awards encrypted steal and extraction points when not sabotaged", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 4
    await (await game.connect(bob).joinMatch(4)).wait();

    await submitEncryptedAction(4, alice, 1); // Steal
    await submitEncryptedAction(4, bob, 4); // Evade
    await (await game.advanceRound(4)).wait();
    const firstLoot = await decryptLootReward(4, 1, alice);
    expect(await decryptScore(4, alice)).to.equal(10n + firstLoot);

    // A second round verifies cumulative encrypted scoring and extraction rules.
    await submitEncryptedAction(4, alice, 5); // Extract
    await submitEncryptedAction(4, bob, 4); // Evade
    await (await game.advanceRound(4)).wait();
    expect(await decryptLootReward(4, 2, alice)).to.equal(0n);
    expect(await decryptScore(4, alice)).to.equal(25n + firstLoot);
    expect(await decryptScore(4, bob)).to.equal(0n);
  });

  it("gives zero points for an out-of-range encrypted action", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 5
    await (await game.connect(bob).joinMatch(5)).wait();

    await submitEncryptedAction(5, alice, 255);
    await submitEncryptedAction(5, bob, 4);
    await (await game.advanceRound(5)).wait();

    expect(await decryptScore(5, alice)).to.equal(0n);
    expect(await decryptScore(5, bob)).to.equal(0n);
  });

  it("applies encrypted sabotage damage while keeping health private", async function () {
    const [alice, bob, mallory] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 6
    await (await game.connect(bob).joinMatch(6)).wait();

    await submitEncryptedAction(6, alice, 1); // Steal
    await submitEncryptedAction(6, bob, 2); // Sabotage
    await (await game.connect(alice).advanceRound(6)).wait();

    expect(await decryptHealth(6, alice)).to.equal(80n);
    expect(await decryptHealth(6, bob)).to.equal(100n);
    expect(await decryptRoundDamage(6, 1, alice)).to.equal(20n);
    expect(await decryptRoundDamage(6, 1, bob)).to.equal(0n);
    await expect(game.connect(mallory).getMyHealth(6)).to.be.reverted;
  });

  it("makes Evade the counter to sabotage while exposed actions take private damage", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 7
    await (await game.connect(bob).joinMatch(7)).wait();

    // Infiltrate is exposed: Sabotage deals 20 encrypted damage.
    await submitEncryptedAction(7, alice, 0); // Infiltrate
    await submitEncryptedAction(7, bob, 2); // Sabotage
    await (await game.connect(alice).advanceRound(7)).wait();
    expect(await decryptHealth(7, alice)).to.equal(80n);
    expect(await decryptRoundDamage(7, 1, alice)).to.equal(20n);

    // Evade explicitly counters the next Sabotage.
    await submitEncryptedAction(7, alice, 4); // Evade
    await submitEncryptedAction(7, bob, 2); // Sabotage
    await (await game.connect(alice).advanceRound(7)).wait();
    expect(await decryptHealth(7, alice)).to.equal(80n);
    expect(await decryptRoundDamage(7, 2, alice)).to.equal(0n);
    expect(await decryptHealth(7, bob)).to.equal(100n);
  });


  it("awards confidential randomized vault loot only for an uncontested Steal", async function () {
    const [alice, bob, mallory] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 8
    await (await game.connect(bob).joinMatch(8)).wait();

    await submitEncryptedAction(8, alice, 1); // Steal
    await submitEncryptedAction(8, bob, 4); // Evade
    await (await game.advanceRound(8)).wait();

    const roll = await decryptLootRoll(8, 1, alice);
    const reward = await decryptLootReward(8, 1, alice);
    expect(roll >= 0n).to.equal(true);
    expect(roll < 16n).to.equal(true);
    expect(reward).to.equal(expectedLootReward(roll));
    expect(await decryptScore(8, alice)).to.equal(10n + reward);
    expect(await decryptLootReward(8, 1, bob)).to.equal(0n);
    await expect(game.connect(mallory).getMyRoundLootReward(8, 1)).to.be.reverted;
  });

  async function decryptObjective(matchId: number, player: HardhatEthersSigner): Promise<bigint> {
    const handle = await game.connect(player).getMySecretObjective(matchId);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint8,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  async function decryptObjectiveBonus(matchId: number, player: HardhatEthersSigner): Promise<bigint> {
    const handle = await game.connect(player).getMyObjectiveBonus(matchId);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint16,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  async function decryptTotalScore(matchId: number, player: HardhatEthersSigner): Promise<bigint> {
    const handle = await game.connect(player).getMyTotalScore(matchId);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint16,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  async function decryptShardCount(matchId: number, player: HardhatEthersSigner): Promise<bigint> {
    const handle = await game.connect(player).getMyShardCount(matchId);
    const clear = await hre.fhevm.userDecryptEuint(
      FhevmType.euint8,
      handle,
      gameAddress,
      player as unknown as ethers.Signer,
    );
    return BigInt(clear);
  }

  it("does not award loot when a Steal is caught by Sabotage", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 9
    await (await game.connect(bob).joinMatch(9)).wait();

    await submitEncryptedAction(9, alice, 1); // Steal
    await submitEncryptedAction(9, bob, 2); // Sabotage
    await (await game.advanceRound(9)).wait();

    expect(await decryptLootReward(9, 1, alice)).to.equal(0n);
    expect(await decryptScore(9, alice)).to.equal(0n);
    expect(await decryptScore(9, bob)).to.equal(8n);
  });

  it("assigns private secret objectives and gates extraction on encrypted shard inventory", async function () {
    const [alice, bob, mallory] = await hre.ethers.getSigners();
    await (await game.connect(alice).createMatch()).wait(); // match 10
    await (await game.connect(bob).joinMatch(10)).wait();

    const aliceObjective = await decryptObjective(10, alice);
    const bobObjective = await decryptObjective(10, bob);
    expect(aliceObjective >= 0n && aliceObjective < 4n).to.equal(true);
    expect(bobObjective >= 0n && bobObjective < 4n).to.equal(true);
    await expect(game.connect(mallory).getMySecretObjective(10)).to.be.reverted;

    await submitEncryptedAction(10, alice, 5); // Extract without a shard
    await submitEncryptedAction(10, bob, 4); // Evade
    await (await game.advanceRound(10)).wait();
    expect(await decryptScore(10, alice)).to.equal(0n);
    expect(await decryptShardCount(10, alice)).to.equal(0n);

    await submitEncryptedAction(10, alice, 1); // Successful Steal
    await submitEncryptedAction(10, bob, 4);
    await (await game.advanceRound(10)).wait();
    expect(await decryptShardCount(10, alice)).to.equal(1n);

    await submitEncryptedAction(10, alice, 5); // Now eligible to extract
    await submitEncryptedAction(10, bob, 4);
    await (await game.advanceRound(10)).wait();
    expect(await decryptScore(10, alice)).to.be.greaterThan(24n);
    const missionBonus = await decryptObjectiveBonus(10, alice);
    expect(missionBonus === 0n || missionBonus === 12n).to.equal(true);
    expect(await decryptTotalScore(10, alice)).to.equal(await decryptScore(10, alice) + missionBonus);
  });


  it("publishes only the verified winner while keeping both final totals private", async function () {
    const [alice, bob] = await hre.ethers.getSigners();
    const matchId = Number(await game.nextMatchId());
    await (await game.connect(alice).createMatch()).wait();
    await (await game.connect(bob).joinMatch(matchId)).wait();

    for (let round = 0; round < 5; round++) {
      await submitEncryptedAction(matchId, alice, round % 2 === 0 ? 1 : 4);
      await submitEncryptedAction(matchId, bob, round % 2 === 0 ? 4 : 2);
      await (await game.connect(alice).advanceRound(matchId)).wait();
    }

    const creatorTotal = await decryptTotalScore(matchId, alice);
    const opponentTotal = await decryptTotalScore(matchId, bob);
    const expectedWinner = creatorTotal > opponentTotal ? 1 : opponentTotal > creatorTotal ? 2 : 3;

    const handle = String(await game.getWinnerHandle(matchId));
    const publicResult = await hre.fhevm.publicDecrypt([handle]);
    const clearWinner = Number(publicResult.clearValues[handle]);
    expect(clearWinner).to.equal(expectedWinner);

    const forgedWinner = clearWinner === 1 ? 2 : 1;
    await expect(game.connect(bob).finalizeWinner(
      matchId,
      forgedWinner,
      publicResult.decryptionProof,
    )).to.be.reverted;

    await (await game.connect(bob).finalizeWinner(
      matchId,
      clearWinner,
      publicResult.decryptionProof,
    )).wait();

    expect(await game.winner(matchId)).to.equal(expectedWinner);
    await expect(game.connect(alice).finalizeWinner(
      matchId,
      clearWinner,
      publicResult.decryptionProof,
    )).to.be.reverted;
  });


});
