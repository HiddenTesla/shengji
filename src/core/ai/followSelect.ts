// ============================================================
// 多张跟牌的候选与最终选择
// ============================================================
import { analyzeShape, chooseFollow, doorOf, slotOf, tractorsCover, type HandShape, validateFollow } from "../hand.ts";
import { Hands, PlayState } from "../play.ts";
import { trickPoints } from "../scoring.ts";
import { beats } from "../trick.ts";
import { Rank, Suit, nextPlayer, teamOf, type Card, type PlayerPosition } from "../types.ts";
import { bestPlayOf, bigTrumpWeight, leadPairUnits, type LeadPairUnit, unitRunLengths } from "./common.ts";
import { BIG_TRUMP_EMPTY_TRICK_PENALTY, GIVE_AWAY_DOOR_BOSS_PENALTY, RUFF_SELECTION_MAX_UNITS, SURE_WIN_FEED_POINT_BONUS } from "./constants.ts";
import { keepDoorBossInFollow, makeFeedPointsOrder, partnerLikelyWins, worthKeepingAsBoss } from "./followBonuses.ts";
import { followOptionsFor } from "./followOptions.ts";
import { overRuffFillCost } from "./ruff.ts";
import { searchMultiTrick } from "./search.ts";
import { feedMaxPointsFollow, partnerSureWinAfter, partnerSureWinContext } from "./sureWin.ts";

/** 盖毙候选最多给几个（只保留成本最低的若干个，交给评分决定） */
const MAX_CHEAP_RUFF_CANDIDATES = 3;

/**
 * 「最省盖毙」候选：自己断门、对手已经用主牌毙了这墩时，
 * 用「刚好够牌型、又最便宜」的主牌盖过去。
 *
 * `followOptionsFor` 只给「最便宜的 N 张主」和「最高的 N 张主」两种粗糙组合：
 * 前者常常凑不出领出要求的对子 / 拖拉机（只能算垫主牌），
 * 后者会把大王 / 小王 / 级牌拿出来顶替 —— 明明一个小对子就能盖住
 * （甩牌盖毙比的是**顶对**，不是顶张）。这里按下面的顺序重新挑：
 *   1. 领出无对子（比顶张）→ 挑「刚好压过」的那张 + 其余最便宜；
 *   2. 领出含对子 / 拖拉机（比顶对、顶拖）→ 枚举主牌对子子集，
 *      筛出 `pairs >= lead.pairs` 且拖拉机结构能覆盖的，其余用最便宜的主牌补齐；
 * 只保留真能 `beats` 当前最大的，按牌力总和（见 `overRuffFillCost`）从低到高，
 * **返回多个**（最多 `MAX_CHEAP_RUFF_CANDIDATES` 个）：成本模型只是个近似
 * （王的保留成本、级牌保留成本都是估的），真正的取舍交给搜索评分。
 * 只返回一个时，模型一旦把「对小王」算得比「一对级牌」便宜，AI 就没有别的选择。
 */
