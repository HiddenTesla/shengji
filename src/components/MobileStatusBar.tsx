// ============================================================
// MobileStatusBar —— 手机布局的顶部状态条（4.2 三段式布局第一段）
// 常驻：主花色 / 本局级牌 / 闲家得分 +「详情」折叠按钮。
// 折叠面板：双方等级与周目 / 庄家 / 庄家逃分 / 报主记录（亮主 + 先前） / 断门 / 托管切换。
// 断门改为面板内点击弹层查看（手机上放不下一整块断门列表）。
// ============================================================

import { useEffect, useRef, useState } from "react";
import { type BidState, type Declaration } from "../core/bidding.ts";
import { type PlayState } from "../core/play.ts";
import { type LapBoard, type LevelBoard, formatLap, isNoTrumpLevel } from "../core/rank.ts";
import {
  type Card,
  type PlayerPosition,
  type Rank,
  ALL_POSITIONS,
  POSITION_NAME_ZH,
  PlayerMode,
  RANK_NAME,
  SUIT_SYMBOL,
  Suit,
  TEAM_NAME_ZH,
  Team,
  teamOf,
} from "../core/types.ts";
import { VOID_DOOR_COLOR, type VoidMap, voidDoorLabel } from "../core/voids.ts";
import { cssVars } from "../utils/cssVars.ts";
import { TRUMP_TEXT_COLORS } from "../app/constants.ts";
import {
  defendingScoreColor,
  trumpOfBottomFlip,
  trumpOfDeclaration,
} from "../app/format.ts";
import ConfirmDialog from "./ConfirmDialog.tsx";

