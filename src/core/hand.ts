// ============================================================
// 牌型 / 门 / 跟牌合法性（步骤 4）
//
// 规则实现说明（默认取值，见文件末尾「规则取舍」）：
//   1. 有此门必跟此门（有几张跟几张）
//   2. 该门足够时，出的牌必须全部来自该门
//   3. 有对必对：首出含 P 个对子时，该门内对子够就必须出 P 个对（不足则全出）
//   4. 有拖必拖：首出为长度 L 的拖拉机且该门内有同长度拖拉机时必须出
//   5. 该门不足：必须先出完该门，剩余可任意垫牌 / 用主牌毙
//   6. 补牌不限牌型；能否赢由大小判定（对子/拖拉机需用同型主牌毙）
//   7. 甩牌：领出多张组合时必须「其余三家要不上」，否则「自动出小」（见 throwFallback）
// ============================================================

import {
  type Card,
  type HandType,
  type Rank,
  type Suit,
  RANK_NAME,
  SUIT_SYMBOL,
  HandType as HT,
  Rank as R,
  Suit as S,
  isPointCard,
} from './types.ts';
import { isTrump } from './trump.ts';

// ------------------------------------------------------------
// 门
// ------------------------------------------------------------

/** 门：主牌门（'trump'）或某个副花色 */
export type Door = Suit | 'trump'

