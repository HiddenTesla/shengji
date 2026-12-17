// ============================================================
// 主牌优先（Trump First）—— 报主 Benchmark
//
// 只按「候选主牌下自己手里主牌的结构」打分：
//   1. 主牌张数
//   2. 主牌对子数
//   3. 主牌拖拉机张数（参与拖拉机的牌张数）
//   4. 主牌里的分数
//   5. 若级牌为分牌：主级牌（主花色的级牌）的归属（我方 − 敌方）
//
// 所有权重集中在 TrumpFirstParams，缺省值集中在 DEFAULT_TRUMP_FIRST_PARAMS，
// 计分函数里不出现裸数字。
// ============================================================

import {
  type Card,
  type PlayerPosition,
  type Rank,
  ALL_POSITIONS,
  type Suit,
  isPointCard,
  partnerOf,
  pointValue,
} from "../types.ts";
import { doorOf, handTractorRuns, pairUnits } from "../hand.ts";

/** 一对牌的张数（拖拉机张数 = 拖拉机对数 × 2） */
const CARDS_PER_PAIR = 2;

/** 主牌优先的计分参数（权重 / 门槛） */
export interface TrumpFirstParams {
  /** 每张主牌的权重 */
  cardWeight: number;
  /** 每个主牌对子的额外权重（在两张主牌计分之外） */
  pairWeight: number;
  /** 主牌里每张「拖拉机牌」的额外权重 */
  tractorCardWeight: number;
  /** 主牌里每 1 分（5 / 10 / K 面值）的权重 */
  trumpPointWeight: number;
  /**
   * 级牌为分牌时：主级牌净归属我方每 1 分的权重。
   * 主级牌净归属分 = 我方持有的主级牌分 − 敌方持有的主级牌分；
   * 级牌不是分牌时该项恒为 0。
   */
  mainLevelOwnershipWeight: number;
  /** 无人报主（抢庄）时，最高分达到此值才报 */
  declareThreshold: number;
  /** 已有人报主（反主）时，最高分达到此值才反 */
  robThreshold: number;
}

// ---- 默认权重（以「1 张主牌 = 1」为基准，按等价主牌张数换算） ----

/** 基准单位：1 张主牌 = 1 分 */
const BASE_CARD_WEIGHT = 1;
/** 一个对子额外折合的主牌张数：对子可整对打出，价值高于零散两张 */
const PAIR_EXTRA_CARD_EQUIVALENT = 1;
/** 拖拉机里每张牌额外折合的主牌张数（对子之上再奖励连续结构） */
const TRACTOR_CARD_EQUIVALENT = 0.5;
/** 主牌里每 1 分折合的主牌张数 */
const TRUMP_POINT_CARD_EQUIVALENT = 0.25;
/** 主级牌净归属我方每 1 分折合的主牌张数（级牌为分牌时生效） */
const MAIN_LEVEL_OWNERSHIP_CARD_EQUIVALENT = 0.25;
/** 抢庄门槛（等价主牌张数） */
const DECLARE_THRESHOLD_CARD_EQUIVALENT = 8;
/** 反主门槛（等价主牌张数） */
const ROB_THRESHOLD_CARD_EQUIVALENT = 11;

/** 默认参数：所有权重与门槛集中在这里，便于统一调参 */
export const DEFAULT_TRUMP_FIRST_PARAMS: TrumpFirstParams = {
  cardWeight: BASE_CARD_WEIGHT,
  pairWeight: PAIR_EXTRA_CARD_EQUIVALENT * BASE_CARD_WEIGHT,
  tractorCardWeight: TRACTOR_CARD_EQUIVALENT * BASE_CARD_WEIGHT,
  trumpPointWeight: TRUMP_POINT_CARD_EQUIVALENT * BASE_CARD_WEIGHT,
  mainLevelOwnershipWeight: MAIN_LEVEL_OWNERSHIP_CARD_EQUIVALENT * BASE_CARD_WEIGHT,
  declareThreshold: DECLARE_THRESHOLD_CARD_EQUIVALENT * BASE_CARD_WEIGHT,
  robThreshold: ROB_THRESHOLD_CARD_EQUIVALENT * BASE_CARD_WEIGHT,
};

/** 某个候选主牌下的主牌优先 benchmark 明细 */
export interface TrumpFirstBenchmark {
  /** 主牌张数 */
  trumpCount: number;
  /** 主牌对子数 */
  pairCount: number;
  /** 主牌拖拉机张数（参与拖拉机的牌张数，非拖拉机对数） */
  tractorCardCount: number;
  /** 主牌里的分数（5 / 10 / K 面值之和） */
  trumpPoints: number;
  /** 级牌为分牌时，主级牌净归属分（我方 − 敌方）；否则为 0 */
  mainLevelNetPoints: number;
  /** 综合得分 */
  score: number;
}

/** 某家手牌在候选主牌下的主牌集合（按规则：王 + 全部级牌 + 主花色） */
function trumpCardsOf(
  hand: readonly Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  return hand.filter(card => doorOf(card, trumpSuit, levelRank) === "trump");
}

/**
 * 主级牌净归属分：级牌为分牌（5/10/K）时有效。
 * 主级牌 = 主花色的级牌（0~2 张）；我方（自己 + 对家）持有记正，敌方持有记负。
 * 无主（trumpSuit === null）没有单门「主级牌」，记 0。
 */
export function mainLevelNetPoints(
  hands: Record<PlayerPosition, Card[]>,
  player: PlayerPosition,
  levelRank: Rank,
  trumpSuit: Suit | null,
): number {
  if (trumpSuit === null || !isPointCard(levelRank)) return 0;
  const partner = partnerOf(player);
  let balance = 0;
  for (const pos of ALL_POSITIONS) {
    const count = (hands[pos] ?? []).filter(
      card => card.suit === trumpSuit && card.rank === levelRank,
    ).length;
    if (pos === player || pos === partner) balance += count;
    else balance -= count;
  }
  return balance * pointValue(levelRank);
}

/** 计算某个候选主牌下的主牌优先 benchmark */
export function evaluateTrumpFirst(
  hand: readonly Card[],
  allHands: Record<PlayerPosition, Card[]>,
  player: PlayerPosition,
  levelRank: Rank,
  trumpSuit: Suit | null,
  params: TrumpFirstParams = DEFAULT_TRUMP_FIRST_PARAMS,
): TrumpFirstBenchmark {
  const trumpCards = trumpCardsOf(hand, trumpSuit, levelRank);
  const trumpCount = trumpCards.length;
  const pairCount = pairUnits(trumpCards, trumpSuit, levelRank).length;
  const tractorCardCount = handTractorRuns(trumpCards, trumpSuit, levelRank)
    .reduce((sum, run) => sum + run.length * CARDS_PER_PAIR, 0);
  const trumpPoints = trumpCards.reduce(
    (sum, card) => sum + pointValue(card.rank),
    0,
  );
  const mainLevelPoints = mainLevelNetPoints(
    allHands,
    player,
    levelRank,
    trumpSuit,
  );
  const score = trumpCount * params.cardWeight
    + pairCount * params.pairWeight
    + tractorCardCount * params.tractorCardWeight
    + trumpPoints * params.trumpPointWeight
    + mainLevelPoints * params.mainLevelOwnershipWeight;
  return {
    trumpCount,
    pairCount,
    tractorCardCount,
    trumpPoints,
    mainLevelNetPoints: mainLevelPoints,
    score,
  };
}
