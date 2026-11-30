// ============================================================
// AI 跟牌加成 / 惩罚（单张与多张跟牌共用）
// ============================================================
import { doorOf, slotOf, sortForDiscard, type HandShape, validateFollow } from "../hand.ts";
import { Hands, PlayState } from "../play.ts";
import { trickPoints } from "../scoring.ts";
import { beats, judgePlays } from "../trick.ts";
import { ALL_POSITIONS, Rank, Suit, isPointCard, nextPlayer, teamOf, type Card, type PlayerPosition } from "../types.ts";
import { bestPlayOf, bigTrumpWeight, canAddPointsToTrick, cardCost, fiveInDoor, isDoorBoss, leadPairUnits } from "./common.ts";
import { BIG_TRUMP_EMPTY_TRICK_PENALTY, BREAK_PAIR_PENALTY, BREAK_TRACTOR_PENALTY, GIVE_AWAY_DOOR_BOSS_PENALTY, PASS_POINT_CARD_PENALTY, POINT_FEED_BIG_TRUMP_PENALTY } from "./constants.ts";
import { followOptionsFor } from "./followOptions.ts";
import { canRuffWithTrump } from "./ruff.ts";
/**
 * 跟单张时拆对子 / 拆拖拉机的结构惩罚。
 * 只是评分偏好：如果拆结构能赢墩或抢到关键分数，+1000 的赢墩价值仍会压过它。
 */
export function breakStructurePenalty(
  card: Card,
  hand: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const door = doorOf(card, trumpSuit, levelRank);
  const doorCards = hand.filter(
    c => doorOf(c, trumpSuit, levelRank) === door,
  );
  const units = leadPairUnits(doorCards, trumpSuit, levelRank);
  const unit = units.find(u => u.cards.some(c => c.id === card.id));
  if (!unit) return 0;

  const slots = new Set(units.map(u => u.slot));
  const inTractor = slots.has(unit.slot - 1) || slots.has(unit.slot + 1);
  return inTractor ? BREAK_TRACTOR_PENALTY : BREAK_PAIR_PENALTY;
}

/**
 * 跟牌时用「大主」去管一个暂时无分的墩 → 降权。
 * 只有真的靠这张牌管住当前最大（`beats` 成立）且全墩暂时 0 分时才罚；
 * 该墩已经有分（值得抢）时不罚。
 */
export function bigTrumpEmptyTrickPenalty(
  state: PlayState,
  lead: HandShape,
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const weight = bigTrumpWeight(card, trumpSuit, levelRank);
  if (weight === 0) return 0;

  const tablePoints = trickPoints(state.trick.plays.flatMap(p => p.cards))
    + trickPoints([card]);
  if (tablePoints > 0) return 0;

  const best = bestPlayOf(state.trick.plays, lead, trumpSuit, levelRank);
  if (!best || !beats([card], best.cards, lead, trumpSuit, levelRank)) return 0;
  return BIG_TRUMP_EMPTY_TRICK_PENALTY * weight;
}

/**
 * 某家为了赢下这一手，最省的赢牌方式是不是大主（王 / 级牌）：
 * 返回该牌的大主权重（见 `bigTrumpWeight`）；赢不了 → null。
 */
export function cheapestWinningWeight(
  hand: Card[],
  lead: HandShape,
  bestCards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): number | null {
  let cheapestCost = Infinity;
  let cheapestWeight = 0;
  for (const option of hand) {
    if (!validateFollow(hand, lead, [option], trumpSuit, levelRank).ok) continue;
    if (!beats([option], bestCards, lead, trumpSuit, levelRank)) continue;
    const cost = cardCost(option, trumpSuit, levelRank);
    if (cost < cheapestCost) {
      cheapestCost = cost;
      cheapestWeight = bigTrumpWeight(option, trumpSuit, levelRank);
    }
  }
  return cheapestCost === Infinity ? null : cheapestWeight;
}

/**
 * 下家（对手）最可能怎么压这一手：取「不动大主、代价最低」的能压过的牌。
 * 没有这种牌（压不过，或只能用大主压）→ null。
 * 对手要动大主才能压分反而是我们想要的（钓主），不按「能压回来」算。
 */