/** 判定一张牌属于哪一门 */
export function doorOf(
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Door {
  return isTrump(card, trumpSuit, levelRank) ? 'trump' : card.suit;
}

/** 门的显示名 */
export function doorLabel(door: Door): string {
  return door === 'trump' ? '主牌' : SUIT_SYMBOL[door];
}

// ------------------------------------------------------------
// 门内次序（用于拖拉机判定）
// ------------------------------------------------------------

/** 2..A（升序），用于计算门内「槽位」 */
const BASE_RANKS: readonly Rank[] = [
  R.Two, R.Three, R.Four, R.Five, R.Six, R.Seven, R.Eight,
  R.Nine, R.Ten, R.Jack, R.Queen, R.King, R.Ace,
];

/** 去掉级牌后的点数序列（升序）——级牌从副花色中抽走后，两侧视为相邻（搭桥） */
function levelFreeRanks(levelRank: Rank): Rank[] {
  return BASE_RANKS.filter(r => r !== levelRank);
}

/**
 * 牌在其「门」内的次序槽位（越大越强）。
 *
 * - 副花色：点数升序（去掉级牌）
 * - 主牌门（有主）：主花色非级牌升序 → 副级牌 → 主级牌 → 小王 → 大王
 * - 主牌门（无主）：级牌 → 小王 → 大王
 *
 * 相邻槽位 = 连续（可用于拖拉机）；同槽位（如不同花色的副级牌）不算连续。
 */
export function slotOf(
  card: Card,
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const lf = levelFreeRanks(levelRank);
  const isLevel = card.rank === levelRank;

  if (card.suit === S.Joker) {
    if (trumpSuit === null) {
      return card.rank === R.BigJoker ? 2 : 1;
    }
    return card.rank === R.BigJoker ? lf.length + 3 : lf.length + 2;
  }

  if (isLevel) {
    if (trumpSuit === null) return 0;
    return card.suit === trumpSuit ? lf.length + 1 : lf.length;
  }

  return lf.indexOf(card.rank);
}

/** 按「门内强弱」升序排序（副牌在前、主牌在后，用于 AI 出小牌） */
export function sortByStrengthAsc(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  return [...cards].sort((a, b) => {
    const at = a.suit === S.Joker || isTrump(a, trumpSuit, levelRank) ? 1 : 0;
    const bt = b.suit === S.Joker || isTrump(b, trumpSuit, levelRank) ? 1 : 0;
    if (at !== bt) return at - bt;
    const as = slotOf(a, trumpSuit, levelRank);
    const bs = slotOf(b, trumpSuit, levelRank);
    if (as !== bs) return as - bs;
    return a.rank - b.rank;
  });
}

/**
 * 垫牌优先级分档（数字越小越先送出去）：
 *   0 — 0 分小牌（2 / 3 / 6 / 7 / 8 / 9 / J）：送出去不亏分
 *   1 — 5：送出去等于白送对手 5 分，比小牌更该留着
 *   2 — 10 / Q / K / A 与**级牌**：大牌（或分牌），最后才动
 *
 * 分档只区分「有没有分 / 是不是大牌」，**同一档内一律按门内槽位（实际大小）排序**。
 * 级牌必须进第 2 档：它没有分（只有 5 / 10 / K 是分牌），但槽位在 A 之上
 * （有主时副级牌 12 / 主级牌 13），按点数分档会被误判成「0 分小牌」而最先送出去
 * （`.examples/AI-南为何优先跟级牌4.jsonc`：南家留 ♦Q ♦A，却把三张级牌 4 全垫了）。
 */
function discardBucket(card: Card, levelRank: Rank): number {
  if (card.rank === levelRank) return 2;
  if (card.rank === R.Five) return 1;
  if (!isPointCard(card.rank) && card.rank <= R.Jack) return 0;
  return 2;
}

function discardKey(card: Card, trumpSuit: Suit | null, levelRank: Rank): number {
  const tier = card.suit === S.Joker || isTrump(card, trumpSuit, levelRank) ? 1 : 0;
  return tier * 1000
    + discardBucket(card, levelRank) * 100
    + slotOf(card, trumpSuit, levelRank);
}

/**
 * 按「垫牌顺序」升序（必须先送给对手一张时，排在前面的先送）。
 *
 * 5 的保留优先级高于 6 / 7 / 8 / 9 / J：手上有 5 6 7 8、对手一对 A 大出时，
 * 应先送 6 和 7，把 5（和 8）留着，而不是按点数从小到大把 5 送掉。
 * 主牌依旧排在副牌之后（与 `sortByStrengthAsc` 一致）。
 */
export function sortForDiscard(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  return [...cards].sort(
    (a, b) => discardKey(a, trumpSuit, levelRank) - discardKey(b, trumpSuit, levelRank),
  );
}

// ------------------------------------------------------------
// 出牌展示顺序
// ------------------------------------------------------------

/**
 * 出牌展示顺序：**从大到小**，并且同门的牌聚在一起。
 *
 * 甩牌 / 杂牌跟牌时，如果按选中（或 AI 选牌）的原始顺序摆出来，
 * 对子和拖拉机经常会被别的门插在中间，看上去像被拆开了。
 *
 * - 先按「门」分组：主牌门永远在最前，其余各门按「该门最大牌」从大到小；
 * - 组内按门内槽位从大到小（同槽位的牌必然相邻 → 对子 / 拖拉机不会被拆）。
 *
 * 只用于展示（出牌区 / 出牌记录），规则判定全部与顺序无关。
 */
export function sortPlayedDesc(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  const groups = new Map<Door, { cards: Card[]; top: number }>();
  for (const card of cards) {
    const door = doorOf(card, trumpSuit, levelRank);
    const slot = slotOf(card, trumpSuit, levelRank);
    const group = groups.get(door);
    if (group) {
      group.cards.push(card);
      group.top = Math.max(group.top, slot);
    } else {
      groups.set(door, { cards: [card], top: slot });
    }
  }

  // 主牌门优先；其余门按顶张从大到小（同顶张保持首次出现的先后）
  const ordered = [...groups.entries()].sort((a, b) => {
    const at = a[0] === 'trump' ? 1 : 0;
    const bt = b[0] === 'trump' ? 1 : 0;
    if (at !== bt) return bt - at;
    return b[1].top - a[1].top;
  });

  return ordered.flatMap(([, group]) => {
    // 组内再按「花色 + 点数」聚拢：同槽位的牌（如无主时四门级牌都是槽位 0）
    // 如果只按槽位排，两对同点不同花的牌会按出牌先后穿插（黑桃2、梅花2、黑桃2）。
    // 先出现的花色 / 点数保持靠前（sort 是稳定排序）。
    const byType = new Map<string, Card[]>();
    for (const card of group.cards) {
      const key = `${card.suit}-${card.rank}`;
      const sameType = byType.get(key);
      if (sameType) sameType.push(card);
      else byType.set(key, [card]);
    }
    return [...byType.values()]
      .sort((a, b) => (
        slotOf(b[0], trumpSuit, levelRank) - slotOf(a[0], trumpSuit, levelRank)
      ))
      .flat();
  });
}

// ------------------------------------------------------------
// 牌型
// ------------------------------------------------------------

/** 一手牌的构成 */
export interface HandShape {
  type: HandType;
  /** 所属门；null 表示混门（非法） */
  door: Door | null;
  count: number;
  /** 含有的对子数 */
  pairs: number;
  /** 拖拉机长度（对数）；**仅当整手牌就是一个拖拉机**时非 0 */
  tractor: number;
  /**
   * 这手牌里最长的「连续对子段」长度（对数）；不足 2 对记 0。
   * 与 `tractor` 的区别：甩牌里夹着的拖拉机也算。
   */
  maxTractor: number;
  /**
   * 各段「连续对子段（拖拉机）」的长度（对数，仅含 ≥2 的段）。
   * 用于毙牌合法性：毙牌的拖拉机结构需「覆盖」领出的拖拉机结构（见 `tractorsCover`）。
   */
  tractorRuns: number[];
}

export interface PairUnit {
  slot: number;
  cards: Card[];
}

/** 把牌拆成「对子单元」（同花色同点数 2 张） */
export function pairUnits(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): PairUnit[] {
  const byKey = new Map<string, Card[]>();
  for (const c of cards) {
    const k = `${c.suit}|${c.rank}`;
    const arr = byKey.get(k) ?? [];
    arr.push(c);
    byKey.set(k, arr);
  }
  const units: PairUnit[] = [];
  for (const arr of byKey.values()) {
    if (arr.length >= 2) {
      units.push({ slot: slotOf(arr[0], trumpSuit, levelRank), cards: arr.slice(0, 2) });
    }
  }
  return units;
}

/** 在给定对子单元中找一段「连续槽位」的拖拉机 */
function findTractorRun(units: PairUnit[], length: number): PairUnit[] | null {
  if (length < 2 || units.length < length) return null;
  const sorted = [...units].sort((a, b) => a.slot - b.slot);
  for (let i = 0; i + length <= sorted.length; i++) {
    let ok = true;
    for (let j = 1; j < length; j++) {
      if (sorted[i + j].slot !== sorted[i + j - 1].slot + 1) {
        ok = false;
        break;
      }
    }
    if (ok) return sorted.slice(i, i + length);
  }
  return null;
}

/** 对子单元里最长的「连续对子段」长度（对数；无对子记 0） */
function longestRunFromUnits(units: PairUnit[]): number {
  const slots = [...new Set(units.map(u => u.slot))].sort((a, b) => a - b);
  let best = 0;
  let cur = 0;
  for (let i = 0; i < slots.length; i++) {
    cur = (i > 0 && slots[i] === slots[i - 1] + 1) ? cur + 1 : 1;
    if (cur > best) best = cur;
  }
  return best;
}

/**
 * 该门手牌里最长的「连续对子段」长度（对数）：
 *   单个对子记 1；无对子记 0；≥2 即为拖拉机。
 * 同槽位的不同花色副级牌只算一个（不连续），与拖拉机判定一致。
 */
export function maxPairRunLength(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  return longestRunFromUnits(pairUnits(cards, trumpSuit, levelRank));
}

/** 该门手牌里最长的拖拉机长度（对数）；不足 2 返回 0 */
export function maxTractorLength(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const best = maxPairRunLength(cards, trumpSuit, levelRank);
  return best >= 2 ? best : 0;
}

/** 一段拖拉机（连续对子段）的信息 */
export interface TractorRun {
  /** 对数（≥2） */
  length: number;
  /** 该段最大的门内槽位（用于比较「顶拖」） */
  topSlot: number;
}

/** 列出这手牌里每一段拖拉机（连续对子段，长度 ≥ 2） */
export function handTractorRuns(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): TractorRun[] {
  return slotRuns(pairUnits(cards, trumpSuit, levelRank))
    .filter(run => run.length >= 2)
    .map(run => ({ length: run.length, topSlot: run.maxSlot }));
}

/** 这手牌里「最大的对子」所在的门内槽位；没有对子返回 -Infinity */
export function handTopPairSlot(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  let best = -Infinity;
  for (const unit of pairUnits(cards, trumpSuit, levelRank)) {
    if (unit.slot > best) best = unit.slot;
  }
  return best;
}

/**
 * 毙牌的拖拉机结构能否「覆盖」领出的拖拉机结构。
 *
 * 把领出的每段拖拉机（长度）看作要放置的「段」，把毙牌的每段连续对子段看作「容器」：
 * 一段长度 L 的连续对子可以拆成若干段连续的更短拖拉机（各段长度之和 ≤ L）。
 * 因此只要能把这些「段」装进这些「容器」（每个容器内长度之和 ≤ 容器长度）即可。
 * 也就是说，更长的拖拉机可以替代若干更短的拖拉机（如 3 连对可顶 2 连对；4 连对可顶两个 2 连对）。
 */
export function tractorsCover(
  candidateRuns: number[],
  requiredRuns: number[],
): boolean {
  if (requiredRuns.length === 0) return true;
  const items = [...requiredRuns].sort((a, b) => b - a);
  const caps = [...candidateRuns].sort((a, b) => b - a);
  if (caps.length === 0) return false;

  const place = (i: number): boolean => {
    if (i === items.length) return true;
    const need = items[i];
    for (let j = 0; j < caps.length; j++) {
      if (caps[j] < need) continue;
      caps[j] -= need;
      if (place(i + 1)) {
        caps[j] += need;
        return true;
      }
      caps[j] += need;
    }
    return false;
  };
  return place(0);
}

// ------------------------------------------------------------
// 手牌结构标记（UI：对子 / 拖拉机）
// ------------------------------------------------------------

/** 手牌标记类型 */
export type HandMarkKind = 'pair' | 'tractor'

export interface HandMark {
  kind: HandMarkKind;
  /** 所在连续对子段的长度（对数）：1 = 单独对子，≥2 = 拖拉机 */
  runLength: number;
}

/**
 * 标注手牌里的对子与拖拉机（按牌的 id）。
 *
 * - 对子 = 同花色同点数的两张（不同花色的副级牌**不算**对子）。
 * - 同一门内相邻槽位的对子连成拖拉机（≥2 对）；同槽位的不同花色副级牌不算连续。
 * - 多段互不相连时各自成段，每段单独标注。
 */
export function handMarks(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Map<string, HandMark> {
  const marks = new Map<string, HandMark>();

  const byDoor = new Map<Door, Card[]>();
  for (const c of cards) {
    const door = doorOf(c, trumpSuit, levelRank);
    const arr = byDoor.get(door);
    if (arr) arr.push(c);
    else byDoor.set(door, [c]);
  }

  for (const doorCards of byDoor.values()) {
    const units = pairUnits(doorCards, trumpSuit, levelRank);
    if (units.length === 0) continue;

    // 同一槽位只取一个单元参与「连续段」判定
    const firstOfSlot = new Map<number, PairUnit>();
    for (const unit of units) {
      if (!firstOfSlot.has(unit.slot)) firstOfSlot.set(unit.slot, unit);
    }
    const slots = [...firstOfSlot.keys()].sort((a, b) => a - b);

    let i = 0;
    while (i < slots.length) {
      let j = i;
      while (j + 1 < slots.length && slots[j + 1] === slots[j] + 1) j++;
      const runLength = j - i + 1;
      const kind: HandMarkKind = runLength >= 2 ? 'tractor' : 'pair';
      for (let k = i; k <= j; k++) {
        const unit = firstOfSlot.get(slots[k]);
        if (!unit) continue;
        for (const c of unit.cards) marks.set(c.id, { kind, runLength });
      }
      i = j + 1;
    }

    // 同槽位的其它对子（不同花色的副级牌）：只算单独的对子
    for (const unit of units) {
      if (firstOfSlot.get(unit.slot) === unit) continue;
      for (const c of unit.cards) marks.set(c.id, { kind: 'pair', runLength: 1 });
    }
  }

  return marks;
}

/** 分析一手牌的构成 */
export function analyzeShape(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): HandShape {
  const count = cards.length;
  if (count === 0) {
    return { type: HT.Throw, door: null, count: 0, pairs: 0, tractor: 0, maxTractor: 0, tractorRuns: [] };
  }

  const door = doorOf(cards[0], trumpSuit, levelRank);
  const mixed = cards.some(c => doorOf(c, trumpSuit, levelRank) !== door);
  if (mixed) {
    return { type: HT.Throw, door: null, count, pairs: 0, tractor: 0, maxTractor: 0, tractorRuns: [] };
  }

  const units = pairUnits(cards, trumpSuit, levelRank);
  const pairs = units.length;

  // 全部由对子组成且连续 → 拖拉机
  let tractor = 0;
  const allPairs = count % 2 === 0 && pairs === count / 2;
  if (allPairs && pairs >= 2) {
    if (findTractorRun(units, pairs)) tractor = pairs;
  }

  // 各段拖拉机（连续对子段，长度 ≥ 2）的长度；甩牌里夹着的也算
  const tractorRuns = slotRuns(units)
    .filter(run => run.length >= 2)
    .map(run => run.length);
  const maxTractor = tractorRuns.length > 0 ? Math.max(...tractorRuns) : 0;

  let type: HandType;
  if (count === 1) type = HT.Single;
  else if (count === 2 && pairs === 1) type = HT.Pair;
  else if (tractor >= 2) type = HT.Tractor;
  else type = HT.Throw;

  return { type, door, count, pairs, tractor, maxTractor, tractorRuns };
}

// ------------------------------------------------------------
// 甩牌合法性（其余三家「要不上」）
// ------------------------------------------------------------

/** 同门内一段连续对子：长度 1 = 独立对子，长度 ≥2 = 拖拉机 */
interface SlotRun {
  /** 连续槽位个数（即对子数） */
  length: number;
  /** 起始（最小）槽位 */
  minSlot: number;
  /** 末尾（最大）槽位 */
  maxSlot: number;
  /** 该段包含的牌（按槽位升序；长度 1 为 2 张，长度 L 为 2L 张） */
  cards: Card[];
  /** 代表牌（用于提示信息） */
  sample: Card;
}

/**
 * 把对子单元切成若干「极大连续段」。
 * 同槽位的不同花色副级牌只保留一个（与 maxTractorLength 一致：不算连续）。
 */
function slotRuns(units: PairUnit[]): SlotRun[] {
  const bySlot = new Map<number, PairUnit>();
  for (const u of units) {
    if (!bySlot.has(u.slot)) bySlot.set(u.slot, u);
  }
  const slots = [...bySlot.keys()].sort((a, b) => a - b);
  const runs: SlotRun[] = [];
  let start = 0;
  for (let i = 1; i <= slots.length; i++) {
    if (i === slots.length || slots[i] !== slots[i - 1] + 1) {
      const runUnits = slots.slice(start, i).map(sl => bySlot.get(sl)!);
      runs.push({
        length: i - start,
        minSlot: slots[start],
        maxSlot: slots[i - 1],
        cards: runUnits.flatMap(u => u.cards),
        sample: runUnits[0].cards[0],
      });
      start = i;
    }
  }
  return runs;
}

/** 拖拉机强弱比较：长度优先（越长越大），同长度比点数 */
function tractorBigger(a: SlotRun, b: SlotRun): boolean {
  return a.length !== b.length ? a.length > b.length : a.maxSlot > b.maxSlot;
}

/** 甩牌被拦时的「自动出小」结果 */
export interface ThrowFallback {
  /** 改为实际出这个组 */
  cards: Card[];
  group: 'single' | 'pair' | 'tractor';
}

/**
 * 甩牌被拦 → 「自动出小」：按 **单张 → 对子 → 拖拉机** 的顺序，
 * 取第一个「有被拦组」的类型里**最小**的那个被拦组。
 *
 * 例（级牌 2）：
 *   - 甩 678 而对手有 7 → 出 6（最小被拦单张）
 *   - 甩 AKJJ 而对手有 QQ（AK 均大出）→ 出 JJ
 *   - 甩 AKQQ8899 而对手有 1010JJ（AK、QQ 均大出）→ 出 8899（拖）
 *
 * 判定细节（沿用已定规则）：
 *   - 不考虑「毙牌」：只看该门内要不上（对手该门已空即可甩）。
 *   - **不检查自己剩下的牌**：手上可以留着比甩出牌更大的牌。
 *   - 对子统计含对方拖拉机内部的对子；拖拉机「更长者更大」，同长比点数。
 *
 * 返回 `null` = 三家要不上，甩牌成立（按原牌出）。
 * 返回非 null 时，出牌者改为出 `cards`（其余牌留在手上）；
 * 对局中**只能**告知「甩牌被拦了」，不得透露是谁 / 哪些牌被拦 / 对方持有什么。
 */
export function throwFallback(
  cards: Card[],
  opponents: Card[][],
  trumpSuit: Suit | null,
  levelRank: Rank,
): ThrowFallback | null {
  const door = analyzeShape(cards, trumpSuit, levelRank).door;
  if (door === null) return null;

  const slot = (c: Card) => slotOf(c, trumpSuit, levelRank);
  const units = pairUnits(cards, trumpSuit, levelRank);
  const pairedIds = new Set(units.flatMap(u => u.cards.map(c => c.id)));
  const singles = cards.filter(c => !pairedIds.has(c.id));
  const runs = slotRuns(units);
  const alonePairs = runs.filter(r => r.length === 1);
  const tractors = runs.filter(r => r.length >= 2);

  const oppInDoor = opponents.map(h =>
    h.filter(c => doorOf(c, trumpSuit, levelRank) === door));
  const oppPairs = oppInDoor.flatMap(h => pairUnits(h, trumpSuit, levelRank));
  const oppTractors = oppInDoor.flatMap(h =>
    slotRuns(pairUnits(h, trumpSuit, levelRank)).filter(r => r.length >= 2));

  // 1) 单张：有更大的牌 → 被拦，取最小的被拦单张
  const blockedSingles = singles
    .filter(s => oppInDoor.some(h => h.some(c => slot(c) > slot(s))))
    .sort((a, b) => slot(a) - slot(b));
  if (blockedSingles.length > 0) {
    return { cards: [blockedSingles[0]], group: 'single' };
  }

  // 2) 独立对子：有更大的对子 → 被拦，取最小的被拦对子
  const blockedPairs = alonePairs
    .filter(p => oppPairs.some(u => u.slot > p.maxSlot))
    .sort((a, b) => a.maxSlot - b.maxSlot);
  if (blockedPairs.length > 0) {
    return { cards: [...blockedPairs[0].cards], group: 'pair' };
  }

  // 3) 拖拉机：有更大（更长，或同长更大）的拖拉机 → 被拦，取最小的被拦拖拉机
  const blockedTractors = tractors
    .filter(t => oppTractors.some(r => tractorBigger(r, t)))
    .sort((a, b) => (a.length !== b.length
      ? a.length - b.length
      : a.maxSlot - b.maxSlot));
  if (blockedTractors.length > 0) {
    return { cards: [...blockedTractors[0].cards], group: 'tractor' };
  }

  return null;
}

// ------------------------------------------------------------
// 校验
// ------------------------------------------------------------

export interface PlayValidation {
  ok: boolean;
  reason?: string;
}

/**
 * 领出校验（出牌前）：只要求同一门
 *
 * 甩牌合法性**不在这里**判定——出牌前检查会泄露其余三家手牌，
 * 改为出牌之后由 `play.ts::applyPlay` 调用 `throwFallback`：三家要不上则按原牌出，
 * 被拦则改出最小的被拦组（并记入 `trick.throwBlocked`）。
 */
export function validateLead(
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): PlayValidation {
  if (cards.length === 0) return { ok: false, reason: '请先选牌' };
  const shape = analyzeShape(cards, trumpSuit, levelRank);
  if (shape.door === null) {
    return { ok: false, reason: '领出必须同一门（主牌算一门）' };
  }
  return { ok: true };
}

/**
 * 对「某一部分牌」检查对子 / 拖拉机要求
 *
 * @param played    实际出的该部分牌
 * @param available 该门手牌（用于判断"有没有对子/拖拉机"）
 */
function checkGroup(
  played: Card[],
  available: Card[],
  leadPairs: number,
  leadTractor: number,
  trumpSuit: Suit | null,
  levelRank: Rank,
  doorName: string,
): PlayValidation {
  const need = played.length;
  const availUnits = pairUnits(available, trumpSuit, levelRank);
  const playedUnits = pairUnits(played, trumpSuit, levelRank);
  const maxPairsFit = Math.floor(need / 2);

  // 有对必对
  const needPairs = Math.min(leadPairs, availUnits.length, maxPairsFit);
  if (playedUnits.length < needPairs) {
    return { ok: false, reason: `${doorName}内有对子，必须跟对子` };
  }

  // 有拖必拖（仅在"出得下"时才要求；且手里确实有同长度拖拉机）
  if (leadTractor >= 2 && need >= leadTractor * 2) {
    if (findTractorRun(availUnits, leadTractor)) {
      const playedTractor = maxTractorLength(played, trumpSuit, levelRank);
      if (playedTractor < leadTractor) {
        return { ok: false, reason: `${doorName}内有${leadTractor}连对，必须跟拖拉机` };
      }
    }
  }

  return { ok: true };
}

/** 跟牌校验 */
export function validateFollow(
  hand: Card[],
  lead: HandShape,
  cards: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): PlayValidation {
  if (cards.length === 0) return { ok: false, reason: '请先选牌' };
  if (cards.length !== lead.count) {
    return { ok: false, reason: `需出 ${lead.count} 张` };
  }
  if (lead.door === null) {
    return { ok: false, reason: '首出门不明' };
  }

  const door = lead.door;
  const name = doorLabel(door);
  const handInDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const playedInDoor = cards.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const playedOutDoor = cards.filter(c => doorOf(c, trumpSuit, levelRank) !== door);

  // ---- 该门足够：必须全部跟该门 ----
  if (handInDoor.length >= lead.count) {
    if (playedOutDoor.length > 0) {
      return { ok: false, reason: `手上还有${name}，必须跟${name}` };
    }
    return checkGroup(playedInDoor, handInDoor, lead.pairs, lead.tractor, trumpSuit, levelRank, name);
  }

  // ---- 该门不足：必须出完该门，补牌可任意垫 / 毙 ----
  if (playedInDoor.length !== handInDoor.length) {
    return {
      ok: false,
      reason: `必须先出完手上的${name}（共 ${handInDoor.length} 张）`,
    };
  }

  // 补牌（其余张数）不限：可垫任意牌，也可用主牌毙。
  // 是否「毙」成功由 trick.ts 按牌型/大小判定：想大出必须用主牌同型毙。
  return { ok: true };
}

// ------------------------------------------------------------
// 跟牌「必出牌」（UI 自动选中）
// ------------------------------------------------------------

/** 该门内全部长度为 length 的连续对子段（滑动窗口） */
function tractorWindows(units: PairUnit[], length: number): PairUnit[][] {
  if (length < 2) return [];
  const bySlot = new Map<number, PairUnit>();
  for (const u of units) {
    if (!bySlot.has(u.slot)) bySlot.set(u.slot, u);
  }
  const slots = [...bySlot.keys()].sort((a, b) => a - b);
  const windows: PairUnit[][] = [];
  for (let i = 0; i + length <= slots.length; i++) {
    let ok = true;
    for (let j = 1; j < length; j++) {
      if (slots[i + j] !== slots[i + j - 1] + 1) {
        ok = false;
        break;
      }
    }
    if (ok) {
      windows.push(slots.slice(i, i + length).map(sl => bySlot.get(sl)!));
    }
  }
  return windows;
}

/**
 * 跟牌时**必须**打出的牌（供 UI 自动选中）。
 *
 * 只返回「无论怎么选都必须包含」的牌（宁少勿多）：
 *   1. 手上牌数正好等于首出张数（最后一手）→ 全部必出（即使不是同一门）；
 *   2. 该门不足 / 正好够 → 该门所有牌必出；
 *   3. 必须跟的对子数 = 可用对子数 → 这些对子必出（唯一的对子）；
 *   4. 必须跟的拖拉机：所有可行窗口的公共牌必出（只有一种时即整个拖拉机）；
 *   5. 该门不足 / 无此门时的补牌不强制任何牌型（想大出才需要用主牌同型毙）。
 *
 * 领出（lead.door === null）或张数非法时返回空数组。
 */
export function mandatoryFollowCards(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  if (lead.door === null || lead.count <= 0) return [];
  const need = lead.count;

  // 最后一手：出完即空手 → 手上所有牌都必须出（即使不属同一门）
  if (hand.length === need) return [...hand];

  const door = lead.door;
  const handInDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const forced = new Map<string, Card>();
  const add = (cards: Card[]) => {
    for (const c of cards) forced.set(c.id, c);
  };

  /** 对「某一组可用牌」推导唯一对子（与 validateFollow 的 checkGroup 一致） */
  const addPairsForced = (available: Card[], groupNeed: number) => {
    const units = pairUnits(available, trumpSuit, levelRank);
    const needPairs = Math.min(lead.pairs, units.length, Math.floor(groupNeed / 2));
    if (needPairs > 0 && units.length === needPairs) {
      add(units.flatMap(u => u.cards));
    }
  };

  /** 对「某一组可用牌」推导必出的拖拉机（多个窗口取交集） */
  const addTractorForced = (available: Card[], groupNeed: number) => {
    if (lead.tractor < 2 || groupNeed < lead.tractor * 2) return;
    const units = pairUnits(available, trumpSuit, levelRank);
    const windows = tractorWindows(units, lead.tractor);
    if (windows.length === 0) return;
    const commonIds = new Set(windows[0].flatMap(u => u.cards.map(c => c.id)));
    for (const id of [...commonIds]) {
      const inAll = windows.every(win =>
        win.some(u => u.cards.some(c => c.id === id)));
      if (!inAll) commonIds.delete(id);
    }
    add(windows[0]
      .flatMap(u => u.cards)
      .filter(c => commonIds.has(c.id)));
  };

  // 该门不足或正好够：该门所有牌都必须打掉；补牌可任意选
  if (handInDoor.length <= need) {
    add(handInDoor);
    return [...forced.values()];
  }

  // 该门够：只有「唯一对子 / 唯一拖拉机」是必出的
  addPairsForced(handInDoor, need);
  addTractorForced(handInDoor, need);
  return [...forced.values()];
}

// ------------------------------------------------------------
// 托管 AI：构造合法出牌
// ------------------------------------------------------------

/** 自定垫牌顺序（默认按 `sortForDiscard`） */
export type FollowOrder = (cards: Card[]) => Card[];

function defaultFollowOrder(trumpSuit: Suit | null, levelRank: Rank): FollowOrder {
  return cards => sortForDiscard(cards, trumpSuit, levelRank);
}

/** 从 group 中挑 need 张，尽量满足对子/拖拉机要求 */
function pickForGroup(
  group: Card[],
  available: Card[],
  need: number,
  leadPairs: number,
  leadTractor: number,
  trumpSuit: Suit | null,
  levelRank: Rank,
  order: FollowOrder,
): Card[] {
  const picked: Card[] = [];
  const rest = [...group];
  const take = (cs: Card[]) => {
    const ids = new Set(cs.map(c => c.id));
    for (let i = rest.length - 1; i >= 0; i--) {
      if (ids.has(rest[i].id)) rest.splice(i, 1);
    }
    picked.push(...cs);
  };

  const availUnits = pairUnits(available, trumpSuit, levelRank);

  // 1) 拖拉机
  if (leadTractor >= 2 && need >= leadTractor * 2) {
    const unitsInGroup = pairUnits(group, trumpSuit, levelRank);
    const run = findTractorRun(unitsInGroup, leadTractor);
    if (run) take(run.flatMap(u => u.cards));
  }

  // 2) 对子
  if (picked.length === 0 && leadPairs >= 1) {
    const needPairs = Math.min(leadPairs, availUnits.length, Math.floor(need / 2));
    if (needPairs > 0) {
      const unitsInGroup = pairUnits(group, trumpSuit, levelRank)
        .sort((a, b) => discardKey(a.cards[0], trumpSuit, levelRank)
          - discardKey(b.cards[0], trumpSuit, levelRank));
      for (let i = 0; i < needPairs && i < unitsInGroup.length; i++) {
        take(unitsInGroup[i].cards);
      }
    }
  }

  // 3) 单张补齐（按垫牌顺序，先送 0 分小牌，5 与分牌留后面）
  for (const c of order(rest)) {
    if (picked.length >= need) break;
    picked.push(c);
  }

  return picked.slice(0, need);
}

/** AI 领出：优先出副牌中最小的一张 */
export function chooseLead(
  hand: Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[] {
  const side = hand.filter(c => doorOf(c, trumpSuit, levelRank) !== 'trump');
  const pool = side.length > 0 ? side : hand;
  const sorted = sortByStrengthAsc(pool, trumpSuit, levelRank);
  return sorted.length > 0 ? [sorted[0]] : [];
}

/** AI 跟牌：构造一手合法牌（`order` 可换成「垫分」等自定义顺序） */
export function chooseFollow(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
  order: FollowOrder = defaultFollowOrder(trumpSuit, levelRank),
): Card[] {
  const door = lead.door;
  if (door === null) return [];

  const need = lead.count;
  const handInDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);

  // 该门足够
  if (handInDoor.length >= need) {
    return pickForGroup(
      handInDoor, handInDoor, need,
      lead.pairs, lead.tractor, trumpSuit, levelRank, order,
    );
  }

  // 该门不足：全部出完 + 补齐（补齐优先垫副牌，想大出再用主牌毙）
  const picked = [...handInDoor];
  const restNeed = need - handInDoor.length;
  const outDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) !== door);
  const sideFill = order(
    outDoor.filter(c => doorOf(c, trumpSuit, levelRank) !== 'trump'),
  );
  const trumpFill = outDoor.filter(c => doorOf(c, trumpSuit, levelRank) === 'trump');

  const sideTaken = sideFill.slice(0, restNeed);
  picked.push(...sideTaken);

  const remain = restNeed - sideTaken.length;
  if (remain > 0) {
    const handTrump = hand.filter(c => doorOf(c, trumpSuit, levelRank) === 'trump');
    // 补牌是「垫牌」，不要求同型：既不用凑对子，也不用凑拖拉机。
    // 想大出必须自带同型主牌 —— 那是主动毙牌，这里不主动毙；
    // 否则会把一对大王当成「跟对子」垫出去，白白浪费主牌。
    picked.push(...pickForGroup(
      trumpFill, handTrump, remain, 0, 0, trumpSuit, levelRank, order,
    ));
  }

  // 兜底：保证张数正好等于首出张数
  if (picked.length < need) {
    const pickedIds = new Set(picked.map(c => c.id));
    const rest = order(hand.filter(c => !pickedIds.has(c.id)));
    for (const c of rest) {
      if (picked.length >= need) break;
      picked.push(c);
    }
  }

  return picked.slice(0, need);
}

