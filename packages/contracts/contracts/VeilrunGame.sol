// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.28;

import { FHE, ebool, euint8, euint16, externalEuint8 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title VEILRUN confidential match coordinator
/// @notice Stores private player actions and resolves each round without revealing them.
/// @dev Patch 005 adds confidential random vault loot and player-private rewards.
contract VeilrunGame is ZamaEthereumConfig {
    uint8 public constant MAX_ROUNDS = 5;

    // Encrypted action codes submitted by clients:
    // 0 Infiltrate, 1 Steal, 2 Sabotage, 3 Scan, 4 Evade, 5 Extract.
    uint8 public constant ACTION_INFILTRATE = 0;
    uint8 public constant ACTION_STEAL = 1;
    uint8 public constant ACTION_SABOTAGE = 2;
    uint8 public constant ACTION_SCAN = 3;
    uint8 public constant ACTION_EVADE = 4;
    uint8 public constant ACTION_EXTRACT = 5;

    enum MatchStatus {
        None,
        WaitingForOpponent,
        Active,
        Resolved
    }

    struct MatchInfo {
        address creator;
        address opponent;
        uint8 currentRound;
        MatchStatus status;
        bool creatorSubmitted;
        bool opponentSubmitted;
    }

    uint256 public nextMatchId = 1;
    mapping(uint256 => MatchInfo) private _matches;
    mapping(uint256 => mapping(address => mapping(uint8 => euint8))) private _actions;
    mapping(uint256 => mapping(address => euint16)) private _scores;
    mapping(uint256 => mapping(address => euint16)) private _totalScores;
    mapping(uint256 => mapping(address => euint16)) private _health;
    mapping(uint256 => mapping(address => mapping(uint8 => euint16))) private _roundPoints;
    mapping(uint256 => mapping(address => mapping(uint8 => euint16))) private _roundDamage;
    mapping(uint256 => mapping(address => mapping(uint8 => euint8))) private _roundLootRoll;
    mapping(uint256 => mapping(address => mapping(uint8 => euint16))) private _roundLootReward;
    mapping(uint256 => mapping(address => euint8)) private _secretObjectives;
    mapping(uint256 => mapping(address => euint16)) private _objectiveBonus;
    mapping(uint256 => mapping(address => ebool)) private _objectiveCompleted;
    mapping(uint256 => mapping(address => euint8)) private _shards;
    mapping(uint256 => euint8) private _winnerResult;
    mapping(uint256 => uint8) public winner; // 0 pending, 1 creator, 2 opponent, 3 draw

    event MatchCreated(uint256 indexed matchId, address indexed creator);
    event PlayerJoined(uint256 indexed matchId, address indexed opponent);
    event ActionSubmitted(uint256 indexed matchId, uint8 indexed round, address indexed player);
    event RoundAdvanced(uint256 indexed matchId, uint8 newRound);
    event RoundResolved(uint256 indexed matchId, uint8 indexed round);
    event MatchResolved(uint256 indexed matchId);
    event WinnerRevealed(uint256 indexed matchId, uint8 indexed winner);

    error MatchNotFound();
    error InvalidMatchStatus();
    error NotMatchPlayer();
    error AlreadySubmitted();
    error RoundNotReady();
    error CannotJoinOwnMatch();

    function createMatch() external returns (uint256 matchId) {
        matchId = nextMatchId++;
        _matches[matchId] = MatchInfo({
            creator: msg.sender,
            opponent: address(0),
            currentRound: 1,
            status: MatchStatus.WaitingForOpponent,
            creatorSubmitted: false,
            opponentSubmitted: false
        });
        euint16 initialScore = FHE.asEuint16(0);
        _scores[matchId][msg.sender] = initialScore;
        _totalScores[matchId][msg.sender] = initialScore;
        FHE.allowThis(initialScore);
        FHE.allow(initialScore, msg.sender);
        _initializeHealth(matchId, msg.sender);
        _initializeSecretMission(matchId, msg.sender);
        emit MatchCreated(matchId, msg.sender);
    }

    function joinMatch(uint256 matchId) external {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (game.status != MatchStatus.WaitingForOpponent) revert InvalidMatchStatus();
        if (msg.sender == game.creator) revert CannotJoinOwnMatch();

        game.opponent = msg.sender;
        game.status = MatchStatus.Active;
        euint16 initialScore = FHE.asEuint16(0);
        _scores[matchId][msg.sender] = initialScore;
        _totalScores[matchId][msg.sender] = initialScore;
        FHE.allowThis(initialScore);
        FHE.allow(initialScore, msg.sender);
        _initializeHealth(matchId, msg.sender);
        _initializeSecretMission(matchId, msg.sender);
        emit PlayerJoined(matchId, msg.sender);
    }

    /// @notice Submit a private action for the current round.
    /// @dev The action is accepted as an authenticated encrypted input, never as plaintext calldata.
    function submitAction(
        uint256 matchId,
        externalEuint8 encryptedAction,
        bytes calldata inputProof
    ) external {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (game.status != MatchStatus.Active) revert InvalidMatchStatus();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();

        bool isCreator = msg.sender == game.creator;
        if ((isCreator && game.creatorSubmitted) || (!isCreator && game.opponentSubmitted)) {
            revert AlreadySubmitted();
        }

        euint8 action = FHE.fromExternal(encryptedAction, inputProof);
        _actions[matchId][msg.sender][game.currentRound] = action;

        // The contract needs persistent permission to use this ciphertext in later rounds.
        // The submitting player receives access to their own action only.
        FHE.allowThis(action);
        FHE.allow(action, msg.sender);

        if (isCreator) {
            game.creatorSubmitted = true;
        } else {
            game.opponentSubmitted = true;
        }

        emit ActionSubmitted(matchId, game.currentRound, msg.sender);
    }

    /// @notice Resolve both encrypted actions and advance once both players have submitted.
    /// @dev Scores and round points remain encrypted and are decryptable only by their owner.
    function advanceRound(uint256 matchId) external {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (game.status != MatchStatus.Active) revert InvalidMatchStatus();
        if (!game.creatorSubmitted || !game.opponentSubmitted) revert RoundNotReady();

        _resolveRound(matchId, game);

        if (game.currentRound == MAX_ROUNDS) {
            game.status = MatchStatus.Resolved;
            // Compare encrypted final totals, including each private mission bonus.
            // Only the outcome is made publicly decryptable; neither score is revealed.
            ebool creatorLeads = FHE.gt(_totalScores[matchId][game.creator], _totalScores[matchId][game.opponent]);
            ebool opponentLeads = FHE.gt(_totalScores[matchId][game.opponent], _totalScores[matchId][game.creator]);
            euint8 outcome = FHE.select(creatorLeads, FHE.asEuint8(1),
                FHE.select(opponentLeads, FHE.asEuint8(2), FHE.asEuint8(3)));
            _winnerResult[matchId] = outcome;
            FHE.allowThis(outcome);
            FHE.makePubliclyDecryptable(outcome);
            emit MatchResolved(matchId);
            return;
        }

        game.currentRound += 1;
        game.creatorSubmitted = false;
        game.opponentSubmitted = false;
        emit RoundAdvanced(matchId, game.currentRound);
    }


    /// @notice Return the publicly-decryptable encrypted winner code after the final round.
    /// @dev 1 = creator, 2 = opponent, 3 = draw. Individual scores remain private.
    function getWinnerHandle(uint256 matchId) external view returns (euint8) {
        if (_matches[matchId].status != MatchStatus.Resolved) revert InvalidMatchStatus();
        return _winnerResult[matchId];
    }

    /// @notice Publish the winner after verifying Zama's KMS decryption proof.
    /// @dev Anyone may relay the result; authenticity comes from FHE.checkSignatures.
    function finalizeWinner(uint256 matchId, uint8 clearWinner, bytes calldata decryptionProof) external {
        if (_matches[matchId].status != MatchStatus.Resolved) revert InvalidMatchStatus();
        if (winner[matchId] != 0) revert InvalidMatchStatus();
        if (clearWinner < 1 || clearWinner > 3) revert InvalidMatchStatus();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_winnerResult[matchId]);
        FHE.checkSignatures(handles, abi.encode(clearWinner), decryptionProof);
        winner[matchId] = clearWinner;
        emit WinnerRevealed(matchId, clearWinner);
    }
    /// @dev Computes scoring entirely over ciphertexts. Invalid action codes (6-255)
    ///      produce zero points for that player and are never revealed.
    function _resolveRound(uint256 matchId, MatchInfo storage game) private {
        uint8 round = game.currentRound;
        euint8 creatorAction = _actions[matchId][game.creator][round];
        euint8 opponentAction = _actions[matchId][game.opponent][round];

        (euint8 creatorLootRoll, euint16 creatorLootReward) =
            _calculateLootReward(creatorAction, opponentAction);
        (euint8 opponentLootRoll, euint16 opponentLootReward) =
            _calculateLootReward(opponentAction, creatorAction);

        _recordLoot(matchId, game.creator, round, creatorLootRoll, creatorLootReward);
        _recordLoot(matchId, game.opponent, round, opponentLootRoll, opponentLootReward);

        _recordShardDelta(matchId, game.creator, creatorAction, opponentAction);
        _recordShardDelta(matchId, game.opponent, opponentAction, creatorAction);
        _recordObjectiveProgress(matchId, game.creator, creatorAction, opponentAction);
        _recordObjectiveProgress(matchId, game.opponent, opponentAction, creatorAction);

        euint16 creatorPoints = FHE.add(
            _calculatePoints(matchId, game.creator, creatorAction, opponentAction),
            creatorLootReward
        );
        euint16 opponentPoints = FHE.add(
            _calculatePoints(matchId, game.opponent, opponentAction, creatorAction),
            opponentLootReward
        );

        _recordPoints(matchId, game.creator, round, creatorPoints);
        _recordPoints(matchId, game.opponent, round, opponentPoints);

        // Sabotage damages any exposed action; Evade is the explicit counter.
        euint16 creatorDamage = _calculateDamage(creatorAction, opponentAction);
        euint16 opponentDamage = _calculateDamage(opponentAction, creatorAction);
        _recordDamage(matchId, game.creator, round, creatorDamage);
        _recordDamage(matchId, game.opponent, round, opponentDamage);

        emit RoundResolved(matchId, round);
    }

    /// @dev Rules: Steal earns 10 unless the opponent sabotages; Sabotage earns 8
    ///      when it catches an opponent stealing; Extract earns 15 unless sabotaged.
    ///      Other valid actions earn zero. All comparisons remain encrypted.
    function _calculatePoints(
        uint256 matchId,
        address player,
        euint8 ownAction,
        euint8 rivalAction
    ) private returns (euint16) {
        ebool validAction = FHE.le(ownAction, ACTION_EXTRACT);
        ebool rivalSabotages = FHE.eq(rivalAction, ACTION_SABOTAGE);
        ebool rivalSteals = FHE.eq(rivalAction, ACTION_STEAL);

        ebool stealSucceeds = FHE.and(
            FHE.eq(ownAction, ACTION_STEAL),
            FHE.not(rivalSabotages)
        );
        ebool sabotageSucceeds = FHE.and(
            FHE.eq(ownAction, ACTION_SABOTAGE),
            rivalSteals
        );
        // Extraction requires at least one previously secured shard. The shard
        // count stays encrypted; the contract never branches on its clear value.
        ebool hasShard = FHE.gt(_shards[matchId][player], 0);
        ebool extractionSucceeds = FHE.and(
            FHE.and(FHE.eq(ownAction, ACTION_EXTRACT), hasShard),
            FHE.not(rivalSabotages)
        );

        euint16 zero = FHE.asEuint16(0);
        euint16 stealPoints = FHE.select(stealSucceeds, FHE.asEuint16(10), zero);
        euint16 sabotagePoints = FHE.select(sabotageSucceeds, FHE.asEuint16(8), zero);
        euint16 extractionPoints = FHE.select(extractionSucceeds, FHE.asEuint16(15), zero);
        euint16 rawPoints = FHE.add(FHE.add(stealPoints, sabotagePoints), extractionPoints);

        return FHE.select(validAction, rawPoints, zero);
    }

    function _recordPoints(uint256 matchId, address player, uint8 round, euint16 points) private {
        // Grant the contract permission before using this intermediate ciphertext again.
        FHE.allowThis(points);
        euint16 newScore = FHE.add(_scores[matchId][player], points);
        _roundPoints[matchId][player][round] = points;
        _scores[matchId][player] = newScore;

        FHE.allowThis(points);
        FHE.allow(points, player);
        FHE.allowThis(newScore);
        FHE.allow(newScore, player);
        euint16 totalScore = FHE.add(newScore, _objectiveBonus[matchId][player]);
        _totalScores[matchId][player] = totalScore;
        FHE.allowThis(totalScore);
        FHE.allow(totalScore, player);
    }


    /// @dev Generate a private 0-15 vault roll. Rewards are granted only for an
    ///      uncontested Steal. The bounded random upper limit must be a power of two.
    function _calculateLootReward(euint8 ownAction, euint8 rivalAction)
        private
        returns (euint8 roll, euint16 reward)
    {
        roll = FHE.randEuint8(16);
        FHE.allowThis(roll);

        ebool successfulSteal = FHE.and(
            FHE.eq(ownAction, ACTION_STEAL),
            FHE.not(FHE.eq(rivalAction, ACTION_SABOTAGE))
        );

        ebool commonLoot = FHE.lt(roll, 8); // rolls 0-7: +5
        ebool rareLoot = FHE.and(FHE.ge(roll, 8), FHE.lt(roll, 12)); // 8-11: +10
        ebool epicLoot = FHE.and(FHE.ge(roll, 12), FHE.lt(roll, 15)); // 12-14: +20
        ebool legendaryLoot = FHE.ge(roll, 15); // 15: +40

        euint16 zero = FHE.asEuint16(0);
        euint16 tierReward = FHE.select(commonLoot, FHE.asEuint16(5), zero);
        tierReward = FHE.select(rareLoot, FHE.asEuint16(10), tierReward);
        tierReward = FHE.select(epicLoot, FHE.asEuint16(20), tierReward);
        tierReward = FHE.select(legendaryLoot, FHE.asEuint16(40), tierReward);
        reward = FHE.select(successfulSteal, tierReward, zero);
    }

    function _recordLoot(
        uint256 matchId,
        address player,
        uint8 round,
        euint8 roll,
        euint16 reward
    ) private {
        _roundLootRoll[matchId][player][round] = roll;
        _roundLootReward[matchId][player][round] = reward;
        FHE.allowThis(roll);
        FHE.allow(roll, player);
        FHE.allowThis(reward);
        FHE.allow(reward, player);
    }

    /// @notice Return the caller's encrypted vault roll for a resolved round.
    function getMyRoundLootRoll(uint256 matchId, uint8 round) external view returns (euint8) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _roundLootRoll[matchId][msg.sender][round];
    }

    /// @notice Return the caller's encrypted loot bonus for a resolved round.
    function getMyRoundLootReward(uint256 matchId, uint8 round) external view returns (euint16) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _roundLootReward[matchId][msg.sender][round];
    }


    /// @dev Assign one private objective per player: 0 Infiltrate, 1 Steal,
    ///      2 successful Sabotage, or 3 Scan. Objective identifiers are encrypted.
    function _initializeSecretMission(uint256 matchId, address player) private {
        euint8 objective = FHE.randEuint8(4);
        euint16 zeroBonus = FHE.asEuint16(0);
        euint8 zeroShards = FHE.asEuint8(0);
        _secretObjectives[matchId][player] = objective;
        _objectiveBonus[matchId][player] = zeroBonus;
        ebool notCompleted = FHE.asEbool(false);
        _objectiveCompleted[matchId][player] = notCompleted;
        _shards[matchId][player] = zeroShards;
        FHE.allowThis(objective);
        FHE.allow(objective, player);
        FHE.allowThis(zeroBonus);
        FHE.allow(zeroBonus, player);
        FHE.allowThis(notCompleted);
        FHE.allow(notCompleted, player);
        FHE.allowThis(zeroShards);
        FHE.allow(zeroShards, player);
    }

    /// @dev Track successful Steals as encrypted inventory. A caught Steal adds no shard.
    function _recordShardDelta(
        uint256 matchId,
        address player,
        euint8 ownAction,
        euint8 rivalAction
    ) private {
        ebool successfulSteal = FHE.and(
            FHE.eq(ownAction, ACTION_STEAL),
            FHE.not(FHE.eq(rivalAction, ACTION_SABOTAGE))
        );
        euint8 delta = FHE.select(successfulSteal, FHE.asEuint8(1), FHE.asEuint8(0));
        euint8 updated = FHE.add(_shards[matchId][player], delta);
        _shards[matchId][player] = updated;
        FHE.allowThis(updated);
        FHE.allow(updated, player);
    }

    /// @dev A completed secret objective earns a separate private +12 mission bonus.
    ///      It is exposed separately from the base score so the UI can show both
    ///      without leaking the objective or completion state to the opponent.
    function _recordObjectiveProgress(
        uint256 matchId,
        address player,
        euint8 ownAction,
        euint8 rivalAction
    ) private {
        euint8 objective = _secretObjectives[matchId][player];
        ebool objectiveInfiltrate = FHE.and(
            FHE.eq(objective, 0), FHE.eq(ownAction, ACTION_INFILTRATE)
        );
        ebool objectiveSteal = FHE.and(
            FHE.eq(objective, 1),
            FHE.and(FHE.eq(ownAction, ACTION_STEAL), FHE.not(FHE.eq(rivalAction, ACTION_SABOTAGE)))
        );
        ebool objectiveSabotage = FHE.and(
            FHE.eq(objective, 2),
            FHE.and(FHE.eq(ownAction, ACTION_SABOTAGE), FHE.eq(rivalAction, ACTION_STEAL))
        );
        ebool objectiveScan = FHE.and(FHE.eq(objective, 3), FHE.eq(ownAction, ACTION_SCAN));
        ebool objectiveMatched = FHE.or(
            FHE.or(objectiveInfiltrate, objectiveSteal),
            FHE.or(objectiveSabotage, objectiveScan)
        );
        ebool firstCompletion = FHE.and(
            objectiveMatched,
            FHE.not(_objectiveCompleted[matchId][player])
        );
        euint16 bonus = FHE.select(firstCompletion, FHE.asEuint16(12), FHE.asEuint16(0));
        euint16 updated = FHE.add(_objectiveBonus[matchId][player], bonus);
        ebool completed = FHE.or(_objectiveCompleted[matchId][player], objectiveMatched);
        _objectiveBonus[matchId][player] = updated;
        _objectiveCompleted[matchId][player] = completed;
        FHE.allowThis(updated);
        FHE.allow(updated, player);
        FHE.allowThis(completed);
        FHE.allow(completed, player);
    }

    /// @notice Return the caller's encrypted secret objective (0-3).
    function getMySecretObjective(uint256 matchId) external view returns (euint8) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _secretObjectives[matchId][msg.sender];
    }

    /// @notice Return the caller's private cumulative secret-mission bonus.
    function getMyObjectiveBonus(uint256 matchId) external view returns (euint16) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _objectiveBonus[matchId][msg.sender];
    }

    /// @notice Return the caller's encrypted shard inventory count.
    function getMyShardCount(uint256 matchId) external view returns (euint8) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _shards[matchId][msg.sender];
    }

    /// @dev Initialize a player's private health pool. Five rounds can inflict at most 100 damage.
    function _initializeHealth(uint256 matchId, address player) private {
        euint16 initialHealth = FHE.asEuint16(100);
        _health[matchId][player] = initialHealth;
        FHE.allowThis(initialHealth);
        FHE.allow(initialHealth, player);
    }

    /// @dev Deal 20 damage when the rival chooses Sabotage, unless this player Evades.
    ///      The comparison and resulting damage remain encrypted.
    function _calculateDamage(euint8 ownAction, euint8 rivalAction) private returns (euint16) {
        ebool exposedToSabotage = FHE.and(
            FHE.ne(ownAction, ACTION_EVADE),
            FHE.eq(rivalAction, ACTION_SABOTAGE)
        );
        return FHE.select(exposedToSabotage, FHE.asEuint16(20), FHE.asEuint16(0));
    }

    function _recordDamage(uint256 matchId, address player, uint8 round, euint16 damage) private {
        FHE.allowThis(damage);
        euint16 newHealth = FHE.sub(_health[matchId][player], damage);
        _roundDamage[matchId][player][round] = damage;
        _health[matchId][player] = newHealth;

        FHE.allowThis(damage);
        FHE.allow(damage, player);
        FHE.allowThis(newHealth);
        FHE.allow(newHealth, player);
    }

    /// @notice Return the caller's encrypted health. Other players cannot read this handle.
    function getMyHealth(uint256 matchId) external view returns (euint16) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _health[matchId][msg.sender];
    }

    /// @notice Return the caller's encrypted damage for a resolved round.
    function getMyRoundDamage(uint256 matchId, uint8 round) external view returns (euint16) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _roundDamage[matchId][msg.sender][round];
    }

    /// @notice Return the caller's encrypted cumulative score.
    function getMyScore(uint256 matchId) external view returns (euint16) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _scores[matchId][msg.sender];
    }

    /// @notice Return the caller's encrypted total score, including the private mission bonus.
    function getMyTotalScore(uint256 matchId) external view returns (euint16) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _totalScores[matchId][msg.sender];
    }

    /// @notice Return the caller's encrypted points for a resolved round.
    function getMyRoundPoints(uint256 matchId, uint8 round) external view returns (euint16) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _roundPoints[matchId][msg.sender][round];
    }

    /// @notice Read public match metadata. No encrypted action value is exposed here.
    function getMatchInfo(uint256 matchId) external view returns (MatchInfo memory) {
        if (_matches[matchId].status == MatchStatus.None) revert MatchNotFound();
        return _matches[matchId];
    }

    /// @notice Return the caller's own encrypted action handle for a given round.
    function getMyAction(uint256 matchId, uint8 round) external view returns (euint8) {
        MatchInfo storage game = _matches[matchId];
        if (game.status == MatchStatus.None) revert MatchNotFound();
        if (msg.sender != game.creator && msg.sender != game.opponent) revert NotMatchPlayer();
        return _actions[matchId][msg.sender][round];
    }
}
