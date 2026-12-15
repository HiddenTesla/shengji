// ============================================================
// 牌桌中心：报主泡泡 / 阶段提示 / 出牌区 / 结算 / 翻底 / 撤销行
// （从 App.tsx 拆出）
// ============================================================

import { BidStrength, type BidState } from "../core/bidding.ts";
import { type LapBoard, type LevelBoard, type LevelSettlement } from "../core/rank.ts";
import { type PlayState } from "../core/play.ts";
import {
  type Card,
  type PlayerPosition,
  type Rank,
  Suit,
  POSITION_NAME_ZH,
  SUIT_SYMBOL,
} from "../core/types.ts";
import { cssVars } from "../utils/cssVars.ts";
import { BOTTOM_COUNT, TRUMP_TEXT_COLORS } from "../app/constants.ts";
import { trumpOfDeclaration } from "../app/format.ts";
import type { DeclareToast } from "../app/types.ts";
import BottomReveal from "./BottomReveal.tsx";
import CardComponent from "./CardComponent.tsx";
import RoundSettlement from "./RoundSettlement.tsx";
import TrickArea from "./TrickArea.tsx";

interface TableCenterProps {
  declareToast: DeclareToast | null;
  isPlaying: boolean;
  isRoundEnd: boolean;
  isDealing: boolean;
  /** 炒地皮：发牌刚结束、即将拿底牌的短暂停顿 */
  isDealEnding: boolean;
  isBidding: boolean;
  isBurying: boolean;
  /** 炒地皮 · 反主（炒底）阶段 */
  isRobbing: boolean;
  /** 当前被询问是否反主的玩家 */
  robTurn: PlayerPosition | null;
  robTurnIsAuto: boolean;
  autoPaused: boolean;
  /** 北家报主栏是否存在（存在时标题让位） */
  hasNorthBidBar: boolean;
  bidState: BidState;
  trumpSuit: Suit | null;
  levelRank: Rank;
  bidSeconds: number;
  flipping: boolean;
  burierIsAuto: boolean;
  /** 实际埋底的人（炒地皮可能不是庄家） */
  burier: PlayerPosition | null;
  banker: PlayerPosition | null;
  selectedCount: number;
  playState: PlayState | null;
  animatingCardIds: Set<string>;
  levels: LevelBoard;
  laps: LapBoard;
  levelSettlement: LevelSettlement | null;
  /** 等级判定实际使用的闲家分数（与实际得分不同时用于说明） */
  levelPoints: number | null;
  buriedCards: Card[];
  /** 原始底牌（bottomRef.current）：翻底逐张展示用 */
  bottom: Card[];
  originalBottom: Card[] | null;
  bottomRevealOpen: boolean;
  onOpenBottomReveal: () => void;
  onCloseBottomReveal: () => void;
  flipCount: number;
  flipLog: Card[];
  showFlipLog: boolean;
  canUndo: boolean;
  undoSteps: number;
  undoTitle: string;
  onUndo: () => void;
  onResumeAuto: () => void;
  onViewPlayLog: () => void;
  onViewInitialHands?: () => void;
  onNextRound: () => void;
  /** 手机布局：出牌区用更小的牌面 */
  dense?: boolean;
}

