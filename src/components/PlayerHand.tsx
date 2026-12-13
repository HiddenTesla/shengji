// ============================================================
// 南家手牌（升级分组展示，可点击选中）
// 样式：src/styles/components/_player-hand.scss（BEM）
// ============================================================

import { useMemo } from 'react';
import { type CardGroup } from '../core/card.ts';
import { type HandMark, handMarks } from '../core/hand.ts';
import { type Rank, type Suit } from '../core/types.ts';
import { cssVars } from '../utils/cssVars.ts';
import CardComponent from './CardComponent.tsx';

interface PlayerHandProps {
  groups: CardGroup[];
  /** 主花色（null = 无主 / 尚未定主） */
  trumpSuit: Suit | null;
  /** 当前级牌 */
  levelRank: Rank;
  /** 选中项（只读展示时可省略） */
  selectedIndices?: Set<number>;
  /** 点击选牌（只读展示时可省略） */
  onToggleCard?: (index: number) => void;
  /** 当前埋底阶段标记为从原底牌拿起的牌 */
  sourceCardIds?: Set<string>;
  /** 手机布局：牌面与步长都缩小（4.2 三段式布局） */
  dense?: boolean;
  /** 手机布局的可用宽度（px）：给了就按它自动收紧步长，保证所有牌都能显示 */
  fitWidth?: number;
}

/** 手牌重叠偏移量（与 `.player-hand__card` 的默认步长一致） */
const OVERLAP = 34;
/** 手机布局的手牌几何（上限；实际步长会按 fitWidth 收紧，见 PlayerHand） */
const DENSE_OVERLAP = 30;
const DENSE_MIN_OVERLAP = 14;
const DENSE_SCALE = 0.6;
/** 手机模式各门之间的间距（与 `.player-hand--dense` 的 gap 一致） */
const DENSE_GROUP_GAP = 6;

/** 花色颜色映射 — 与卡牌一致 */
const SUIT_COLORS: Record<string, string> = {
  S: '#111111',   // 黑桃
  H: '#c62828',   // 红心
  C: '#1b5e20',   // 梅花
  D: '#e65100',   // 方块
  trump: '#ffd700',
};

export default function PlayerHand({
  groups,
  trumpSuit,
  levelRank,
  selectedIndices,
  onToggleCard,
  sourceCardIds,
  dense = false,
  fitWidth,
}: PlayerHandProps) {
  /** 对子 / 拖拉机标记（按牌的 id） */
  const marks = useMemo(
    () => handMarks(groups.flatMap(g => g.cards), trumpSuit, levelRank),
    [groups, trumpSuit, levelRank],
  );

  if (groups.length === 0) {
    return (
      <div className="player-hand player-hand--empty">
        无手牌
      </div>
    );
  }

  let globalIdx = 0;

  // 按可用宽度自动收紧步长：sum((n-1)) 个步长 + 每门一张牌的宽度 + 门间距 <= fitWidth
  const denseOverlap = (() => {
    if (!dense || fitWidth === undefined || groups.length === 0) {
      return DENSE_OVERLAP;
    }
    const totalCards = groups.reduce((sum, group) => sum + group.cards.length, 0);
    const unitSpan = totalCards - groups.length;
    if (unitSpan <= 0) return DENSE_OVERLAP;
    const cardW = 71 * DENSE_SCALE;
    const gaps = (groups.length - 1) * DENSE_GROUP_GAP;
    const raw = Math.floor((fitWidth - groups.length * cardW - gaps) / unitSpan);
    return Math.min(DENSE_OVERLAP, Math.max(DENSE_MIN_OVERLAP, raw));
  })();

  return (
    <div className={dense ? "player-hand player-hand--dense" : "player-hand"}>
      {groups.map((group) => {
        const groupStartIdx = globalIdx;
        globalIdx += group.cards.length;
        return (
          <GroupSection
            key={String(group.kind)}
            group={group}
            groupStartIdx={groupStartIdx}
            marks={marks}
            selectedIndices={selectedIndices}
            onToggleCard={onToggleCard}
            sourceCardIds={sourceCardIds}
            dense={dense}
            denseOverlap={denseOverlap}
          />
        );
      })}
    </div>
  );
}

function GroupSection({
  group,
  groupStartIdx,
  marks,
  selectedIndices,
  onToggleCard,
  sourceCardIds,
  dense,
  denseOverlap,
}: {
  group: CardGroup;
  groupStartIdx: number;
  marks: Map<string, HandMark>;
  selectedIndices?: Set<number>;
  onToggleCard?: (index: number) => void;
  sourceCardIds?: Set<string>;
  dense: boolean;
  denseOverlap: number;
}) {
  const count = group.cards.length;
  const overlap = dense ? denseOverlap : OVERLAP;
  const cardScale = dense ? DENSE_SCALE : 0.95;
  const cardW = 71 * cardScale;
  const width = (count - 1) * overlap + cardW;
  const height = 96 * cardScale + 4;
  const color = SUIT_COLORS[group.kind] ?? 'rgba(255,255,255,0.6)';

  return (
    <div className="player-hand__group">
      {/* 组标签：彩色图标 + 张数 */}
      <div
        className={group.kind === 'trump'
          ? 'player-hand__group-label player-hand__group-label--trump'
          : 'player-hand__group-label'}
        style={cssVars({ '--group-color': color })}
      >
        <span>{group.label}</span>
        <span className="player-hand__group-count">
          {count}
        </span>
      </div>

      {/* 牌 */}
      <div
        className="player-hand__cards"
        style={cssVars({
          '--cards-width': `${width}px`,
          '--hand-step': `${overlap}px`,
          '--hand-height': `${height}px`,
        })}
      >
        {group.cards.map((card, idx) => {
          const globalIdx = groupStartIdx + idx;
          const isSelected = selectedIndices?.has(globalIdx) ?? false;
          const mark = marks.get(card.id);
          return (
            <div
              key={card.id}
              className={isSelected
                ? "player-hand__card player-hand__card--selected"
                : "player-hand__card"}
              data-hand-card-id={card.id}
              style={cssVars({ '--card-index': idx })}
            >
              <CardComponent
                card={card}
                faceUp={true}
                small={true}
                scale={dense ? cardScale : undefined}
                badge={sourceCardIds?.has(card.id) ? '底' : undefined}
                mark={mark
                  ? {
                      text: mark.kind === 'tractor' ? '拖' : '对',
                      color: mark.kind === 'tractor' ? '#ef6c00' : '#2e7d32',
                    }
                  : undefined}
                selected={isSelected}
                onClick={onToggleCard
                  ? () => onToggleCard(globalIdx)
                  : undefined}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
