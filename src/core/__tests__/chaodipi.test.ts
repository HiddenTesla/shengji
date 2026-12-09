// ============================================================
// 炒地皮：叫品大小 / 自保限制 / 炒底队列 / 200 封顶
// ============================================================

import { describe, expectEqual, expectTrue, it } from "./harness.ts";
import {
  BidStrength,
  type Declaration,
  bidPower,
  canDeclareWhileDealing,
  canOverride,
  robbingQueue,
} from "../bidding.ts";
import { type PlayState, collectTrick } from "../play.ts";
import {
  type Card,
  DEFAULT_RULE_OPTIONS,
  GAME_VARIANT_CHAODIPI,
  GAME_VARIANT_STANDARD,
  HandType,
  PlayerPosition,
  Rank,
  Suit,
  type RuleOptions,
} from "../types.ts";

const CHAO: RuleOptions = { ...DEFAULT_RULE_OPTIONS, variant: GAME_VARIANT_CHAODIPI };
const STD: RuleOptions = { ...DEFAULT_RULE_OPTIONS, variant: GAME_VARIANT_STANDARD };

function decl(
  player: PlayerPosition,
  suit: Suit | null,
  strength: BidStrength,
): Declaration {
  return { player, suit, strength, cardIds: [] };
}

function card(suit: Suit, rank: Rank, copy: number): Card {
  return { id: `${suit}-${rank}-${copy}`, suit, rank };
}

describe("炒地皮 · 叫品大小", () => {
  it("单张 < 对♦ < 对♣ < 对♥ < 对♠ < 对小王 < 对大王", () => {
    const order = [
      bidPower(decl(PlayerPosition.South, Suit.Heart, BidStrength.Single), GAME_VARIANT_CHAODIPI),
      bidPower(decl(PlayerPosition.South, Suit.Diamond, BidStrength.Pair), GAME_VARIANT_CHAODIPI),
      bidPower(decl(PlayerPosition.South, Suit.Club, BidStrength.Pair), GAME_VARIANT_CHAODIPI),
      bidPower(decl(PlayerPosition.South, Suit.Heart, BidStrength.Pair), GAME_VARIANT_CHAODIPI),
      bidPower(decl(PlayerPosition.South, Suit.Spade, BidStrength.Pair), GAME_VARIANT_CHAODIPI),
      bidPower(decl(PlayerPosition.South, null, BidStrength.SmallJokerPair), GAME_VARIANT_CHAODIPI),
      bidPower(decl(PlayerPosition.South, null, BidStrength.BigJokerPair), GAME_VARIANT_CHAODIPI),
    ];
    for (let i = 1; i < order.length; i++) {
      expectTrue(order[i] > order[i - 1], `第 ${i} 档应大于第 ${i - 1} 档`);
    }
  });

  it("只能用更大的对子反主（花色有大小）", () => {
    const heart = decl(PlayerPosition.South, Suit.Heart, BidStrength.Pair);
    const club = decl(PlayerPosition.West, Suit.Club, BidStrength.Pair);
    const spade = decl(PlayerPosition.West, Suit.Spade, BidStrength.Pair);
    const smallJoker = decl(PlayerPosition.South, null, BidStrength.SmallJokerPair);
    expectTrue(canOverride(heart, club, CHAO), "♥ 对可以反 ♣ 对");
    expectTrue(!canOverride(club, heart, CHAO), "♣ 对不能反 ♥ 对");
    expectTrue(canOverride(spade, heart, CHAO), "♠ 对可以反 ♥ 对");
    expectTrue(!canOverride(spade, smallJoker, CHAO), "♠ 对不能反对小王");
    expectTrue(canOverride(decl(PlayerPosition.West, null, BidStrength.BigJokerPair), smallJoker, CHAO), "对大王可以反对小王");
  });

  it("单张不能反任何叫品；对子可以反单张", () => {
    const singleSpade = decl(PlayerPosition.South, Suit.Spade, BidStrength.Single);
    const singleHeart = decl(PlayerPosition.West, Suit.Heart, BidStrength.Single);
    const pairDiamond = decl(PlayerPosition.West, Suit.Diamond, BidStrength.Pair);
    expectTrue(!canOverride(singleHeart, singleSpade, CHAO), "两个单张互不能反");
    expectTrue(!canOverride(singleSpade, singleSpade, CHAO), "同一个单张也不能再反");
    expectTrue(canOverride(pairDiamond, singleSpade, CHAO), "对♦ 可以反任意单张");
  });

  it("常规升级仍按「对子同档不分花色」", () => {
    const heart = decl(PlayerPosition.South, Suit.Heart, BidStrength.Pair);
    const club = decl(PlayerPosition.West, Suit.Club, BidStrength.Pair);
    expectTrue(!canOverride(heart, club, STD), "常规：对子之间不能互反");
  });
});

