// ============================================================
// 全知优势值（Omniscient Advantage）—— 报主 Benchmark
//
// 前提：本项目里四家互相知道全部手牌，因此可以在**报主之前**就把
// 「每种候选主牌下双方各自能拿到多少分」估算出来。
//
//   优势值 ADV(team, t) = Benchmark(team, t) − Benchmark(敌方, t)
//
// 公式与参数推导见同目录 ADVANTAGE.md。本文件是纯函数：
// 输入「全场手牌 + 级牌 + 候选主」，输出分门明细与双方预计得分。
// ============================================================

import {
  type Card,
  type Rank,
  Suit,
  ALL_POSITIONS,
  PlayerPosition,
  Team,
  oppositeTeam,
  pointValue,
} from "../types.ts";
import { type Door, doorOf, slotOf } from "../hand.ts";

// ------------------------------------------------------------
// 参数
// ------------------------------------------------------------

/** 打分参数（可调；含义见 ADVANTAGE.md 的参数表） */
export interface BenchmarkParams {
  /** 门内槽位衰减 λ：第 j 高的 slot 权重为 λ^(j-1) */
  lambda: number;
  /** 主门权重 κ_T（有主） */
  kappaTrump: number;
  /** 主门权重 κ_T（无主：主门只剩王与级牌，总量小但更关键） */
  kappaTrumpNoSuit: number;
  /** 副门权重 κ_S */
  kappaSide: number;
  /** 毙牌权重 η */
  eta: number;
  /** 毙牌衰减 ξ：该门每多 1 张，毙牌能力乘以 ξ */
  xi: number;
  /** 结构力（对子 / 拖拉机）权重 ν */
  nu: number;
  /** 赢家通吃指数 θ */
  theta: number;
}

export const DEFAULT_BENCHMARK_PARAMS: BenchmarkParams = {
  lambda: 0.6,
  kappaTrump: 2.0,
  kappaTrumpNoSuit: 1.6,
  kappaSide: 1.0,
  eta: 1.0,
  xi: 0.55,
  nu: 0.15,
  theta: 2.0,
};

/** 门的固定遍历顺序：主门在最前（副门算毙牌能力时要用到主门控制力） */
const DOOR_ORDER: readonly Door[] = [
  "trump",
  Suit.Spade,
  Suit.Heart,
  Suit.Club,
  Suit.Diamond,
];

/** 每队的两名玩家 */
const TEAM_MEMBERS: Record<Team, readonly PlayerPosition[]> = {
  [Team.NS]: [PlayerPosition.South, PlayerPosition.North],
  [Team.EW]: [PlayerPosition.East, PlayerPosition.West],
};

// ------------------------------------------------------------
// 结果类型
// ------------------------------------------------------------

/** 某队在某门内的明细 */
export interface DoorSideInfo {
  /** 该门控制力 Σ K */
  control: number;
  /** 该门结构力 Σ U */
  structure: number;
  /** 该门毙牌能力 Σ Ruff（主门恒为 0） */
  ruff: number;
  /** 该门牌力 W */
  power: number;
  /** 该门分得的预计分数 */
  points: number;
}

/** 单门基准 */
export interface DoorBenchmark {
  door: Door;
  /** 该门内双方分牌合计 */
  points: number;
  ns: DoorSideInfo;
  ew: DoorSideInfo;
}

/** 某个候选主牌下的完整基准 */
export interface TrumpBenchmark {
  trumpSuit: Suit | null;
  levelRank: Rank;
  doors: DoorBenchmark[];
  /** 每队预计得分 */
  points: Record<Team, number>;
  /** 场上（手牌中）分牌合计，用于零和校验 */
  totalPoints: number;
}

/** 优势值结果 */
export interface AdvantageResult {
  trumpSuit: Suit | null;
  /** 本队预计得分 */
  own: number;
  /** 敌队预计得分 */
  opp: number;
  /** 优势值 = own − opp */
  advantage: number;
  /** 计算明细（调试 / 展示用） */
  detail: TrumpBenchmark;
}

// ------------------------------------------------------------
// 牌力分解
// ------------------------------------------------------------

/** 门内按槽位分组：slot → 该 slot 的全部牌（两副牌通常 2 张） */
function groupBySlot(
  cards: readonly Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): Map<number, Card[]> {
  const groups = new Map<number, Card[]>();
  for (const card of cards) {
    const slot = slotOf(card, trumpSuit, levelRank);
    const list = groups.get(slot) ?? [];
    list.push(card);
    groups.set(slot, list);
  }
  return groups;
}

