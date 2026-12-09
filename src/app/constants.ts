// ============================================================
// App 层常量（从 App.tsx 拆出）
// ============================================================

import { Suit } from "../core/types.ts";
import { SPEED_MULTIPLIERS } from "../utils/speed.ts";
import { type Hands } from "./types.ts";

/** 发牌前的空手牌（记牌器用） */
export const EMPTY_HANDS: Hands = { E: [], S: [], W: [], N: [] };

export const CARD_ANIMATION_SPEED = 3;
export const CARD_ANIMATION_DURATION = Math.round(
  700 * SPEED_MULTIPLIERS[CARD_ANIMATION_SPEED - 1],
);

/** 发牌结束后的叫主窗口时长（秒） */
export const BID_WINDOW_SECONDS = 8;
/** 倒计时期间首次报主时，至少保留的叫主时间 */
export const FIRST_BID_MIN_REMAINING_SECONDS = 5;

/** 底牌张数（= 庄家埋底张数） */
export const BOTTOM_COUNT = 8;
/** 炒地皮：闲家得分上限（高于 200 拉平为 200） */
export const CHAODIPI_SCORE_CAP = 200;
/** 炒地皮：发牌结束后的停顿（给玩家反应时间，再拿底牌 / 翻底） */
export const CHAODIPI_DEAL_END_PAUSE_MS = 2500;
/** 报主泡泡的停留时长（毫秒，与 _base.scss 的 declareBubble 动画时长一致） */
export const DECLARE_TOAST_MS = 1800;

/** 深色背景上的主花色文字颜色（黑桃用白色，否则看不清） */
export const TRUMP_TEXT_COLORS: Record<Suit, string> = {
  [Suit.Spade]: "#ffffff",
  [Suit.Heart]: "#ff6b6b",
  [Suit.Club]: "#7bd88f",
  [Suit.Diamond]: "#ffb74d",
  [Suit.Joker]: "#d0a0ff",
};

/**
 * 闲家得分颜色：分数越高越危险（0 = 绿，接近 80 = 橙黄，80 = 橙红，越大越红）。
 * 分段线性插值，保证数值连续变化时颜色也平滑过渡。
 */
export const DEFENDING_SCORE_STOPS: { at: number; rgb: [number, number, number] }[] = [
  { at: 0, rgb: [126, 231, 135] },    // 绿
  { at: 40, rgb: [205, 220, 57] },    // 黄绿
  { at: 65, rgb: [255, 202, 40] },    // 橙黄（接近 80）
  { at: 80, rgb: [255, 112, 67] },    // 橙红（上台线）
  { at: 120, rgb: [244, 81, 30] },    // 红
  { at: 160, rgb: [211, 47, 47] },    // 深红
  { at: 200, rgb: [139, 0, 0] },      // 暗红
];