/** 牌的可读名（用于提示 / 日志） */
export function cardsLabel(cards: Card[]): string {
  return cards
    .map(c => (c.suit === S.Joker
      ? RANK_NAME[c.rank]
      : `${SUIT_SYMBOL[c.suit]}${RANK_NAME[c.rank]}`))
    .join(' ');
}

// ============================================================
// 规则取舍（默认值，可后续调整）
// ============================================================
// 1. 级牌抽走后「搭桥」：打 5 时 ♠4 与 ♠6 视为连续 → 已实现（levelFreeRanks）。
// 2. 主牌拖拉机「允许跨档」：按 主花色非级牌 → 副级牌 → 主级牌 → 小王 → 大王 的
//    槽位顺序，相邻槽位即成对即算拖拉机（如 ♥2对+♠2对、♠A对+小王对）。
//    不同花色的副级牌共享同一槽位 → 不算连续。
// 3. 甩牌：**出牌之后**按「其余三家要不上」判定（throwFallback，由 applyPlay 调用）——
//    含单张比最小单张、含独立对子比最小对子（含对方拖拉机里的对子）、
//    含拖拉机比最小拖拉机（长度优先：越长越大，同长度比点数）。
//    不考虑毙牌：只要该门内要不上即可甩（对手该门已空即可）。
//    **被拦处理**：不拦出牌，改为「自动出小」（throwFallback）——按 单张 → 对子 →
//    拖拉机 顺序，取第一个有被拦组的类型里最小的被拦组来出，其余牌留在手上。
//    纯 Single / Pair / Tractor 领出不是甩牌，**不受**此检查（如 4455 可随便领出）。
// 4. 毙牌 / 垫牌：该门不足时的补牌不限牌型（可任意垫牌，也可用主牌毙）；
//    想大出必须用主牌同型毙（trick.ts::canCompete 负责判定），
//    且甩牌里含对子 / 拖拉机时，毙牌也必须「带够」：
//    对子数不少于领出（`pairs`），拖拉机结构必须能覆盖领出的拖拉机结构
//    （更长的拖可替代若干更短的拖，但数量不能少，见 `tractorsCover`），
//    否则只算垫牌（trick.ts::tierOf 负责判定）。
// 5. 盖毙甩牌的大小：由领出结构决定——无对子比顶张、有对无拖比顶对、
//    有拖拉机比最长拖拉机（长度优先，再比顶张）；同大先出者赢（trick.ts::beats）。
