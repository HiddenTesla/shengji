// ============================================================
// 主牌优先报主策略测试
// ============================================================

import {
  DECLARE_STRATEGY_TRUMP_FIRST,
  type DeclareContext,
  chooseDeclaration,
} from "../declare/index.ts";
import {
  DEFAULT_TRUMP_FIRST_PARAMS,
  evaluateTrumpFirst,
  mainLevelNetPoints,
} from "../declare/trumpFirst.ts";
import { BidStrength, type Declaration } from "../bidding.ts";
import {
  type Card,
  DEFAULT_RULE_OPTIONS,
  PlayerPosition,
  Rank,
  Suit,
} from "../types.ts";
import { describe, expectEqual, expectTrue, it } from "./harness.ts";

function card(suit: Suit, rank: Rank, id: string): Card {
  return { id, suit, rank };
}

function emptyHands(): Record<PlayerPosition, Card[]> {
  return {
    [PlayerPosition.East]: [],
    [PlayerPosition.South]: [],
    [PlayerPosition.West]: [],
    [PlayerPosition.North]: [],
  };
}

function makeContext(
  hands: Record<PlayerPosition, Card[]>,
  overrides: Partial<DeclareContext> = {},
): DeclareContext {
  return {
    visibleHands: hands,
    fullHands: hands,
    levelRank: Rank.Two,
    current: null,
    player: PlayerPosition.South,
    rules: DEFAULT_RULE_OPTIONS,
    strategy: DECLARE_STRATEGY_TRUMP_FIRST,
    ...overrides,
  };
}

describe("主牌优先 benchmark", () => {
  const hands = emptyHands();
  hands[PlayerPosition.South] = [
    card(Suit.Joker, Rank.BigJoker, "J17#0"),
    card(Suit.Joker, Rank.SmallJoker, "J16#0"),
    card(Suit.Spade, Rank.Two, "S2#0"),
    card(Suit.Heart, Rank.Two, "H2#0"),
    card(Suit.Spade, Rank.Five, "S5#0"),
    card(Suit.Spade, Rank.Five, "S5#1"),
    card(Suit.Spade, Rank.Six, "S6#0"),
    card(Suit.Spade, Rank.Six, "S6#1"),
    card(Suit.Spade, Rank.Seven, "S7#0"),
  ];

  it("统计主牌张数 / 对子 / 拖拉机张数 / 分数", () => {
    const bench = evaluateTrumpFirst(
      hands[PlayerPosition.South],
      hands,
      PlayerPosition.South,
      Rank.Two,
      Suit.Spade,
    );
    expectEqual(bench.trumpCount, 9);
    expectEqual(bench.pairCount, 2);
    expectEqual(bench.tractorCardCount, 4, "♠5♠5♠6♠6 是 2 连对（4 张）");
    expectEqual(bench.trumpPoints, 10, "♠5 两张共 10 分");
    expectEqual(bench.mainLevelNetPoints, 0, "级牌 2 不是分牌");
  });

  it("综合得分由参数权重线性组合（无魔法数字）", () => {
    const params = {
      ...DEFAULT_TRUMP_FIRST_PARAMS,
      cardWeight: 2,
      pairWeight: 3,
      tractorCardWeight: 5,
      trumpPointWeight: 7,
      mainLevelOwnershipWeight: 11,
    };
    const bench = evaluateTrumpFirst(
      hands[PlayerPosition.South],
      hands,
      PlayerPosition.South,
      Rank.Two,
      Suit.Spade,
      params,
    );
    expectEqual(
      bench.score,
      9 * 2 + 2 * 3 + 4 * 5 + 10 * 7,
    );
  });

  it("级牌为分牌时计入主级牌归属（我方 − 敌方）", () => {
    const hands5 = emptyHands();
    hands5[PlayerPosition.South] = [card(Suit.Spade, Rank.Five, "S5#0")];
    hands5[PlayerPosition.North] = [card(Suit.Spade, Rank.Five, "S5#1")];
    // 两张主级牌都在我方（南 + 北）→ +2 张 × 5 分 = +10
    expectEqual(
      mainLevelNetPoints(hands5, PlayerPosition.South, Rank.Five, Suit.Spade),
      10,
    );
    // 双方各持一张 → 0
    hands5[PlayerPosition.East] = [card(Suit.Spade, Rank.Five, "S5#1")];
    hands5[PlayerPosition.North] = [];
    expectEqual(
      mainLevelNetPoints(hands5, PlayerPosition.South, Rank.Five, Suit.Spade),
      0,
    );
    // 两张都在敌方（东 + 西）→ −2 张 × 5 分 = −10
    hands5[PlayerPosition.West] = [card(Suit.Spade, Rank.Five, "S5#0")];
    hands5[PlayerPosition.South] = [];
    expectEqual(
      mainLevelNetPoints(hands5, PlayerPosition.South, Rank.Five, Suit.Spade),
      -10,
    );
    // 非主花色 / 无主 / 非分牌级牌 → 0
    expectEqual(
      mainLevelNetPoints(hands5, PlayerPosition.South, Rank.Five, Suit.Heart),
      0,
    );
    expectEqual(
      mainLevelNetPoints(hands5, PlayerPosition.South, Rank.Five, null),
      0,
    );
    expectEqual(
      mainLevelNetPoints(hands5, PlayerPosition.South, Rank.Three, Suit.Spade),
      0,
    );
    // 级牌 5 是分牌：evaluateTrumpFirst 的 benchmark 会带入归属分
    const bothOurs = emptyHands();
    bothOurs[PlayerPosition.South] = [
      card(Suit.Spade, Rank.Five, "S5#0"),
      card(Suit.Spade, Rank.Five, "S5#1"),
    ];
    const bench = evaluateTrumpFirst(
      bothOurs[PlayerPosition.South],
      bothOurs,
      PlayerPosition.South,
      Rank.Five,
      Suit.Spade,
    );
    expectEqual(bench.mainLevelNetPoints, 10);
  });
});