/**
 * 单门控制力 K：
 *
 *   K = Σ_j λ^(j-1) × (自己在该 slot 的张数 / 该 slot 的总张数)
 *
 * 第 j 高（j 从 1 起）的 slot 权重 λ^(j-1)；两副牌下同一 slot 通常 2 张，
 * 只占 1 张 = 半控制。按比例而不是按「是否成对」归一，是为了兼容无主时
 * 四门级牌同处一个 slot 的情形。
 */
function controlScore(
  own: readonly Card[],
  gateCards: readonly Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
  lambda: number,
): number {
  const ownIds = new Set(own.map(card => card.id));
  const groups = groupBySlot(gateCards, trumpSuit, levelRank);
  const slots = [...groups.keys()].sort((a, b) => b - a);

  let score = 0;
  slots.forEach((slot, index) => {
    const group = groups.get(slot)!;
    let mine = 0;
    for (const card of group) {
      if (ownIds.has(card.id)) mine += 1;
    }
    score += lambda ** index * (mine / group.length);
  });
  return score;
}

/**
 * 结构力 U：每个对子记 1，每段拖拉机（≥2 连续对子）额外记 2。
 * 连续判定沿用 hand.ts 的 slot 规则（同 slot 的不同花色不算连续）。
 */
function structureScore(
  own: readonly Card[],
  trumpSuit: Suit | null,
  levelRank: Rank,
): number {
  const counts = new Map<string, { card: Card; count: number }>();
  for (const card of own) {
    const key = `${card.suit}|${card.rank}`;
    const entry = counts.get(key);
    if (entry) entry.count += 1;
    else counts.set(key, { card, count: 1 });
  }

  const pairSlots: number[] = [];
  for (const entry of counts.values()) {
    if (entry.count >= 2) pairSlots.push(slotOf(entry.card, trumpSuit, levelRank));
  }
  if (pairSlots.length === 0) return 0;

  const unique = [...new Set(pairSlots)].sort((a, b) => a - b);
  let tractors = 0;
  let run = 1;
  for (let i = 1; i <= unique.length; i++) {
    if (i < unique.length && unique[i] === unique[i - 1] + 1) {
      run += 1;
      continue;
    }
    if (run >= 2) tractors += 1;
    run = 1;
  }
  return pairSlots.length + 2 * tractors;
}

/** 单个玩家的门内牌力分量 */
interface PlayerPower {
  control: Map<Door, number>;
  structure: Map<Door, number>;
  ruff: Map<Door, number>;
  power: Map<Door, number>;
}

/**
 * 算一个玩家在各门的分量。
 *
 *   主门：W = κ_T·K + ν·U
 *   副门：W = κ_S·K + η·K_trump·ξ^n + ν·U      （n = 自己在该门的张数）
 *
 * 毙牌项用「自己的主门控制力 × ξ^n」：缺门（n=0）时能全额用主牌毙，
 * 该门越长越没机会毙。注意 gates 必须按 DOOR_ORDER 插入（主门在前），
 * 这样算副门时主门控制力已经就绪。
 */
function playerPower(
  hand: readonly Card[],
  gates: Map<Door, Card[]>,
  trumpSuit: Suit | null,
  levelRank: Rank,
  params: BenchmarkParams,
): PlayerPower {
  const control = new Map<Door, number>();
  const structure = new Map<Door, number>();
  const ruff = new Map<Door, number>();
  const power = new Map<Door, number>();

  const kappaTrump = trumpSuit === null
    ? params.kappaTrumpNoSuit
    : params.kappaTrump;

  for (const [door, gateCards] of gates) {
    const own = hand.filter(card => doorOf(card, trumpSuit, levelRank) === door);
    const k = controlScore(own, gateCards, trumpSuit, levelRank, params.lambda);
    const u = structureScore(own, trumpSuit, levelRank);
    control.set(door, k);
    structure.set(door, u);

    if (door === "trump") {
      ruff.set(door, 0);
      power.set(door, kappaTrump * k + params.nu * u);
      continue;
    }

    const trumpControl = control.get("trump") ?? 0;
    const keep = trumpControl * params.xi ** own.length;
    ruff.set(door, keep);
    power.set(door, params.kappaSide * k + params.eta * keep + params.nu * u);
  }

  return { control, structure, ruff, power };
}

// ------------------------------------------------------------
// 主函数
// ------------------------------------------------------------

