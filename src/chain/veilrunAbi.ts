export const VEILRUN_ABI = [
  'function createMatch() returns (uint256 matchId)',
  'function joinMatch(uint256 matchId)',
  'function getMatchInfo(uint256 matchId) view returns (tuple(address creator,address opponent,uint8 currentRound,uint8 status,bool creatorSubmitted,bool opponentSubmitted))',
  'event MatchCreated(uint256 indexed matchId,address indexed creator)',
  'event PlayerJoined(uint256 indexed matchId,address indexed opponent)',
] as const;
