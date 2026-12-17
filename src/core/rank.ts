// ============================================================
// 等级 & 升级规则
// ============================================================

import {
  type PlayerPosition,
  Rank,
  RANK_NAME,
  Team,
  nextPlayer,
  oppositeTeam,
  partnerOf,
  teamOf,
} from './types.ts';

/** 基础等级列表（2 → A，从小到大） */
const BASE_LEVEL_RANKS: readonly Rank[] = [
  Rank.Two,
  Rank.Three,
  Rank.Four,
  Rank.Five,
  Rank.Six,
  Rank.Seven,
  Rank.Eight,
  Rank.Nine,
  Rank.Ten,
  Rank.Jack,
  Rank.Queen,
  Rank.King,
  Rank.Ace,
];

/** 可打的等级列表（从小到大；含 A 之上的「无主」等级） */
export const LEVEL_RANKS: readonly Rank[] = [
  ...BASE_LEVEL_RANKS,
  Rank.NoTrump,
];

/** 按规则返回等级列表：关闭「无主」等级时只到 A */
export function levelRanks(includeNoTrump: boolean): readonly Rank[] {
  return includeNoTrump ? LEVEL_RANKS : BASE_LEVEL_RANKS;
}

/** 是否为「无主」等级：该等级下没有级牌，只有大小王为主牌 */
export function isNoTrumpLevel(level: Rank): boolean {
  return level === Rank.NoTrump;
}

/** 等级在 LEVEL_RANKS 中的索引 */
const LEVEL_INDEX_MAP: Map<Rank, number> = new Map(
  LEVEL_RANKS.map((r, i) => [r, i]),
);

/**
 * 等级管理器
 * 管理当前打几（2→A→无主），提供升级判定
 */
export class RankManager {
  /** 当前等级索引（0=打2，12=打A，13=打无主） */
  private _index: number;

  constructor(startLevel: Rank = Rank.Two) {
    const idx = LEVEL_INDEX_MAP.get(startLevel);
    if (idx === undefined) {
      throw new Error(`无效起始等级: ${RANK_NAME[startLevel]}`);
    }
    this._index = idx;
  }

  /** 当前等级（如 Rank.Five = 打 5） */
  get currentLevel(): Rank {
    return LEVEL_RANKS[this._index];
  }

  /** 当前等级名称（如 "5"） */
  get currentLevelName(): string {
    return RANK_NAME[this.currentLevel];
  }

  /** 当前等级在排行榜中的索引（0-based） */
  get index(): number {
    return this._index;
  }

  /** 是否已达到最高等级（无主） */
  get isMaxLevel(): boolean {
    return this._index >= LEVEL_RANKS.length - 1;
  }

  /** 是否已通关（打到无主并胜利） */
  get isGameWon(): boolean {
    return this._index >= LEVEL_RANKS.length;
  }

  /**
   * 升级
   * @param steps 升几级（正数）
   * @returns 实际升级的级数（可能因到达 A 后不足）
   */
  upgrade(steps: number): number {
    const oldIndex = this._index;
    this._index = Math.min(this._index + steps, LEVEL_RANKS.length);
    const actual = this._index - oldIndex;

    // 如果正好升过无主之后，标记为通关
    if (this._index === LEVEL_RANKS.length && oldIndex < LEVEL_RANKS.length) {
      // 已经到达通关状态
    }

    return actual;
  }

  /** 重置到指定等级 */
  reset(level: Rank = Rank.Two): void {
    const idx = LEVEL_INDEX_MAP.get(level);
    if (idx !== undefined) {
      this._index = idx;
    }
  }

  /** 获取可读状态字符串 */
  toString(): string {
    return `打 ${this.currentLevelName}`;
  }
}

// ============================================================
// 升级判定（按「闲家得分」决定等级变化）
//
//   标准双升：**两队各自记级**，本局打「庄家队的级牌」。
//     - 庄家守住（闲家得分 < 80） → 庄家队连庄并升级
//     - 闲家上台（闲家得分 ≥ 80） → 换庄，闲家队升级
// ============================================================

/** 每队各自的级牌（标准双升：本局打庄家队的级牌） */
export type LevelBoard = Record<Team, Rank>

