// ============================================================
// AI 公共工具：牌力代价、对子单元、顺序与局面小工具
// ============================================================
import { doorOf, slotOf, type HandShape } from "../hand.ts";
import { Hands, PlayState } from "../play.ts";
import { beats } from "../trick.ts";
import { ALL_POSITIONS, Rank, Suit, isPointCard, nextPlayer, type Card, type PlayerPosition } from "../types.ts";
export function cardCost(card: Card, trumpSuit: Suit | null, levelRank: Rank): number {
  const slot = slotOf(card, trumpSuit, levelRank);
  return doorOf(card, trumpSuit, levelRank) === "trump" ? 20 + slot : slot;
}

export interface LeadPairUnit {
  slot: number;
  cards: Card[];
}

/** 把一门手牌拆成对子单元（用于生成领出候选 / 判断能否毙牌） */
export function leadPairUnits(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): LeadPairUnit[] {
  const byKey = new Map<string, Card[]>();
  for (const card of cards) {
    const key = `${card.suit}|${card.rank}`;
    const arr = byKey.get(key) ?? [];
    arr.push(card);
    byKey.set(key, arr);
  }
  const units: LeadPairUnit[] = [];
  for (const arr of byKey.values()) {
    if (arr.length >= 2) {
      units.push({ slot: slotOf(arr[0], trumpSuit, levelRank), cards: arr.slice(0, 2) });
    }
  }
  return units;
}

/** 是否存在指定长度的连续对子段（拖拉机） */
export function hasConsecutivePairRun(units: LeadPairUnit[], length: number): boolean {
  if (length < 2 || units.length < length) return false;
  const sorted = [...units].sort((a, b) => a.slot - b.slot);
  for (let i = 0; i + length <= sorted.length; i++) {
    let ok = true;
    for (let j = 1; j < length; j++) {
      if (sorted[i + j].slot !== sorted[i + j - 1].slot + 1) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/** 从 leader 开始的四家出牌顺序 */
export function turnOrderFrom(player: PlayerPosition): PlayerPosition[] {
  const order: PlayerPosition[] = [player];
  let current = player;
  for (let i = 0; i < 3; i++) {
    current = nextPlayer(current);
    order.push(current);
  }
  return order;
}

/**
 * 某家是否还能往这一墩里加分：
 *   - 有该门牌：必须跟该门，只能看该门内的分牌；
 *   - 该门缺门：可垫任意牌，也可用分牌毙，手里有分牌就能加分。
 */
export function canAddPointsToTrick(
  hand: Card[],
  door: Suit | "trump",
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  const hasDoor = hand.some(c => doorOf(c, trumpSuit, levelRank) === door);
  if (hasDoor) {
    return hand.some(c =>
      doorOf(c, trumpSuit, levelRank) === door && isPointCard(c.rank));
  }
  return hand.some(c => isPointCard(c.rank));
}

/**
 * 「大主」权重：大王 1、小王 0.8、级牌 0.4；主 A 及以下、副牌 = 0。
 * 用于「用大主换一墩无分 / 逼对家用大主保分」的降权。
 */
export function bigTrumpWeight(
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  if (doorOf(card, trumpSuit, levelRank) !== "trump") return 0;
  if (card.rank === Rank.BigJoker) return 1;
  if (card.rank === Rank.SmallJoker) return 0.8;
  if (card.rank === levelRank) return 0.4;
  return 0;
}

/** 当前已出牌里最大的那一手（同大先出者赢） */
export function bestPlayOf(
  plays: PlayState["trick"]["plays"],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): PlayState["trick"]["plays"][number] | null {
  let best: PlayState["trick"]["plays"][number] | null = null;
  for (const play of plays) {
    if (!best || beats(play.cards, best.cards, lead, trumpSuit, levelRank)) {
      best = play;
    }
  }
  return best;
}

/**
 * 这张牌是不是「这一墩之后该门最大的牌」：
 * 其余三家同门都没有更大的牌，而且自己手上也没有更大的同门牌（那些是要留下的）。
 * 本墩已经打出的牌已经不在 `hands` 里，所以这里就等于「此 trick 之后」。
 */
export function isDoorBoss(
  card: Card,
  hand: Card[],
  hands: Hands,
  player: PlayerPosition,
  trumpSuit: Suit | null,
  levelRank: Rank,
): boolean {
  const door = doorOf(card, trumpSuit, levelRank);
  const slot = slotOf(card, trumpSuit, levelRank);
  const higher = (c: Card) =>
    c.id !== card.id
    && doorOf(c, trumpSuit, levelRank) === door
    && slotOf(c, trumpSuit, levelRank) > slot;
  if (hand.some(higher)) return false;
  return !ALL_POSITIONS.some(pos =>
    pos !== player && hands[pos].some(higher));
}

/** 手上同门还有另一张 5 可以拿来顶替这张牌吗 */
export function fiveInDoor(
  hand: Card[],
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card | null {
  const door = doorOf(card, trumpSuit, levelRank);
  return hand.find(c =>
    c.id !== card.id
    && c.rank === Rank.Five
    && doorOf(c, trumpSuit, levelRank) === door,
  ) ?? null;
}

/** 该门内所有长度为 length 的连续对子段（构造跟牌用） */
export function pairRunsOfLength(
  units: LeadPairUnit[],
  length: number,
): LeadPairUnit[][] {
  if (length < 2 || units.length < length) return [];
  const bySlot = new Map<number, LeadPairUnit>();
  for (const unit of units) {
    if (!bySlot.has(unit.slot)) bySlot.set(unit.slot, unit);
  }
  const slots = [...bySlot.keys()].sort((a, b) => a - b);
  const runs: LeadPairUnit[][] = [];
  for (let i = 0; i + length <= slots.length; i++) {
    let ok = true;
    for (let j = 1; j < length; j++) {
      if (slots[i + j] !== slots[i + j - 1] + 1) {
        ok = false;
        break;
      }
    }
    if (ok) runs.push(slots.slice(i, i + length).map(s => bySlot.get(s)!));
  }
  return runs;
}

/** 一组对子单元里的连续对子段长度（含长度 1；`tractorsCover` 只用到 ≥2 的段） */
export function unitRunLengths(units: LeadPairUnit[]): number[] {
  const slots = [...new Set(units.map(unit => unit.slot))].sort((a, b) => a - b);
  if (slots.length === 0) return [];

  const runs: number[] = [];
  let length = 1;
  for (let i = 1; i < slots.length; i++) {
    if (slots[i] === slots[i - 1] + 1) {
      length += 1;
    }
    else {
      runs.push(length);
      length = 1;
    }
  }
  runs.push(length);
  return runs;
}