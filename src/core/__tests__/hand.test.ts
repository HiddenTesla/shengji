// ============================================================
// 垫牌顺序（hand.ts::sortForDiscard / sortByStrengthAsc）测试
//
// 原则（用户 2026-12）：没有分的时候，牌力就等于实际大小（门内槽位）。
// 分档只用来区分「有没有分 / 是不是大牌」，不能把没有分但很强的大牌
// （尤其是级牌）当成「0 分小牌」先送出去。
// ============================================================

import { type Card, RANK_NAME, Rank, Suit } from '../types.ts';
import { sortForDiscard } from '../hand.ts';
import { describe, expectEqual, it } from './harness.ts';

let uid = 0;
/** 造一张牌（id 唯一即可） */
const c = (suit: Suit, rank: Rank): Card => ({
  id: `${suit}${rank}-discard#${uid++}`,
  suit,
  rank,
});

const names = (cards: Card[]): string[] => cards.map(card => `${card.suit}${RANK_NAME[card.rank]}`);

describe('垫牌顺序：没有分时按实际大小排', () => {
  it('有主（主 ♦ / 级 4）：级牌排在 Q、A 之后，先送小主牌', () => {
    // 南家手里 8 张主：♦9 ♦10 ♦J ♦Q ♦A + 三张不同花色的级牌 4。
    // 级牌没有分，但槽位 12 比 A（11）还大，必须最后才送。
    const cards = [
      c(Suit.Diamond, Rank.Nine),
      c(Suit.Diamond, Rank.Jack),
      c(Suit.Diamond, Rank.Queen),
      c(Suit.Diamond, Rank.Ace),
      c(Suit.Spade, Rank.Four),
      c(Suit.Heart, Rank.Four),
      c(Suit.Club, Rank.Four),
      c(Suit.Diamond, Rank.Ten),
    ];
    expectEqual(
      names(sortForDiscard(cards, Suit.Diamond, Rank.Four)),
      ['D9', 'DJ', 'D10', 'DQ', 'DA', 'S4', 'H4', 'C4'],
      '垫牌顺序',
    );
  });

  it('级牌是主花色时同理：主级牌排在副级牌之后', () => {
    const cards = [
      c(Suit.Diamond, Rank.Four),
      c(Suit.Heart, Rank.Four),
      c(Suit.Diamond, Rank.Ace),
    ];
    expectEqual(
      names(sortForDiscard(cards, Suit.Diamond, Rank.Four)),
      ['DA', 'H4', 'D4'],
      '垫牌顺序',
    );
  });

  it('5 仍然排在 0 分小牌之后、10 / Q / K / A 之前', () => {
    const cards = [
      c(Suit.Heart, Rank.Five),
      c(Suit.Heart, Rank.Six),
      c(Suit.Heart, Rank.Queen),
    ];
    expectEqual(
      names(sortForDiscard(cards, Suit.Spade, Rank.Two)),
      ['H6', 'H5', 'HQ'],
      '垫牌顺序',
    );
  });

  it('5 的保留优先级仍高于 6 / 7 / 8 / 9 / J', () => {
    const cards = [
      c(Suit.Heart, Rank.Six),
      c(Suit.Heart, Rank.Seven),
      c(Suit.Heart, Rank.Five),
    ];
    expectEqual(
      names(sortForDiscard(cards, Suit.Spade, Rank.Two)),
      ['H6', 'H7', 'H5'],
      '垫牌顺序',
    );
  });

  it('无主（级牌 2）：级牌本身就是最小的主牌，仍然最先送', () => {
    const cards = [
      c(Suit.Spade, Rank.Two),
      c(Suit.Joker, Rank.SmallJoker),
      c(Suit.Joker, Rank.BigJoker),
    ];
    expectEqual(
      names(sortForDiscard(cards, null, Rank.Two)),
      ['S2', 'J小王', 'J大王'],
      '垫牌顺序',
    );
  });
});
