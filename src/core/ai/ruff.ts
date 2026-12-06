// ============================================================
// AI 毙牌能力与毙牌成本估算
// ============================================================
import { doorOf, slotOf, tractorsCover, type HandShape } from "../hand.ts";
import { Rank, Suit, pointValue, type Card } from "../types.ts";
import { cardCost, hasConsecutivePairRun, leadPairUnits, unitRunLengths } from "./common.ts";
import { JOKER_TRUMP_HOLD_COST, LEVEL_TRUMP_HOLD_COST, LEVEL_TRUMP_POINT_RELIEF, RUFF_SELECTION_MAX_UNITS } from "./constants.ts";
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

/**
 * 预估毙牌方需要消耗的主牌力（取最便宜的**合法**组合）。
 *
 * 毙牌必须「带够牌型」：领出对子就得用主牌对子毙、领出拖拉机就得用同长主牌拖拉机
 * （见 `trick.ts::canCompete`）。早期版本直接取「最便宜的 N 张主」，会低估对手的代价：
 * 例如对手只有一对大王（70）能毙一对牌，却被估成 ♠5 + ♠7（≈ 46）。
 * 结构凑不出来时退回「最便宜 N 张」，保持旧行为（调用方只在对手**能**毙时才用它）。
 */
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
  if (trumps.length < lead.count) return Infinity;

  const sumCost = (cards: Card[]) => cards.reduce(
    (sum, c) => sum + cardCost(c, trumpSuit, levelRank),
    0,
  );
  const cheapestPlain = sumCost(trumps.slice(0, lead.count));
  // 领出没有对子 / 拖拉机 → 任意 N 张主都能毙
  if (lead.pairs === 0 && lead.maxTractor < 2) return cheapestPlain;

  const units = leadPairUnits(trumps, trumpSuit, levelRank);
  if (units.length > RUFF_SELECTION_MAX_UNITS) return cheapestPlain;

  let best = Infinity;
  for (let mask = 1; mask < (1 << units.length); mask++) {
    const chosen = units.filter((_, index) => (mask & (1 << index)) !== 0);
    if (chosen.length < lead.pairs) continue;
    if (chosen.length * 2 > lead.count) continue;
    if (!tractorsCover(unitRunLengths(chosen), lead.tractorRuns)) continue;

    const picked = chosen.flatMap(unit => unit.cards);
    const rest = trumps
      .filter(c => !picked.some(p => p.id === c.id))
      .slice(0, lead.count - picked.length);
    if (picked.length + rest.length < lead.count) continue;
    best = Math.min(best, sumCost([...picked, ...rest]));
  }
  // 结构凑不出来（正常情况下对手「能毙」时不会走到这里）→ 退回旧口径
  return best === Infinity ? cheapestPlain : best;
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