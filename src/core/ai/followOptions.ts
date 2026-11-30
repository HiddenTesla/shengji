// ============================================================
// 多张领出时的典型跟牌候选构造
// ============================================================
import { chooseFollow, doorOf, type HandShape, validateFollow } from "../hand.ts";
import { Rank, Suit, isPointCard, type Card } from "../types.ts";
import { cardCost, leadPairUnits, pairRunsOfLength } from "./common.ts";
export interface BuildFollowOptions {
  /** 尽量取大（跟牌抢大 / 毙牌）还是取小（垫牌） */
  high: boolean;
  /** 补牌只用主牌凑（构造毙牌） */
  trumpsOnly?: boolean;
  /** 补牌优先出分牌（对家大时垫分） */
  dumpPoints?: boolean;
}

/**
 * 构造一手合法的跟牌（多张领出模拟用）。
 *
 * - 该门够：门内选牌，并满足「有对必对 / 有拖必拖」；
 * - 该门不足：门内牌全出，其余按 `options` 补齐（补牌不限牌型）。
 * 构造不出合法牌时返回 null。
 */
export function buildFollow(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
  options: BuildFollowOptions,
): Card[] | null {
  const door = lead.door;
  if (door === null) return null;
  const need = lead.count;
  const inDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);
  const cost = (c: Card) => cardCost(c, trumpSuit, levelRank);
  const order = (a: Card, b: Card) => (options.high ? cost(b) - cost(a) : cost(a) - cost(b));

  // ---- 该门够：门内选牌，必须满足对子 / 拖拉机要求 ----
  if (inDoor.length >= need) {
    const picked: Card[] = [];
    const used = new Set<string>();
    const take = (cards: Card[]) => {
      for (const c of cards) {
        if (used.has(c.id)) continue;
        used.add(c.id);
        picked.push(c);
      }
    };

    const units = leadPairUnits(inDoor, trumpSuit, levelRank)
      .sort((a, b) => (options.high ? b.slot - a.slot : a.slot - b.slot));

    if (lead.tractor >= 2 && need >= lead.tractor * 2) {
      const runs = pairRunsOfLength(units, lead.tractor);
      if (runs.length > 0) {
        take((options.high ? runs[runs.length - 1] : runs[0]).flatMap(u => u.cards));
      }
    }
    if (lead.pairs >= 1) {
      const needPairs = Math.min(lead.pairs, units.length, Math.floor(need / 2));
      for (const unit of units) {
        if (picked.length >= needPairs * 2) break;
        take(unit.cards);
      }
    }

    // 补齐：先整对（不拆对子），再单张
    const rest = inDoor.filter(c => !used.has(c.id));
    const restUnits = leadPairUnits(rest, trumpSuit, levelRank);
    const unitIds = new Set(restUnits.flatMap(u => u.cards.map(c => c.id)));
    const restUnitsSorted = [...restUnits]
      .sort((a, b) => (options.high ? b.slot - a.slot : a.slot - b.slot));
    const ordered = [
      ...restUnitsSorted.flatMap(u => u.cards),
      ...rest.filter(c => !unitIds.has(c.id)).sort(order),
    ];
    for (const c of ordered) {
      if (picked.length >= need) break;
      take([c]);
    }
    if (picked.length < need) return null;
    const play = picked.slice(0, need);
    return validateFollow(hand, lead, play, trumpSuit, levelRank).ok ? play : null;
  }

  // ---- 该门不足：门内牌全出，其余自选 ----
  const picked = [...inDoor];
  const used = new Set(picked.map(c => c.id));
  const outDoor = hand.filter(c => !used.has(c.id));
  const side = outDoor
    .filter(c => doorOf(c, trumpSuit, levelRank) !== "trump")
    .sort(order);
  const trumps = outDoor
    .filter(c => doorOf(c, trumpSuit, levelRank) === "trump")
    .sort(order);

  let fillers: Card[];
  if (options.trumpsOnly) {
    fillers = trumps;
  }
  else if (options.dumpPoints) {
    const points = outDoor.filter(c => isPointCard(c.rank)).sort(order);
    const others = outDoor.filter(c => !isPointCard(c.rank)).sort(order);
    fillers = [...points, ...others];
  }
  else {
    fillers = options.high ? [...trumps, ...side] : [...side, ...trumps];
  }

  const play = [...picked, ...fillers.slice(0, need - picked.length)];
  if (play.length !== need) return null;
  return validateFollow(hand, lead, play, trumpSuit, levelRank).ok ? play : null;
}

/**
 * 某家对多张领出的候选跟牌（数量很少：最省、最强、垫分、毙牌）。
 *
 * 多张领出的完整枚举会爆炸（该门缺门时可以垫任意牌），
 * 这里只取几种典型应对，足够评估领出这一墩的得失。
 */
export function followOptionsFor(
  hand: Card[],
  lead: HandShape,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Card[][] {
  const door = lead.door;
  if (door === null) return [];
  const need = lead.count;
  const inDoor = hand.filter(c => doorOf(c, trumpSuit, levelRank) === door);

  const options: Card[][] = [];
  const seen = new Set<string>();
  const add = (cards: Card[] | null) => {
    if (!cards || cards.length !== need) return;
    if (!validateFollow(hand, lead, cards, trumpSuit, levelRank).ok) return;
    const key = cards.map(c => c.id).sort().join("|");
    if (seen.has(key)) return;
    seen.add(key);
    options.push(cards);
  };

  add(chooseFollow(hand, lead, trumpSuit, levelRank));
  add(buildFollow(hand, lead, trumpSuit, levelRank, { high: true }));

  if (inDoor.length < need) {
    add(buildFollow(hand, lead, trumpSuit, levelRank, { high: false, dumpPoints: true }));
    if (inDoor.length === 0) {
      add(buildFollow(hand, lead, trumpSuit, levelRank, { high: false, trumpsOnly: true }));
      add(buildFollow(hand, lead, trumpSuit, levelRank, { high: true, trumpsOnly: true }));
    }
  }
  return options;
}