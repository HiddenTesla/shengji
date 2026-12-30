// ============================================================
// 「对家必然拿下这一墩」判定 + 稳赢时垫分
//
// 用户规则（2026-12）：
//   对家**必然**拿下本墩时，自己加分的优先级要提高。
//   「必然」= 无论还没出牌的玩家怎么出（只要是符合牌规的合法出牌），
//   这一墩都归对家 —— 不是「对家可选是否拿下、我加些分让它拿下」。
//
// 判定方式：
//   - 对家已经出过牌：必须仍是当前最大，且还没出牌的对手**任何合法跟牌**都压不过它；
//   - 对家还没出过牌：对家必须是最后一家（第二家出牌时对家是第四家），
//     且对家**最弱的一手合法跟牌**也要压过「已出的牌 + 我这手 + 对手最强的合法跟牌」。
//
// 「最弱 / 最强的合法跟牌」由 `weakestLegalFollow` / `strongestLegalFollow` 给出：
//   - 单张 / 对子：合法出的组合很少（最多 C(25, 2) = 300），直接枚举（精确）；
//   - 拖拉机：枚举会爆，按结构判定（该门够时合法跟牌要么全是同长拖拉机段，
//     要么都成不了拖拉机）；
//   - 甩牌：结构复杂，除「唯一合法出牌」外一律当作「拿不准」（不判定为必然）。
// 拿不准时返回 null（保守：宁可不给加成，也不能把分白送给对手）。
// ============================================================
import {
  doorOf,
  mandatoryFollowCards,
  slotOf,
  validateFollow,
  chooseFollow,
  type HandShape,
} from "../hand.ts";
import { Hands, PlayState } from "../play.ts";
import { beats } from "../trick.ts";
import {
  HandType,
  Rank,
  Suit,
  isPointCard,
  nextPlayer,
  partnerOf,
  pointValue,
  teamOf,
  type Card,
  type PlayerPosition,
} from "../types.ts";
import { bestPlayOf, leadPairUnits, pairRunsOfLength } from "./common.ts";

/** 枚举合法跟牌组合的上限（超过则放弃精确判定） */
const EXTREME_ENUM_LIMIT = 400;

/** 二项式系数 C(n, k)；超过 limit 时返回 null（不枚举） */
function combinationsWithin(n: number, k: number, limit: number): boolean {
  if (k < 0 || k > n) return false;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) {
    result = (result * (n - kk + i)) / i;
    if (result > limit) return false;
  }
  return true;
}

/** 枚举 cards 里取 k 张的所有组合 */
function combinationsOf(cards: Card[], k: number): Card[][] {
  const out: Card[][] = [];
  const chosen: Card[] = [];
  const walk = (start: number) => {
    if (chosen.length === k) {
      out.push([...chosen]);
      return;
    }
    for (let i = start; i <= cards.length - (k - chosen.length); i++) {
      chosen.push(cards[i]);
      walk(i + 1);
      chosen.pop();
    }
  };
  walk(0);
  return out;
}

/** 把一组合法跟牌按 `beats` 的偏序取最小 / 最大（同大视为相等） */
function extremesOf(
  plays: Card[][],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): { weakest: Card[]; strongest: Card[] } | null {
  if (plays.length === 0) return null;
  let weakest = plays[0];
  let strongest = plays[0];
  for (const play of plays) {
    if (beats(weakest, play, lead, trumpSuit, levelRank)) weakest = play;
    if (beats(play, strongest, lead, trumpSuit, levelRank)) strongest = play;
  }
  return { weakest, strongest };
}

/** 「唯一合法出牌」：必出牌已覆盖整手 → 直接返回 */
function forcedFollow(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] | null {
  const forced = mandatoryFollowCards(hand, lead, trumpSuit, levelRank);
  if (forced.length !== lead.count) return null;
  return validateFollow(hand, lead, forced, trumpSuit, levelRank).ok
    ? [...forced]
    : null;
}

/** 该门不足 / 成不了拖拉机时的「0 层」代表牌：`chooseFollow` 给出的合法最小跟牌 */
function nonCompetingPlay(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] | null {
  const fallback = chooseFollow(hand, lead, trumpSuit, levelRank);
  return fallback.length === lead.count ? fallback : null;
}

