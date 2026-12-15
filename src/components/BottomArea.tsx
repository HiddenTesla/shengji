// ============================================================
// 底部南家区域：手牌 + 埋底/出牌/报主控制栏（从 App.tsx 拆出）
// ============================================================

import { type ReactNode } from "react";
import { groupCardsForDisplay } from "../core/card.ts";
import { type PlayState } from "../core/play.ts";
import {
  type Card,
  type PlayerMode,
  type PlayerPosition,
  type Rank,
  type Suit,
  PlayerPosition as Pos,
  POSITION_NAME_ZH,
} from "../core/types.ts";
import BottomCards from "./BottomCards.tsx";
import PlayerHand from "./PlayerHand.tsx";
import PlayerModeButton from "./PlayerModeButton.tsx";

interface BottomAreaProps {
  isBurying: boolean;
  isDealing: boolean;
  isBidding: boolean;
  banker: PlayerPosition | null;
  /** 实际埋底的人（常规 = 庄家；炒地皮反主后可能不是庄家） */
  burier: PlayerPosition | null;
  burierIsAuto: boolean;
  autoPaused: boolean;
  selectedCount: number;
  selectedBuriedPoints: number;
  onConfirmBury: () => void;
  onClearSelection: () => void;
  onHintBury: () => void;

  reservePlayBarRow: boolean;
  playState: PlayState | null;
  playBar: ReactNode;

  showBar: boolean;
  southManual: boolean;
  southBidBar: ReactNode;
  requiredBottomCount: number;

  hand: Card[];
  /** 底部正在展示哪一家手牌（手机布局 = 当前操作者；桌面 = 南家） */
  handPosition: PlayerPosition;
  trumpSuit: Suit | null;
  levelRank: Rank;
  canSelectHand: boolean;
  selectedIndices?: Set<number>;
  onToggleCard?: (index: number) => void;
  /** 拖选一段连续的牌（触摸 / 鼠标滑动） */
  onRangeSelect?: (from: number, to: number, select: boolean) => void;
  buryingManual: boolean;
  bottomOriginIds?: Set<string>;

  handMode: PlayerMode;
  onToggleMode: () => void;
  /** 手机布局：手牌紧凑显示 */
  dense?: boolean;
  /** 手机布局的可用宽度（px），用于自动收紧手牌步长 */
  handFitWidth?: number;
}

export default function BottomArea({
  isBurying,
  isDealing,
  isBidding,
  banker,
  burier,
  burierIsAuto,
  autoPaused,
  selectedCount,
  selectedBuriedPoints,
  onConfirmBury,
  onClearSelection,
  onHintBury,
  reservePlayBarRow,
  playState,
  playBar,
  showBar,
  southManual,
  southBidBar,
  requiredBottomCount,
  hand,
  handPosition,
  trumpSuit,
  levelRank,
  canSelectHand,
  selectedIndices,
  onToggleCard,
  onRangeSelect,
  buryingManual,
  bottomOriginIds,
  handMode,
  onToggleMode,
  dense = false,
  handFitWidth,
}: BottomAreaProps) {
  return (
    <div className="bottom-area">
      <div className="bottom-header">
        <div className="bottom-header__left">
          <span className="bottom-title">
            {isBurying && burier === handPosition
              ? `${POSITION_NAME_ZH[burier]}家埋底`
              : `${POSITION_NAME_ZH[handPosition]}家${handPosition === Pos.South ? "（你）" : ""}`}
          </span>
          <PlayerModeButton
            position={handPosition}
            mode={handMode}
            onToggle={onToggleMode}
          />
        </div>
        <span className="bottom-count">
          {hand.length} 张
        </span>
      </div>

      {/* 埋底控制栏 */}
      {isBurying && burier && (
        <div className="center-row center-row--spaced">
          <BottomCards
            banker={burier}
            auto={burierIsAuto}
            paused={autoPaused}
            selectedCount={selectedCount}
            requiredCount={requiredBottomCount}
            buriedPoints={selectedBuriedPoints}
            onConfirm={onConfirmBury}
            onClear={onClearSelection}
            onHint={onHintBury}
          />
        </div>
      )}

      {/* 出牌控制栏（南家）：始终占位（牌桌高度不随轮次变化） */}
      {reservePlayBarRow && playState && (
        <div className="center-row center-row--spaced center-row--playbar">
          {playBar}
        </div>
      )}

      {/* 南家报主栏（发牌/叫主阶段） */}
      <div className="center-row">
        {!isBurying && showBar && southBidBar}
        {/* 南家非手动时不显示报主栏：给出原因（否则容易以为「报主框消失了」） */}
        {!isBurying && !showBar && !southManual && (isDealing || isBidding) && (
          <div className="bid-placeholder">
            南家当前为托管，AI 将自动参与亮主
          </div>
        )}
      </div>

      <div
        className={isBurying ? "hand-row hand-row--bury" : "hand-row"}
        data-player-hand={handPosition}
      >
        {isBurying && burierIsAuto ? (
          <div className="auto-bury">
            {autoPaused
              ? "⏸ 托管已暂停（点「继续托管」或把庄家切为手动）"
              : `🤖 ${burier ? `${POSITION_NAME_ZH[burier]}家` : ""}托管埋底中…`}
          </div>
        ) : (
          <PlayerHand
            groups={groupCardsForDisplay(hand, trumpSuit, levelRank)}
            trumpSuit={trumpSuit}
            levelRank={levelRank}
            selectedIndices={canSelectHand ? selectedIndices : undefined}
            onToggleCard={canSelectHand ? onToggleCard : undefined}
            onRangeSelect={canSelectHand ? onRangeSelect : undefined}
            sourceCardIds={buryingManual && burier === Pos.South
              ? bottomOriginIds
              : undefined}
            dense={dense}
            fitWidth={handFitWidth}
          />
        )}
      </div>
    </div>
  );
}
