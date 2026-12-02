// ============================================================
// AI 毙牌能力与毙牌成本估算
// ============================================================
import { doorOf, slotOf, type HandShape } from "../hand.ts";
import { Rank, Suit, pointValue, type Card } from "../types.ts";
import { cardCost, hasConsecutivePairRun, leadPairUnits } from "./common.ts";
import { JOKER_TRUMP_HOLD_COST, LEVEL_TRUMP_HOLD_COST, LEVEL_TRUMP_POINT_RELIEF } from "./constants.ts";
/**
 * 判断某家能否用主牌毙掉这手副牌领出（只判断合法性与形态，不比较大小）。
 * 注意：补牌本身不限牌型，但「想大出」必须用同型主牌：
 * 对子需主牌对子、拖拉机需同长主牌拖拉机（与 trick.ts::canCompete 一致）。
 */
export function canRuffWithTrump(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  if (lead.door === null || lead.door === "trump") return false;
  if (hand.some(c => doorOf(c, trumpSuit, levelRank) === lead.door)) return false;

  const trumps = hand.filter(c => doorOf(c, trumpSuit, levelRank) === "trump");
  if (trumps.length < lead.count) return false;

  if (lead.maxTractor >= 2) {
    return hasConsecutivePairRun(
      leadPairUnits(trumps, trumpSuit, levelRank),
      lead.maxTractor,
    );
  }
  if (lead.pairs > 0) {
    const needPairs = Math.min(lead.pairs, Math.floor(lead.count / 2));
    return leadPairUnits(trumps, trumpSuit, levelRank).length >= needPairs;
  }
  return true;
}

/** 预估毙牌方需要消耗的主牌力（取最便宜的若干张主牌） */
export function cheapestRuffCost(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const trumps = hand
    .filter(c => doorOf(c, trumpSuit, levelRank) === "trump")
    .sort((a, b) =>
      cardCost(a, trumpSuit, levelRank) - cardCost(b, trumpSuit, levelRank),
    );
  return trumps
    .slice(0, lead.count)
    .reduce((sum, c) => sum + cardCost(c, trumpSuit, levelRank), 0);
}

export function overRuffFillCost(
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const slot = slotOf(card, trumpSuit, levelRank);
  // 王的次序本来就高于级牌，必须排在级牌之后才动（见 JOKER_TRUMP_HOLD_COST）
  if (card.rank === Rank.SmallJoker || card.rank === Rank.BigJoker) {
    return slot + JOKER_TRUMP_HOLD_COST;
  }
  if (card.rank === levelRank) {
    const levelCost = slot + LEVEL_TRUMP_HOLD_COST;
    if (levelRank === Rank.Ten || levelRank === Rank.King) {
      return levelCost - LEVEL_TRUMP_POINT_RELIEF;
    }
    if (levelRank === Rank.Five) return levelCost + LEVEL_TRUMP_POINT_RELIEF;
    return levelCost;
  }
  return slot - pointValue(card.rank);
}