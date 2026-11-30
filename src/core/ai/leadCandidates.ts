// ============================================================
// 多张领出候选生成与评分
// ============================================================
import { analyzeShape, chooseFollow, doorOf, slotOf, type HandShape } from "../hand.ts";
import { Hands, PlayState } from "../play.ts";
import { trickPoints } from "../scoring.ts";
import { judgePlays } from "../trick.ts";
import { ALL_POSITIONS, HandType, Rank, Suit, nextPlayer, teamOf, type Card, type PlayerPosition } from "../types.ts";
import { cardCost, leadPairUnits, turnOrderFrom, type LeadPairUnit } from "./common.ts";
import { AK_CAPTURE_BONUS, MAX_THROW_LEAD_CANDIDATES, MAX_THROW_LEAD_CARDS, RUFF_BAIT_MAX_BONUS, RUFF_BAIT_OVER_POINT_PENALTY, RUFF_BAIT_POINT_PER_TRUMP, SAFE_PAIR_LEAD_BONUS, TRICK_WIN_VALUE, TRUMP_DRAW_VALUE } from "./constants.ts";
import { canRuffWithTrump, cheapestRuffCost } from "./ruff.ts";
import { searchMultiTrick } from "./search.ts";
/** 生成同门内的所有拖拉机领出候选（长度 ≥ 2 对，含子段） */
export function generateTractorLeadCandidates(
  doorCards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[][] {
  const units = leadPairUnits(doorCards, trumpSuit, levelRank)
    .sort((a, b) => a.slot - b.slot);
  const runs: LeadPairUnit[][] = [];
  let current: LeadPairUnit[] = [];
  for (const unit of units) {
    if (current.length === 0
      || unit.slot === current[current.length - 1].slot + 1) {
      current.push(unit);
    }
    else {
      if (current.length >= 2) runs.push(current);
      current = [unit];
    }
  }
  if (current.length >= 2) runs.push(current);

  const candidates: Card[][] = [];
  for (const run of runs) {
    for (let length = 2; length <= run.length; length++) {
      for (let start = 0; start + length <= run.length; start++) {
        candidates.push(
          run.slice(start, start + length).flatMap(unit => unit.cards),
        );
      }
    }
  }
  return candidates;
}

/** 生成同门内的甩牌候选（最多 5 张，保留点数最低的若干组） */
export function generateThrowLeadCandidates(
  doorCards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[][] {
  const candidates: Card[][] = [];
  const maxSize = Math.min(MAX_THROW_LEAD_CARDS, doorCards.length);
  for (let size = 3; size <= maxSize; size++) {
    const combo: Card[] = [];
    const walk = (start: number) => {
      if (combo.length === size) {
        const shape = analyzeShape(combo, trumpSuit, levelRank);
        if (shape.type === HandType.Throw && shape.door !== null) {
          candidates.push([...combo]);
        }
        return;
      }
      for (let i = start; i < doorCards.length; i++) {
        combo.push(doorCards[i]);
        walk(i + 1);
        combo.pop();
      }
    };
    walk(0);
  }
  candidates.sort((a, b) => trickPoints(a) - trickPoints(b));
  return candidates.slice(0, MAX_THROW_LEAD_CANDIDATES);
}

/**
 * 评估「钓主」领出：领出对手可毙的副牌组合，主动消耗对手主牌。
 *
 * 只有同时满足下面条件才返回分数（否则返回 null，不进入候选）：
 *   1. 至少一名对手对该门缺门，且能用主牌合法毙掉这个牌型；
 *   2. 对家不在该对手之后形成反毙（否则结果不确定）。
 *
 * 分数 = 输掉本墩的基础分 + 对手主牌力 - 自己牌力 + 钓主加成。
 * 送分超过阈值时，额外按超出点数降权（如 K1010）。
 */
export function scoreRuffBaitLead(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number | null {
  if (lead.door === null || lead.door === "trump") return null;

  const order = turnOrderFrom(player);
  const partner = order.find(
    pos => pos !== player && teamOf(pos) === teamOf(player),
  );
  if (!partner) return null;
  const partnerIndex = order.indexOf(partner);

  let ruffingOpponent: PlayerPosition | null = null;
  for (let i = 1; i < order.length; i++) {
    const pos = order[i];
    if (teamOf(pos) === teamOf(player)) continue;
    if (!canRuffWithTrump(hands[pos], lead, trumpSuit, levelRank)) continue;

    // 对家在这家之后、也能用主牌毙 → 结果不确定，不按「必被毙」估值
    if (i < partnerIndex
      && canRuffWithTrump(hands[partner], lead, trumpSuit, levelRank)) {
      return null;
    }
    ruffingOpponent = pos;
    break;
  }
  if (!ruffingOpponent) return null;

  const leadPoints = trickPoints(cards);
  const trumpsSpent = cards.length;
  const ownCost = cards.reduce(
    (sum, card) => sum + cardCost(card, trumpSuit, levelRank),
    0,
  );
  const opponentCost = cheapestRuffCost(
    hands[ruffingOpponent], lead, trumpSuit, levelRank,
  );
  let score = -TRICK_WIN_VALUE - leadPoints - ownCost + opponentCost;
  const limit = trumpsSpent * RUFF_BAIT_POINT_PER_TRUMP;
  if (leadPoints <= limit) {
    score += Math.min(trumpsSpent * TRUMP_DRAW_VALUE, RUFF_BAIT_MAX_BONUS);
  }
  else {
    // 送分过高：不仅不给钓主加成，还要额外降权（K1010 这类组合）
    score -= (leadPoints - limit) * RUFF_BAIT_OVER_POINT_PENALTY;
  }
  return score;
}

/**
 * 评估「必胜的多张领出」：
 *   - 对子：没有对手持有更大的同门对子（典型：KK，外面无 AA）；
 *   - A+K 甩牌：A 是该门最大牌，外面最多只有另一张 A 打平（先出者赢）。
 * 要求对手都不能用主牌毙。后三家使用 chooseFollow 估算；
 * 领先时他们无法改变赢家，只会影响本墩分数与牌力消耗。
 */
export function scoreWinningMultiLead(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number | null {
  if (lead.door === null || lead.door === "trump") return null;

  const opponents = ALL_POSITIONS.filter(pos => teamOf(pos) !== teamOf(player));
  if (opponents.some(pos =>
    canRuffWithTrump(hands[pos], lead, trumpSuit, levelRank))) {
    return null;
  }

  const isAkThrow = lead.count === 2
    && cards.some(c => c.rank === Rank.Ace)
    && cards.some(c => c.rank === Rank.King);

  if (lead.type === HandType.Pair) {
    const slot = slotOf(cards[0], trumpSuit, levelRank);
    for (const pos of opponents) {
      const oppDoorCards = hands[pos].filter(
        c => doorOf(c, trumpSuit, levelRank) === lead.door,
      );
      const hasHigherPair = leadPairUnits(oppDoorCards, trumpSuit, levelRank)
        .some(unit => unit.slot > slot);
      if (hasHigherPair) return null;
    }
  }
  else if (!isAkThrow) {
    return null;
  }

  const captureBonus = isAkThrow && opponents.some(pos =>
    hands[pos].filter(c => doorOf(c, trumpSuit, levelRank) === lead.door).length === 2,
  )
    ? AK_CAPTURE_BONUS
    : 0;

  const plays: PlayState["trick"]["plays"] = [{
    player,
    cards,
    handType: lead.type,
  }];
  const simHands: Hands = {
    ...hands,
    [player]: hands[player].filter(c => !cards.some(p => p.id === c.id)),
  };
  let turn = nextPlayer(player);
  for (let i = 0; i < 3; i++) {
    const follow = chooseFollow(simHands[turn], lead, trumpSuit, levelRank);
    if (follow.length !== lead.count) return null;
    plays.push({
      player: turn,
      cards: follow,
      handType: analyzeShape(follow, trumpSuit, levelRank).type,
    });
    simHands[turn] = simHands[turn].filter(
      c => !follow.some(p => p.id === c.id),
    );
    turn = nextPlayer(turn);
  }

  const winner = judgePlays(plays, lead, trumpSuit, levelRank);
  if (teamOf(winner) !== teamOf(player)) return null;

  const points = trickPoints(plays.flatMap(play => play.cards));
  const cardEconomy = plays.reduce((value, play) => {
    const cost = play.cards.reduce(
      (sum, card) => sum + cardCost(card, trumpSuit, levelRank),
      0,
    );
    return value + (teamOf(play.player) === teamOf(player) ? -cost : cost);
  }, 0);
  const isBigPair = lead.type === HandType.Pair
    && cards.length === 2
    && cards.every(c => c.rank === Rank.King || c.rank === Rank.Ace);
  const pairBonus = isBigPair ? SAFE_PAIR_LEAD_BONUS : 0;
  return TRICK_WIN_VALUE + points + cardEconomy + captureBonus + pairBonus;
}

/**
 * 多张领出的通用评估（完美信息、一棵很小的极小化搜索）。
 *
 * 之前只有「钓主」和「必胜对子 / AK 甩牌」两种多张领出会被评分，
 * 所以 AI 几乎不会主动领出对子、拖拉机和普通甩牌。
 * 这里用与单张搜索同样的 `utility`（赢墩价值 + 墩分 + 牌力消耗）对候选打分，
 * 让对子 / 拖拉机 / 甩牌和单张公平竞争。
 */
export function scoreMultiLead(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const rootTeam = teamOf(player);
  const startHands: Hands = {
    ...hands,
    [player]: hands[player].filter(c => !cards.some(x => x.id === c.id)),
  };
  const firstPlay = { player, cards, handType: lead.type };
  return searchMultiTrick(
    startHands, nextPlayer(player), [firstPlay], lead, rootTeam, trumpSuit, levelRank,
    -Infinity, Infinity,
  );
}