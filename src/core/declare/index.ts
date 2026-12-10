// ============================================================
// 报主策略（Declare Strategy）
//
// 两种可切换的策略：
//   hand-strength        原始人（默认）—— 只看自己一手牌的启发式打分，常亮成短门
//   omniscient-advantage 全知优势值     —— 用全场已知手牌算双方预计得分
//
// 由「AI → 报主策略」菜单切换；炒地皮规则下始终走默认策略。
// ============================================================

import {
  type Card,
  type PlayerPosition,
  type Rank,
  type RuleOptions,
  type Suit,
  GAME_VARIANT_CHAODIPI,
  Team,
  teamOf,
} from "../types.ts";
import {
  type Declaration,
  aiChooseDeclare,
  bidPower,
  canOverride,
  getPossibleDeclarations,
} from "../bidding.ts";
import {
  type BenchmarkParams,
  DEFAULT_BENCHMARK_PARAMS,
  evaluateAdvantage,
} from "./advantage.ts";

// ------------------------------------------------------------
// 策略注册表
// ------------------------------------------------------------

export const DECLARE_STRATEGY_HAND_STRENGTH = "hand-strength" as const;
export const DECLARE_STRATEGY_OMNISCIENT = "omniscient-advantage" as const;

export type DeclareStrategyId =
  | typeof DECLARE_STRATEGY_HAND_STRENGTH
  | typeof DECLARE_STRATEGY_OMNISCIENT;

export interface DeclareStrategyInfo {
  id: DeclareStrategyId;
  /** 菜单中显示的名字 */
  name: string;
  /** 菜单项的悬浮说明 */
  description: string;
  /** 是否需要「预知」全场手牌 */
  omniscient: boolean;
}

export const DECLARE_STRATEGIES: readonly DeclareStrategyInfo[] = [
  {
    id: DECLARE_STRATEGY_HAND_STRENGTH,
    name: "原始人（默认）",
    description:
      "最原始的打分：只数自己的主牌数量、王、级牌、对子与 A。"
      + "看不到别人手里的大牌，经常会亮成自己很短的副门。",
    omniscient: false,
  },
  {
    id: DECLARE_STRATEGY_OMNISCIENT,
    name: "全知优势值",
    description:
      "预知四家全部手牌，算出每种主牌下双方预计得分，"
      + "取「本队 − 敌队」优势值最大者；反主也只在优势值提升时才做。",
    omniscient: true,
  },
];

/** 默认策略（保持原有行为） */
export const DEFAULT_DECLARE_STRATEGY: DeclareStrategyId = DECLARE_STRATEGY_HAND_STRENGTH;

/** 全知策略：无人报主时，优势值达到这个分数才亮主 */
export const OMNISCIENT_DECLARE_THRESHOLD = 10;
/** 全知策略：优势值比当前主牌下高出这个分数才反主 */
export const OMNISCIENT_ROB_THRESHOLD = 10;

/** 按 id 取策略信息；未知 id 回退到默认策略 */
export function declareStrategyInfo(id: DeclareStrategyId): DeclareStrategyInfo {
  return DECLARE_STRATEGIES.find(item => item.id === id)
    ?? DECLARE_STRATEGIES[0];
}

// ------------------------------------------------------------
// 决策
// ------------------------------------------------------------

export interface DeclareContext {
  /** 当前可见手牌（发牌阶段只是已翻开的前缀，用于默认策略） */
  visibleHands: Record<PlayerPosition, Card[]>;
  /** 全场完整手牌（发牌阶段为未翻开的完整手牌）；不传则退回 visibleHands */
  fullHands?: Record<PlayerPosition, Card[]> | null;
  levelRank: Rank;
  current: Declaration | null;
  player: PlayerPosition;
  rules: RuleOptions;
  strategy: DeclareStrategyId;
  /** 覆盖默认门槛（测试 / 调参用） */
  declareThreshold?: number;
  robThreshold?: number;
  /** 覆盖默认 benchmark 参数 */
  params?: BenchmarkParams;
}

