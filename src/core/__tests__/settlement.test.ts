// ============================================================
// 局末结算：未抠底时底牌分计入庄家逃分
// ============================================================

import { type PlayState, collectTrick } from "../play.ts";
import {
  type Card,
  HandType,
  PlayerPosition,
  Rank,
  Suit,
} from "../types.ts";
import { describe, expectEqual, it } from "./harness.ts";

function card(suit: Suit, rank: Rank, id: string): Card {
  return { id, suit, rank };
}

const EMPTY_HANDS = {
  [PlayerPosition.East]: [] as Card[],
  [PlayerPosition.South]: [] as Card[],
  [PlayerPosition.West]: [] as Card[],
  [PlayerPosition.North]: [] as Card[],
};

/** 末墩：四家各出一张（南 3 / 西 4 / 北 6 / 东 5，共 5 分）；赢家由参数指定，庄家 = 东家 */
function lastTrickState(
  winner: PlayerPosition,
  bankerPoints = 0,
  defendingPoints = 0,
): PlayState {
  return {
    banker: PlayerPosition.East,
    turn: PlayerPosition.South,
    trick: {
      leadPlayer: PlayerPosition.South,
      leadDoor: Suit.Heart,
      leadCount: 1,
      leadType: HandType.Single,
      leadPairs: 0,
      leadTractor: 0,
      leadMaxTractor: 0,
      leadTractorRuns: [],
      throwBlocked: false,
      throwAttempt: [],
      plays: [
        {
          player: PlayerPosition.South,
          cards: [card(Suit.Heart, Rank.Three, "H3#0")],
          handType: HandType.Single,
        },
        {
          player: PlayerPosition.West,
          cards: [card(Suit.Heart, Rank.Four, "H4#0")],
          handType: HandType.Single,
        },
        {
          player: PlayerPosition.North,
          cards: [card(Suit.Heart, Rank.Six, "H6#0")],
          handType: HandType.Single,
        },
        {
          player: PlayerPosition.East,
          cards: [card(Suit.Heart, Rank.Five, "H5#0")],
          handType: HandType.Single,
        },
      ],
      complete: true,
      winner,
    },
    tricks: [],
    defendingPoints,
    bankerPoints,
    bottom: null,
  };
}

/** 底牌：两张 5 + 一张 10 = 20 分 */
function bottom20(): Card[] {
  return [
    card(Suit.Spade, Rank.Five, "S5#0"),
    card(Suit.Heart, Rank.Five, "H5#1"),
    card(Suit.Club, Rank.Ten, "C10#0"),
    card(Suit.Club, Rank.Three, "C3#0"),
    card(Suit.Diamond, Rank.Three, "D3#0"),
    card(Suit.Spade, Rank.Four, "S4#0"),
    card(Suit.Heart, Rank.Six, "H6#1"),
    card(Suit.Diamond, Rank.Seven, "D7#0"),
  ];
}

describe("局末结算：未抠底时底牌分计入庄家逃分", () => {
  it("庄家方赢末墩 → 庄家逃分 = 墩分 + 底牌分", () => {
    // 末墩由庄家方（东家）大出：墩内 5 分记庄家；底牌 20 分未抠底 → 也计入庄家逃分
    const result = collectTrick(
      EMPTY_HANDS,
      lastTrickState(PlayerPosition.East),
      bottom20(),
      null,
      Rank.Two,
    );
    expectEqual(result.state.bottom?.taken, false);
    expectEqual(result.state.defendingPoints, 0);
    expectEqual(result.state.bankerPoints, 5 + 20);
  });

  it("闲家赢末墩 → 底牌分 × 倍数计入闲家得分，不计入庄家逃分", () => {
    const result = collectTrick(
      EMPTY_HANDS,
      lastTrickState(PlayerPosition.South),
      bottom20(),
      null,
      Rank.Two,
    );
    expectEqual(result.state.bottom?.taken, true);
    expectEqual(result.state.bottom?.multiplier, 2);
    expectEqual(result.state.defendingPoints, 5 + 20 * 2);
    expectEqual(result.state.bankerPoints, 0);
  });
});
