// ============================================================
// 左上角等级面板：等级 / 周目 / 亮主（含先前记录）/ 庄家（从 App.tsx 拆出）
// ============================================================

import { type BidState, type Declaration } from "../core/bidding.ts";
import { type LapBoard, type LevelBoard, formatLap, isNoTrumpLevel } from "../core/rank.ts";
import {
  type Card,
  type PlayerPosition,
  POSITION_NAME_ZH,
  RANK_NAME,
  Suit,
  TEAM_NAME_ZH,
  Team,
  teamOf,
} from "../core/types.ts";
import { cssVars } from "../utils/cssVars.ts";
import { TRUMP_TEXT_COLORS } from "../app/constants.ts";
import { trumpOfBottomFlip, trumpOfDeclaration } from "../app/format.ts";

interface LevelPanelProps {
  levels: LevelBoard;
  laps: LapBoard;
  banker: PlayerPosition | null;
  bidState: BidState;
  bottomTrump: boolean;
  trumpSuit: Suit | null;
  flipTrumpCard: Card | null;
  /** 被后来的声明盖过的报主记录（最近 4 条） */
  shownEarlierDeclarations: Declaration[];
  /** 未展示的更早记录条数（显示为「…」） */
  hiddenEarlierDeclarationCount: number;
  onToggleFlipLog: () => void;
}

export default function LevelPanel({
  levels,
  laps,
  banker,
  bidState,
  bottomTrump,
  trumpSuit,
  flipTrumpCard,
  shownEarlierDeclarations,
  hiddenEarlierDeclarationCount,
  onToggleFlipLog,
}: LevelPanelProps) {
  const trumpTextColor = trumpSuit === null
    ? TRUMP_TEXT_COLORS[Suit.Joker]
    : TRUMP_TEXT_COLORS[trumpSuit];
  // 无主等级：本局固定无主，不亮主也不翻底
  const noTrumpLevel = banker !== null && isNoTrumpLevel(levels[teamOf(banker)]);

  return (
    <div className="level-panel">
      <div className="level-panel__col">
        <div className="level-panel__caption">
          等级
        </div>
        {[Team.NS, Team.EW].map(team => {
          const isCurrent = banker !== null && teamOf(banker) === team;
          return (
            <div
              key={team}
              className={isCurrent
                ? "level-panel__row level-panel__row--current"
                : "level-panel__row"}
            >
              <span className="level-panel__team">
                {TEAM_NAME_ZH[team]}
              </span>
              <span className={isCurrent
                ? "level-panel__level level-panel__level--current"
                : "level-panel__level"}
              >
                打 {RANK_NAME[levels[team]]}
              </span>
              <span
                title={`第 ${laps[team]} 周目`}
                className="level-panel__badge"
              >
                {formatLap(laps[team])}周目
              </span>
              {isCurrent && (
                <span className="level-panel__badge level-panel__badge--current">
                  本局
                </span>
              )}
            </div>
          );
        })}
        <div className="level-panel__row level-panel__row--section">
          <span className="level-panel__label">
            亮主
          </span>
          {bidState.current
            ? (
              <>
                <b className="level-panel__trump-player">
                  {POSITION_NAME_ZH[bidState.current.player]}家
                </b>
                <b
                  className={bidState.current.suit === null
                    ? "level-panel__trump-suit level-panel__trump-suit--text"
                    : "level-panel__trump-suit"}
                  style={cssVars({ "--trump-color": trumpTextColor })}
                >
                  {trumpOfDeclaration(bidState.current)}
                </b>
                <span className="level-panel__trump-count">
                  {bidState.current.cardIds.length} 张
                </span>
              </>
            )
            : noTrumpLevel
              ? (
                <b
                  className="level-panel__trump-suit level-panel__trump-suit--text"
                  style={cssVars({ "--trump-color": trumpTextColor })}
                >
                  无主
                </b>
              )
              : bottomTrump
                ? (
                  <>
                    <b
                      className={trumpSuit === null
                        ? "level-panel__trump-suit level-panel__trump-suit--text"
                        : "level-panel__trump-suit"}
                      style={cssVars({ "--trump-color": trumpTextColor })}
                    >
                      {trumpOfBottomFlip(trumpSuit, flipTrumpCard)}
                    </b>
                    <span
                      onClick={onToggleFlipLog}
                      title="点击查看翻底记录"
                      className="level-panel__badge level-panel__badge--flip"
                    >
                      翻底
                    </span>
                  </>
                )
                : (
                  <b className="level-panel__undecided">
                    未定
                  </b>
                )}
        </div>

        {/* 已被反主 / 被补强覆盖的报主记录：整局保留（直到下一局重新发牌） */}
        {shownEarlierDeclarations.length > 0 && (
          <div className="level-panel__row level-panel__row--previous">
            <span className="level-panel__label">
              先前
            </span>
            <span className="level-panel__bid-history">
              {hiddenEarlierDeclarationCount > 0 && (
                <span className="level-panel__bid-sep">…</span>
              )}
              {shownEarlierDeclarations.map((decl, index) => (
                <span
                  key={`${decl.player}-${index}`}
                  className="level-panel__bid-entry"
                >
                  {index > 0 && (
                    <span className="level-panel__bid-sep">·</span>
                  )}
                  <span className="level-panel__bid-player">
                    {POSITION_NAME_ZH[decl.player]}家
                  </span>
                  <b
                    className={decl.suit === null
                      ? "level-panel__bid-suit level-panel__bid-suit--text"
                      : "level-panel__bid-suit"}
                    style={cssVars({
                      "--trump-color": TRUMP_TEXT_COLORS[decl.suit ?? Suit.Joker],
                    })}
                  >
                    {trumpOfDeclaration(decl)}
                  </b>
                  <span className="level-panel__bid-count">
                    {decl.cardIds.length} 张
                  </span>
                </span>
              ))}
            </span>
          </div>
        )}

        {/* 庄家 */}
        <div className="level-panel__row">
          <span className="level-panel__label">
            庄家
          </span>
          <b className={banker
            ? "level-panel__banker level-panel__banker--set"
            : "level-panel__banker"}
          >
            {banker ? `${POSITION_NAME_ZH[banker]}家` : "—"}
          </b>
        </div>
      </div>
    </div>
  );
}