/**
 * 决定「是否报主 / 是否反主」，返回声明或 null（不报）。
 *
 * 调用方仍需自行检查规则层面的限制（如炒地皮发牌阶段只有庄家能反主），
 * 以及实际执行时的 `canOverride` 复核。
 */
export function chooseDeclaration(ctx: DeclareContext): Declaration | null {
  // 炒地皮有自己的反主（炒底）流程，全知策略对它无效
  if (ctx.rules.variant === GAME_VARIANT_CHAODIPI) {
    return chooseByHandStrength(ctx, ctx.visibleHands);
  }
  if (ctx.strategy === DECLARE_STRATEGY_OMNISCIENT) {
    return chooseByAdvantage(ctx);
  }
  return chooseByHandStrength(ctx, ctx.visibleHands);
}

/** 默认策略：原 `aiChooseDeclare` 的启发式打分 */
function chooseByHandStrength(
  ctx: DeclareContext,
  hands: Record<PlayerPosition, Card[]>,
): Declaration | null {
  return aiChooseDeclare(
    hands[ctx.player] ?? [],
    ctx.levelRank,
    ctx.current,
    ctx.player,
    ctx.rules,
  );
}

/**
 * 全知策略：
 *   1. 自己已经亮主 → 同花色补强（自保）总是做，因为不改变双方牌力、纯赚；
 *   2. 无人报主 → 选优势值最大的候选，优势值 ≥ 门槛才报；
 *   3. 已有人报主 → 只有「新主下的优势值 ≥ 当前主下的优势值 + 门槛」才反主。
 */
function chooseByAdvantage(ctx: DeclareContext): Declaration | null {
  const hands = ctx.fullHands ?? ctx.visibleHands;
  const { levelRank, current, player, rules } = ctx;
  const params = ctx.params ?? DEFAULT_BENCHMARK_PARAMS;
  const team = teamOf(player);

  const options = getPossibleDeclarations(hands[player] ?? [], levelRank, player)
    .filter(decl => canOverride(decl, current, rules));
  if (options.length === 0) return null;

  // 1) 自保：主花色不变、只把报品补强（单张 → 对子、小王对 → 大王对）
  if (current && current.player === player) {
    const currentPower = bidPower(current, rules.variant);
    const upgrades = options.filter(
      decl => decl.suit === current.suit
        && bidPower(decl, rules.variant) > currentPower,
    );
    if (upgrades.length > 0) {
      return upgrades[upgrades.length - 1];
    }
  }

  // 2) 逐个候选主牌比优势值
  const base = current
    ? evaluateAdvantage(hands, levelRank, current.suit, team, params).advantage
    : null;

  let best: Declaration | null = null;
  let bestAdvantage = -Infinity;
  for (const decl of options) {
    const { advantage } = evaluateAdvantage(
      hands,
      levelRank,
      decl.suit,
      team,
      params,
    );
    if (advantage > bestAdvantage) {
      bestAdvantage = advantage;
      best = decl;
    }
  }
  if (best === null) return null;

  // 3) 门槛：抢庄 / 反主各自一个
  if (base === null) {
    const threshold = ctx.declareThreshold ?? OMNISCIENT_DECLARE_THRESHOLD;
    return bestAdvantage >= threshold ? best : null;
  }
  const threshold = ctx.robThreshold ?? OMNISCIENT_ROB_THRESHOLD;
  return bestAdvantage >= base + threshold ? best : null;
}

/** 该策略是否需要全场完整手牌（用于界面提示 / 调用方取牌） */
export function needsFullHands(strategy: DeclareStrategyId): boolean {
  return strategy === DECLARE_STRATEGY_OMNISCIENT;
}

/** 某队在某主牌下的优势值（转发，便于界面展示调试信息） */
export function teamAdvantage(
  hands: Record<PlayerPosition, Card[]>,
  levelRank: Rank,
  trumpSuit: Suit | null,
  team: Team,
  params: BenchmarkParams = DEFAULT_BENCHMARK_PARAMS,
): number {
  return evaluateAdvantage(hands, levelRank, trumpSuit, team, params).advantage;
}
