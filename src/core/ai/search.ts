// ============================================================
// 一墩 / 一手的极小化搜索与终局评分
// ============================================================
import { analyzeShape, doorOf, type HandShape, validateFollow } from "../hand.ts";
import { Hands, PlayState } from "../play.ts";
import { trickPoints } from "../scoring.ts";
import { judgePlays } from "../trick.ts";
import { ALL_POSITIONS, HandType, Rank, Suit, nextPlayer, teamOf, type PlayerPosition } from "../types.ts";
import { cardCost } from "./common.ts";
import { RUFF_BAIT_MAX_BONUS, RUFF_BAIT_OVER_POINT_PENALTY, RUFF_BAIT_POINT_PER_TRUMP, TRICK_WIN_VALUE, TRUMP_DRAW_VALUE } from "./constants.ts";
import { followOptionsFor } from "./followOptions.ts";
import { leadTrumpPointJokerPenalty } from "./leadBonuses.ts";
/**
 * 单张搜索中的钓主加成：本方领出的副牌被对手用主牌毙掉并大出时，
 * 按领出牌的点数 / 张数给予奖励。只在 ruffBait=true（本方领出）时调用。
 */
export function ruffBaitBonus(
  plays: PlayState["trick"]["plays"],
  winner: PlayerPosition,
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (lead.door === null || lead.door === "trump") return 0;

  const winnerPlay = plays.find(play => play.player === winner);
  if (!winnerPlay) return 0;
  if (!winnerPlay.cards.every(c => doorOf(c, trumpSuit, levelRank) === "trump")) {
    return 0;
  }

  const leadCards = plays[0].cards;
  const leadPoints = trickPoints(leadCards);
  const trumpsSpent = leadCards.length;
  const limit = trumpsSpent * RUFF_BAIT_POINT_PER_TRUMP;
  if (leadPoints <= limit) {
    return Math.min(trumpsSpent * TRUMP_DRAW_VALUE, RUFF_BAIT_MAX_BONUS);
  }
  return -(leadPoints - limit) * RUFF_BAIT_OVER_POINT_PENALTY;
}

export function utility(
  plays: PlayState["trick"]["plays"],
  lead: HandShape,
  rootTeam: ReturnType<typeof teamOf>,
  trumpSuit: Suit | null,
  levelRank: Rank,
  leadBonus: number,
  leading: boolean,
  strategicBonus: number,
): number {
  const winner = judgePlays(plays, lead, trumpSuit, levelRank);
  const points = trickPoints(plays.flatMap(play => play.cards));
  const won = teamOf(winner) === rootTeam;
  const cardEconomy = plays.reduce((value, play) => {
    const cost = play.cards.reduce(
      (sum, card) => sum + cardCost(card, trumpSuit, levelRank),
      0,
    );
    return value + (teamOf(play.player) === rootTeam ? -cost : cost);
  }, 0);

  const base = (won ? TRICK_WIN_VALUE + points : -TRICK_WIN_VALUE - points) + cardEconomy;
  let score = base + strategicBonus;
  if (won) score += leadBonus;
  else if (leading) score += ruffBaitBonus(plays, winner, lead, trumpSuit, levelRank);
  if (leading) {
    score -= leadTrumpPointJokerPenalty(
      plays, lead, winner, rootTeam, points, trumpSuit, levelRank,
    );
  }
  return score;
}

export function searchTrick(
  hands: Hands,
  turn: PlayerPosition,
  plays: PlayState["trick"]["plays"],
  lead: HandShape,
  rootTeam: ReturnType<typeof teamOf>,
  trumpSuit: Suit | null,
  levelRank: Rank,
  leadBonus: number,
  leading: boolean,
  strategicBonus: number,
  alpha: number,
  beta: number,
): number {
  if (plays.length === 4) {
    return utility(
      plays, lead, rootTeam, trumpSuit, levelRank, leadBonus, leading, strategicBonus,
    );
  }

  const available = hands[turn];
  const maximizing = teamOf(turn) === rootTeam;
  let best = maximizing ? -Infinity : Infinity;

  for (const card of available) {
    if (!validateFollow(available, lead, [card], trumpSuit, levelRank).ok) continue;

    const nextHands: Hands = {
      ...hands,
      [turn]: available.filter(candidate => candidate.id !== card.id),
    };
    const nextPlays = [...plays, {
      player: turn,
      cards: [card],
      handType: HandType.Single,
    }];
    const score = searchTrick(
      nextHands,
      nextPlayer(turn),
      nextPlays,
      lead,
      rootTeam,
      trumpSuit,
      levelRank,
      leadBonus,
      leading,
      strategicBonus,
      alpha,
      beta,
    );

    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    }
    else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (alpha >= beta) break;
  }

  return best;
}

/**
 * 多张牌一墩的极小化搜索：从 `turn` 开始，每家都用 `followOptionsFor` 的少数典型应对，
 * 终局用同一套 `utility`（±赢墩价值 + 墩分 + 牌力消耗）评分。
 */
export function searchMultiTrick(
  currentHands: Hands,
  turn: PlayerPosition,
  plays: PlayState["trick"]["plays"],
  lead: HandShape,
  rootTeam: ReturnType<typeof teamOf>,
  trumpSuit: Suit | null,
  levelRank: Rank,
  alpha: number,
  beta: number,
): number {
  if (plays.length === ALL_POSITIONS.length) {
    return utility(plays, lead, rootTeam, trumpSuit, levelRank, 0, false, 0);
  }

  const options = followOptionsFor(currentHands[turn], lead, trumpSuit, levelRank);
  if (options.length === 0) {
    return utility(plays, lead, rootTeam, trumpSuit, levelRank, 0, false, 0);
  }

  const maximizing = teamOf(turn) === rootTeam;
  let best = maximizing ? -Infinity : Infinity;
  for (const option of options) {
    const nextHands: Hands = {
      ...currentHands,
      [turn]: currentHands[turn].filter(c => !option.some(x => x.id === c.id)),
    };
    const nextPlays = [...plays, {
      player: turn,
      cards: option,
      handType: analyzeShape(option, trumpSuit, levelRank).type,
    }];
    const score = searchMultiTrick(
      nextHands, nextPlayer(turn), nextPlays, lead, rootTeam, trumpSuit, levelRank, alpha, beta,
    );
    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    }
    else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (alpha >= beta) break;
  }
  return best;
}