// ============================================================
// App 层共享类型（从 App.tsx 拆出）
// ============================================================

import { type BidState, type BidStrength } from "../core/bidding.ts";
import { type PlayState } from "../core/play.ts";
import { type RoundRecord } from "../core/playlog.ts";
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
  /** 该动作埋入的底牌（仅埋底动作；撤销回到埋底阶段时自动选中） */
  buried?: Card[];
  /** 该动作打出的牌（仅出牌动作；撤销回到出牌阶段时自动选中） */
  played?: Card[];
  hands: Hands;
  playState: PlayState | null;
  phase: GamePhase;
  /** 埋底后的底牌 */
  buriedCards: Card[];
  /** bottomRef 的值（原始底牌 / 已埋底牌） */
  bottom: Card[];
  /** 本局实际埋底的人（炒地皮可能不是庄家） */
  burier: PlayerPosition | null;
  /** 炒地皮 · 反主队列（快照恢复后继续询问） */
  robQueue: PlayerPosition[];
  /** 叫主状态 / 主牌（炒地皮反主会改变它们） */
  bidState: BidState;
  trumpSuit: Suit | null;
  bottomTrump: boolean;
  /** 日志：快照时的墩数（撤销时截断） */
  logTricks: number;
  /** 日志：快照时最后一墩的出牌数 */
  logLastPlays: number;
  /** 日志里的主牌记录（反主撤销时一并回退） */
  logTrump?: RoundRecord["trump"];
}

/** 报主泡泡（桌面中央短暂显示）：谁、亮主/反主、什么主、几张 */
export interface DeclareToast {
  /** 自增序号：同一个泡泡内容重复出现时也能重播动画 */
  seq: number;
  player: PlayerPosition;
  /** 亮主 = 首次报主；反主 = 盖过已有声明；自保 = 自己同花色单张补成对子 */
  action: "亮主" | "反主" | "自保";
  suit: Suit | null;
  strength: BidStrength;
  /** 报主用了几张牌（1 张 / 一对 / 对王） */
  count: number;
}