/**
 * 初始级牌：可传入单个等级（两队相同）或分别指定两队等级。
 * 「新的一局」对话框可分别设置南北 / 东西的起始级牌。
 * 关闭「无主」等级时不能从无主打起（回退到 A）。
 */
export function initialLevelBoard(
  start: Rank | LevelBoard = Rank.Two,
  includeNoTrump = true,
): LevelBoard {
  const normalize = (value: Rank): Rank => {
    const level = LEVEL_INDEX_MAP.has(value) ? value : Rank.Two;
    if (!includeNoTrump && level === Rank.NoTrump) return Rank.Ace;
    return level;
  };
  if (typeof start === "object") {
    return {
      [Team.NS]: normalize(start[Team.NS]),
      [Team.EW]: normalize(start[Team.EW]),
    };
  }
  const level = normalize(start);
  return { [Team.NS]: level, [Team.EW]: level };
}

/**
 * 是否需要指定庄家（不能抢庄）：
 *   - 南北 / 东西初始等级不同（本局打庄家队的级牌，必须事先明确庄家）；
 *   - 任一队包含「无主」等级（无主等级局会跳过发牌 / 叫主）。
 */
export function requiresSpecifiedBanker(levels: LevelBoard): boolean {
  return levels[Team.NS] !== levels[Team.EW]
    || isNoTrumpLevel(levels[Team.NS])
    || isNoTrumpLevel(levels[Team.EW]);
}

/** 某队当前的级牌 */
export function levelOf(board: LevelBoard, team: Team): Rank {
  return board[team];
}

// ============================================================
// 周目（打满 2 → A → 无主 为一周目）
//
//   升过无主不再结束游戏：该队周目 +1，级牌回到「初始等级」重新开始。
//   两队周目独立计数，均从第 1 周目开始。
// ============================================================

/** 每队各自的周目数（从 1 开始） */
export type LapBoard = Record<Team, number>

/** 初始周目：两队都是第 1 周目 */
export function initialLapBoard(): LapBoard {
  return { [Team.NS]: 1, [Team.EW]: 1 };
}

/** 1 – 10 的繁体大写数字 */
const LAP_NAMES_ZH: readonly string[] = [
  '壹', '貳', '參', '肆', '伍', '陸', '柒', '捌', '玖', '拾',
];

/** 周目数的显示：1 – 10 用繁体大写数字，超过 10 用阿拉伯数字 */
export function formatLap(lap: number): string {
  const value = Math.max(1, Math.floor(lap));
  return value <= LAP_NAMES_ZH.length
    ? LAP_NAMES_ZH[value - 1]
    : String(value);
}

/** 升级结果（纯规则，不含「谁升」） */
export interface LevelChange {
  /** 升级方：'banker' = 庄家连庄升级；'defender' = 闲家上台升级 */
  side: 'banker' | 'defender';
  /** 是否换庄（闲家方成为下局庄家方） */
  switchBanker: boolean;
  /** 升级方升几级（0 = 只换庄、不升级） */
  steps: number;
}

/**
 * 按「闲家（防守方）得分」判定等级变化（最常见规则）：
 *
 *   0 分            → 庄家连庄，升 3 级
 *   5 – 35 分       → 庄家连庄，升 2 级
 *   40 – 75 分      → 庄家连庄，升 1 级
 *   80 – 115 分     → 换庄，不升级
 *   120 – 155 分    → 换庄，闲家升 1 级
 *   ≥ 160 分        → 换庄，每多 40 分闲家再升 1 级（上不封顶）：
 *                     升级级数 = floor((得分 − 80) / 40)
 *
 * 负分（炒地皮「庄家反抠底」可能出现）：
 *   0 至 -35 分     → 庄家连庄，升 3 级
 *   之后每 -40 分再加 1 级（-40 ~ -75 → 升 4，-80 ~ -115 → 升 5 …）
 *   最低按 -200 分计算（升 8 级）；**显示仍用实际分数**。
 *
 * （得分必为 5 的倍数，故 35/40 与 75/80 的边界不产生歧义）
 *
 * @param levelCap 正分上限（炒地皮 = 200）：只影响升级级数，**显示仍用实际分数**
 */