interface MobileStatusBarProps {
  levels: LevelBoard;
  laps: LapBoard;
  /** 本局级牌（庄家队的等级） */
  levelRank: Rank;
  banker: PlayerPosition | null;
  trumpSuit: Suit | null;
  /** 是否已通过翻底定主（trumpSuit 为 null 时用来区分「无主」与「未定」） */
  bottomTrump: boolean;
  bidState: BidState;
  flipTrumpCard: Card | null;
  /** 被后来的声明盖过的报主记录（最近 4 条） */
  shownEarlierDeclarations: Declaration[];
  /** 未展示的更早记录条数（显示为「…」） */
  hiddenEarlierDeclarationCount: number;
  onToggleFlipLog: () => void;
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
  laps,
  levelRank,
  banker,
  trumpSuit,
  bottomTrump,
  bidState,
  flipTrumpCard,
  shownEarlierDeclarations,
  hiddenEarlierDeclarationCount,
  onToggleFlipLog,
  playState,
  voids,
  throwBlocked = false,
  handPosition,
  handMode,
  handCount,
  onToggleHandMode,
}: MobileStatusBarProps) {
  const [voidsOpen, setVoidsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // 无主等级：本局固定无主，不亮主也不翻底
  const noTrumpLevel = isNoTrumpLevel(levelRank);
  const trumpText = trumpSuit !== null
    ? SUIT_SYMBOL[trumpSuit]
    : bidState.current !== null
      ? trumpOfDeclaration(bidState.current)
      : noTrumpLevel
        ? "无主"
        : bottomTrump
          ? trumpOfBottomFlip(trumpSuit, flipTrumpCard)
          : "未定";
  const trumpColor = TRUMP_TEXT_COLORS[trumpSuit ?? Suit.Joker];
  const voidSeats = voids
    ? ALL_POSITIONS.filter(pos => voids[pos].length > 0)
    : [];
  const defendingPoints = playState?.defendingPoints ?? 0;

  useEffect(() => {
    if (!expanded) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (rootRef.current && target instanceof Node && !rootRef.current.contains(target)) {
        setExpanded(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setExpanded(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [expanded]);

  return (
    <div className="mobile-status" ref={rootRef}>
      <div className="mobile-status__bar">
        <span
          className="mobile-status__item mobile-status__item--trump"
          style={cssVars({ "--trump-color": trumpColor })}
        >
          主 <b>{trumpText}</b>
        </span>
        <span className="mobile-status__item" title="本局级牌">
          级 <b>{RANK_NAME[levelRank]}</b>
        </span>
        <span className="mobile-status__item" title="闲家得分（满分 80）">
          闲{" "}
          <b
            className="mobile-status__score"
            style={cssVars({
              "--score-color": defendingScoreColor(defendingPoints),
            })}
          >
            {defendingPoints}
          </b>
          /80
        </span>
        {throwBlocked && (
          <span className="mobile-status__alert">
            ⛔ 甩牌被拦了，已自动出小
          </span>
        )}
        <button
          type="button"
          className={expanded
            ? "mobile-status__toggle mobile-status__toggle--open"
            : "mobile-status__toggle"}
          aria-expanded={expanded}
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? "收起 ▴" : "详情 ▾"}
        </button>
      </div>
      {expanded && (
        <div className="mobile-status__panel">
          {/* 双方等级 / 周目 */}
          <div className="mobile-status__section">
            {[Team.NS, Team.EW].map(team => {
              const isCurrent = banker !== null && teamOf(banker) === team;
              return (
                <div
                  key={team}
                  className={isCurrent
                    ? "mobile-status__row mobile-status__row--current"
                    : "mobile-status__row"}
                >
                  <span className="mobile-status__label">
                    {TEAM_NAME_ZH[team]}
                  </span>
                  <span className={isCurrent
                    ? "mobile-status__level mobile-status__level--current"
                    : "mobile-status__level"}
                  >
                    打 {RANK_NAME[levels[team]]}
                  </span>
                  <span
                    className="mobile-status__badge"
                    title={`第 ${laps[team]} 周目`}
                  >
                    {formatLap(laps[team])}周目
                  </span>
                  {isCurrent && (
                    <span className="mobile-status__badge mobile-status__badge--current">
                      本局
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* 庄家 / 庄家逃分 */}
          <div className="mobile-status__section">
            <div className="mobile-status__row">
              <span className="mobile-status__label">庄家</span>
              <b className={banker
                ? "mobile-status__banker mobile-status__banker--set"
                : "mobile-status__banker"}
              >
                {banker ? `${POSITION_NAME_ZH[banker]}家` : "—"}
              </b>
            </div>
            <div className="mobile-status__row">
              <span className="mobile-status__label">庄家逃分</span>
              <b className="mobile-status__value">
                {playState ? playState.bankerPoints : 0}
              </b>
            </div>
          </div>

          {/* 报主记录：当前亮主 + 先前（被反主 / 补强盖过的记录） */}
          <div className="mobile-status__section">
            <div className="mobile-status__row">
              <span className="mobile-status__label">亮主</span>
              {bidState.current
                ? (
                  <>
                    <b className="mobile-status__bid-player">
                      {POSITION_NAME_ZH[bidState.current.player]}家
                    </b>
                    <b
                      className={bidState.current.suit === null
                        ? "mobile-status__trump-suit mobile-status__trump-suit--text"
                        : "mobile-status__trump-suit"}
                      style={cssVars({
                        "--trump-color": TRUMP_TEXT_COLORS[bidState.current.suit ?? Suit.Joker],
                      })}
                    >
                      {trumpOfDeclaration(bidState.current)}
                    </b>
                    <span className="mobile-status__bid-count">
                      {bidState.current.cardIds.length} 张
                    </span>
                  </>
                )
                : noTrumpLevel
                  ? (
                    <b
                      className="mobile-status__trump-suit mobile-status__trump-suit--text"
                      style={cssVars({ "--trump-color": trumpColor })}
                    >
                      无主
                    </b>
                  )
                  : bottomTrump
                    ? (
                      <>
                        <b
                          className={trumpSuit === null
                            ? "mobile-status__trump-suit mobile-status__trump-suit--text"
                            : "mobile-status__trump-suit"}
                          style={cssVars({ "--trump-color": trumpColor })}
                        >
                          {trumpOfBottomFlip(trumpSuit, flipTrumpCard)}
                        </b>
                        <button
                          type="button"
                          className="mobile-status__badge mobile-status__badge--flip"
                          title="点击查看翻底记录"
                          onClick={() => {
                            setExpanded(false);
                            onToggleFlipLog();
                          }}
                        >
                          翻底
                        </button>
                      </>
                    )
                    : (
                      <b className="mobile-status__undecided">未定</b>
                    )}
            </div>
            {shownEarlierDeclarations.length > 0 && (
              <div className="mobile-status__row mobile-status__row--previous">
                <span className="mobile-status__label">先前</span>
                <span className="mobile-status__bid-history">
                  {hiddenEarlierDeclarationCount > 0 && (
                    <span className="mobile-status__bid-sep">…</span>
                  )}
                  {shownEarlierDeclarations.map((decl, index) => (
                    <span
                      key={`${decl.player}-${index}`}
                      className="mobile-status__bid-entry"
                    >
                      {index > 0 && (
                        <span className="mobile-status__bid-sep">·</span>
                      )}
                      <span className="mobile-status__bid-player">
                        {POSITION_NAME_ZH[decl.player]}家
                      </span>
                      <b
                        className={decl.suit === null
                          ? "mobile-status__bid-suit mobile-status__bid-suit--text"
                          : "mobile-status__bid-suit"}
                        style={cssVars({
                          "--trump-color": TRUMP_TEXT_COLORS[decl.suit ?? Suit.Joker],
                        })}
                      >
                        {trumpOfDeclaration(decl)}
                      </b>
                      <span className="mobile-status__bid-count">
                        {decl.cardIds.length} 张
                      </span>
                    </span>
                  ))}
                </span>
              </div>
            )}
          </div>

          {/* 操作：托管切换 / 断门 */}
          <div className="mobile-status__actions">
            <button
              type="button"
              className="mobile-status__mode"
              title="切换托管 / 手动"
              onClick={onToggleHandMode}
            >
              {POSITION_NAME_ZH[handPosition]}{handCount}张 ·
              {handMode === PlayerMode.Manual ? "手动" : "托管"}
            </button>
            {voids && (
              <button
                type="button"
                className="mobile-status__voids"
                onClick={() => {
                  setExpanded(false);
                  setVoidsOpen(true);
                }}
              >
                断门{voidSeats.length > 0 ? ` ${voidSeats.length}` : ""}
              </button>
            )}
          </div>
        </div>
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
