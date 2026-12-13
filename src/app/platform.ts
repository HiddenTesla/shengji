// ============================================================
// 平台适配层：浏览器 / Android WebView（Capacitor）差异集中在这里
// - 复制文本：原生走 Clipboard 插件，Web 走 navigator.clipboard + execCommand 兜底
// - 保存导出文件：原生写缓存目录后唤起系统「分享」，Web 走 Blob + <a download>
// - Android 返回键：原生注册 backButton 监听（Web 没有该事件）
// 所有函数在 Web 上都保持原行为，所以同一份代码两边都能跑。
// ============================================================

import { App as CapApp } from "@capacitor/app";
import { Clipboard } from "@capacitor/clipboard";
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

/** 是否运行在原生壳（Android APK）里 */
export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

/** 主要指针是否为触屏（手机 / 平板 / 桌面浏览器触屏模式） */
export function isTouchDevice(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  }
  catch {
    return false;
  }
}

/** 复制文本到剪贴板；返回是否成功 */
export async function copyText(text: string): Promise<boolean> {
  if (isNativePlatform()) {
    try {
      await Clipboard.write({ string: text });
      return true;
    }
    catch {
      return false;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  }
  catch {
    // 权限被拒 / 非安全上下文：走下面的回退
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand("copy");
  }
  catch {
    return false;
  }
  finally {
    area.remove();
  }
}

/**
 * 保存文本文件。
 * - 原生：写进应用缓存目录，再唤起系统分享面板（可存到文件管理器 / 发微信）。
 *   WebView 里 `<a download>` 不落地，这是唯一可靠的方式。
 * - Web：沿用原来的 Blob + `<a download>` 下载。
 */
export async function saveTextFile(
  fileName: string,
  text: string,
  mimeType = "application/json",
): Promise<void> {
  if (isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({
      path: fileName,
      data: text,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    try {
      await Share.share({ title: fileName, files: [uri], dialogTitle: "导出" });
    }
    catch {
      // 用户取消分享 / 没有可用的分享目标：文件仍在应用缓存目录里
    }
    return;
  }
  const blob = new Blob([text], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** 监听 Android 返回键；返回取消订阅函数（Web 上返回空函数） */
export function onBackButton(handler: () => void): () => void {
  if (!isNativePlatform()) return () => {};
  const pending = CapApp.addListener("backButton", () => handler());
  return () => {
    void pending.then(handle => handle.remove());
  };
}

/** 退出 App（只在原生壳里有效；Web 上没有动作） */
export async function exitApp(): Promise<void> {
  if (!isNativePlatform()) return;
  await CapApp.exitApp();
}