/** 合法跟牌枚举：该门够 → 门内选 need 张；该门不足 → 门内全出 + 门外补 */
function enumerateLegalPlays(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[][] | null {
  const door = lead.door;
  if (door === null) return null;
  const need = lead.count;
  const inDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const outDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) !== door);

  if (inDoor.length >= need) {
    if (!combinationsWithin(inDoor.length, need, EXTREME_ENUM_LIMIT)) return null;
    return combinationsOf(inDoor, need)
      .filter(play => validateFollow(hand, lead, play, trumpSuit, levelRank).ok);
  }
  const rest = need - inDoor.length;
  if (rest === 0) return [inDoor];
  if (!combinationsWithin(outDoor.length, rest, EXTREME_ENUM_LIMIT)) return null;
  return combinationsOf(outDoor, rest)
    .map(extra => [...inDoor, ...extra])
    .filter(play => validateFollow(hand, lead, play, trumpSuit, levelRank).ok);
}

/**
 * 拖拉机领出的结构判定：
 *   - 该门够且有同长拖拉机段 → 合法跟牌恰好就是这些拖拉机段（全部可争胜）；
 *   - 该门够但没有同长拖拉机段 / 该门不足但没断门 → 合法跟牌都成不了拖拉机（0 层）；
 *   - 断门且领出是主牌门 → 只能垫副牌（0 层）；
 *   - 断门且领出是副牌门 → 只有「全主牌同长拖拉机」能大出（`strongest` 取它；
 *     `weakest` 仍是 0 层，因为任意补牌都合法，除「唯一合法出牌」外总能凑出非拖拉机）。
 */
function tractorLeadExtremes(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): { weakest: Card[] | null; strongest: Card[] | null } {
  const door = lead.door;
  const need = lead.count;
  const length = lead.tractor;
  if (door === null || length < 2) return { weakest: null, strongest: null };
  const inDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);

  if (inDoor.length >= need) {
    const runs = pairRunsOfLength(leadPairUnits(inDoor, trumpSuit, levelRank), length);
    if (runs.length > 0) {
      const plays = runs.map(run => run.flatMap(unit => unit.cards));
      const ext = extremesOf(plays, lead, trumpSuit, levelRank);
      return { weakest: ext?.weakest ?? null, strongest: ext?.strongest ?? null };
    }
    const fallback = nonCompetingPlay(hand, lead, trumpSuit, levelRank);
    return { weakest: fallback, strongest: fallback };
  }

  if (inDoor.length > 0) {
    const fallback = nonCompetingPlay(hand, lead, trumpSuit, levelRank);
    return { weakest: fallback, strongest: fallback };
  }

  // 断门
  if (door === "trump") {
    const fallback = nonCompetingPlay(hand, lead, trumpSuit, levelRank);
    return { weakest: fallback, strongest: fallback };
  }
  const trumps = hand.filter(c => doorOf(c, trumpSuit, levelRank) === "trump");
  const runs = pairRunsOfLength(leadPairUnits(trumps, trumpSuit, levelRank), length);
  if (runs.length === 0) {
    const fallback = nonCompetingPlay(hand, lead, trumpSuit, levelRank);
    return { weakest: fallback, strongest: fallback };
  }
  const plays = runs.map(run => run.flatMap(unit => unit.cards));
  const strongest = extremesOf(plays, lead, trumpSuit, levelRank)?.strongest ?? null;
  return { weakest: null, strongest };
}

/** 某家对 `lead` 最弱的一手合法跟牌（`beats` 偏序下最小）；拿不准时返回 null */
export function weakestLegalFollow(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] | null {
  if (lead.door === null || lead.count <= 0) return null;
  const forced = forcedFollow(hand, lead, trumpSuit, levelRank);
  if (forced) return forced;
  if (lead.type === HandType.Tractor) {
    return tractorLeadExtremes(hand, lead, trumpSuit, levelRank).weakest;
  }
  if (lead.type === HandType.Throw) return null;
  const plays = enumerateLegalPlays(hand, lead, trumpSuit, levelRank);
  if (!plays) return null;
  return extremesOf(plays, lead, trumpSuit, levelRank)?.weakest ?? null;
}

/** 某家对 `lead` 最强的一手合法跟牌（`beats` 偏序下最大）；拿不准时返回 null */
export function strongestLegalFollow(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] | null {
  if (lead.door === null || lead.count <= 0) return null;
  const forced = forcedFollow(hand, lead, trumpSuit, levelRank);
  if (forced) return forced;
  if (lead.type === HandType.Tractor) {
    return tractorLeadExtremes(hand, lead, trumpSuit, levelRank).strongest;
  }
  if (lead.type === HandType.Throw) return null;
  const plays = enumerateLegalPlays(hand, lead, trumpSuit, levelRank);
  if (!plays) return null;
  return extremesOf(plays, lead, trumpSuit, levelRank)?.strongest ?? null;
}

