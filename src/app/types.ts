// ============================================================
// App 层共享类型（从 App.tsx 拆出）
// ============================================================

import { type BidStrength } from "../core/bidding.ts";
import { type PlayState } from "../core/play.ts";
import {
  type Card,
  type GamePhase,
  type PlayerPosition,
  type Suit,
} from "../core/types.ts";

/** 四家手牌 */
export type Hands = Record<PlayerPosition, Card[]>;

/** 撤销快照：记录一次动作前的完整状态（玩家与托管动作均记录） */
export interface UndoSnapshot {
  /** 该快照对应的动作（用于按钮提示） */
  kind: "bury" | "play";
  /** 是否由玩家（手动）做出；false = 托管 AI 动作 */
  manual: boolean;
  hands: Hands;
  playState: PlayState | null;
  phase: GamePhase;
  /** 埋底后的底牌 */
  buriedCards: Card[];
  /** bottomRef 的值（原始底牌 / 已埋底牌） */
  bottom: Card[];
  /** 日志：快照时的墩数（撤销时截断） */
  logTricks: number;
  /** 日志：快照时最后一墩的出牌数 */
  logLastPlays: number;
}

/** 报主泡泡（桌面中央短暂显示）：谁、亮主/反主、什么主、几张 */
export interface DeclareToast {
  /** 自增序号：同一个泡泡内容重复出现时也能重播动画 */
  seq: number;
  player: PlayerPosition;
  /** 亮主 = 首次报主；反主 = 盖过已有声明 */
  action: "亮主" | "反主";
  suit: Suit | null;
  strength: BidStrength;
  /** 报主用了几张牌（1 张 / 一对 / 对王） */
  count: number;
}
