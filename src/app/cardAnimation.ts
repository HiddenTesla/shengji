// ============================================================
// 出牌 / 收墩的卡牌飞行动画（从 App.tsx 拆出）
// 只操作 DOM 与 animatingCardIds，不涉及游戏逻辑。
// ============================================================

import { type Dispatch, type SetStateAction } from "react";
import { type Card, type PlayerPosition } from "../core/types.ts";
import { CARD_ANIMATION_DURATION } from "./constants.ts";

export type SetAnimatingCards = Dispatch<SetStateAction<Set<string>>>;

function releaseAnimatingCards(
  setAnimatingCardIds: SetAnimatingCards,
  cardIds: string[],
) {
  setAnimatingCardIds(prev => {
    const next = new Set(prev);
    cardIds.forEach(id => next.delete(id));
    return next;
  });
}

function runCardFlight(
  cardSvg: SVGElement,
  start: { left: number; top: number; width: number; height: number },
  end: { left: number; top: number; width: number; height: number },
  collect: boolean,
): Promise<void> {
  const clone = cardSvg.cloneNode(true) as SVGElement;
  clone.classList.remove("card--selected");
  Object.assign(clone.style, {
    position: "fixed",
    left: `${start.left}px`,
    top: `${start.top}px`,
    width: `${start.width}px`,
    height: `${start.height}px`,
    margin: "0",
    zIndex: "10000",
    pointerEvents: "none",
    transformOrigin: "top left",
    filter: "none",
    transition: "none",
    willChange: "transform, opacity",
  });
  document.body.appendChild(clone);
  const dx = end.left - start.left;
  const dy = end.top - start.top;
  const scaleX = end.width / start.width;
  const scaleY = end.height / start.height;
  const animation = clone.animate([
    { transform: "translate(0, 0) scale(1, 1)", opacity: 1 },
    {
      transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`,
      opacity: collect ? 0 : 1,
    },
  ], {
    duration: CARD_ANIMATION_DURATION,
    easing: "cubic-bezier(0.2, 0.75, 0.25, 1)",
    fill: "forwards",
  });

  return new Promise(resolve => {
    const cleanup = () => {
      clone.remove();
      resolve();
    };
    animation.addEventListener("finish", cleanup, { once: true });
    animation.addEventListener("cancel", cleanup, { once: true });
  });
}

export function animatePlayedCards(
  player: PlayerPosition,
  cards: Card[],
  setAnimatingCardIds: SetAnimatingCards,
) {
  const cardIds = cards.map(card => card.id);
  const handRoot = document.querySelector<HTMLElement>(
    `[data-player-hand="${player}"]`,
  );
  const sources = cards.map(card => {
    const source = handRoot
      ? Array.from(handRoot.querySelectorAll<SVGElement>("[data-card-id]"))
        .find(element => element.dataset.cardId === card.id) ?? null
      : null;
    const sourceRect = source?.getBoundingClientRect();
    const handRect = handRoot?.getBoundingClientRect();
    const width = sourceRect?.width ?? 71;
    const height = sourceRect?.height ?? 96;
    return {
      id: card.id,
      source: source?.cloneNode(true) as SVGElement | null,
      start: sourceRect
        ? {
            left: sourceRect.left,
            top: sourceRect.top,
            width: sourceRect.width,
            height: sourceRect.height,
          }
        : {
            left: (handRect?.left ?? 0) + ((handRect?.width ?? width) - width) / 2,
            top: (handRect?.top ?? 0) + ((handRect?.height ?? height) - height) / 2,
            width,
            height,
          },
    };
  });
  setAnimatingCardIds(prev => new Set([...prev, ...cardIds]));

  requestAnimationFrame(() => {
    const flights = sources.flatMap(source => {
      const target = Array.from(
        document.querySelectorAll<HTMLElement>(".trick-area [data-play-card-id]"),
      ).find(element => element.dataset.playCardId === source.id);
      const targetSvg = target?.querySelector<SVGElement>("[data-card-id]");
      if (!targetSvg) return [];
      const targetRect = targetSvg.getBoundingClientRect();
      const svg = source.source ?? targetSvg;
      return [runCardFlight(
        svg,
        source.start,
        {
          left: targetRect.left,
          top: targetRect.top,
          width: targetRect.width,
          height: targetRect.height,
        },
        false,
      )];
    });
    void Promise.all(flights).then(() => releaseAnimatingCards(setAnimatingCardIds, cardIds));
  });
}

export function animateTrickToWinner(
  cards: Card[],
  winner: PlayerPosition,
  setAnimatingCardIds: SetAnimatingCards,
): Promise<void> {
  const cardIds = cards.map(card => card.id);
  const trickArea = document.querySelector<HTMLElement>(".trick-area");
  const handRoot = document.querySelector<HTMLElement>(
    `[data-player-hand="${winner}"]`,
  );
  const destination = handRoot?.getBoundingClientRect()
    ?? trickArea?.getBoundingClientRect();
  if (!destination) return Promise.resolve();

  const sources = cards.flatMap(card => {
    const element = Array.from(
      document.querySelectorAll<HTMLElement>(".trick-area [data-play-card-id]"),
    ).find(candidate => candidate.dataset.playCardId === card.id);
    const svg = element?.querySelector<SVGElement>("[data-card-id]");
    if (!svg) return [];
    const rect = svg.getBoundingClientRect();
    return [{
      svg: svg.cloneNode(true) as SVGElement,
      rect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      },
    }];
  });
  if (sources.length === 0) return Promise.resolve();
  setAnimatingCardIds(prev => new Set([...prev, ...cardIds]));
  const flights = sources.map(({ svg, rect }, index) => {
    const width = Math.max(8, rect.width * 0.18);
    const height = Math.max(11, rect.height * 0.18);
    const spread = (index - (sources.length - 1) / 2) * 2;
    return runCardFlight(
      svg,
      rect,
      {
        left: destination.left + destination.width / 2 - width / 2 + spread,
        top: destination.top + destination.height / 2 - height / 2 + spread,
        width,
        height,
      },
      true,
    );
  });
  return Promise.all(flights).then(() => releaseAnimatingCards(setAnimatingCardIds, cardIds));
}
