// ============================================================
// AI 入口：aiChoosePlay
// ============================================================

import { analyzeShape, chooseFollow, chooseLead, doorOf, throwFallback, type HandShape, validateFollow } from "./hand.ts";
import type { Hands, PlayState } from "./play.ts";
import { trickPoints } from "./scoring.ts";
import { ALL_POSITIONS, HandType, Rank, Suit, nextPlayer, teamOf, type Card } from "./types.ts";
import { leadPairUnits } from "./ai/common.ts";
import { chooseScoredFollow } from "./ai/followSelect.ts";
import { aceLeadBonus, acePairBaitBonus, acePairLeadPenalty, leadJokerPenalty, partnerTopTrumpPairPenalty, safePointLeadBonus, sacrificePairLeadBonus, splitBigPairPenalty, splitKingLeadBonus, topTrumpPairBaitBonus } from "./ai/leadBonuses.ts";
import { generateThrowLeadCandidates, generateTractorLeadCandidates, scoreMultiLead, scoreRuffBaitLead, scoreWinningMultiLead } from "./ai/leadCandidates.ts";
import { breakStructurePenalty, bigTrumpEmptyTrickPenalty, giveAwayDoorBossPenalty, pointCardPassPenalty, pointFeedBigTrumpPenalty } from "./ai/followBonuses.ts";
import { SURE_WIN_FEED_POINT_BONUS } from "./ai/constants.ts";
import { searchTrick } from "./ai/search.ts";
import { partnerSureWinAfter, partnerSureWinContext } from "./ai/sureWin.ts";
import { wholeHandLead } from "./ai/wholeHand.ts";
/**
 * 选择着法。
 *
 * 单张墩使用完美信息搜索；多张领出（对子 / 拖拉机 / 甩牌）先用
 * 「钓主」「必胜」两种专项规则评分，没有命中时用 `scoreMultiLead`
 * 做通用评估。多张跟牌仍使用基础合法策略。
 */