export function cheapestRuffFollows(
  state: PlayState,
  hands: Hands,
  player: PlayerPosition,
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[][] {
  if (lead.door === null || lead.door === "trump") return [];
  const hand = hands[player];
  // 该门还有牌就必须跟这一门（混门只能垫牌，毙不了）
  if (hand.some(card => doorOf(card, trumpSuit, levelRank) === lead.door)) {
    return [];
  }
  // 队友已经最大 → 不需要盖
  const tableBest = bestPlayOf(state.trick.plays, lead, trumpSuit, levelRank);
  if (!tableBest || teamOf(tableBest.player) === teamOf(player)) return [];

  const fillCost = (card: Card) => overRuffFillCost(card, trumpSuit, levelRank);
  const byFill = (a: Card, b: Card) =>
    fillCost(a) - fillCost(b)
    || slotOf(a, trumpSuit, levelRank) - slotOf(b, trumpSuit, levelRank);
  const trumps = hand
    .filter(card => doorOf(card, trumpSuit, levelRank) === "trump")
    .sort(byFill);
  if (trumps.length < lead.count) return [];

  const accept = (play: Card[]) =>
    validateFollow(hand, lead, play, trumpSuit, levelRank).ok
      && beats(play, tableBest.cards, lead, trumpSuit, levelRank)
      ? play
      : null;

  // 领出没有对子 → 盖毙比顶张：挑「刚好压过」的那张，其余用最便宜的补齐
  if (lead.pairs === 0) {
    const bestTop = Math.max(
      ...tableBest.cards.map(card => slotOf(card, trumpSuit, levelRank)),
    );
    const enough = trumps
      .filter(card => slotOf(card, trumpSuit, levelRank) > bestTop)
      .sort(byFill)[0];
    if (!enough) return [];
    const fill = trumps
      .filter(card => card.id !== enough.id)
      .slice(0, lead.count - 1);
    if (fill.length < lead.count - 1) return [];
    const play = accept([...fill, enough]);
    return play ? [play] : [];
  }

  // 领出含对子 / 拖拉机：结构必须「带够」，再拿最便宜的主牌补齐
  const units = leadPairUnits(trumps, trumpSuit, levelRank);
  if (units.length > RUFF_SELECTION_MAX_UNITS) return [];

  const found: { cost: number; play: Card[] }[] = [];
  for (let mask = 0; mask < (1 << units.length); mask++) {
    const chosen: LeadPairUnit[] = [];
    for (let i = 0; i < units.length; i++) {
      if ((mask & (1 << i)) !== 0) chosen.push(units[i]);
    }
    if (chosen.length < lead.pairs) continue;
    if (chosen.length * 2 > lead.count) continue;
    if (!tractorsCover(unitRunLengths(chosen), lead.tractorRuns)) continue;

    const picked = chosen.flatMap(unit => unit.cards);
    const pickedIds = new Set(picked.map(card => card.id));
    const need = lead.count - picked.length;
    const fill = trumps.filter(card => !pickedIds.has(card.id)).slice(0, need);
    if (fill.length < need) continue;

    const play = accept([...picked, ...fill]);
    if (!play) continue;
    const cost = play.reduce((sum, card) => sum + fillCost(card), 0);
    found.push({ cost, play });
  }

  found.sort((a, b) => a.cost - b.cost);
  const result: Card[][] = [];
  const seen = new Set<string>();
  for (const { play } of found) {
    const key = play.map(card => card.id).sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(play);
    if (result.length >= MAX_CHEAP_RUFF_CANDIDATES) break;
  }
  return result;
}

/** `cheapestRuffFollows` 的首选（成本最低的那个） */
export function cheapestOverRuffFollow(
  state: PlayState,
  hands: Hands,
  player: PlayerPosition,
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] | null {
  return cheapestRuffFollows(state, hands, player, lead, trumpSuit, levelRank)[0] ?? null;
}

/**
 * 「跟一对」时的垫分候选：把该门里最值得送给对家的一对拿出来。
 *
 * `hand.ts::pickForGroup` 在「有对必对」那一步固定按 `discardKey` 选对子，
 * **不看**传入的 `FollowOrder`，所以 `chooseFollow(..., makeFeedPointsOrder)` 永远
 * 只会挑最便宜的那对（0 分小牌优先），5 / 10 / K 的对子根本进不了候选。
 * 对家已经确定大出时，这里单独补上这个候选（优先送分多的对子，同分先送小的）。
 * 合法性仍交给 `validateFollow` 兜底；只有「首出正好是一对」时生成。
 */
export function feedPointsPairFollow(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] | null {
  if (lead.door === null || lead.count !== 2 || lead.pairs !== 1) return null;

  const inDoor = hand.filter(
    card => doorOf(card, trumpSuit, levelRank) === lead.door,
  );
  if (inDoor.length < 2) return null;

  const units = leadPairUnits(inDoor, trumpSuit, levelRank);
  // 只有一对 → 没有选择余地，默认候选已经是它
  if (units.length < 2) return null;

  const best = [...units].sort((a, b) =>
    trickPoints(b.cards) - trickPoints(a.cards) || a.slot - b.slot)[0];

  return validateFollow(hand, lead, best.cards, trumpSuit, levelRank).ok
    ? [...best.cards]
    : null;
}

/**
 * 多张跟牌的选择：把几种典型跟法都算一遍再选。
 *
 * 之前多张跟牌只走 `chooseFollow` 的「合法最小」策略，会白送分：
 * 例如南领主牌对 10、东压对 K，北手里有「对小王」和「对 5」——
 * 按「先送小的」垫了对 5，就把这一墩 50 分整给了对手；这里会选对小王把墩抢下来。
 * 候选：合法最小 / 最强跟牌（对子、拖拉机、毙牌）/ 垫分（对家基本大出时）。
 * 另外把「白送门霸」「用大主抢 0 分墩」两种代价补进评分（搜索只看一墩，看不到它们）。
 */
export function chooseScoredFollow(
  state: PlayState,
  hands: Hands,
  player: PlayerPosition,
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  const hand = hands[player];
  const fallback = chooseFollow(hand, lead, trumpSuit, levelRank);
  const candidates = followOptionsFor(hand, lead, trumpSuit, levelRank);
  if (candidates.length === 0) return fallback;

  // 「白送门霸」的改良版：把门霸换成同门的 5（合法性由 validateFollow 保证）
  candidates.push(keepDoorBossInFollow(
    fallback, hand, lead, hands, player, trumpSuit, levelRank,
  ));

  // 盖毙：对手已经毙了这墩、自己断门 → 补上几个「最省盖毙」候选（不拿大王顶替）
  for (const overRuff of cheapestRuffFollows(
    state, hands, player, lead, trumpSuit, levelRank,
  )) {
    candidates.push(overRuff);
  }

  if (partnerLikelyWins(state, hands, player, lead, trumpSuit, levelRank)) {
    candidates.push(chooseFollow(
      hand, lead, trumpSuit, levelRank,
      makeFeedPointsOrder(hands, player, trumpSuit, levelRank),
    ));
    // 选对子不看 FollowOrder → 单独补一个「垫分对子」候选（对家赢墩时把分送出去）
    const feedPair = feedPointsPairFollow(hand, lead, trumpSuit, levelRank);
    if (feedPair) candidates.push(feedPair);
  }

  // 对家**必然**拿下这一墩（无论其余玩家怎么合法出牌）→ 补上「分最多的跟牌」候选
  // （只有这一手仍保持「必然」时才加；否则会打乱原本的取舍，例如把门霸白送出去）
  const sureWin = partnerSureWinContext(state, hands, player, lead, trumpSuit, levelRank);
  if (sureWin) {
    const feedMax = feedMaxPointsFollow(hand, lead, trumpSuit, levelRank);
    if (feedMax
      && partnerSureWinAfter(sureWin, feedMax, state, lead, trumpSuit, levelRank)) {
      candidates.push(feedMax);
    }
  }

  const rootTeam = teamOf(player);
  const tablePoints = trickPoints(state.trick.plays.flatMap(play => play.cards));
  const seen = new Set<string>();
  let best = fallback;
  let bestScore = -Infinity;

  for (const cards of candidates) {
    if (cards.length === 0) continue;
    const key = cards.map(card => card.id).sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);

    const nextHands: Hands = {
      ...hands,
      [player]: hand.filter(c => !cards.some(x => x.id === c.id)),
    };
    const plays = [...state.trick.plays, {
      player,
      cards,
      handType: analyzeShape(cards, trumpSuit, levelRank).type,
    }];
    let score = searchMultiTrick(
      nextHands, nextPlayer(player), plays, lead, rootTeam, trumpSuit, levelRank,
      -Infinity, Infinity,
    );

    // 白送该门的门霸 → 降权（以后还能拿它收分）
    for (const card of cards) {
      if (worthKeepingAsBoss(card, hand, hands, player, trumpSuit, levelRank)) {
        score -= GIVE_AWAY_DOOR_BOSS_PENALTY;
      }
    }
    // 用大主去抢一个 0 分的墩 → 降权（与单张跟牌一致）。
    // 只在「这手牌确实压过当前最大牌」时才罚：被迫跟牌、根本管不住这一墩时，
    // 不应因为必出的级牌 / 大主被罚（否则会用贴分牌的方式绕过惩罚）。
    if (tablePoints + trickPoints(cards) === 0) {
      const tableBest = bestPlayOf(state.trick.plays, lead, trumpSuit, levelRank);
      const beatsTableBest = tableBest !== null
        && beats(cards, tableBest.cards, lead, trumpSuit, levelRank);
      if (beatsTableBest) {
        score -= BIG_TRUMP_EMPTY_TRICK_PENALTY
          * Math.max(0, ...cards.map(card => bigTrumpWeight(card, trumpSuit, levelRank)));
      }
    }
    // 对家必然赢下这一墩 → 加分的优先级提高（送出去的每分都是白收）
    if (sureWin && partnerSureWinAfter(sureWin, cards, state, lead, trumpSuit, levelRank)) {
      score += trickPoints(cards) * SURE_WIN_FEED_POINT_BONUS;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cards;
    }
  }
  return best;
}