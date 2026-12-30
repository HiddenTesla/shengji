// ============================================================
// AI 领出加成 / 惩罚（单张与多张领出共用）
// ============================================================
import { chooseFollow, doorOf, slotOf, throwFallback, type HandShape } from "../hand.ts";
import { Hands, PlayState } from "../play.ts";
import { trickPoints } from "../scoring.ts";
import { ALL_POSITIONS, HandType, Rank, Suit, isPointCard, pointValue, teamOf, type Card, type PlayerPosition } from "../types.ts";
import { hasConsecutivePairRun, leadPairUnits, type LeadPairUnit } from "./common.ts";
import { canRuffWithTrump } from "./ruff.ts";
import { ACE_DOOMED_BONUS, ACE_LAST_CARD_BONUS, ACE_PAIR_BAIT_BONUS, ACE_PAIR_BAIT_MAX_LOSS, ACE_PAIR_MIN_WORTH_POINTS, ACE_PAIR_NO_POINT_PENALTY, ACE_PAIR_THROW_BONUS, LEAD_BIG_JOKER_PENALTY, LEAD_SMALL_JOKER_PENALTY, LEAD_TRUMP_POINT_MAX_TRICK_POINTS, OPPONENT_K_LOSS_VALUE, PAIR_KEEP_POINT_PAIR_BONUS, PAIR_LURE_KING_BONUS, PAIR_SACRIFICE_MAX_BONUS, PAIR_SACRIFICE_POINT_PENALTY, PAIR_WEAK_OPPONENT_BONUS, PARTNER_TOP_PAIR_LEAD_PENALTY, PARTNER_TOP_PAIR_MAX_TRICK_POINTS, SAFE_POINT_LEAD_BONUS, SIDE_SUITS, SPLIT_BIG_PAIR_PENALTY, SPLIT_KING_BONUS, TOP_PAIR_BAIT_MAX_POINTS, TOP_TRUMP_PAIR_BAIT_BONUS } from "./constants.ts";
export function safePointLeadBonus(
  card: Card,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  // 只处理 10 分牌；该牌为级牌时是主牌，本技巧不适用
  if (card.rank !== Rank.King && card.rank !== Rank.Ten) return 0;
  if (card.rank === levelRank) return 0;

  const door = doorOf(card, trumpSuit, levelRank);
  if (door === "trump") return 0;

  // 手里有同门同点数的另一张 → 优先按对子整体出，不奖励拆单张
  const hasPairMate = hands[player].some(c =>
    c.id !== card.id && c.suit === card.suit && c.rank === card.rank);
  if (hasPairMate) return 0;

  const slot = slotOf(card, trumpSuit, levelRank);
  const opponents = ALL_POSITIONS.filter(pos => teamOf(pos) !== teamOf(player));
  for (const pos of opponents) {
    const hand = hands[pos];
    // 对手手里有更大的同门牌 → 这张 10 分牌不是最高牌
    if (hand.some(c =>
      doorOf(c, trumpSuit, levelRank) === door
      && slotOf(c, trumpSuit, levelRank) > slot,
    )) {
      return 0;
    }
    // 对手该门缺门且手里还有主牌 → 可能直接毙掉
    const hasDoor = hand.some(c => doorOf(c, trumpSuit, levelRank) === door);
    const canRuff = hand.some(c => doorOf(c, trumpSuit, levelRank) === "trump");
    if (!hasDoor && canRuff) {
      return 0;
    }
  }

  return SAFE_POINT_LEAD_BONUS;
}

/**
 * 这张牌领出去能不能保证大出：同门没有对手更大的牌，也没有断门带主（可毙）的对手。
 */
export function singleLeadIsSafe(
  card: Card,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  const door = doorOf(card, trumpSuit, levelRank);
  const slot = slotOf(card, trumpSuit, levelRank);
  return ALL_POSITIONS
    .filter(pos => pos !== player && teamOf(pos) !== teamOf(player))
    .every(pos => {
      const hand = hands[pos];
      if (hand.some(c =>
        doorOf(c, trumpSuit, levelRank) === door
        && slotOf(c, trumpSuit, levelRank) > slot)) {
        return false;
      }
      if (door === "trump") return true;
      const hasDoor = hand.some(c => doorOf(c, trumpSuit, levelRank) === door);
      const canRuff = hand.some(c => doorOf(c, trumpSuit, levelRank) === "trump");
      return hasDoor || !canRuff;
    });
}

