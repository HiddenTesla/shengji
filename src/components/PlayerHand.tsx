// ============================================================
// 南家手牌（升级分组展示，可点击 / 拖选）
// 样式：src/styles/components/_player-hand.scss（BEM）
// ============================================================

import { useCallback, useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from 'react';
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
  /** 拖选一段连续的牌：把 [from, to] 区间设为选中（select=true）/ 取消 */
  onRangeSelect?: (from: number, to: number, select: boolean) => void;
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

/** 触摸：按住多久进入拖选（否则横向滑动仍交给容器滚动） */
const LONG_PRESS_MS = 260;
/** 触摸未进入拖选前，移动超过它视为滚动，放弃选择 */
const TOUCH_SCROLL_SLOP = 10;
/** 鼠标 / 触控笔：移动超过它才算拖选（不足仍算点击） */
const DRAG_SLOP = 5;

/** 一次按下的拖选状态 */
interface DragState {
  pointerId: number;
  startIdx: number;
  lastIdx: number;
  startX: number;
  startY: number;
  /** 拖过的牌设为选中（true）还是取消（false） */
  select: boolean;
  /** 已经接管为选择（触摸：长按之后） */
  armed: boolean;
  /** 已经实际改动过选区 */
  dragging: boolean;
  timer: number | null;
}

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
  onRangeSelect,
  sourceCardIds,
  dense = false,
  fitWidth,
}: PlayerHandProps) {
  /** 对子 / 拖拉机标记（按牌的 id） */
  const marks = useMemo(
    () => handMarks(groups.flatMap(g => g.cards), trumpSuit, levelRank),
    [groups, trumpSuit, levelRank],
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  /** 拖选结束后的那次 click 要吞掉，避免把起点牌再 toggle 一次 */
  const suppressClickRef = useRef(false);

  /** 按渲染顺序把牌 id 映射到全局下标（与下方渲染用的 globalIdx 同源） */
  const cardIndexById = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const group of groups) {
      for (const card of group.cards) map.set(card.id, idx++);
    }
    return map;
  }, [groups]);

  /** 指针位置 → 牌下标：优先取指针下方的牌（与点击命中一致），滑出牌面则取最近一张 */
  const indexAtPoint = (clientX: number, clientY: number): number | null => {
    const hit = document.elementFromPoint(clientX, clientY);
    const hitId = hit?.closest?.("[data-hand-card-id]")?.getAttribute("data-hand-card-id");
    if (hitId) {
      const idx = cardIndexById.get(hitId);
      if (idx !== undefined) return idx;
    }
    const cards = rootRef.current?.querySelectorAll<HTMLElement>("[data-hand-card-id]");
    if (!cards || cards.length === 0) return null;
    let best: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    cards.forEach((el) => {
      const id = el.getAttribute("data-hand-card-id");
      const idx = id === null ? undefined : cardIndexById.get(id);
      if (idx === undefined) return;
      const rect = el.getBoundingClientRect();
      const dist = Math.abs((rect.left + rect.right) / 2 - clientX);
      if (dist < bestDist) {
        bestDist = dist;
        best = idx;
      }
    });
    return best;
  };

  // 监听器只注册一次，通过 ref 取最新的回调 / 点击映射
  const rangeSelectRef = useRef(onRangeSelect);
  rangeSelectRef.current = onRangeSelect;
  const indexAtPointRef = useRef(indexAtPoint);
  indexAtPointRef.current = indexAtPoint;

  useEffect(() => {
    const finish = (pointerId: number) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      if (drag.timer !== null) window.clearTimeout(drag.timer);
      if (drag.dragging) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      dragRef.current = null;
    };

    const handleMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const select = rangeSelectRef.current;
      if (!select) return;
      const dist = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (!drag.armed) {
        // 触摸还没长按就移动：让给浏览器滚动，放弃这次拖选
        if (dist > TOUCH_SCROLL_SLOP) {
          if (drag.timer !== null) window.clearTimeout(drag.timer);
          dragRef.current = null;
        }
        return;
      }
      if (!drag.dragging) {
        if (dist < DRAG_SLOP) return;
        drag.dragging = true;
      }
      const idx = indexAtPointRef.current(event.clientX, event.clientY);
      if (idx === null || idx === drag.lastIdx) return;
      drag.lastIdx = idx;
      select(
        Math.min(drag.startIdx, idx),
        Math.max(drag.startIdx, idx),
        drag.select,
      );
    };

    const handleUp = (event: PointerEvent) => finish(event.pointerId);
    // React 的 touchmove 是 passive 的，这里用原生监听才能 preventDefault 阻止滚动
    const handleTouchMove = (event: TouchEvent) => {
      if (dragRef.current?.dragging) event.preventDefault();
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    document.addEventListener("touchmove", handleTouchMove, { passive: false });
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      document.removeEventListener("touchmove", handleTouchMove);
    };
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onRangeSelect || !onToggleCard) return;
    if (!event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const cardEl = (event.target as Element | null)?.closest?.("[data-hand-card-id]");
    const cardId = cardEl?.getAttribute("data-hand-card-id");
    if (!cardId) return;
    const startIdx = cardIndexById.get(cardId);
    if (startIdx === undefined) return;
    const isTouch = event.pointerType === "touch";
    // 埋底 33 张时 .hand-row 可横向滚动：那时直接横滑是滚动，长按才接管为拖选；
    // 其余情况（手牌能放下）横向拖动直接就是拖选。
    const scroller = rootRef.current?.closest<HTMLElement>(".hand-row");
    const overflowX = scroller !== undefined && scroller !== null
      && scroller.scrollWidth - scroller.clientWidth > 2;
    const needsLongPress = isTouch && overflowX;
    const drag: DragState = {
      pointerId: event.pointerId,
      startIdx,
      lastIdx: startIdx,
      startX: event.clientX,
      startY: event.clientY,
      // 起点牌未选中 → 拖过的都选中；已选中 → 拖过的都取消
      select: !(selectedIndices?.has(startIdx) ?? false),
      armed: !needsLongPress,
      dragging: false,
      timer: null,
    };
    dragRef.current = drag;
    if (needsLongPress) {
      // 触摸：长按一会儿才进入拖选，否则横向滑动还是滚动手牌
      drag.timer = window.setTimeout(() => {
        const current = dragRef.current;
        if (!current || current !== drag) return;
        current.timer = null;
        current.armed = true;
        current.dragging = true;
        rangeSelectRef.current?.(current.startIdx, current.startIdx, current.select);
      }, LONG_PRESS_MS);
    }
  };

  const handleCardClick = useCallback((index: number) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onToggleCard?.(index);
  }, [onToggleCard]);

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
    <div
      ref={rootRef}
      className={dense ? "player-hand player-hand--dense" : "player-hand"}
      onPointerDown={handlePointerDown}
      onContextMenu={(event) => {
        // 长按进入拖选后，别再弹系统上下文菜单
        if (dragRef.current?.dragging) event.preventDefault();
      }}
    >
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
            onClickCard={onToggleCard ? handleCardClick : undefined}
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
  onClickCard,
  sourceCardIds,
  dense,
  denseOverlap,
}: {
  group: CardGroup;
  groupStartIdx: number;
  marks: Map<string, HandMark>;
  selectedIndices?: Set<number>;
  onClickCard?: (index: number) => void;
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
                onClick={onClickCard
                  ? () => onClickCard(globalIdx)
                  : undefined}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