export function calculateLevelChange(
  defendingPoints: number,
  levelCap: number | null = null,
): LevelChange {
  if (defendingPoints < 0) {
    const capped = Math.max(defendingPoints, -200);
    return {
      side: 'banker',
      switchBanker: false,
      steps: 3 + Math.floor(Math.abs(capped) / 40),
    };
  }
  if (defendingPoints <= 0) {
    return { side: 'banker', switchBanker: false, steps: 3 };
  }
  const scored = levelCap !== null
    ? Math.min(defendingPoints, levelCap)
    : defendingPoints;
  if (scored < 40) {
    return { side: 'banker', switchBanker: false, steps: 2 };
  }
  if (scored < 80) {
    return { side: 'banker', switchBanker: false, steps: 1 };
  }
  return {
    side: 'defender',
    switchBanker: true,
    steps: Math.floor((scored - 80) / 40),
  };
}

/**
 * 某队升级后的级牌。
 *
 * 一周目**固定为打 2 → 打 A → 打无主**（A 之上为无主；与「新的一局」里设置的初始等级无关，初始等级只决定新游戏从哪里开始）；
 * 升过无主就进入下一周目，级牌从 2 重新开始，**多余的级数继续累加**：
 *   例：A + 1 → 无主；无主 + 1 → 2（周目 +1）；A + 2 → 3。
 */
export function advanceLevel(
  current: Rank,
  steps: number,
  includeNoTrump = true,
): { level: Rank; actualSteps: number; lapsGained: number } {
  const ranks = levelRanks(includeNoTrump);
  let from = ranks.indexOf(current);
  // 关闭无主等级却传入无主（异常情况）：按最高等级 A 处理
  if (from < 0) from = current === Rank.NoTrump ? ranks.length - 1 : 0;
  const total = from + Math.max(0, steps);
  const lapsGained = Math.floor(total / ranks.length);
  const level = ranks[total % ranks.length];
  const actualSteps = lapsGained > 0
    ? ranks.length - from // 升到最高等级为止（展示用）
    : Math.max(0, steps);
  return { level, actualSteps, lapsGained };
}

/** 一局的等级结算（含升级方、新级牌、下一局庄家） */
export interface LevelSettlement extends LevelChange {
  /** 升级方（队伍） */
  upgradingTeam: Team;
  /** 升级前的级牌 */
  fromLevel: Rank;
  /** 升级后的级牌 */
  toLevel: Rank;
  /** 实际升了几级（升过无主时只算到无主，用于展示） */
  actualSteps: number;
  /** 是否升过无主（= 完成一周目：级牌从 2 重新开始、周目 +1） */
  lapUp: boolean;
  /** 本次完成了几周目（一般 0 或 1） */
  lapsGained: number;
  /**
   * 下一局庄家：
   *   - **连庄**（庄家方获胜）→ 换到原庄的**对家**（同队两人轮流坐庄）
   *   - **换庄**（闲家上台）  → 原庄的**下家**（座位顺序的下一家，必属上台方）
   */
  nextBanker: PlayerPosition;
}

/**
 * 结算一局的等级变化。
 *
 * @param defendingPoints 闲家（防守方）本局总得分（**含抠底**）
 * @param banker 本局庄家
 * @param board 两队当前级牌
 *
 * 升过无主时 `lapUp = true`，`toLevel` 为从 2 重新开始并叠加剩余级数后的级牌。
 */
export function settleLevel(
  defendingPoints: number,
  banker: PlayerPosition,
  board: LevelBoard,
  levelCap: number | null = null,
  includeNoTrump = true,
): LevelSettlement {
  const change = calculateLevelChange(defendingPoints, levelCap);
  const bankerTeam = teamOf(banker);
  const upgradingTeam = change.side === 'banker'
    ? bankerTeam
    : oppositeTeam(bankerTeam);
  const fromLevel = board[upgradingTeam];
  const { level, actualSteps, lapsGained } = advanceLevel(
    fromLevel,
    change.steps,
    includeNoTrump,
  );
  return {
    ...change,
    upgradingTeam,
    fromLevel,
    toLevel: level,
    actualSteps,
    lapUp: lapsGained > 0,
    lapsGained,
    nextBanker: change.switchBanker ? nextPlayer(banker) : partnerOf(banker),
  };
}