/** 别人（对手 + 对家）手里有没有这门的对子 */
export function othersHavePairInDoor(
  hands: Hands,
  player: PlayerPosition,
  door: Suit,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  return ALL_POSITIONS.some(pos =>
    pos !== player
    && leadPairUnits(
      hands[pos].filter(card => doorOf(card, trumpSuit, levelRank) === door),
      trumpSuit, levelRank,
    ).length > 0);
}

export function aceLeadBonus(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  // 只对副牌（主牌 A 是吊主牌，另有规则）
  if (lead.door === null || lead.door === "trump") return 0;
  const door = lead.door;
  const aces = cards.filter(card => card.rank === Rank.Ace);
  if (aces.length === 0) return 0;

  const hand = hands[player];
  const inDoor = hand.filter(
    card => doorOf(card, trumpSuit, levelRank) === door,
  );

  // ① / ③ 单张 A
  if (lead.type === HandType.Single) {
    // 该门只剩这一张 A → 现在领出就稳收一墩
    if (inDoor.length === 1) {
      return singleLeadIsSafe(aces[0], hands, player, trumpSuit, levelRank)
        ? ACE_LAST_CARD_BONUS
        : 0;
    }
    // 只剩 A + 一张小牌：别人一领这门的对子，A 就会被一起带走
    if (inDoor.length === 2
      && leadPairUnits(inDoor, trumpSuit, levelRank).length === 0
      && othersHavePairInDoor(hands, player, door, trumpSuit, levelRank)) {
      return ACE_DOOMED_BONUS;
    }
    return 0;
  }

  // ② A + 一对大牌 一起甩（对子不够大时甩牌本身就会被拦，这里只认成立的甩牌）
  if (lead.type === HandType.Throw && aces.length === 1 && lead.pairs >= 1) {
    const others = ALL_POSITIONS
      .filter(pos => pos !== player)
      .map(pos => hands[pos]);
    if (throwFallback(cards, others, trumpSuit, levelRank) === null) {
      return ACE_PAIR_THROW_BONUS;
    }
  }
  return 0;
}

/**
 * 某门里有没有「强势副牌」：A + 对子（AKK 之类）或拖拉机。
 * 单张 A、一对 A（AA 本身）都不算强势。
 */
export function hasStrongSidePlay(
  hand: Card[],
  door: Suit,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  const inDoor = hand.filter(
    card => doorOf(card, trumpSuit, levelRank) === door,
  );
  const units = leadPairUnits(inDoor, trumpSuit, levelRank);
  // 拖拉机（两连对及以上）
  if (hasConsecutivePairRun(units, 2)) return true;
  // A + 一对（AKK 之类）；A 自己成对（AA）不算
  if (!inDoor.some(card => card.rank === Rank.Ace)) return false;
  const pairedIds = new Set(units.flatMap(unit => unit.cards.map(c => c.id)));
  const bareAce = inDoor.some(
    card => card.rank === Rank.Ace && !pairedIds.has(card.id),
  );
  const pairNotAce = units.some(unit => unit.cards[0].rank !== Rank.Ace);
  return bareAce && pairNotAce;
}

/** 两名对手都没有强势副牌可打（接牌后也打不出 AKK / 拖拉机） */
export function opponentsLackStrongSidePlays(
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  return ALL_POSITIONS
    .filter(pos => pos !== player && teamOf(pos) !== teamOf(player))
    .every(pos => SIDE_SUITS
      .filter(suit => suit !== trumpSuit)
      .every(suit => !hasStrongSidePlay(hands[pos], suit, trumpSuit, levelRank)));
}

/**
 * 领出副牌对子的「弃对子」加成。
 * 只有「对手能用更大的同门对子接走」时才算（被毙的交给钓主评分）。
 */
