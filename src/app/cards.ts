// ============================================================
// App 层与「手牌 → UI 下标 / 已出牌」相关的纯函数（从 App.tsx 拆出）
// ============================================================

import { groupCardsForDisplay } from "../core/card.ts";
import { type HandShape, mandatoryFollowCards } from "../core/hand.ts";
import { type PlayState, type TrickState } from "../core/play.ts";
import {
  type Card,
  type PlayedCards,
  type Rank,
  type Suit,
} from "../core/types.ts";

/** 记牌器：本局已经出的每一手牌（已收的墩 + 当前墩已出的牌） */
export function playedPlaysOf(state: PlayState | null): PlayedCards[] {
  if (!state) return [];
  const plays: PlayedCards[] = [];
  for (const trick of state.tricks) plays.push(...trick.plays);
  plays.push(...state.trick.plays);
  return plays;
}

/**
 * 跟牌「必出牌」→ 在 `groupCardsForDisplay(...).flatMap(g => g.cards)` 中的下标。
 * UI 的选中态就是这套下标（南家 / 北家 / 东家 / 西家共用同一顺序）。
 */
export function forcedFollowIndicesOf(
  hand: Card[],
  trick: TrickState,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Set<number> {
  const result = new Set<number>();
  if (trick.complete || trick.leadDoor === null || trick.leadCount <= 0) {
    return result;
  }

  const lead: HandShape = {
    type: trick.leadType,
    door: trick.leadDoor,
    count: trick.leadCount,
    pairs: trick.leadPairs,
    tractor: trick.leadTractor,
    maxTractor: trick.leadMaxTractor,
    tractorRuns: trick.leadTractorRuns,
  };
  const forced = mandatoryFollowCards(hand, lead, trumpSuit, levelRank);
  if (forced.length === 0) return result;

  const ids = new Set(forced.map(c => c.id));
  const flat = groupCardsForDisplay(hand, trumpSuit, levelRank)
    .flatMap(g => g.cards);
  flat.forEach((card, index) => {
    if (ids.has(card.id)) result.add(index);
  });
  return result;
}
