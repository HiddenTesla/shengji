// ============================================================
// useLayoutMode —— 桌面布局 / 手机布局的模式切换
// - touch：主要指针为触屏（手机、平板、桌面浏览器触屏模式），或运行在原生壳里
// - mobile：触屏且视口短边 < 560px（横屏手机典型高度 360~460，平板 / 桌面通常 ≥ 600）
// 返回值用于给 .app 挂 `app--touch` / `app--mobile` 类名，
// 后续的三段式移动布局（MOBILE_UX_PLAN.md 4.2~4.5）按类名逐步接管。
// ============================================================

import { useEffect, useState } from "react";
import { isNativePlatform, isTouchDevice } from "../app/platform.ts";

/** 「手机」判定阈值：触屏设备的视口短边低于它 */
const MOBILE_SHORT_SIDE = 560;

export type LayoutMode = "desktop" | "mobile";

export interface LayoutModeInfo {
  /** 布局模式：手机 / 桌面 */
  mode: LayoutMode;
  /** 主要指针是否为触屏（44px 命中区、右键增强默认值等都看它） */
  touch: boolean;
  width: number;
  height: number;
}

function measure(): LayoutModeInfo {
  const viewport = window.visualViewport;
  const width = Math.round(viewport?.width ?? window.innerWidth);
  const height = Math.round(viewport?.height ?? window.innerHeight);
  const touch = isTouchDevice() || isNativePlatform();
  const shortSide = Math.min(width, height);
  return {
    mode: touch && shortSide < MOBILE_SHORT_SIDE ? "mobile" : "desktop",
    touch,
    width,
    height,
  };
}

function sameInfo(a: LayoutModeInfo, b: LayoutModeInfo): boolean {
  return a.mode === b.mode
    && a.touch === b.touch
    && a.width === b.width
    && a.height === b.height;
}

export function useLayoutMode(): LayoutModeInfo {
  const [info, setInfo] = useState<LayoutModeInfo>(measure);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setInfo(prev => {
          const next = measure();
          return sameInfo(prev, next) ? prev : next;
        });
      });
    };
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    // 系统栏 / 键盘 / 旋转都可能只改变 visualViewport
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", update);
    // 触屏 ↔ 鼠标切换（如接上蓝牙鼠标）时重新判定
    const pointer = window.matchMedia?.("(pointer: coarse)");
    pointer?.addEventListener?.("change", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      viewport?.removeEventListener("resize", update);
      pointer?.removeEventListener?.("change", update);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);

  return info;
}