export function sacrificePairLeadBonus(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (lead.door === null || lead.door === "trump") return 0;
  if (lead.type !== HandType.Pair || cards.length !== 2) return 0;

  const door = lead.door;
  const ourSlot = slotOf(cards[0], trumpSuit, levelRank);
  const higher = ALL_POSITIONS
    .filter(pos => pos !== player && teamOf(pos) !== teamOf(player))
    .flatMap(pos => leadPairUnits(
      hands[pos].filter(card => doorOf(card, trumpSuit, levelRank) === door),
      trumpSuit, levelRank,
    ).filter(unit => unit.slot > ourSlot));
  if (higher.length === 0) return 0;

  let bonus = 0;

  // ① 钓出对手的大对子（对手会用最小的一对压，越大越值钱）。
  //    对 A 的情形不在这里给分：它改由 `acePairBaitBonus` 统一处理
  //    （用户 2026-12 规则：只有本墩送分 ≤ 15 才值得领出一对去钓对 A）。
  const cheapest = higher.reduce((a, b) => (b.slot < a.slot ? b : a));
  if (cheapest.cards[0].rank === Rank.King) bonus += PAIR_LURE_KING_BONUS;

  // ② 对手接过牌权也没有强势副牌可打
  if (opponentsLackStrongSidePlays(hands, player, trumpSuit, levelRank)) {
    bonus += PAIR_WEAK_OPPONENT_BONUS;
  }

  // ③ 手里另有一对有分的对子：送掉这一对后它能变成该门最大
  if (trickPoints(cards) === 0) {
    const inDoor = hands[player].filter(
      card => doorOf(card, trumpSuit, levelRank) === door,
    );
    const ownUnits = leadPairUnits(inDoor, trumpSuit, levelRank)
      .filter(unit => !unit.cards.some(c => c.id === cards[0].id));
    const protects = ownUnits.some(unit =>
      trickPoints(unit.cards) > 0
      && higher.length === 1
      && higher[0].slot > unit.slot);
    if (protects) bonus += PAIR_KEEP_POINT_PAIR_BONUS;
  }

  // 这一墩要白送 ≥ 20 分（自己扔的是 10 对 / K 对）→ 降权
  if (trickPoints(cards) >= 20) bonus -= PAIR_SACRIFICE_POINT_PENALTY;

  return Math.min(bonus, PAIR_SACRIFICE_MAX_BONUS);
}

/**
 * 「用小对子钓出对手最强主牌对」的领出加成（用户 2026-12 规则）。
 *
 * 触发条件（全部满足）：
 *   1. 领出的是一对（主牌对或副牌对）；
 *   2. 这一对本身的分 ≤ `TOP_PAIR_BAIT_MAX_POINTS`（20 分）；
 *   3. 对手要压过它**只能用手里最强的那个主牌对子**（没有更便宜的压法）；
 *      - 副牌对：同门没有更大的对子；能毙的人手里只有一对主牌（就是最强那对）；
 *      - 主牌对：能压过它的最小主对就是他手里最强的主对；
 *   4. 那对主牌必须是「大主对」：小王对 / 大王对 / 级牌对
 *      （大小王都出完后自然降为级牌对）。
 *
 * 例（`.examples/why-not-1010.jsonc`）：南家领出对♦10（20 分），西家断♦、
 * 只有一对大王能毙 → 送 20 分换掉对手唯一的控制对子，值得打。
 */
export function topTrumpPairBaitBonus(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (lead.door === null) return 0;
  if (lead.type !== HandType.Pair || cards.length !== 2) return 0;
  if (trickPoints(cards) > TOP_PAIR_BAIT_MAX_POINTS) return 0;

  const ourSlot = slotOf(cards[0], trumpSuit, levelRank);
  const isBigTrumpPair = (unit: LeadPairUnit) => {
    const rank = unit.cards[0].rank;
    return rank === Rank.SmallJoker
      || rank === Rank.BigJoker
      || rank === levelRank;
  };

  let forced = false;
  for (const pos of ALL_POSITIONS) {
    if (teamOf(pos) === teamOf(player)) continue;
    const hand = hands[pos];
    const pairUnits = leadPairUnits(
      hand.filter(c => doorOf(c, trumpSuit, levelRank) === "trump"),
      trumpSuit, levelRank,
    ).sort((a, b) => a.slot - b.slot);
    const topPair = pairUnits[pairUnits.length - 1];

    if (lead.door === "trump") {
      // 主牌对只能被更大的主牌对压过
      const bigger = pairUnits.filter(unit => unit.slot > ourSlot);
      if (bigger.length === 0) continue;
      if (bigger[0] !== topPair) return 0;
    }
    else {
      // 副牌对：同门更大的对子直接用，或者用主牌对子毙
      const inDoor = hand.filter(
        card => doorOf(card, trumpSuit, levelRank) === lead.door,
      );
      if (leadPairUnits(inDoor, trumpSuit, levelRank)
        .some(unit => unit.slot > ourSlot)) {
        return 0;
      }
      if (!canRuffWithTrump(hand, lead, trumpSuit, levelRank)) continue;
      // 一对牌只能用「主牌对」毙 → 他能用的就是他手里最小的那对主牌
      if (pairUnits[0] !== topPair) return 0;
    }
    if (!topPair || !isBigTrumpPair(topPair)) return 0;
    forced = true;
  }

  return forced ? TOP_TRUMP_PAIR_BAIT_BONUS : 0;
}