export function aiChoosePlay(
  state: PlayState,
  hands: Hands,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  const player = state.turn;
  const hand = hands[player];

  if (!state.trick.leadDoor && state.trick.plays.length === 0) {
    // 整手牌可以一把打出、且对手都压不过 → 直接全部打出
    const whole = wholeHandLead(hands, player, trumpSuit, levelRank);
    if (whole) return whole;

    let bestCards: Card[] | null = null;
    let bestScore = -Infinity;
    const rootTeam = teamOf(player);

    for (const card of hand) {
      const lead = analyzeShape([card], trumpSuit, levelRank);
      const firstPlay = {
        player,
        cards: [card],
        handType: HandType.Single,
      };
      const remainingHands: Hands = {
        ...hands,
        [player]: hand.filter(candidate => candidate.id !== card.id),
      };
      const leadBonus = safePointLeadBonus(card, hands, player, trumpSuit, levelRank)
        + aceLeadBonus([card], lead, hands, player, trumpSuit, levelRank);
      const splitBonus = splitKingLeadBonus(card, hands, player, trumpSuit, levelRank);
      const strategicBonus = splitBonus
        - leadJokerPenalty(card, trumpSuit, levelRank)
        - splitBigPairPenalty(card, hands, player, trumpSuit, levelRank);
      const score = searchTrick(
        remainingHands,
        nextPlayer(player),
        [firstPlay],
        lead,
        rootTeam,
        trumpSuit,
        levelRank,
        leadBonus,
        true,
        strategicBonus,
        bestScore,
        Infinity,
      );
      if (score > bestScore) {
        bestScore = score;
        bestCards = [card];
      }
    }

    // 多张领出候选：对子 / 拖拉机 / 甩牌（含主牌门）。
    // 先按「钓主」「必胜」两个专项规则评分，没命中时用通用评估与单张公平竞争。
    const otherHands = ALL_POSITIONS
      .filter(pos => pos !== player)
      .map(pos => hands[pos]);
    const leadDoors = new Set<Suit | "trump">();
    for (const card of hand) {
      leadDoors.add(doorOf(card, trumpSuit, levelRank));
    }

    const seen = new Set<string>();
    for (const door of leadDoors) {
      const isTrumpDoor = door === "trump";
      const doorCards = hand.filter(
        card => doorOf(card, trumpSuit, levelRank) === door,
      );
      const akThrows: Card[][] = [];
      if (!isTrumpDoor) {
        const aces = doorCards.filter(card => card.rank === Rank.Ace);
        const kings = doorCards.filter(card => card.rank === Rank.King);
        for (const ace of aces) {
          for (const king of kings) {
            akThrows.push([ace, king]);
          }
        }
      }
      // 主牌门只考虑对子 / 拖拉机（吊主），不生成主牌甩牌
      const candidates: Card[][] = [
        ...leadPairUnits(doorCards, trumpSuit, levelRank)
          .map(unit => unit.cards),
        ...generateTractorLeadCandidates(doorCards, trumpSuit, levelRank),
        ...(isTrumpDoor
          ? []
          : [
              ...generateThrowLeadCandidates(doorCards, trumpSuit, levelRank),
              ...akThrows,
            ]),
      ];

      for (const cards of candidates) {
        const key = cards.map(card => card.id).sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key);

        const lead = analyzeShape(cards, trumpSuit, levelRank);
        if (lead.door === null) continue;
        // 甩牌会被三家拦住时自动出小，不作为钓主候选
        if (lead.type === HandType.Throw
          && throwFallback(cards, otherHands, trumpSuit, levelRank) !== null) {
          continue;
        }

        const ruffBaitScore = scoreRuffBaitLead(
          cards, lead, hands, player, trumpSuit, levelRank,
        );
        // 保留惩罚：主牌多张领出同样不该交出王；空甩一对 A 也降低评级
        const holdPenalty = cards.reduce(
          (sum, card) => sum + leadJokerPenalty(card, trumpSuit, levelRank), 0,
        ) + acePairLeadPenalty(cards, lead, hands, player, trumpSuit, levelRank);
        // 小主对领出会逼对家打掉手里唯一的大主对（对大王 / 对小王 / 级牌对）→ 降权
        const dragPenalty = partnerTopTrumpPairPenalty(
          cards, lead, hands, player, trumpSuit, levelRank,
        );
        // A + 一对大牌 一起甩（副牌 A 的评级加成）；钓主本来就是送牌出去挨毙，不加
        const aceBonus = ruffBaitScore !== null
          ? 0
          : aceLeadBonus(cards, lead, hands, player, trumpSuit, levelRank);
        // 副牌对子「敢弃」的加成（钓大对子 / 对手无强势副牌 / 保住有分的对子）
        const sacrificeBonus = ruffBaitScore !== null
          ? 0
          : sacrificePairLeadBonus(cards, lead, hands, player, trumpSuit, levelRank);
        // 小对子钓出对手最强主牌对（对大王 / 对小王 / 级牌对）→ 送分便宜，换掉控制牌
        const topPairBait = topTrumpPairBaitBonus(
          cards, lead, hands, player, trumpSuit, levelRank,
        );
        // 小对子钓出对手的一对 A（本墩送分 ≤ 15 才算划算）→ 与「副牌对子敢弃」互斥
        const acePairBait = ruffBaitScore !== null
          ? 0
          : acePairBaitBonus(cards, lead, hands, player, trumpSuit, levelRank);
        const pairBaitBonus = acePairBait > 0 ? acePairBait : sacrificeBonus;
        const score = (ruffBaitScore !== null
          ? ruffBaitScore
          : (scoreWinningMultiLead(cards, lead, hands, player, trumpSuit, levelRank)
            ?? scoreMultiLead(cards, lead, hands, player, trumpSuit, levelRank))
            - holdPenalty - dragPenalty) + aceBonus + pairBaitBonus + topPairBait;
        if (score > bestScore) {
          bestScore = score;
          bestCards = cards;
        }
      }
    }

    return bestCards ?? chooseLead(hand, trumpSuit, levelRank);
  }

  if (state.trick.leadCount === 1) {
    const lead: HandShape = {
      type: state.trick.leadType,
      door: state.trick.leadDoor,
      count: state.trick.leadCount,
      pairs: state.trick.leadPairs,
      tractor: state.trick.leadTractor,
      maxTractor: state.trick.leadMaxTractor,
      tractorRuns: state.trick.leadTractorRuns,
    };
    const rootTeam = teamOf(player);
    let bestCard: Card | null = null;
    let bestScore = -Infinity;
    // 对家「必然」拿下这一墩（无论其余玩家怎么合法出牌）→ 加分优先级提高
    const sureWin = partnerSureWinContext(state, hands, player, lead, trumpSuit, levelRank);

    for (const card of hand) {
      if (!validateFollow(hand, lead, [card], trumpSuit, levelRank).ok) continue;

      const keepsSureWin = sureWin !== null
        && partnerSureWinAfter(sureWin, [card], state, lead, trumpSuit, levelRank);

      const play = {
        player,
        cards: [card],
        handType: HandType.Single,
      };
      const remainingHands: Hands = {
        ...hands,
        [player]: hand.filter(candidate => candidate.id !== card.id),
      };
      const strategicBonus = (keepsSureWin ? 0 : pointCardPassPenalty(
        state, hands, player, trumpSuit, levelRank, card,
      )) - breakStructurePenalty(card, hands[player], trumpSuit, levelRank)
        - bigTrumpEmptyTrickPenalty(state, lead, card, trumpSuit, levelRank)
        - (keepsSureWin ? 0 : pointFeedBigTrumpPenalty(
          state, hands, player, lead, card, trumpSuit, levelRank,
        ))
        - giveAwayDoorBossPenalty(
          card, hands[player], hands, player, trumpSuit, levelRank,
        );
      let score = searchTrick(
        remainingHands,
        nextPlayer(player),
        [...state.trick.plays, play],
        lead,
        rootTeam,
        trumpSuit,
        levelRank,
        0,
        false,
        strategicBonus,
        bestScore,
        Infinity,
      );
      if (keepsSureWin) {
        score += trickPoints([card]) * SURE_WIN_FEED_POINT_BONUS;
      }
      if (score > bestScore) {
        bestScore = score;
        bestCard = card;
      }
    }

    return bestCard ? [bestCard] : chooseFollow(hand, lead, trumpSuit, levelRank);
  }

  const lead: HandShape = {
    type: state.trick.leadType,
    door: state.trick.leadDoor,
    count: state.trick.leadCount,
    pairs: state.trick.leadPairs,
    tractor: state.trick.leadTractor,
    maxTractor: state.trick.leadMaxTractor,
    tractorRuns: state.trick.leadTractorRuns,
  };
  // 多张跟牌：几种典型跟法都评分后再选（该抢的墩抢下来，该垫的分垫给对家）
  return chooseScoredFollow(state, hands, player, lead, trumpSuit, levelRank);
}