export default function TableCenter({
  declareToast,
  isPlaying,
  isRoundEnd,
  isDealing,
  isDealEnding,
  isBidding,
  isBurying,
  isRobbing,
  robTurn,
  robTurnIsAuto,
  autoPaused,
  hasNorthBidBar,
  bidState,
  trumpSuit,
  levelRank,
  bidSeconds,
  flipping,
  burierIsAuto,
  burier,
  banker,
  selectedCount,
  playState,
  animatingCardIds,
  levels,
  laps,
  levelSettlement,
  levelPoints,
  buriedCards,
  bottom,
  originalBottom,
  bottomRevealOpen,
  onOpenBottomReveal,
  onCloseBottomReveal,
  flipCount,
  flipLog,
  showFlipLog,
  canUndo,
  undoSteps,
  undoTitle,
  onUndo,
  onResumeAuto,
  onViewPlayLog,
  onViewInitialHands,
  onNextRound,
  dense = false,
}: TableCenterProps) {
  /** 当前声明的性质：亮主 / 反主 / 自保（自己同花色单张 → 对子） */
  const declareAction = (() => {
    const cur = bidState.current;
    if (cur === null || cur.suit === null) return "";
    const prevDecl = bidState.history[bidState.history.length - 2] ?? null;
    if (prevDecl !== null
      && prevDecl.player === cur.player
      && prevDecl.suit === cur.suit
      && cur.strength > prevDecl.strength) {
      return "自保";
    }
    return cur.strength === BidStrength.Pair ? "反主" : "亮主";
  })();
  // 手机布局：发牌 / 叫主 / 炒底阶段北家报主栏浮在牌桌上，撤销行先不显示，避免叠在一起
  const showActionRow = !dense || isPlaying || isRoundEnd || isBurying;
  return (
    <div className="table__center">
      {/* 报主泡泡：有人亮主 / 反主时在桌面中央弹一下（不占布局、不打断发牌） */}
      {declareToast && (
        <div key={declareToast.seq} className="declare-bubble">
          <span className="declare-bubble__who">
            {POSITION_NAME_ZH[declareToast.player]}家
          </span>
          <span className="declare-bubble__action">
            {declareToast.action}
          </span>
          <b
            className={declareToast.suit === null
              ? "declare-bubble__trump declare-bubble__trump--text"
              : "declare-bubble__trump"}
            style={cssVars({
              "--trump-color": TRUMP_TEXT_COLORS[declareToast.suit ?? Suit.Joker],
            })}
          >
            {declareToast.suit === null
              ? (declareToast.strength === BidStrength.BigJokerPair
                ? "无主·大王"
                : "无主·小王")
              : SUIT_SYMBOL[declareToast.suit]}
          </b>
          <span className="declare-bubble__count">
            {declareToast.count} 张
          </span>
        </div>
      )}

      {/* 游戏标题（出牌阶段让位给出牌区；北家报主栏浮在手牌下方时会盖住标题，直接不渲染） */}
      {!isPlaying && !isRoundEnd && !hasNorthBidBar && (
        <>
          <div className="game-title">
            升级
          </div>
          <div className="game-subtitle">
            拖拉机 · 80分
          </div>
        </>
      )}

      {/* 阶段提示：无边框（牌桌上方不再有框框）
          出牌阶段的「托管已暂停」用浮层显示：不占布局，避免把下方按钮顶走 */}
      {(isDealing || isBidding || isBurying || isRobbing || autoPaused) && (
        <div className={isPlaying ? "phase-hint phase-hint--floating" : "phase-hint"}>
          {isDealing && (
            <div>
              {isDealEnding
                ? (
                  <span className="phase-hint__gold">
                    发牌结束
                    {bidState.current
                      ? ` · 即将由 ${POSITION_NAME_ZH[banker ?? bidState.current.player]}家拿底牌…`
                      : " · 即将翻底定主…"}
                  </span>
                )
                : (
                  <>
                    发牌中… 可抢亮
                    {bidState.current && (
                      <span className="phase-hint__inline">
                        · 当前主牌：{trumpOfDeclaration(bidState.current)}
                        （{POSITION_NAME_ZH[bidState.current.player]}）
                      </span>
                    )}
                  </>
                )}
            </div>
          )}
          {isBidding && (
            <div>
              {flipping
                ? "翻底牌定主…"
                : (
                  <>
                    叫主倒计时 <b className="phase-hint__gold">{bidSeconds}</b> 秒
                    {bidState.current
                      ? (
                        <span className="phase-hint__detail">
                          （当前 {POSITION_NAME_ZH[bidState.current.player]}家：
                          {trumpOfDeclaration(bidState.current)}
                          {" "}{declareAction}）
                        </span>
                      )
                      : (
                        <span className="phase-hint__muted">暂无人亮主</span>
                      )}
                  </>
                )}
            </div>
          )}
          {isBurying && (
            <div className="phase-hint__gold">
              {burierIsAuto
                ? autoPaused
                  ? "埋底托管（已暂停，点「继续托管」恢复）"
                  : "埋底托管，自动埋底中…"
                : `请 ${burier ? `${POSITION_NAME_ZH[burier]}家` : ""} 选 ${BOTTOM_COUNT} 张埋入底牌（已选 ${selectedCount} 张）`}
              {burier !== null && banker !== null && burier !== banker && (
                <span className="phase-hint__detail">
                  （庄家仍为 {POSITION_NAME_ZH[banker]}家）
                </span>
              )}
            </div>
          )}
          {isRobbing && (
            <div className="phase-hint__gold">
              🔥 炒底：{robTurn ? `${POSITION_NAME_ZH[robTurn]}家` : "其他玩家"}
              {robTurnIsAuto
                ? " 正在决定是否反主…"
                : " 是否反主？（用更大的对子反主，或点「不反主」）"}
              {bidState.current && (
                <span className="phase-hint__detail">
                  （当前主牌：{trumpOfDeclaration(bidState.current)}）
                </span>
              )}
            </div>
          )}
          {autoPaused && (
            <div className="phase-hint__gold">
              ⏸ 已撤销 · 托管已暂停
            </div>
          )}
        </div>
      )}

      {/* 出牌区（本墩四家出牌） */}
      {isPlaying && playState && (
        <TrickArea
          state={playState}
          trumpSuit={trumpSuit}
          levelRank={levelRank}
          animatingCardIds={animatingCardIds}
          dense={dense}
        />
      )}

      {/* 本局结束 · 结算（含抠底与升级） */}
      {isRoundEnd && playState && (
        <RoundSettlement
          trickCount={playState.tricks.length}
          defendingPoints={playState.defendingPoints}
          bankerPoints={playState.bankerPoints}
          bottom={playState.bottom}
          bottomCards={buriedCards}
          banker={banker}
          levels={levels}
          laps={laps}
          levelSettlement={levelSettlement}
          levelPoints={levelPoints}
          onViewPlayLog={onViewPlayLog}
          onViewInitialHands={onViewInitialHands}
          onNextRound={onNextRound}
          dense={dense}
        />
      )}

      {/* 翻底牌逐张展示 */}
      {flipping && (
        <div className="flip-strip">
          {bottom.slice(0, flipCount).map(c => (
            <CardComponent key={c.id} card={c} faceUp={true} small={true} />
          ))}
        </div>
      )}

      {/* 翻底记录（点击“翻底定主”展开） */}
      {showFlipLog && flipLog.length > 0 && (
        <div className="flip-strip flip-strip--log">
          {flipLog.map(c => (
            <CardComponent key={c.id} card={c} faceUp={true} small={true} />
          ))}
        </div>
      )}

      {/* 撤销 / 继续托管 / 查看底牌（查看底牌的按钮固定在这一行） */}
      {showActionRow && (
        <div className="action-row">
          <BottomReveal
            originalCards={originalBottom}
            buriedCards={buriedCards}
            trumpSuit={trumpSuit}
            levelRank={levelRank}
            open={bottomRevealOpen}
            showPrivilegeMark={!isRoundEnd}
            compact={dense}
            onOpen={onOpenBottomReveal}
            onClose={onCloseBottomReveal}
          />
          <button
            className="undo-button"
            onClick={onUndo}
            disabled={!canUndo}
            title={undoTitle}
          >
            ↩ {dense
              ? `撤销${canUndo ? undoSteps : ""}`
              : `撤销${canUndo ? `（${undoSteps}）` : ""}`}
          </button>
          {autoPaused && (
            <button
              className="resume-button"
              onClick={onResumeAuto}
              title="恢复托管：让 AI 继续自动埋底 / 出牌"
            >
              ▶ 继续托管
            </button>
          )}
        </div>
      )}
    </div>
  );
}