describe("炒地皮 · 发牌阶段反主规则", () => {
  const current = decl(PlayerPosition.South, Suit.Heart, BidStrength.Single);
  const banker = PlayerPosition.West;

  it("只有庄家可以在发牌阶段反主", () => {
    const pair = decl(PlayerPosition.West, Suit.Spade, BidStrength.Pair);
    expectTrue(
      canDeclareWhileDealing(pair, current, GAME_VARIANT_CHAODIPI, banker),
      "庄家可以反主",
    );
    expectTrue(canOverride(pair, current, CHAO), "更大的对子可以反单张");
    expectTrue(
      !canDeclareWhileDealing(pair, current, GAME_VARIANT_CHAODIPI, PlayerPosition.East),
      "非庄家不能反主",
    );
    expectTrue(
      !canDeclareWhileDealing(pair, current, GAME_VARIANT_CHAODIPI, null),
      "未指定庄家时（抢庄局）其他玩家不能反主",
    );
  });

  it("庄家反主仍受叫品大小限制", () => {
    const heartPair = decl(PlayerPosition.South, Suit.Heart, BidStrength.Pair);
    const clubPair = decl(PlayerPosition.West, Suit.Club, BidStrength.Pair);
    const spadePair = decl(PlayerPosition.West, Suit.Spade, BidStrength.Pair);
    expectTrue(
      canDeclareWhileDealing(clubPair, heartPair, GAME_VARIANT_CHAODIPI, banker),
      "庄家可以发起反主",
    );
    expectTrue(!canOverride(clubPair, heartPair, CHAO), "但对♣ 不能反对♥");
    expectTrue(canOverride(spadePair, heartPair, CHAO), "对♠ 可以反对♥");
  });

  it("亮主者可以用同花色级牌自保（单张 → 对子）", () => {
    const pair = decl(PlayerPosition.South, Suit.Heart, BidStrength.Pair);
    expectTrue(
      canDeclareWhileDealing(pair, current, GAME_VARIANT_CHAODIPI, banker),
      "同花色补成对子可以自保",
    );
    expectTrue(
      canOverride(pair, current, CHAO),
      "自保在 allowSelfOverride=false 时也允许",
    );
  });

  it("任何人都不能反自己（换门 / 改无主）", () => {
    const otherSuit = decl(PlayerPosition.South, Suit.Spade, BidStrength.Pair);
    expectTrue(
      !canDeclareWhileDealing(otherSuit, current, GAME_VARIANT_CHAODIPI, banker),
      "发牌阶段不能换门",
    );
    expectTrue(
      !canOverride(otherSuit, current, CHAO),
      "换门属于反自己，默认不允许",
    );
    const noTrump = decl(PlayerPosition.South, null, BidStrength.BigJokerPair);
    expectTrue(
      !canDeclareWhileDealing(noTrump, current, GAME_VARIANT_CHAODIPI, banker),
      "发牌阶段不能改无主",
    );
  });
});

describe("炒地皮 · 炒底队列", () => {
  it("从埋底者下家开始，跳过当前叫品持有者", () => {
    const current = decl(PlayerPosition.East, Suit.Heart, BidStrength.Pair);
    expectEqual(
      robbingQueue(PlayerPosition.East, current),
      [PlayerPosition.North, PlayerPosition.West, PlayerPosition.South],
    );
  });

  it("反主者埋底后，队列从新埋底者下家重新开始", () => {
    const current = decl(PlayerPosition.North, Suit.Spade, BidStrength.Pair);
    expectEqual(
      robbingQueue(PlayerPosition.North, current),
      [PlayerPosition.West, PlayerPosition.South, PlayerPosition.East],
    );
  });

  it("没有叫品（翻底定主）时不进入炒底", () => {
    expectEqual(robbingQueue(PlayerPosition.East, null), []);
  });
});

describe("炒地皮 · 闲家得分 200 封顶", () => {
  it("超过 200 拉平为 200；不传上限则不封顶", () => {
    const bankers = PlayerPosition.East;
    const plays = [
      { player: PlayerPosition.South, cards: [card(Suit.Spade, Rank.King, 0), card(Suit.Spade, Rank.Five, 0)], handType: HandType.Pair },
      { player: PlayerPosition.West, cards: [card(Suit.Heart, Rank.King, 0), card(Suit.Heart, Rank.Five, 0)], handType: HandType.Pair },
      { player: PlayerPosition.North, cards: [card(Suit.Club, Rank.King, 0), card(Suit.Club, Rank.Five, 0)], handType: HandType.Pair },
      { player: PlayerPosition.East, cards: [card(Suit.Diamond, Rank.King, 0), card(Suit.Diamond, Rank.Five, 0)], handType: HandType.Pair },
    ];
    const state: PlayState = {
      banker: bankers,
      turn: PlayerPosition.South,
      trick: {
        leadPlayer: PlayerPosition.South,
        leadDoor: Suit.Spade,
        leadCount: 2,
        leadType: HandType.Pair,
        leadPairs: 1,
        leadTractor: 0,
        leadMaxTractor: 0,
        leadTractorRuns: [],
        throwBlocked: false,
        throwAttempt: [],
        plays,
        complete: true,
        winner: PlayerPosition.South,
      },
      tricks: [],
      defendingPoints: 0,
      bankerPoints: 0,
      bottom: null,
    };
    const bottom = [
      card(Suit.Spade, Rank.Ten, 0), card(Suit.Spade, Rank.Ten, 1),
      card(Suit.Heart, Rank.Ten, 0), card(Suit.Heart, Rank.Ten, 1),
      card(Suit.Club, Rank.Ten, 0), card(Suit.Club, Rank.Ten, 1),
      card(Suit.Diamond, Rank.Ten, 0), card(Suit.Diamond, Rank.Ten, 1),
    ];
    const hands = { E: [], S: [], W: [], N: [] };
    const uncapped = collectTrick(hands, state, bottom, null, Rank.Two);
    expectTrue(uncapped.state.defendingPoints > 200, "不封顶时应超过 200");
    const capped = collectTrick(hands, state, bottom, null, Rank.Two, 200);
    expectEqual(capped.state.defendingPoints, 200, "封顶后应为 200");
  });
});
