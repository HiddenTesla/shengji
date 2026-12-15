// ============================================================
// 北家区域：手牌 + 报主栏 / 出牌栏浮层（从 App.tsx 拆出）
// ============================================================

import { type ReactNode } from "react";
import {
  type Card,
  type PlayerMode,
  type Rank,
  type Suit,
  PlayerPosition,
} from "../core/types.ts";
import OpponentHand from "./OpponentHand.tsx";

interface NorthStageProps {
  cards: Card[];
  levelRank: Rank;
  trumpSuit: Suit | null;
  faceUp: boolean;
  playerMode: PlayerMode;
  sourceCardIds?: Set<string>;
  selectedIndices?: Set<number>;
  onToggleVisibility: () => void;
  onToggleMode: () => void;
  onToggleCard?: (index: number) => void;
  /** 拖选一段连续的牌（触摸 / 鼠标滑动） */
  onRangeSelect?: (from: number, to: number, select: boolean) => void;
  bidBar: ReactNode;
  playBar: ReactNode;
  /** 手机布局：手牌紧凑显示 */
  dense?: boolean;
  /** 手机布局的可用宽度（px），用于自动收紧手牌步长 */
  handFitWidth?: number;
}

export default function NorthStage({
  cards,
  levelRank,
  trumpSuit,
  faceUp,
  playerMode,
  sourceCardIds,
  selectedIndices,
  onToggleVisibility,
  onToggleMode,
  onToggleCard,
  onRangeSelect,
  bidBar,
  playBar,
  dense = false,
  handFitWidth,
}: NorthStageProps) {
  return (
    <div className="stage">
      <div className="stage__line">
        <OpponentHand
          position={PlayerPosition.North}
          cards={cards}
          levelRank={levelRank}
          trumpSuit={trumpSuit}
          faceUp={faceUp}
          showToggle={true}
          onToggleVisibility={onToggleVisibility}
          playerMode={playerMode}
          onToggleMode={onToggleMode}
          sourceCardIds={sourceCardIds}
          selectedIndices={selectedIndices}
          onToggleCard={onToggleCard}
          onRangeSelect={onRangeSelect}
          dense={dense}
          handFitWidth={handFitWidth}
        />
      </div>
      {/* 北家报主栏：放在手牌下方（浮层，不占布局，与手牌张数无关） */}
      {bidBar && (
        <div className="stage__under">
          {bidBar}
        </div>
      )}
      {/* 北家出牌栏：放在北家手牌下方（手牌翻开后很宽，没法并排） */}
      {playBar && (
        <div className="stage__under">
          {playBar}
        </div>
      )}
    </div>
  );
}