export function cheapestPlainBeatingCard(
  hand: Card[],
  lead: HandShape,
  bestCards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card | null {
  let cheapestCost = Infinity;
  let picked: Card | null = null;
  for (const option of hand) {
    if (!validateFollow(hand, lead, [option], trumpSuit, levelRank).ok) continue;
    if (!beats([option], bestCards, lead, trumpSuit, levelRank)) continue;
    if (bigTrumpWeight(option, trumpSuit, levelRank) > 0) continue;
    const cost = cardCost(option, trumpSuit, levelRank);
    if (cost < cheapestCost) {
      cheapestCost = cost;
      picked = option;
    }
  }
  return picked;
}

/**
 * 对家手上只剩最后一张主，且这张主压得住下家（第三家）的每一张牌。
 *
 * 这种「最后一张主」本来就要用掉、而且收的是确定的一墩，
 * 顺手多收 10 分不算浪费；对家还有第二张主时才该把大王留着继续控主。
 */
export function partnerLastTrumpCoversNext(
  hands: Hands,
  lead: HandShape,
  partner: PlayerPosition,
  nextToPlay: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  const trumps = hands[partner].filter(
    card => doorOf(card, trumpSuit, levelRank) === "trump",
  );
  if (trumps.length !== 1) return false;

  const [lastTrump] = trumps;
  return !hands[nextToPlay].some(card =>
    validateFollow(hands[nextToPlay], lead, [card], trumpSuit, levelRank).ok
    && beats([card], [lastTrump], lead, trumpSuit, levelRank));
}

/**
 * 「喂分却要逼对家用大主保」降权。
 *
 * 跟单张时打出分牌，如果出完之后这一墩还要靠对家动大主（王 / 级牌）才能拿下，
 * 就降低这张分牌的评分：多出来的分是「硬塞」的，代价却是对家的控制牌。
 * 两种情形都算：
 *   1. 出完仍是对手最大；
 *   2. 第二家：我这手分牌暂时最大，但下家（第三家）能用便宜牌压回来，
 *      最后还是得靠对家（第四家）救 —— 不能因为「对家反正能赢」就白白多送 10 分。
 * 对手要用大主才压得回来的情形不算（那是我们想要的钓主）。
 */
export function pointFeedBigTrumpPenalty(
  state: PlayState,
  hands: Hands,
  player: PlayerPosition,
  lead: HandShape,
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (!isPointCard(card.rank)) return 0;

  const partner = ALL_POSITIONS.find(
    pos => pos !== player && teamOf(pos) === teamOf(player),
  );
  if (!partner) return 0;
  if (state.trick.plays.some(play => play.player === partner)) return 0;

  const before = bestPlayOf(state.trick.plays, lead, trumpSuit, levelRank);
  if (!before) return 0;

  // 出完之后这一墩归谁
  let bestCards = before.cards;
  let bestPlayer = before.player;
  if (beats([card], before.cards, lead, trumpSuit, levelRank)) {
    // 我这张牌暂时管住 → 还要看下家（第三家）能不能用便宜牌压回来
    const third = nextPlayer(player);
    if (teamOf(third) === teamOf(player)) return 0;
    const thirdCard = cheapestPlainBeatingCard(
      hands[third], lead, [card], trumpSuit, levelRank,
    );
    // 第三家压不回来（或只能用大主压）→ 对家不用救
    if (!thirdCard) return 0;
    bestCards = [thirdCard];
    bestPlayer = third;
  }
  if (teamOf(bestPlayer) === teamOf(player)) return 0;

  // 对家最省能赢的一手：优先看代价（主牌 > 副牌），代价最低的是不是大主
  const weight = cheapestWinningWeight(
    hands[partner], lead, bestCards, trumpSuit, levelRank,
  );
  if (!weight) return 0;
  // 对家只剩最后一张主、且压得下下家 → 这张主反正要用掉，多的分照收
  if (partnerLastTrumpCoversNext(
    hands, lead, partner, nextPlayer(player), trumpSuit, levelRank,
  )) {
    return 0;
  }
  return POINT_FEED_BIG_TRUMP_PENALTY * weight;
}

/**
 * 这张牌该不该留着当门霸：0 分小牌（不是级牌）、手上同门还有 5 可以顶替，
 * 而且它在这墩之后是该门最大的牌。
 *
 * 送它是 0 分、送 5 是 5 分，但门霸能在后面的墩里替我们收分，
 * 一般宁可送 5 分把它留下。是 10 / K 时送 5 本来就少丢分，不需要这条。
 */
export function worthKeepingAsBoss(
  card: Card,
  hand: Card[],
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  if (isPointCard(card.rank)) return false;
  if (card.rank === levelRank) return false;
  if (!fiveInDoor(hand, card, trumpSuit, levelRank)) return false;
  return isDoorBoss(card, hand, hands, player, trumpSuit, levelRank);
}

export function giveAwayDoorBossPenalty(
  card: Card,
  hand: Card[],
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  return worthKeepingAsBoss(card, hand, hands, player, trumpSuit, levelRank)
    ? GIVE_AWAY_DOOR_BOSS_PENALTY
    : 0;
}

/**
 * 多张跟牌时，`chooseFollow` 送出去的牌里如果夹着某门的门霸，
 * 而手上还有同门的 5 可以顶替，就换成 5（用 `validateFollow` 保证牌型仍然合法）。
 */
export function keepDoorBossInFollow(
  play: Card[],
  hand: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  let result = play;
  for (let i = 0; i < result.length; i++) {
    const card = result[i];
    if (!worthKeepingAsBoss(card, hand, hands, player, trumpSuit, levelRank)) continue;
    const five = fiveInDoor(hand, card, trumpSuit, levelRank);
    if (!five || result.some(c => c.id === five.id)) continue;
    const swapped = result.map((c, idx) => (idx === i ? five : c));
    if (!validateFollow(hand, lead, swapped, trumpSuit, levelRank).ok) continue;
    result = swapped;
  }
  return result;
}

/** 这门这对牌是不是「死对子」：对手手里有更大的同门对子，它永远赢不了墩 */
export function deadPairSuit(
  cards: Card[],
  rank: Rank,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Suit | null {
  const bySuit = new Map<Suit, Card[]>();
  for (const card of cards) {
    if (card.rank !== rank) continue;
    const arr = bySuit.get(card.suit) ?? [];
    arr.push(card);
    bySuit.set(card.suit, arr);
  }
  for (const [suit, pair] of bySuit) {
    if (pair.length < 2) continue;
    const door = doorOf(pair[0], trumpSuit, levelRank);
    const slot = slotOf(pair[0], trumpSuit, levelRank);
    const beaten = ALL_POSITIONS.some(pos =>
      pos !== player
      && teamOf(pos) !== teamOf(player)
      && leadPairUnits(
        hands[pos].filter(c => doorOf(c, trumpSuit, levelRank) === door),
        trumpSuit, levelRank,
      ).some(unit => unit.slot > slot));
    if (beaten) return suit;
  }
  return null;
}

/**
 * 「垫分」顺序：本方（对家）已经大出或基本确定大出时用。
 *
 *   1. 死对子（对手有更大的同门对子、永远赢不了墩）整对先垫 —— 一手就是 10 / 20 分；
 *   2. 单张 10 最优先，然后单张 5、单张 K（活的 5 / 10 / K 对子不拆）；
 *   3. 其余按普通垫牌顺序（0 分小牌先送）。
 */
export function makeFeedPointsOrder(
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): (cards: Card[]) => Card[] {
  return (cards) => {
    const rest = [...cards];
    const out: Card[] = [];
    const takeWhere = (pred: (card: Card) => boolean) => {
      for (const card of [...rest]) {
        if (!pred(card)) continue;
        rest.splice(rest.indexOf(card), 1);
        out.push(card);
      }
    };
    const isPair = (card: Card) =>
      cards.filter(c => c.suit === card.suit && c.rank === card.rank).length >= 2;

    // 1) 死对子：10 对 → K 对 → 5 对（20 / 20 / 10 分）
    for (const rank of [Rank.Ten, Rank.King, Rank.Five]) {
      let suit = deadPairSuit(rest, rank, hands, player, trumpSuit, levelRank);
      while (suit !== null) {
        takeWhere(card => card.rank === rank && card.suit === suit);
        suit = deadPairSuit(rest, rank, hands, player, trumpSuit, levelRank);
      }
    }

    // 2) 单张分牌：10 → 5 → K
    for (const rank of [Rank.Ten, Rank.Five, Rank.King]) {
      takeWhere(card => card.rank === rank && !isPair(card));
    }

    // 3) 其余
    out.push(...sortForDiscard(rest, trumpSuit, levelRank));
    return out;
  };
}

/** 这手牌能不能压过当前最大（同门最优跟牌 + 毙牌两种都算） */
export function handCanBeat(
  hand: Card[],
  lead: HandShape,
  bestCards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  if (lead.door === null) return false;
  if (lead.door !== "trump" && canRuffWithTrump(hand, lead, trumpSuit, levelRank)) {
    return true;
  }
  return followOptionsFor(hand, lead, trumpSuit, levelRank)
    .some(option => beats(option, bestCards, lead, trumpSuit, levelRank));
}

/**
 * 本方是不是「大出或基本确定大出」：当前最大是本方的牌，
 * 而且后面还没出牌的对手都压不过它（含毙牌）。
 */
export function partnerLikelyWins(
  state: PlayState,
  hands: Hands,
  player: PlayerPosition,
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  const best = bestPlayOf(state.trick.plays, lead, trumpSuit, levelRank);
  if (!best || teamOf(best.player) !== teamOf(player)) return false;

  const played = new Set(state.trick.plays.map(play => play.player));
  return !ALL_POSITIONS.some(pos =>
    pos !== player
    && !played.has(pos)
    && teamOf(pos) !== teamOf(player)
    && handCanBeat(hands[pos], lead, best.cards, trumpSuit, levelRank));
}

/**
 * 「分牌例外」：第 3 家或第 2 家跟单张时，如果：
 *   - 当前大牌在对手手里；
 *   - 已出的牌都是 0 分；
 *   - 自己所有能压过的牌都是分牌；
 *   - 当前大牌那家的搭档无法再往这墩加分；
 *   - 自己还有合法的非分牌可以放过；
 * 则大幅降低分牌压牌的优先级，允许保留分牌。
 */
export function pointCardPassPenalty(
  state: PlayState,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
  candidate: Card,
): number {
  const trick = state.trick;
  if (trick.leadDoor === null || trick.leadDoor === "trump") return 0;
  if (trick.leadCount !== 1) return 0;
  if (trick.plays.length < 1 || trick.plays.length > 2) return 0;

  const leader = trick.leadPlayer;
  const second = nextPlayer(leader);
  const third = nextPlayer(second);
  const fourth = nextPlayer(third);
  if (player !== second && player !== third) return 0;

  const currentHighPlayer = player === third ? second : leader;
  if (teamOf(currentHighPlayer) === teamOf(player)) return 0;

  const lead: HandShape = {
    type: trick.leadType,
    door: trick.leadDoor,
    count: trick.leadCount,
    pairs: trick.leadPairs,
    tractor: trick.leadTractor,
    maxTractor: trick.leadMaxTractor,
    tractorRuns: trick.leadTractorRuns,
  };
  if (judgePlays(trick.plays, lead, trumpSuit, levelRank) !== currentHighPlayer) {
    return 0;
  }

  // 第 1、2 家出的都是无分牌
  if (trickPoints(trick.plays.flatMap(play => play.cards)) !== 0) return 0;
  // 只保护 10 分牌（K / 10）；5 分牌价值较低，不触发此例外
  if (candidate.rank !== Rank.King && candidate.rank !== Rank.Ten) return 0;

  const bestPlay = trick.plays.find(play => play.player === currentHighPlayer);
  if (!bestPlay) return 0;

  // 手里所有能压过当前大牌的牌必须全都是分牌
  const beatingCards = hands[player].filter(card =>
    validateFollow(hands[player], lead, [card], trumpSuit, levelRank).ok
    && beats([card], bestPlay.cards, lead, trumpSuit, levelRank));
  if (beatingCards.length === 0) return 0;
  if (beatingCards.some(card => !isPointCard(card.rank))) return 0;

  // 必须存在一个比这张分牌更便宜的合法非分牌可以「放过」
  const candidateCost = cardCost(candidate, trumpSuit, levelRank);
  const canPass = hands[player].some(card =>
    !isPointCard(card.rank)
    && cardCost(card, trumpSuit, levelRank) < candidateCost
    && validateFollow(hands[player], lead, [card], trumpSuit, levelRank).ok);
  if (!canPass) return 0;

  // 当前大牌那一方的搭档（本墩受益者）无法再往这墩加分
  const beneficiary = player === third ? fourth : third;
  if (canAddPointsToTrick(
    hands[beneficiary], trick.leadDoor, trumpSuit, levelRank,
  )) {
    return 0;
  }

  return -PASS_POINT_CARD_PENALTY;
}