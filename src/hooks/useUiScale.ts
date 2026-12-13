// ============================================================
// useUiScale —— 窗口不够高（或不够宽）时把整个游戏界面等比缩小
// 布局仍按「设计基准尺寸」排版（--app-width / --app-height），再用 transform
// 缩放到真实窗口大小（--ui-scale）；这样矮窗口下也能一屏看到全部内容，
// 而不是让牌桌 / 四家手牌被 overflow:hidden 裁掉。
// 返回值直接交给根节点 `.app` 的 style。
// ============================================================

import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { cssVars } from '../utils/cssVars.ts';

/** 设计基准尺寸：真实窗口小于它时整体等比缩小 */
const DESIGN_WIDTH = 1100;
const DESIGN_HEIGHT = 900;

interface UiScale {
  /** 界面缩放比例（1 = 不缩放） */
  scale: number;
  /** 缩放前的布局宽度（真实窗口宽度 / scale） */
  width: number;
  /** 缩放前的布局高度（真实窗口高度 / scale） */
  height: number;
}

/** 读取 html 上由 env(safe-area-inset-*) 定义的安全区（px） */
function readSafeInset(name: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name);
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function measure(): UiScale {
  const safeX = readSafeInset("--safe-left") + readSafeInset("--safe-right");
  const safeY = readSafeInset("--safe-top") + readSafeInset("--safe-bottom");
  const vw = Math.max(1, window.innerWidth - safeX);
  const vh = Math.max(1, window.innerHeight - safeY);
  // 不设缩放下限：宁可整体更小，也不让 .app 的 overflow:hidden 裁掉底部手牌。
  // 真正解决「按钮太小 / 文字太小」靠移动布局模式（见 MOBILE_UX_PLAN.md P1）。
  const scale = Math.round(
    Math.min(1, vw / DESIGN_WIDTH, vh / DESIGN_HEIGHT) * 1000,
  ) / 1000;
  return {
    scale,
    width: Math.round(vw / scale),
    height: Math.round(vh / scale),
  };
}

export function useUiScale(): CSSProperties {
  const [size, setSize] = useState<UiScale>(measure);

  useEffect(() => {
    let frame = 0;
    const onResize = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setSize(measure());
      });
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    // visualViewport 能更早捕捉到 Android 上系统栏 / 键盘引起的视口变化
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      viewport?.removeEventListener("resize", onResize);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);

  return useMemo(() => cssVars({
    '--ui-scale': String(size.scale),
    '--app-width': `${size.width}px`,
    '--app-height': `${size.height}px`,
  }), [size]);
}