/** 「对家必然赢下这一墩」的上下文（按尚未算上我这手之前的局面算出，可给多个候选复用） */
export interface PartnerSureWinContext {
  /** 对家已经出过牌：其牌（必须仍是当前最大） */
  partnerCards: Card[] | null;
  /** 对家还没出牌（且是最后一家）：其最弱的合法跟牌 */
  partnerWeakest: Card[] | null;
  /** 还没出牌的对手里最强的一手合法跟牌（没有剩余对手时 null） */
  opponentStrongest: Card[] | null;
}

/**
 * 计算「对家必然赢下本墩」的上下文；做不到「必然」时返回 null。
 *
 * 对家已出牌 → 必须仍是当前最大；对家未出牌 → 必须是对家最后一个出牌，
 * 且它的最弱合法跟牌能压过所有还没出牌的对手的最强合法跟牌。
 */
export function partnerSureWinContext(
  state: PlayState,
  hands: Hands,
  player: PlayerPosition,
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): PartnerSureWinContext | null {
  if (lead.door === null) return null;
  const partner = partnerOf(player);
  const played = new Set(state.trick.plays.map(play => play.player));
  const remaining: PlayerPosition[] = [];
  let cursor = nextPlayer(player);
  while (cursor !== player) {
    if (!played.has(cursor)) remaining.push(cursor);
    cursor = nextPlayer(cursor);
  }

  const partnerIndex = remaining.indexOf(partner);
  if (partnerIndex === -1) {
    // 对家已经出过牌：必须仍是当前最大
    const best = bestPlayOf(state.trick.plays, lead, trumpSuit, levelRank);
    if (!best || best.player !== partner) return null;
    let opponentStrongest: Card[] | null = null;
    for (const pos of remaining) {
      if (teamOf(pos) === teamOf(player)) return null;
      const strongest = strongestLegalFollow(hands[pos], lead, trumpSuit, levelRank);
      if (!strongest) return null;
      if (!opponentStrongest
        || beats(strongest, opponentStrongest, lead, trumpSuit, levelRank)) {
        opponentStrongest = strongest;
      }
    }
    return { partnerCards: [...best.cards], partnerWeakest: null, opponentStrongest };
  }

  // 对家还没出牌：必须是对家最后出（本游戏座位＝第二家出牌时对家是第四家）
  if (partnerIndex !== remaining.length - 1) return null;
  let opponentStrongest: Card[] | null = null;
  for (let i = 0; i < partnerIndex; i++) {
    const pos = remaining[i];
    if (teamOf(pos) === teamOf(player)) return null;
    const strongest = strongestLegalFollow(hands[pos], lead, trumpSuit, levelRank);
    if (!strongest) return null;
    if (!opponentStrongest
      || beats(strongest, opponentStrongest, lead, trumpSuit, levelRank)) {
      opponentStrongest = strongest;
    }
  }
  const partnerWeakest = weakestLegalFollow(hands[partner], lead, trumpSuit, levelRank);
  if (!partnerWeakest) return null;
  return { partnerCards: null, partnerWeakest, opponentStrongest };
}

/**
 * 我打出 `candidate` 之后，对家是否仍然「必然」赢下这一墩。
 * 前提：`context` 由 `partnerSureWinContext` 用当前（未含 candidate）的局面算出。
 */
export function partnerSureWinAfter(
  context: PartnerSureWinContext,
  candidate: Card[],
  state: PlayState,
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  if (context.partnerCards) {
    const partnerPlay = context.partnerCards;
    // 我这手不能压过对家
    if (beats(candidate, partnerPlay, lead, trumpSuit, levelRank)) return false;
    // 还没出牌的对手任何合法跟牌都压不过对家
    if (context.opponentStrongest
      && beats(context.opponentStrongest, partnerPlay, lead, trumpSuit, levelRank)) {
      return false;
    }
    return true;
  }

  if (!context.partnerWeakest) return false;
  // 对家最弱的合法跟牌也要压过「已出的牌 + 我这手」中的最大者
  const before = bestPlayOf(state.trick.plays, lead, trumpSuit, levelRank);
  const currentBest = !before
    || beats(candidate, before.cards, lead, trumpSuit, levelRank)
    ? candidate
    : before.cards;
  if (!beats(context.partnerWeakest, currentBest, lead, trumpSuit, levelRank)) {
    return false;
  }
  // 对手最强的合法跟牌也压不过对家最弱的一手（同大也算对家赢不了：对手先出）
  if (context.opponentStrongest
    && !beats(context.partnerWeakest, context.opponentStrongest, lead, trumpSuit, levelRank)) {
    return false;
  }
  return true;
}