/** 把某队两名玩家的分量相加 */
function teamSideInfo(
  team: Team,
  door: Door,
  powers: Map<PlayerPosition, PlayerPower>,
): DoorSideInfo {
  let control = 0;
  let structure = 0;
  let ruff = 0;
  let power = 0;
  for (const pos of TEAM_MEMBERS[team]) {
    const own = powers.get(pos);
    if (!own) continue;
    control += own.control.get(door) ?? 0;
    structure += own.structure.get(door) ?? 0;
    ruff += own.ruff.get(door) ?? 0;
    power += own.power.get(door) ?? 0;
  }
  return { control, structure, ruff, power, points: 0 };
}

/**
 * 赢家通吃：把「牌力之比」放大成「得分之比」
 *
 *   share = r^θ / (r^θ + (1−r)^θ)，r = W_own / (W_own + W_opp)
 *
 * 双方牌力相等时恰为 0.5，且 share_own + share_opp = 1（总分不丢）。
 */
function shareOf(own: number, opp: number, theta: number): number {
  if (own <= 0 && opp <= 0) return 0.5;
  if (opp <= 0) return 1;
  if (own <= 0) return 0;
  const r = own / (own + opp);
  const a = r ** theta;
  const b = (1 - r) ** theta;
  return a / (a + b);
}

/**
 * 计算某个候选主牌下双方各自的预计得分。
 *
 * @param hands 四家手牌（通常 25 张 / 家；底牌不参与，因为报主时底牌还没埋）
 */
export function evaluateTrump(
  hands: Record<PlayerPosition, Card[]>,
  levelRank: Rank,
  trumpSuit: Suit | null,
  params: BenchmarkParams = DEFAULT_BENCHMARK_PARAMS,
): TrumpBenchmark {
  // 1) 按门归集所有已知手牌
  const gates = new Map<Door, Card[]>();
  for (const door of DOOR_ORDER) gates.set(door, []);
  for (const pos of ALL_POSITIONS) {
    for (const card of hands[pos] ?? []) {
      const door = doorOf(card, trumpSuit, levelRank);
      const list = gates.get(door);
      if (list) list.push(card);
      else gates.set(door, [card]);
    }
  }
  // 无主 / 某门发空时去掉空门，避免 0 分 0 力的假门参与比较
  for (const door of [...gates.keys()]) {
    if ((gates.get(door)?.length ?? 0) === 0) gates.delete(door);
  }

  // 2) 每个玩家单独算分量（对子 / 毙牌都是「一个人能不能打出来」的问题）
  const powers = new Map<PlayerPosition, PlayerPower>();
  for (const pos of ALL_POSITIONS) {
    powers.set(
      pos,
      playerPower(hands[pos] ?? [], gates, trumpSuit, levelRank, params),
    );
  }

  // 3) 逐门把牌力折算成得分
  const doors: DoorBenchmark[] = [];
  const points: Record<Team, number> = { [Team.NS]: 0, [Team.EW]: 0 };
  let totalPoints = 0;

  for (const [door, gateCards] of gates) {
    const doorPoints = gateCards.reduce(
      (sum, card) => sum + pointValue(card.rank),
      0,
    );
    totalPoints += doorPoints;

    const ns = teamSideInfo(Team.NS, door, powers);
    const ew = teamSideInfo(Team.EW, door, powers);
    const share = shareOf(ns.power, ew.power, params.theta);

    ns.points = doorPoints * share;
    ew.points = doorPoints * (1 - share);
    points[Team.NS] += ns.points;
    points[Team.EW] += ew.points;

    doors.push({ door, points: doorPoints, ns, ew });
  }

  return { trumpSuit, levelRank, doors, points, totalPoints };
}

/**
 * 某队在某候选主下的优势值。
 *
 * 因为「双方得分之和 = 场上总分」是常数，所以
 *   ADV = own − opp = 2·own − 总分，
 * 最大化优势值与最大化本队得分完全等价。
 */
export function evaluateAdvantage(
  hands: Record<PlayerPosition, Card[]>,
  levelRank: Rank,
  trumpSuit: Suit | null,
  team: Team,
  params: BenchmarkParams = DEFAULT_BENCHMARK_PARAMS,
): AdvantageResult {
  const detail = evaluateTrump(hands, levelRank, trumpSuit, params);
  const own = detail.points[team];
  const opp = detail.points[oppositeTeam(team)];
  return {
    trumpSuit,
    own,
    opp,
    advantage: own - opp,
    detail,
  };
}
