// ============================================================
// 「无主」等级（A 之上）：没有级牌，只有大小王为主牌
// ============================================================

import {
  type Card,
  ALL_POSITIONS,
  GamePhase,
  PlayerPosition,
  Rank,
  Suit,
  Team,
  partnerOf,
} from "../types.ts";
import {
  LEVEL_RANKS,
  advanceLevel,
  initialLevelBoard,
  levelRanks,
  requiresSpecifiedBanker,
  settleLevel,
} from "../rank.ts";
import {
  BidStrength,
  decisiveBottomIndex,
  determineTrumpFromBottom,
  getPossibleDeclarations,
} from "../bidding.ts";
import { getTrumpRank, isTrump } from "../trump.ts";
import { aiChooseBury } from "../bury.ts";
import { aiChoosePlay } from "../ai.ts";
import { createDecks, dealCards, shuffleCards } from "../deck.ts";
import {
  applyPlay,
  collectTrick,
  createPlayState,
  validatePlay,
} from "../play.ts";
import { buildStateSnapshot, parseGameState } from "../state.ts";
import { describe, expectEqual, expectTrue, it } from "./harness.ts";

function card(suit: Suit, rank: Rank, id = `${suit}-${rank}-t`): Card {
  return { id, suit, rank };
}

describe("无主等级", () => {
  it("等级表在 A 之后追加无主", () => {
    expectEqual(LEVEL_RANKS[LEVEL_RANKS.length - 2], Rank.Ace);
    expectEqual(LEVEL_RANKS[LEVEL_RANKS.length - 1], Rank.NoTrump);
  });

  it("A + 1 升到无主，无主 + 1 进入下一周目回到 2", () => {
    expectEqual(advanceLevel(Rank.Ace, 1), {
      level: Rank.NoTrump,
      actualSteps: 1,
      lapsGained: 0,
    });
    expectEqual(advanceLevel(Rank.NoTrump, 1), {
      level: Rank.Two,
      actualSteps: 1,
      lapsGained: 1,
    });
  });

  it("无主等级结算：升过无主时周目 +1", () => {
    const board = initialLevelBoard(Rank.NoTrump);
    // 闲家 0 分 → 庄家连庄升 3 级：无主 + 3 → 2 + 2（周目 +1）
    const settlement = settleLevel(0, PlayerPosition.South, board);
    expectEqual(settlement.fromLevel, Rank.NoTrump);
    expectEqual(settlement.toLevel, Rank.Four);
    expectEqual(settlement.lapUp, true);
    expectEqual(settlement.lapsGained, 1);
  });

  it("关闭无主等级时：打完 A 直接进入下一周目", () => {
    expectEqual(levelRanks(false).includes(Rank.NoTrump), false);
    expectEqual(levelRanks(false)[levelRanks(false).length - 1], Rank.Ace);
    expectEqual(advanceLevel(Rank.Ace, 1, false), {
      level: Rank.Two,
      actualSteps: 1,
      lapsGained: 1,
    });
    expectEqual(initialLevelBoard(Rank.NoTrump, false), {
      NS: Rank.Ace,
      EW: Rank.Ace,
    });
    const settlement = settleLevel(
      0,
      PlayerPosition.South,
      initialLevelBoard(Rank.Ace),
      null,
      false,
    );
    expectEqual(settlement.toLevel, Rank.Four);
    expectEqual(settlement.lapUp, true);
  });

  it("双方初始等级可分别指定；不同或含无主时须指定庄家", () => {
    expectEqual(initialLevelBoard(), { NS: Rank.Two, EW: Rank.Two });
    expectEqual(
      initialLevelBoard({ [Team.NS]: Rank.Two, [Team.EW]: Rank.Three }),
      { NS: Rank.Two, EW: Rank.Three },
    );
    expectEqual(
      initialLevelBoard({ [Team.NS]: Rank.Two, [Team.EW]: Rank.NoTrump }, false),
      { NS: Rank.Two, EW: Rank.Ace },
    );
    expectEqual(requiresSpecifiedBanker(initialLevelBoard()), false);
    expectEqual(
      requiresSpecifiedBanker({ [Team.NS]: Rank.Two, [Team.EW]: Rank.Three }),
      true,
    );
    expectEqual(requiresSpecifiedBanker(initialLevelBoard(Rank.NoTrump)), true);
    expectEqual(
      requiresSpecifiedBanker({ [Team.NS]: Rank.Three, [Team.EW]: Rank.NoTrump }),
      true,
    );
  });

  it("只有大小王是主牌，A 及以下都不是主牌", () => {
    expectTrue(isTrump(card(Suit.Joker, Rank.BigJoker), null, Rank.NoTrump), "大王是主牌");
    expectTrue(isTrump(card(Suit.Joker, Rank.SmallJoker), null, Rank.NoTrump), "小王是主牌");
    for (const suit of [Suit.Spade, Suit.Heart, Suit.Club, Suit.Diamond]) {
      expectTrue(!isTrump(card(suit, Rank.Ace), null, Rank.NoTrump), "A 不是主牌");
      expectTrue(!isTrump(card(suit, Rank.Two), null, Rank.NoTrump), "2 不是主牌");
    }
    expectEqual(getTrumpRank(card(Suit.Joker, Rank.BigJoker), null, Rank.NoTrump), 6);
    expectEqual(getTrumpRank(card(Suit.Joker, Rank.SmallJoker), null, Rank.NoTrump), 5);
  });

  it("叫主：没有级牌可亮，只有对王（无主）", () => {
    const hand = [
      card(Suit.Spade, Rank.Ace),
      card(Suit.Heart, Rank.Ace, "H-A-t"),
      card(Suit.Joker, Rank.SmallJoker, "J-16-t"),
      card(Suit.Joker, Rank.SmallJoker, "J-16-t2"),
    ];
    const decls = getPossibleDeclarations(hand, Rank.NoTrump, PlayerPosition.South);
    expectEqual(decls.length, 1);
    expectEqual(decls[0].suit, null);
    expectEqual(decls[0].strength, BidStrength.SmallJokerPair);
  });

  it("翻底定主：无主等级恒为无主", () => {
    const bottom = [
      card(Suit.Club, Rank.Three, "C3#0"),
      card(Suit.Spade, Rank.Ace, "SA#0"),
    ];
    expectEqual(determineTrumpFromBottom(bottom, Rank.NoTrump), null);
    expectEqual(decisiveBottomIndex(bottom, Rank.NoTrump), -1);

    const withJoker = [
      card(Suit.Club, Rank.Three, "C3#0"),
      card(Suit.Joker, Rank.SmallJoker, "J16#0"),
    ];
    expectEqual(decisiveBottomIndex(withJoker, Rank.NoTrump), 1);
  });

  it("无主等级可完整打完一局（四家 AI 托管）", () => {
    const deck = createDecks();
    shuffleCards(deck, 20261217);
    const { hands, bottom } = dealCards(deck, 8);
    const all: Record<PlayerPosition, Card[]> = {
      E: [...hands.E],
      S: [...hands.S],
      W: [...hands.W],
      N: [...hands.N],
    };
    const banker = PlayerPosition.South;
    all[banker] = [...all[banker], ...bottom];
    const buried = aiChooseBury(all[banker], 8, null, Rank.NoTrump, 0, {
      partnerHand: all[partnerOf(banker)],
    });
    const buriedIds = new Set(buried.map(c => c.id));
    all[banker] = all[banker].filter(c => !buriedIds.has(c.id));

    let state = createPlayState(banker);
    let handsNow = all;
    for (let step = 0; step < 400; step++) {
      const player = state.turn;
      const cards = aiChoosePlay(state, handsNow, null, Rank.NoTrump);
      expectTrue(cards.length > 0, "AI 应能给出牌");
      const check = validatePlay(state, handsNow[player], cards, null, Rank.NoTrump);
      expectTrue(check.ok, `出牌必须合法（${player}）`);
      const played = applyPlay(handsNow, state, player, cards, null, Rank.NoTrump);
      handsNow = played.hands;
      state = played.state;
      if (!state.trick.complete) continue;
      const collected = collectTrick(handsNow, state, bottom, null, Rank.NoTrump);
      handsNow = collected.hands;
      state = collected.state;
      if (collected.roundOver) break;
    }
    expectEqual(
      ALL_POSITIONS.reduce((sum, pos) => sum + handsNow[pos].length, 0),
      0,
    );
  });

  it("局面导入 / 导出：无主等级用 none 表示，且要求主牌为无主", () => {
    const snapshot = buildStateSnapshot({
      phase: GamePhase.Playing,
      levels: { [Team.NS]: Rank.NoTrump, [Team.EW]: Rank.Two },
      laps: { [Team.NS]: 1, [Team.EW]: 1 },
      banker: PlayerPosition.South,
      trumpSuit: null,
      trumpDecided: true,
      defendingPoints: 0,
      bankerEscapePoints: 0,
      bottomCards: [
        card(Suit.Spade, Rank.Two, "S2#0"),
        card(Suit.Spade, Rank.Three, "S3#0"),
        card(Suit.Spade, Rank.Four, "S4#0"),
        card(Suit.Spade, Rank.Five, "S5#0"),
        card(Suit.Spade, Rank.Six, "S6#0"),
        card(Suit.Spade, Rank.Seven, "S7#0"),
        card(Suit.Spade, Rank.Eight, "S8#0"),
        card(Suit.Spade, Rank.Nine, "S9#0"),
      ],
      hands: { E: [], N: [], W: [], S: [] },
      currentTrick: {
        leader: PlayerPosition.South,
        plays: [],
        turn: PlayerPosition.South,
      },
      cardIdMap: new Map(),
    });
    const text = JSON.stringify(snapshot);
    expectTrue(/^[\x20-\x7e]*$/.test(text), "无主等级导出只含 ASCII 字符");
    expectEqual(snapshot.levels, { NS: "none", EW: "2" });
    const parsed = parseGameState(text);
    expectEqual(parsed.levels, { NS: Rank.NoTrump, EW: Rank.Two });
    expectEqual(parsed.trumpSuit, null);

    const chinese = JSON.parse(text) as Record<string, unknown>;
    chinese.levels = { NS: "无主", EW: "2" };
    expectEqual(
      parseGameState(JSON.stringify(chinese)).levels[Team.NS],
      Rank.NoTrump,
    );

    const invalid = { ...chinese, trumpSuit: "S" };
    let threw = false;
    try {
      parseGameState(JSON.stringify(invalid));
    }
    catch (error) {
      threw = error instanceof Error && error.message.includes("无主等级");
    }
    expectTrue(threw, "无主等级下不允许有主花色");
  });
});