/** 同一门内「便宜」在前：非主牌优先，其次门内次序小 */
function cheapFirst(a: Card, b: Card, trumpSuit: Suit | null, levelRank: Rank): number {
  const ta = doorOf(a, trumpSuit, levelRank) === "trump" ? 1 : 0;
  const tb = doorOf(b, trumpSuit, levelRank) === "trump" ? 1 : 0;
  if (ta !== tb) return ta - tb;
  return slotOf(a, trumpSuit, levelRank) - slotOf(b, trumpSuit, levelRank);
}

/** 分多的在前（10 / K = 10 分，5 = 5 分），同分先送便宜的 */
function pointFirst(a: Card, b: Card, trumpSuit: Suit | null, levelRank: Rank): number {
  const pa = isPointCard(a.rank) ? pointValue(a.rank) : 0;
  const pb = isPointCard(b.rank) ? pointValue(b.rank) : 0;
  if (pa !== pb) return pb - pa;
  return cheapFirst(a, b, trumpSuit, levelRank);
}

/**
 * 稳赢垫分：把分最多的合法跟牌拿出来（对家必然赢下本墩时用）。
 *
 * 与 `makeFeedPointsOrder` 的区别：这里「分多的优先」（10 / K 都是 10 分，
 * 再是 5），同分先送便宜的（非主牌优先、门内次序小），
 * 再按垫牌顺序补齐；拖拉机 / 对子要求先满足（挑分最多的那组）。
 */
export function feedMaxPointsFollow(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] | null {
  const door = lead.door;
  if (door === null) return null;
  const need = lead.count;
  if (need <= 0) return null;

  const inDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const outDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) !== door);

  if (inDoor.length < need) {
    // 该门不足：门内全出 + 补牌（任意牌都可）挑分最多的
    const fillerCount = need - inDoor.length;
    const fillers = [...outDoor]
      .sort((a, b) => pointFirst(a, b, trumpSuit, levelRank))
      .slice(0, fillerCount);
    const play = [...inDoor, ...fillers];
    return validateFollow(hand, lead, play, trumpSuit, levelRank).ok ? play : null;
  }

  // 该门够：先满足拖拉机 / 对子要求（挑分最多的），再按分最多补齐
  const picked: Card[] = [];
  const used = new Set<string>();
  const take = (cards: Card[]) => {
    for (const card of cards) {
      if (used.has(card.id)) continue;
      used.add(card.id);
      picked.push(card);
    }
  };
  const pointsOf = (cards: Card[]) =>
    cards.reduce(
      (sum, card) => sum + (isPointCard(card.rank) ? pointValue(card.rank) : 0),
      0,
    );

  const units = leadPairUnits(inDoor, trumpSuit, levelRank);
  const needPairs = Math.min(lead.pairs, units.length, Math.floor(need / 2));
  let pairsTaken = 0;

  if (lead.tractor >= 2 && need >= lead.tractor * 2) {
    const runs = pairRunsOfLength(units, lead.tractor);
    if (runs.length > 0) {
      const bestRun = [...runs].sort((a, b) =>
        pointsOf(b.flatMap(unit => unit.cards)) - pointsOf(a.flatMap(unit => unit.cards))
        || a[0].slot - b[0].slot)[0];
      take(bestRun.flatMap(unit => unit.cards));
      pairsTaken = bestRun.length;
    }
  }
  const extraPairs = Math.max(0, needPairs - pairsTaken);
  if (extraPairs > 0) {
    const remainingUnits = units
      .filter(unit => !unit.cards.some(card => used.has(card.id)))
      .sort((a, b) => pointsOf(b.cards) - pointsOf(a.cards) || a.slot - b.slot)
      .slice(0, extraPairs);
    for (const unit of remainingUnits) take(unit.cards);
  }

  const rest = inDoor
    .filter(card => !used.has(card.id))
    .sort((a, b) => pointFirst(a, b, trumpSuit, levelRank));
  for (const card of rest) {
    if (picked.length >= need) break;
    take([card]);
  }

  const play = picked.slice(0, need);
  if (play.length !== need) return null;
  return validateFollow(hand, lead, play, trumpSuit, levelRank).ok ? play : null;
}