/**
 * 「领出小主对逼对家打掉最强主对」的惩罚（用户 2026-12 规则）。
 *
 * 触发条件（全部满足）：
 *   1. 领出的是一对主牌；
 *   2. 对家手里只有一对主牌（最便宜的主对就是最强主对），
 *      「有对必对」的跟牌规则会逼他打掉这一对；
 *   3. 那对是「大主对」：对大王 / 对小王 / 级牌对；
 *   4. 本墩按「对手最省跟牌」估算能收到的分
 *      ≤ `PARTNER_TOP_PAIR_MAX_TRICK_POINTS`（分值高是真在收分，值得打掉）。
 *
 * 例（`.examples/AI-调出对家大对子.jsonc`）：西家领出对♣9，逼对家打掉
 * 对大王，只为本墩挤出北家的主 K（10 分）——这 10 分下一墩用一张大王
 * 照样能收到，但单墩搜索看不到，把「提前兑现的分」误当成了净收益。
 */
export function partnerTopTrumpPairPenalty(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (lead.door !== "trump") return 0;
  if (lead.type !== HandType.Pair || cards.length !== 2) return 0;

  const partner = ALL_POSITIONS.find(
    pos => pos !== player && teamOf(pos) === teamOf(player),
  );
  if (!partner) return 0;
  const pairUnits = leadPairUnits(
    hands[partner].filter(c => doorOf(c, trumpSuit, levelRank) === "trump"),
    trumpSuit, levelRank,
  ).sort((a, b) => a.slot - b.slot);
  const topPair = pairUnits[pairUnits.length - 1];
  // 对家没有主对、或还有更便宜的主对可跟 → 不会被逼打掉大对
  if (!topPair || pairUnits[0] !== topPair) return 0;
  const rank = topPair.cards[0].rank;
  if (rank !== Rank.SmallJoker && rank !== Rank.BigJoker && rank !== levelRank) {
    return 0;
  }

  // 估算本墩能收到的分：对家被迫跟出那对主牌，对手按最省跟牌
  let points = trickPoints(cards) + trickPoints(topPair.cards);
  for (const pos of ALL_POSITIONS) {
    if (pos === player || pos === partner) continue;
    const follow = chooseFollow(hands[pos], lead, trumpSuit, levelRank);
    if (follow.length !== lead.count) return 0;
    points += trickPoints(follow);
  }
  return points <= PARTNER_TOP_PAIR_MAX_TRICK_POINTS
    ? PARTNER_TOP_PAIR_LEAD_PENALTY
    : 0;
}

/**
 * 「用小对子钓出对手一对 A」的领出加成（用户 2026-12 规则，副牌版）。
 *
 * 触发条件：
 *   1. 领出的是一张副牌对子；
 *   2. 对手要压过它，**只能用一对 A**：没有更小的同门对子，也没人能毙；
 *   3. 这一墩的**送分 ≤ `ACE_PAIR_BAIT_MAX_LOSS`（15）**：
 *      我方这个对子 + 我方对家被迫跟出的分 + 另一个对手被迫跟出的分，
 *      其中**对手跟出的 K 只按 `OPPONENT_K_LOSS_VALUE`（5）计** ——
 *      对 A 走掉之后 K 就是该门最大的牌，对手白扔 K 对他自己也不划算。
 *
 * 例：手里♥88 而对手有♥AA，只要本墩送分 ≤ 15，就主动领♥88 把对手的控制对子换掉。
 */
