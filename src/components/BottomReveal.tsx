// ============================================================
// 底牌查看 —— 以弹窗（modal）的形式查看原始底牌 / 埋入的底牌
// 桌中央留给出牌区，底牌不再常驻显示
// ============================================================

import { useEffect } from 'react';
import {
  type Card,
  type Rank,
  type Suit,
  pointValue,
} from '../core/types.ts';
import { isTrump } from '../core/trump.ts';
import CardComponent from './CardComponent.tsx';
import PrivilegeMark from './PrivilegeMark.tsx';

interface BottomRevealProps {
  /** 原始底牌；null = 导入的局面没有原始发牌记录 */
  originalCards: Card[] | null;
  /** 庄家实际埋入的底牌 */
  buriedCards: Card[];
  trumpSuit: Suit | null;
  levelRank: Rank;
  open: boolean;
  showPrivilegeMark: boolean;
  /** 手机布局：只显示图标，省宽度 */
  compact?: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export default function BottomReveal({
  originalCards,
  buriedCards,
  trumpSuit,
  levelRank,
  open,
  showPrivilegeMark,
  compact = false,
  onOpen,
  onClose,
}: BottomRevealProps) {
  const hasOriginal = (originalCards?.length ?? 0) > 0;
  const hasBuried = buriedCards.length > 0;
  const canShow = hasOriginal || hasBuried;
  const cardSets = [
    ...(hasOriginal
      ? [{ label: '原始底牌', cards: originalCards ?? [] }]
      : []),
    ...(hasBuried
      ? [{ label: '埋入的底牌', cards: buriedCards }]
      : []),
  ];

  // Esc 关闭弹窗
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // 变得不可查看时（新的一局 / 底牌清空）自动关掉弹窗
  useEffect(() => {
    if (!canShow && open) onClose();
  }, [canShow, open, onClose]);

  return (
    <>
      {/* 触发按钮：不可查看时也保留位置（隐藏），避免操作行里的其它按钮跟着移动 */}
      <button
        className={hasBuried
          ? 'bottom-reveal__trigger'
          : 'bottom-reveal__trigger bottom-reveal__trigger--hidden'}
        onClick={onOpen}
        title={showPrivilegeMark
          ? '查看底牌（上帝模式特权 · II 级）'
          : '查看底牌'}
        disabled={!hasBuried}
        aria-hidden={!hasBuried}
        tabIndex={hasBuried ? 0 : -1}
      >
        🂠 {compact ? "" : "查看底牌"}{showPrivilegeMark && <PrivilegeMark level={2} />}
      </button>

      {/* 弹窗 */}
      {canShow && open && (
        <div
          className="bottom-reveal-overlay"
          onClick={onClose}
        >
          <div
            className="bottom-reveal"
            onClick={e => e.stopPropagation()}
          >
            {/* 标题栏 */}
            <div className="bottom-reveal__header">
              <span className="bottom-reveal__title">
                🂠 底牌
                {showPrivilegeMark && <PrivilegeMark level={2} />}
              </span>
              <span className="bottom-reveal__spacer" />
              <button
                className="bottom-reveal__close"
                onClick={onClose}
              >
                关闭
              </button>
            </div>

            {cardSets.map(({ label, cards }) => {
              const points = cards.reduce(
                (sum, card) => sum + pointValue(card.rank),
                0,
              );
              return (
                <section key={label} className="bottom-reveal__section">
                  <div className="bottom-reveal__section-header">
                    <span className="bottom-reveal__title">
                      {label} · {cards.length} 张
                    </span>
                    <span className="bottom-reveal__points">
                      底分 {points}
                    </span>
                  </div>
                  <div className="bottom-reveal__cards">
                    {cards.map(card => {
                      const trump = isTrump(card, trumpSuit, levelRank);
                      return (
                        <div
                          key={card.id}
                          className={trump
                            ? 'bottom-reveal__card bottom-reveal__card--trump'
                            : 'bottom-reveal__card'}
                        >
                          <CardComponent card={card} scale={compact ? 0.6 : 1} />
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
