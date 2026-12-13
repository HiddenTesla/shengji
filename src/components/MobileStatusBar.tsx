// ============================================================
// MobileStatusBar —— 手机布局的顶部状态条（4.2 三段式布局第一段）
// 把桌面左上 / 右上两个面板压缩成一行：等级 / 主 / 庄家 / 比分，
// 断门改为点击弹层查看（手机上放不下一整块断门列表）。
// ============================================================

import { useState } from "react";
import { type PlayState } from "../core/play.ts";
import { type LevelBoard } from "../core/rank.ts";
import {
  type PlayerPosition,
  ALL_POSITIONS,
  POSITION_NAME_ZH,
  PlayerMode,
  RANK_NAME,
  SUIT_SYMBOL,
  Suit,
  Team,
} from "../core/types.ts";
import { VOID_DOOR_COLOR, type VoidMap, voidDoorLabel } from "../core/voids.ts";
import { cssVars } from "../utils/cssVars.ts";
import { TRUMP_TEXT_COLORS } from "../app/constants.ts";
import { defendingScoreColor } from "../app/format.ts";
import ConfirmDialog from "./ConfirmDialog.tsx";

interface MobileStatusBarProps {
  levels: LevelBoard;
  banker: PlayerPosition | null;
  trumpSuit: Suit | null;
  /** 是否已通过翻底定主（trumpSuit 为 null 时用来区分「无主」与「未定」） */
  bottomTrump: boolean;
  playState: PlayState | null;
  voids: VoidMap | null;
  /** 甩牌被拦（只在手机状态条里提示，不再浮在牌桌顶部） */
  throwBlocked?: boolean;
  /** 底部正在展示哪一家手牌 / 是否手动（点击可切换托管） */
  handPosition: PlayerPosition;
  handMode: PlayerMode;
  handCount: number;
  onToggleHandMode: () => void;
}

export default function MobileStatusBar({
  levels,
  banker,
  trumpSuit,
  bottomTrump,
  playState,
  voids,
  throwBlocked = false,
  handPosition,
  handMode,
  handCount,
  onToggleHandMode,
}: MobileStatusBarProps) {
  const [voidsOpen, setVoidsOpen] = useState(false);
  const trumpText = trumpSuit !== null
    ? `${SUIT_SYMBOL[trumpSuit]}`
    : bottomTrump
      ? "无主"
      : "未定";
  const trumpColor = TRUMP_TEXT_COLORS[trumpSuit ?? Suit.Joker];
  const voidSeats = voids
    ? ALL_POSITIONS.filter(pos => voids[pos].length > 0)
    : [];

  return (
    <div className="mobile-status">
      <span className="mobile-status__item">
        南北 <b>{RANK_NAME[levels[Team.NS]]}</b>
      </span>
      <span className="mobile-status__item">
        东西 <b>{RANK_NAME[levels[Team.EW]]}</b>
      </span>
      <span
        className="mobile-status__item mobile-status__item--trump"
        style={cssVars({ "--trump-color": trumpColor })}
      >
        主 <b>{trumpText}</b>
      </span>
      <span className="mobile-status__item">
        庄 <b>{banker ? `${POSITION_NAME_ZH[banker]}家` : "—"}</b>
      </span>
      <button
        type="button"
        className="mobile-status__mode"
        title="切换托管 / 手动"
        onClick={onToggleHandMode}
      >
        {POSITION_NAME_ZH[handPosition]}{handCount}张 ·
        {handMode === PlayerMode.Manual ? "手动" : "托管"}
      </button>
      {playState && (
        <>
          <span className="mobile-status__item">
            闲{" "}
            <b
              className="mobile-status__score"
              style={cssVars({
                "--score-color": defendingScoreColor(playState.defendingPoints),
              })}
            >
              {playState.defendingPoints}
            </b>
            /80
          </span>
          <span className="mobile-status__item">
            庄 <b>{playState.bankerPoints}</b>
          </span>
        </>
      )}
      {voids && (
        <button
          className="mobile-status__voids"
          onClick={() => setVoidsOpen(true)}
        >
          断门{voidSeats.length > 0 ? ` ${voidSeats.length}` : ""}
        </button>
      )}
      {throwBlocked && (
        <span className="mobile-status__alert">
          ⛔ 甩牌被拦了，已自动出小
        </span>
      )}

      <ConfirmDialog
        open={voidsOpen}
        title="断门情况"
        hideCancel={true}
        width={360}
        confirmLabel="知道了"
        onConfirm={() => setVoidsOpen(false)}
        onCancel={() => setVoidsOpen(false)}
      >
        {voids && (
          <div className="mobile-voids">
            {voidSeats.map(pos => (
              <div key={pos} className="mobile-voids__row">
                <span className="mobile-voids__seat">
                  {POSITION_NAME_ZH[pos]}家
                </span>
                {voids[pos].map(door => (
                  <span
                    key={door}
                    className="mobile-voids__door"
                    style={cssVars({ "--void-color": VOID_DOOR_COLOR[door] })}
                  >
                    {voidDoorLabel(door)}
                  </span>
                ))}
              </div>
            ))}
            {voidSeats.length === 0 && (
              <span className="mobile-voids__none">暂无断门</span>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