export function acePairBaitBonus(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (lead.door === null || lead.door === "trump") return 0;
  if (lead.type !== HandType.Pair || cards.length !== 2) return 0;

  const door = lead.door;
  const ourSlot = slotOf(cards[0], trumpSuit, levelRank);
  const opponents = ALL_POSITIONS.filter(pos => teamOf(pos) !== teamOf(player));

  let beater: PlayerPosition | null = null;
  for (const pos of opponents) {
    const hand = hands[pos];
    // 能被毙就不算「逼出对 A」（结果不确定）
    if (canRuffWithTrump(hand, lead, trumpSuit, levelRank)) return 0;
    const bigger = leadPairUnits(
      hand.filter(card => doorOf(card, trumpSuit, levelRank) === door),
      trumpSuit, levelRank,
    )
      .filter(unit => unit.slot > ourSlot)
      .sort((a, b) => a.slot - b.slot);
    if (bigger.length === 0) continue;
    // 对手会用最小的一对压 → 必须正好是「对 A」，否则逼不出对 A
    if (bigger[0].cards[0].rank !== Rank.Ace) return 0;
    beater = pos;
  }
  // 没人能压 → 这是必胜对子，交给 `scoreWinningMultiLead`
  if (beater === null) return 0;

  const partner = ALL_POSITIONS.find(
    pos => pos !== player && teamOf(pos) === teamOf(player),
  )!;
  const other = opponents.find(pos => pos !== beater)!;
  const forcedPoints = (pos: PlayerPosition, kAsFive: boolean) =>
    chooseFollow(hands[pos], lead, trumpSuit, levelRank)
      .reduce((sum, card) => {
        if (kAsFive && card.rank === Rank.King) {
          return sum + OPPONENT_K_LOSS_VALUE;
        }
        return sum + pointValue(card.rank);
      }, 0);

  const loss = trickPoints(cards)
    + forcedPoints(partner, false)
    + forcedPoints(other, true);
  return loss <= ACE_PAIR_BAIT_MAX_LOSS ? ACE_PAIR_BAIT_BONUS : 0;
}

export function splitBigPairPenalty(
  card: Card,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (card.rank !== Rank.Ace && card.rank !== Rank.King) return 0;
  if (card.rank === levelRank) return 0;
  const hasMate = hands[player].some(c =>
    c.id !== card.id && c.suit === card.suit && c.rank === card.rank);
  if (!hasMate) return 0;
  return singleLeadIsSafe(card, hands, player, trumpSuit, levelRank)
    ? 0
    : SPLIT_BIG_PAIR_PENALTY;
}

/** 领出王（主牌里唯一的「永远安全」大牌）的保留惩罚；其它牌 → 0 */
export function leadJokerPenalty(
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (doorOf(card, trumpSuit, levelRank) !== "trump") return 0;
  if (card.rank === Rank.BigJoker) return LEAD_BIG_JOKER_PENALTY;
  if (card.rank === Rank.SmallJoker) return LEAD_SMALL_JOKER_PENALTY;
  return 0;
}

export function leadTrumpPointJokerPenalty(
  plays: PlayState["trick"]["plays"],
  lead: HandShape,
  winner: PlayerPosition,
  rootTeam: ReturnType<typeof teamOf>,
  points: number,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (lead.door !== "trump") return 0;
  if (lead.count !== 1) return 0;
  if (points > LEAD_TRUMP_POINT_MAX_TRICK_POINTS) return 0;
  if (teamOf(winner) !== rootTeam) return 0;

  // 领出的牌必须是主分牌；王由 leadJokerPenalty 单独处理，级牌是控制牌不算
  const led = plays[0].cards[0];
  if (led.rank === levelRank) return 0;
  if (!isPointCard(led.rank)) return 0;

  const winnerCards = plays.find(play => play.player === winner)?.cards ?? [];
  if (winnerCards.some(card => card.rank === Rank.BigJoker)) {
    return LEAD_BIG_JOKER_PENALTY;
  }
  if (winnerCards.some(card => card.rank === Rank.SmallJoker)) {
    return LEAD_SMALL_JOKER_PENALTY;
  }
  return 0;
}

/**
 * 拆 KK 领单张 K 的加成：
 * 对手持有该门 AA，且 AA 是其在该门唯一的对子。
 * 此时若领 KK，对手可以用 AA 作为对子直接管上；拆成单张 K 则迫使对手要么拆掉唯一的对子，
 * 要么放掉这一墩。
 */
