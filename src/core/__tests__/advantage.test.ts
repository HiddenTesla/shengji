// ============================================================
// 全知优势值（Omniscient Advantage）测试
// 用例在 import 时注册，由 scripts/run-tests.mjs 汇总执行。
// ============================================================

import { createDecks } from "../deck.ts";
import { evaluateAdvantage, evaluateTrump } from "../declare/advantage.ts";
import {
  DECLARE_STRATEGY_HAND_STRENGTH,
  DECLARE_STRATEGY_OMNISCIENT,
  chooseDeclaration,
  type DeclareContext,
} from "../declare/index.ts";
import {
  BidStrength,
  type Declaration,
} from "../bidding.ts";
import {
  type Card,
  DEFAULT_RULE_OPTIONS,
  GAME_VARIANT_CHAODIPI,
  PlayerPosition,
  Rank,
  Suit,
  Team,
} from "../types.ts";
import { describe, expectEqual, expectTrue, it } from "./harness.ts";

/**
 * 用整副 108 张牌造一个固定的四手牌：
 * 「强的牌」全部先给南北，剩下的再按 25 / 25 / 25 / 25 分给千家。
 * 南家拿前 25 张，北家拿后 25 张，东西拿余下 50 张（8 张留给底牌不用）。
 */
function dealFixed(
  isStrong: (card: Card) => boolean = () => false,
): Record<PlayerPosition, Card[]> {
  const deck = createDecks();
  const ns = [
    ...deck.filter(isStrong),
    ...deck.filter(card => !isStrong(card)),
  ].slice(0, 50);
  const usedIds = new Set(ns.map(card => card.id));
  const ew = deck.filter(card => !usedIds.has(card.id)).slice(0, 50);
  return {
    S: ns.slice(0, 25),
    N: ns.slice(25),
    E: ew.slice(0, 25),
    W: ew.slice(25),
  };
}

/** 「全部王 + 全部 ♦」都给南北 → ♦ 或王做主时南北碾压 */
const isJokerOrDiamond = (card: Card) =>
  card.suit === Suit.Joker || card.suit === Suit.Diamond;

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
    strategy: DECLARE_STRATEGY_OMNISCIENT,
    ...overrides,
  };
}

describe("全知优势值 benchmark", () => {
  it("两队预计得分之和恒等于场上分牌总和（零和）", () => {
    const hands = dealFixed();
    for (const trumpSuit of [Suit.Spade, Suit.Heart, Suit.Club, Suit.Diamond, null]) {
      const bench = evaluateTrump(hands, Rank.Two, trumpSuit);
      const sum = bench.points[Team.NS] + bench.points[Team.EW];
      expectTrue(
        Math.abs(sum - bench.totalPoints) < 1e-9,
        `${trumpSuit ?? "无主"} 下双方得分之和应等于 ${bench.totalPoints}`,
      );
      expectTrue(bench.totalPoints > 0, "手牌里应当有分牌");
    }
  });

  it("持全部王与 ♦ 的一队：♦ 当主时优势最大", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const diamond = evaluateAdvantage(hands, Rank.Two, Suit.Diamond, Team.NS);
    const spade = evaluateAdvantage(hands, Rank.Two, Suit.Spade, Team.NS);
    expectTrue(diamond.advantage > 0, "强主手应有正优势值");
    expectTrue(
      diamond.advantage > spade.advantage,
      "自己长套当主应比把主让给别人更有利",
    );
  });

  it("弱手牌在对方强主下优势为负", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const adv = evaluateAdvantage(hands, Rank.Two, Suit.Diamond, Team.EW);
    expectTrue(adv.advantage < 0, "东西两家手牌薄弱，优势值应为负");
    expectTrue(adv.own + adv.opp > 0, "仍应有分数分给双方");
  });

  it("主门控制力随主牌归属转移", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const bench = evaluateTrump(hands, Rank.Two, Suit.Diamond);
    const trumpDoor = bench.doors.find(door => door.door === "trump");
    expectTrue(trumpDoor !== undefined, "应存在主门");
    expectTrue(
      trumpDoor!.ns.control > trumpDoor!.ew.control,
      "南北持全部 ♦ 与王，主门控制力应更高",
    );
  });
});

describe("全知优势值决策", () => {
  it("强主手会亮主", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const decl = chooseDeclaration(makeContext(hands));
    expectTrue(decl !== null, "持全部王与 ♦ 时应该亮主");
  });

  it("弱手牌不亮主", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const decl = chooseDeclaration(
      makeContext(hands, { player: PlayerPosition.East }),
    );
    expectEqual(decl, null, "东西手牌没有王也没有 ♦，不该亮主");
  });

  it("自己亮的主：同花色能补成对子时无条件自保", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const current: Declaration = {
      player: PlayerPosition.South,
      suit: Suit.Diamond,
      strength: BidStrength.Single,
      cardIds: [],
    };
    const decl = chooseDeclaration(makeContext(hands, { current }));
    expectEqual(decl?.suit, Suit.Diamond, "自保应保持同花色");
    expectEqual(decl?.strength, BidStrength.Pair, "自保应升级为对子");
  });

  it("没有优势时不反主", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const current: Declaration = {
      player: PlayerPosition.North,
      suit: Suit.Spade,
      strength: BidStrength.Single,
      cardIds: [],
    };
    const decl = chooseDeclaration(
      makeContext(hands, { current, player: PlayerPosition.East }),
    );
    expectEqual(decl, null, "东西反主只会更亏，应当过牌");
  });

  it("炒地皮下退回默认策略（与原 aiChooseDeclare 一致）", () => {
    const hands = dealFixed(isJokerOrDiamond);
    const chaodipi = { ...DEFAULT_RULE_OPTIONS, variant: GAME_VARIANT_CHAODIPI };
    const omniscient = chooseDeclaration(
      makeContext(hands, { rules: chaodipi }),
    );
    const handStrength = chooseDeclaration(
      makeContext(hands, {
        rules: chaodipi,
        strategy: DECLARE_STRATEGY_HAND_STRENGTH,
      }),
    );
    expectEqual(omniscient, handStrength);
  });
});