describe("主牌优先决策", () => {
  it("计算所有候选后选择 benchmark 最高者", () => {
    const hands = emptyHands();
    hands[PlayerPosition.South] = [
      card(Suit.Spade, Rank.Two, "S2#0"),
      card(Suit.Spade, Rank.Two, "S2#1"),
      card(Suit.Spade, Rank.Five, "S5#0"),
      card(Suit.Spade, Rank.Five, "S5#1"),
      card(Suit.Spade, Rank.Six, "S6#0"),
      card(Suit.Spade, Rank.Six, "S6#1"),
      card(Suit.Heart, Rank.Three, "H3#0"),
    ];
    const decl = chooseDeclaration(makeContext(hands));
    expectTrue(decl !== null, "强主牌应当报主");
    expectEqual(decl?.suit, Suit.Spade);
    expectEqual(decl?.strength, BidStrength.Pair, "同花色同分时取更强的报品");
  });

  it("低于门槛不报主", () => {
    const hands = emptyHands();
    hands[PlayerPosition.South] = [card(Suit.Spade, Rank.Two, "S2#0")];
    const decl = chooseDeclaration(makeContext(hands));
    expectEqual(decl, null);
  });

  it("自己已亮主时同花色补强无条件做", () => {
    const hands = emptyHands();
    hands[PlayerPosition.South] = [
      card(Suit.Spade, Rank.Two, "S2#0"),
      card(Suit.Spade, Rank.Two, "S2#1"),
      card(Suit.Spade, Rank.Five, "S5#0"),
      card(Suit.Spade, Rank.Five, "S5#1"),
    ];
    const current: Declaration = {
      player: PlayerPosition.South,
      suit: Suit.Spade,
      strength: BidStrength.Single,
      cardIds: ["S2#0"],
    };
    const decl = chooseDeclaration(makeContext(hands, { current }));
    expectEqual(decl?.suit, Suit.Spade);
    expectEqual(decl?.strength, BidStrength.Pair);
  });

  it("已有人报主时按反主门槛选择最高分候选", () => {
    const hands = emptyHands();
    hands[PlayerPosition.South] = [
      card(Suit.Spade, Rank.Two, "S2#0"),
      card(Suit.Spade, Rank.Two, "S2#1"),
      card(Suit.Spade, Rank.Five, "S5#0"),
      card(Suit.Spade, Rank.Five, "S5#1"),
      card(Suit.Spade, Rank.Six, "S6#0"),
      card(Suit.Spade, Rank.Six, "S6#1"),
      card(Suit.Heart, Rank.Three, "H3#0"),
    ];
    const current: Declaration = {
      player: PlayerPosition.North,
      suit: Suit.Heart,
      strength: BidStrength.Single,
      cardIds: [],
    };
    const decl = chooseDeclaration(makeContext(hands, { current }));
    expectEqual(decl?.suit, Suit.Spade);
  });
});