export function splitKingLeadBonus(
  card: Card,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (card.rank !== Rank.King || card.rank === levelRank) return 0;
  const door = doorOf(card, trumpSuit, levelRank);
  if (door === "trump") return 0;

  const hasPairMate = hands[player].some(c =>
    c.id !== card.id && c.suit === card.suit && c.rank === Rank.King);
  if (!hasPairMate) return 0;

  const opponents = ALL_POSITIONS.filter(pos => teamOf(pos) !== teamOf(player));
  for (const pos of opponents) {
    const oppDoorCards = hands[pos].filter(
      c => doorOf(c, trumpSuit, levelRank) === door,
    );
    const pairs = leadPairUnits(oppDoorCards, trumpSuit, levelRank);
    const hasAces = pairs.some(unit => unit.cards[0].rank === Rank.Ace);
    if (hasAces && pairs.length === 1) return SPLIT_KING_BONUS;
  }
  return 0;
}

/** 跟「对子」时，某家**最少**被迫要出的分数（对手视角：会挑最不值钱的跟） */
export function minPointsForcedVsPair(
  hand: Card[],
  door: Suit,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const need = 2;
  const inDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const inDoorIds = new Set(inDoor.map(c => c.id));
  const sortedFill = hand
    .filter(c => !inDoorIds.has(c.id))
    .map(c => trickPoints([c]))
    .sort((a, b) => a - b);

  if (inDoor.length >= need) {
    const units = leadPairUnits(inDoor, trumpSuit, levelRank);
    // 有对必对：挑一对最不值钱的
    if (units.length > 0) {
      return Math.min(...units.map(u => trickPoints(u.cards)));
    }
    // 没有对子：自由选 2 张，挑最不值钱的
    const points = inDoor.map(c => trickPoints([c])).sort((a, b) => a - b);
    return points[0] + points[1];
  }

  // 该门不足：门内牌必出，补牌挑最不值钱的
  return trickPoints(inDoor)
    + sortedFill.slice(0, need - inDoor.length).reduce((sum, p) => sum + p, 0);
}

/** 跟「对子」时，某家**最多**能加多少分（对家视角：愿意加分） */
export function maxPointsAddableVsPair(
  hand: Card[],
  door: Suit,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const need = 2;
  const inDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const inDoorIds = new Set(inDoor.map(c => c.id));
  const sortedFill = hand
    .filter(c => !inDoorIds.has(c.id))
    .map(c => trickPoints([c]))
    .sort((a, b) => b - a);

  if (inDoor.length >= need) {
    const units = leadPairUnits(inDoor, trumpSuit, levelRank);
    // 有对必对：挑一对最值钱的（对家愿意送分）
    if (units.length > 0) {
      return Math.max(...units.map(u => trickPoints(u.cards)));
    }
    // 没有对子：自由选 2 张，挑最值钱的
    const points = inDoor.map(c => trickPoints([c])).sort((a, b) => b - a);
    return points[0] + points[1];
  }

  // 该门不足：门内牌必出，补牌挑最值钱的
  return trickPoints(inDoor)
    + sortedFill.slice(0, need - inDoor.length).reduce((sum, p) => sum + p, 0);
}

/**
 * 空甩一对 A 的降权：副牌 AA 领出后，对家加不了分、对手也逼不出分 → 扣分。
 * 主牌 A 对（吊主）与单张 A 不受影响。
 */
export function acePairLeadPenalty(
  cards: Card[],
  lead: HandShape,
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (lead.type !== HandType.Pair || cards.length !== 2) return 0;
  if (!cards.every(c => c.rank === Rank.Ace)) return 0;
  const door = doorOf(cards[0], trumpSuit, levelRank);
  if (door === "trump") return 0;

  const partner = ALL_POSITIONS.find(
    pos => pos !== player && teamOf(pos) === teamOf(player),
  );
  const partnerPoints = partner
    ? maxPointsAddableVsPair(hands[partner], door, trumpSuit, levelRank)
    : 0;
  const opponentPoints = ALL_POSITIONS
    .filter(pos => teamOf(pos) !== teamOf(player))
    .reduce((sum, pos) =>
      sum + minPointsForcedVsPair(hands[pos], door, trumpSuit, levelRank), 0);

  return partnerPoints + opponentPoints >= ACE_PAIR_MIN_WORTH_POINTS
    ? 0
    : ACE_PAIR_NO_POINT_PENALTY;
}