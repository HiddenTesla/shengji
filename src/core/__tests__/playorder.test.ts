// ============================================================
// 出牌展示顺序测试（hand.ts::sortPlayedDesc + applyPlay 接线）
// 甩牌 / 杂牌跟牌：牌要「从大到小」摆出来，且同门的牌聚在一起，
// 不能把对子、拖拉机拆到别的门中间去。
// ============================================================

import { sortPlayedDesc } from '../hand.ts';
import { type Hands, applyPlay, createPlayState } from '../play.ts';
import {
  type Card,
  PlayerPosition,
  Rank,
  Suit,
} from '../types.ts';
import { cardShortName } from '../card.ts';
import { describe, expectEqual, expectTrue, it } from './harness.ts';

// 主牌 ♠、级牌 2
const TRUMP: Suit | null = Suit.Spade;
const LEVEL = Rank.Two;
const R = Rank;
const S = Suit;

let uid = 0;
const c = (suit: Suit, rank: Rank): Card => ({
  id: `${suit}${rank}#${uid++}`,
  suit,
  rank,
});

const names = (cards: Card[]) => cards.map(cardShortName);
const sortedNames = (cards: Card[]) => names(sortPlayedDesc(cards, TRUMP, LEVEL));

// ------------------------------------------------------------

describe('sortPlayedDesc：门内从大到小', () => {
  it('同一门的杂牌按点数降序', () => {
    expectEqual(
      sortedNames([
        c(S.Heart, R.Three), c(S.Heart, R.Ace), c(S.Heart, R.Ten),
      ]),
      ['HA', 'H10', 'H3'],
    );
  });

  it('级牌属主牌门，排在所有副牌之前', () => {
    expectEqual(
      sortedNames([c(S.Heart, R.Ace), c(S.Heart, R.Two), c(S.Heart, R.King)]),
      ['H2', 'HA', 'HK'],
    );
  });
});

describe('sortPlayedDesc：对子 / 拖拉机不会被拆开', () => {
  it('对子中间夹着别的门 → 聚到一起', () => {
    // ♣7 ♣7 被 ♦9 隔开
    expectEqual(
      sortedNames([c(S.Club, R.Seven), c(S.Diamond, R.Nine), c(S.Club, R.Seven)]),
      ['D9', 'C7', 'C7'],
    );
  });

  it('拖拉机被同点数的别门牌隔开 → 仍然相邻', () => {
    // 拖拉机 ♠? 用副牌门：♣5 ♣6 拖拉机 + ♦6
    expectEqual(
      sortedNames([c(S.Club, R.Five), c(S.Diamond, R.Six), c(S.Club, R.Six)]),
      ['C6', 'C5', 'D6'],
    );
  });

  it('多门按该门最大牌从大到小，主牌门永远最前', () => {
    expectEqual(
      sortedNames([
        c(S.Club, R.Eight), c(S.Joker, R.SmallJoker), c(S.Heart, R.Nine),
        c(S.Spade, R.Five), c(S.Club, R.Seven),
      ]),
      ['J-小王', 'S5', 'H9', 'C8', 'C7'],
    );
  });

  it('不修改传入的数组', () => {
    const input = [c(S.Club, R.Seven), c(S.Diamond, R.Nine)];
    const before = names(input);
    sortPlayedDesc(input, TRUMP, LEVEL);
    expectEqual(names(input), before);
  });

  it('无主时四门级牌同槽位：同花色的对子仍然挨在一起', () => {
    // 东家出 S2 C2 S2（无主，级牌 2）→ S2 两张必须先聚拢，不能被 C2 隔开
    expectEqual(
      names(sortPlayedDesc(
        [c(S.Spade, R.Two), c(S.Club, R.Two), c(S.Spade, R.Two)],
        null,
        R.Two,
      )),
      ['S2', 'S2', 'C2'],
    );
    expectEqual(
      names(sortPlayedDesc(
        [c(S.Spade, R.Two), c(S.Club, R.Two), c(S.Spade, R.Two), c(S.Club, R.Two)],
        null,
        R.Two,
      )),
      ['S2', 'S2', 'C2', 'C2'],
    );
  });
});

describe('applyPlay：实际出牌即按展示顺序记录', () => {
  /** 东家领出 3 张 ♦，西家断♦ 用杂牌跟 3 张 */
  function setup() {
    const lead = [c(S.Diamond, R.Ace), c(S.Diamond, R.King), c(S.Diamond, R.Nine)];
    const hands: Hands = {
      [PlayerPosition.East]: lead,
      [PlayerPosition.North]: [],
      [PlayerPosition.South]: [],
      [PlayerPosition.West]: [
        c(S.Club, R.Eight), c(S.Spade, R.Three), c(S.Heart, R.Nine),
      ],
    };
    let state = createPlayState(PlayerPosition.East);
    state = applyPlay(hands, state, PlayerPosition.East, lead, TRUMP, LEVEL).state;
    state = applyPlay(
      hands,
      state,
      PlayerPosition.West,
      hands[PlayerPosition.West],
      TRUMP,
      LEVEL,
    ).state;
    return { state };
  }

  it('杂牌跟牌：主牌门在前、各门从大到小', () => {
    const { state } = setup();
    const west = state.trick.plays.find(p => p.player === PlayerPosition.West);
    // 传入顺序是 ♣8 ♠3 ♥9 —— 记录顺序应为 ♠3 → ♥9 → ♣8
    expectEqual(names(west?.cards ?? []), ['S3', 'H9', 'C8']);
  });

  it('对子跟牌聚在一起', () => {
    const lead = [c(S.Diamond, R.Ace), c(S.Diamond, R.King), c(S.Diamond, R.Nine)];
    const hands: Hands = {
      [PlayerPosition.East]: lead,
      [PlayerPosition.North]: [],
      [PlayerPosition.South]: [],
      [PlayerPosition.West]: [
        c(S.Club, R.Seven), c(S.Heart, R.Four), c(S.Club, R.Seven),
      ],
    };
    let state = createPlayState(PlayerPosition.East);
    state = applyPlay(hands, state, PlayerPosition.East, lead, TRUMP, LEVEL).state;
    state = applyPlay(
      hands,
      state,
      PlayerPosition.West,
      hands[PlayerPosition.West],
      TRUMP,
      LEVEL,
    ).state;
    const west = state.trick.plays.find(p => p.player === PlayerPosition.West);
    // 传入顺序是 ♣7 ♥4 ♣7 —— 记录顺序应为 ♣7 ♣7（同门聚拢）→ ♥4
    expectEqual(names(west?.cards ?? []), ['C7', 'C7', 'H4']);
  });

  it('甩牌被拦时，原想甩的牌也是降序', () => {
    // 东家想甩 ♣K ♣Q，北家手里有 ♣A → 被拦，改成出最小的单张 ♣Q
    const attempt = [c(S.Club, R.Queen), c(S.Club, R.King)];
    const hands: Hands = {
      [PlayerPosition.East]: attempt,
      [PlayerPosition.North]: [c(S.Club, R.Ace)],
      [PlayerPosition.South]: [],
      [PlayerPosition.West]: [],
    };
    const state = createPlayState(PlayerPosition.East);
    const res = applyPlay(hands, state, PlayerPosition.East, attempt, TRUMP, LEVEL).state;
    expectTrue(res.trick.throwBlocked, '应当被拦');
    expectEqual(names(res.trick.throwAttempt), ['CK', 'CQ']);
    expectEqual(names(res.trick.plays[0]?.cards ?? []), ['CQ']);
  });
});
