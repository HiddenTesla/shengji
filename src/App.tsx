// ============================================================
// 根组件 — 游戏主面板
// ============================================================

import { useState, useMemo, useEffect, useRef } from 'react';
import {
  type Card,
  type PlayedCards,
  type RuleOptions,
  Rank,
  PlayerPosition,
  POSITION_NAME_ZH,
  PlayerMode,
  GamePhase,
  Suit,
  ALL_POSITIONS,
  SUIT_SYMBOL,
  RANK_NAME,
  Team,
  TEAM_NAME_ZH,
  DEFAULT_RULE_OPTIONS,
  partnerOf,
  teamOf,
} from './core/types.ts';
import { groupCardsForDisplay } from './core/card.ts';
import { cssVars } from './utils/cssVars.ts';
import { enqueueSelection } from './utils/selection.ts';
import { createDecks, shuffleCards, dealCards, randomSeed, parseSeed, type Seed } from './core/deck.ts';
import {
  type Declaration,
  type BidState,
  BidStrength,
  aiChooseDeclare,
  canOverride,
  createBidState,
  decisiveBottomIndex,
  determineTrumpFromBottom,
} from './core/bidding.ts';
import { aiChooseBury, countPoints } from './core/bury.ts';
import {
  type LapBoard,
  type LevelBoard,
  LEVEL_RANKS,
  formatLap,
  initialLapBoard,
  initialLevelBoard,
  settleLevel,
} from './core/rank.ts';
import {
  type PlayState,
  type TrickState,
  applyPlay,
  canBeatCurrentPlay,
  collectTrick,
  createPlayState,
  currentTrickLeader,
  isLeading,
  validatePlay,
} from './core/play.ts';
import { type HandShape, mandatoryFollowCards } from './core/hand.ts';
import { aiChoosePlay } from './core/ai.ts';
import { useUiScale } from './hooks/useUiScale.ts';
import { SPEED_MULTIPLIERS } from './utils/speed.ts';
import {
  VOID_DOOR_COLOR,
  inferVoids,
  voidDoorLabel,
} from './core/voids.ts';
import {
  type RoundRecord,
  appendPlay,
  buildCardIdMap,
  buildPlayLog,
  closeLastTrick,
  createRoundRecord,
  encodeCards,
  serializePlayLog,
  truncateRecord,
  toJsonc,
} from './core/playlog.ts';
import { type ParsedGameState, buildStateSnapshot } from './core/state.ts';
import PlayerHand from './components/PlayerHand.tsx';
import OpponentHand from './components/OpponentHand.tsx';
import PlayerModeButton from './components/PlayerModeButton.tsx';
import MenuBar from './components/MenuBar.tsx';
import ConfirmDialog from './components/ConfirmDialog.tsx';
import BiddingBar from './components/BiddingBar.tsx';
import BottomCards from './components/BottomCards.tsx';
import BottomReveal from './components/BottomReveal.tsx';
import TrickArea from './components/TrickArea.tsx';
import PlayBar from './components/PlayBar.tsx';
import RoundSettlement from './components/RoundSettlement.tsx';
import InitialHandsDialog from './components/InitialHandsDialog.tsx';
import PlayLogDialog from './components/PlayLogDialog.tsx';
import CardTrackerDialog from './components/CardTrackerDialog.tsx';
import CardComponent from './components/CardComponent.tsx';
import StateExportDialog from './components/StateExportDialog.tsx';
import StateImportDialog from './components/StateImportDialog.tsx';

type Hands = Record<PlayerPosition, Card[]>

/** 发牌前的空手牌（记牌器用） */
const EMPTY_HANDS: Hands = { E: [], S: [], W: [], N: [] };
const CARD_ANIMATION_SPEED = 3;
const CARD_ANIMATION_DURATION = Math.round(
  700 * SPEED_MULTIPLIERS[CARD_ANIMATION_SPEED - 1],
);

/** 记牌器：本局已经出的每一手牌（已收的墩 + 当前墩已出的牌） */
function playedPlaysOf(state: PlayState | null): PlayedCards[] {
  if (!state) return [];
  const plays: PlayedCards[] = [];
  for (const trick of state.tricks) plays.push(...trick.plays);
  plays.push(...state.trick.plays);
  return plays;
}

/**
 * 跟牌「必出牌」→ 在 `groupCardsForDisplay(...).flatMap(g => g.cards)` 中的下标。
 * UI 的选中态就是这套下标（南家 / 北家 / 东家 / 西家共用同一顺序）。
 */
function forcedFollowIndicesOf(
  hand: Card[],
  trick: TrickState,
  trumpSuit: Suit | null,
  levelRank: Rank,
): Set<number> {
  const result = new Set<number>();
  if (trick.complete || trick.leadDoor === null || trick.leadCount <= 0) {
    return result;
  }

  const lead: HandShape = {
    type: trick.leadType,
    door: trick.leadDoor,
    count: trick.leadCount,
    pairs: trick.leadPairs,
    tractor: trick.leadTractor,
    maxTractor: trick.leadMaxTractor,
    tractorRuns: trick.leadTractorRuns,
  };
  const forced = mandatoryFollowCards(hand, lead, trumpSuit, levelRank);
  if (forced.length === 0) return result;

  const ids = new Set(forced.map(c => c.id));
  const flat = groupCardsForDisplay(hand, trumpSuit, levelRank)
    .flatMap(g => g.cards);
  flat.forEach((card, index) => {
    if (ids.has(card.id)) result.add(index);
  });
  return result;
}

/** 撤销快照：记录一次动作前的完整状态（玩家与托管动作均记录） */
interface UndoSnapshot {
  /** 该快照对应的动作（用于按钮提示） */
  kind: 'bury' | 'play';
  /** 是否由玩家（手动）做出；false = 托管 AI 动作 */
  manual: boolean;
  hands: Hands;
  playState: PlayState | null;
  phase: GamePhase;
  /** 埋底后的底牌 */
  buriedCards: Card[];
  /** bottomRef 的值（原始底牌 / 已埋底牌） */
  bottom: Card[];
  /** 日志：快照时的墩数（撤销时截断） */
  logTricks: number;
  /** 日志：快照时最后一墩的出牌数 */
  logLastPlays: number;
}

/** 发牌结束后的叫主窗口时长（秒） */
const BID_WINDOW_SECONDS = 8;
/** 倒计时期间首次报主时，至少保留的叫主时间 */
const FIRST_BID_MIN_REMAINING_SECONDS = 5;

/** 底牌张数（= 庄家埋底张数） */
const BOTTOM_COUNT = 8;
/** 报主泡泡的停留时长（毫秒，与 _base.scss 的 declareBubble 动画时长一致） */
const DECLARE_TOAST_MS = 1800;

/** 深色背景上的主花色文字颜色（黑桃用白色，否则看不清） */
const TRUMP_TEXT_COLORS: Record<Suit, string> = {
  [Suit.Spade]: '#ffffff',
  [Suit.Heart]: '#ff6b6b',
  [Suit.Club]: '#7bd88f',
  [Suit.Diamond]: '#ffb74d',
  [Suit.Joker]: '#d0a0ff',
};

/**
 * 闲家得分颜色：分数越高越危险（0 = 绿，接近 80 = 橙黄，80 = 橙红，越大越红）。
 * 分段线性插值，保证数值连续变化时颜色也平滑过渡。
 */
const DEFENDING_SCORE_STOPS: { at: number; rgb: [number, number, number] }[] = [
  { at: 0, rgb: [126, 231, 135] },    // 绿
  { at: 40, rgb: [205, 220, 57] },    // 黄绿
  { at: 65, rgb: [255, 202, 40] },    // 橙黄（接近 80）
  { at: 80, rgb: [255, 112, 67] },    // 橙红（上台线）
  { at: 120, rgb: [244, 81, 30] },    // 红
  { at: 160, rgb: [211, 47, 47] },    // 深红
  { at: 200, rgb: [139, 0, 0] },      // 暗红
];

function defendingScoreColor(points: number): string {
  const first = DEFENDING_SCORE_STOPS[0];
  const last = DEFENDING_SCORE_STOPS[DEFENDING_SCORE_STOPS.length - 1];
  if (points <= first.at) return `rgb(${first.rgb.join(', ')})`;
  if (points >= last.at) return `rgb(${last.rgb.join(', ')})`;
  for (let i = 1; i < DEFENDING_SCORE_STOPS.length; i++) {
    const hi = DEFENDING_SCORE_STOPS[i];
    const lo = DEFENDING_SCORE_STOPS[i - 1];
    if (points <= hi.at) {
      const t = (points - lo.at) / (hi.at - lo.at);
      const rgb = lo.rgb.map((v, k) => Math.round(v + (hi.rgb[k] - v) * t));
      return `rgb(${rgb.join(', ')})`;
    }
  }
  return `rgb(${last.rgb.join(', ')})`;
}

/** 亮主显示的「花色」：无主时注明是用大王还是小王报的 */
function trumpOfDeclaration(decl: Declaration): string {
  if (decl.suit !== null) return SUIT_SYMBOL[decl.suit];
  return decl.strength === BidStrength.BigJokerPair
    ? '无主（大王）'
    : '无主（小王）';
}

/** 翻底定主的「花色」：翻到王时同样注明大小王 */
function trumpOfBottomFlip(suit: Suit | null, decisiveCard: Card | null): string {
  if (suit !== null) return SUIT_SYMBOL[suit];
  if (decisiveCard && decisiveCard.suit === Suit.Joker) {
    return decisiveCard.rank === Rank.BigJoker ? '无主（大王）' : '无主（小王）';
  }
  return '无主';
}

/** 报主泡泡（桌面中央短暂显示）：谁、亮主/反主、什么主、几张 */
interface DeclareToast {
  /** 自增序号：同一个泡泡内容重复出现时也能重播动画 */
  seq: number;
  player: PlayerPosition;
  /** 亮主 = 首次报主；反主 = 盖过已有声明 */
  action: '亮主' | '反主';
  suit: Suit | null;
  strength: BidStrength;
  /** 报主用了几张牌（1 张 / 一对 / 对王） */
  count: number;
}

function App() {
  // ---- 窗口较矮时整体缩放（保证一屏内尽量看到全部内容） ----
  const uiScaleStyle = useUiScale();

  // ---- 游戏状态 ----
  /** 是否已开始游戏：载入页面时停在开始界面，点「开始游戏」才发牌 */
  const [started, setStarted] = useState(false);
  const [hands, setHands] = useState<Hands | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [animatingCardIds, setAnimatingCardIds] = useState<Set<string>>(new Set());
  const [gameSpeed, setGameSpeed] = useState(3);
  /** 增强鼠标右键：开启后右键 = 点「出牌 / 埋底」（同时屏蔽浏览器右键菜单） */
  const [rightClickConfirm, setRightClickConfirm] = useState(true);
  const [playerModes, setPlayerModes] = useState<Record<PlayerPosition, PlayerMode>>({
    E: PlayerMode.Auto,
    S: PlayerMode.Manual,
    W: PlayerMode.Auto,
    N: PlayerMode.Manual,
  });
  const [visibility, setVisibility] = useState<Record<PlayerPosition, boolean>>({
    E: false,
    S: true,
    W: false,
    N: false,
  });

  // ---- 叫主状态 ----
  const [phase, setPhase] = useState<GamePhase>(GamePhase.BiddingTrump);
  const [bidState, setBidState] = useState<BidState>(createBidState(0));
  const [trumpSuit, setTrumpSuit] = useState<Suit | null>(null);
  const [banker, setBanker] = useState<PlayerPosition | null>(null);

  // ---- 发牌状态（逐张发牌） ----
  const fullHandsRef = useRef<Hands | null>(null);
  const bottomRef = useRef<Card[]>([]);
  /** 本次发牌的**原始**底牌（埋底后 bottomRef 会被覆盖，这里始终保留） */
  const originalBottomRef = useRef<Card[]>([]);
  /** 本局洗牌种子（128 位，IPv6 式字符串；开局随机生成，导入局面时为 null） */
  const [dealSeed, setDealSeed] = useState<Seed | null>(null);
  /** 同上，供 dealRound / 日志同步读取（setState 是异步的） */
  const seedRef = useRef<Seed | null>(null);
  const [revealed, setRevealed] = useState(0);
  /** 报主泡泡（发牌 / 叫主途中有人亮主、反主时在桌面中央短暂显示） */
  const [declareToast, setDeclareToast] = useState<DeclareToast | null>(null);
  /** 泡泡序号（每次报主 +1，用于重播动画） */
  const declareToastSeqRef = useRef(0);
  /** 主牌是否由翻底牌确定（此时不可再反主） */
  const [bottomTrump, setBottomTrump] = useState(false);
  /** 叫主倒计时（秒） */
  const [bidSeconds, setBidSeconds] = useState(BID_WINDOW_SECONDS);
  /** 是否正在逐张翻底牌定主 */
  const [flipping, setFlipping] = useState(false);
  /** 翻底定主时翻到的「决定性」牌（用于无主时区分大王 / 小王） */
  const [flipTrumpCard, setFlipTrumpCard] = useState<Card | null>(null);
  /** 已翻开的底牌张数 */
  const [flipCount, setFlipCount] = useState(0);
  /** 翻底定主的翻牌记录（按翻开顺序） */
  const [flipLog, setFlipLog] = useState<Card[]>([]);
  /** 是否展开翻底记录 */
  const [showFlipLog, setShowFlipLog] = useState(false);
  /** 埋底后的底牌 */
  const [buriedCards, setBuriedCards] = useState<Card[]>([]);
  /** 出牌阶段状态 */
  const [playState, setPlayState] = useState<PlayState | null>(null);
  /** 撤销栈（玩家与托管的埋底 / 出牌都会压栈） */
  const [history, setHistory] = useState<UndoSnapshot[]>([]);
  /** 撤销后暂停托管：避免 AI 立即把刚撤销的动作重做一遍 */
  const [autoPaused, setAutoPaused] = useState(false);
  /** 「新的一局」确认框 */
  const [confirmNewGame, setConfirmNewGame] = useState(false);
  /** 「重新发牌」确认框 */
  const [confirmRedeal, setConfirmRedeal] = useState(false);
  /** 重新发牌：随机种子 / 使用当前种子 / 指定种子 */
  const [redealMode, setRedealMode] = useState<'random' | 'current' | 'custom'>('current');
  /** 重新发牌：「指定种子」的输入（字符串，便于编辑与校验） */
  const [redealSeedInput, setRedealSeedInput] = useState('');
  /** 「自定义规则」信息框（只读，说明「新的一局」里的可选规则） */
  const [showRules, setShowRules] = useState(false);
  /** 记牌器（已出牌 / 剩余牌） */
  const [showTracker, setShowTracker] = useState(false);
  /** 「查看种子」弹窗 */
  const [showSeed, setShowSeed] = useState(false);
  /** 「查看种子」里复制成功的短暂提示 */
  const [seedCopied, setSeedCopied] = useState(false);
  /** 本局生效的可选规则 */
  const [rules, setRules] = useState<RuleOptions>(DEFAULT_RULE_OPTIONS);
  /** 「新的一局」对话框中待确认的规则 */
  const [draftRules, setDraftRules] = useState<RuleOptions>(DEFAULT_RULE_OPTIONS);
  /** 新游戏起始级牌（两队相同，默认为 2） */
  const [startLevel, setStartLevel] = useState<Rank>(Rank.Two);
  /** 「新的一局」对话框中待确认的起始级牌 */
  const [draftStartLevel, setDraftStartLevel] = useState<Rank>(Rank.Two);
  /** 「新的一局」对话框中待确认的洗牌种子来源 */
  const [draftSeedMode, setDraftSeedMode] = useState<'random' | 'current' | 'custom'>('random');
  /** 「新的一局」对话框中「指定种子」的输入 */
  const [draftSeedInput, setDraftSeedInput] = useState('');
  /** 「新的一局」的庄家：'bid' = 抢庄（由亮主者决定），否则为指定庄家 */
  const [draftBankerMode, setDraftBankerMode] = useState<'bid' | PlayerPosition>('bid');

  /** 两队各自的级牌（标准双升：本局打庄家队的级牌） */
  const [levels, setLevels] = useState<LevelBoard>(() => initialLevelBoard());
  /** 两队各自的周目数（升过 A 后 +1，从 1 开始） */
  const [laps, setLaps] = useState<LapBoard>(() => initialLapBoard());

  // 本局打的级牌 = **庄家队**的级牌（首局未定庄时按南家队；两队都从 2 打起）
  const levelRank = levels[teamOf(banker ?? PlayerPosition.South)];
  // 断门推断：只看已出的牌（撤销后 playState 回退 → 自动回退）
  const voids = useMemo(
    () => (playState
      ? inferVoids([...playState.tricks, playState.trick], trumpSuit, levelRank)
      : null),
    [playState, trumpSuit, levelRank],
  );
  const gameDelay = (baseMs: number) =>
    Math.round(baseMs * SPEED_MULTIPLIERS[gameSpeed - 1]);

  function releaseAnimatingCards(cardIds: string[]) {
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
    clone.classList.remove('card--selected');
    Object.assign(clone.style, {
      position: 'fixed',
      left: `${start.left}px`,
      top: `${start.top}px`,
      width: `${start.width}px`,
      height: `${start.height}px`,
      margin: '0',
      zIndex: '10000',
      pointerEvents: 'none',
      transformOrigin: 'top left',
      filter: 'none',
      transition: 'none',
      willChange: 'transform, opacity',
    });
    document.body.appendChild(clone);
    const dx = end.left - start.left;
    const dy = end.top - start.top;
    const scaleX = end.width / start.width;
    const scaleY = end.height / start.height;
    const animation = clone.animate([
      { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
      {
        transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`,
        opacity: collect ? 0 : 1,
      },
    ], {
      duration: CARD_ANIMATION_DURATION,
      easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)',
      fill: 'forwards',
    });

    return new Promise(resolve => {
      const cleanup = () => {
        clone.remove();
        resolve();
      };
      animation.addEventListener('finish', cleanup, { once: true });
      animation.addEventListener('cancel', cleanup, { once: true });
    });
  }

  function animatePlayedCards(player: PlayerPosition, cards: Card[]) {
    const cardIds = cards.map(card => card.id);
    const handRoot = document.querySelector<HTMLElement>(
      `[data-player-hand="${player}"]`,
    );
    const sources = cards.map(card => {
      const source = handRoot
        ? Array.from(handRoot.querySelectorAll<SVGElement>('[data-card-id]'))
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
          document.querySelectorAll<HTMLElement>('.trick-area [data-play-card-id]'),
        ).find(element => element.dataset.playCardId === source.id);
        const targetSvg = target?.querySelector<SVGElement>('[data-card-id]');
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
      void Promise.all(flights).then(() => releaseAnimatingCards(cardIds));
    });
  }

  function animateTrickToWinner(cards: Card[], winner: PlayerPosition): Promise<void> {
    const cardIds = cards.map(card => card.id);
    const trickArea = document.querySelector<HTMLElement>('.trick-area');
    const handRoot = document.querySelector<HTMLElement>(
      `[data-player-hand="${winner}"]`,
    );
    const destination = handRoot?.getBoundingClientRect()
      ?? trickArea?.getBoundingClientRect();
    if (!destination) return Promise.resolve();

    const sources = cards.flatMap(card => {
      const element = Array.from(
        document.querySelectorAll<HTMLElement>('.trick-area [data-play-card-id]'),
      ).find(candidate => candidate.dataset.playCardId === card.id);
      const svg = element?.querySelector<SVGElement>('[data-card-id]');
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
    return Promise.all(flights).then(() => releaseAnimatingCards(cardIds));
  }
  // 用 ref 持有最新 bidState，避免闭包陷阱
  const bidStateRef = useRef(bidState);
  bidStateRef.current = bidState;

  // 用 ref 持有最新手牌 / 主牌，避免 AI 埋底时的闭包陷阱
  const handsRef = useRef<Hands | null>(null);
  handsRef.current = hands;
  const trumpSuitRef = useRef<Suit | null>(null);
  trumpSuitRef.current = trumpSuit;

  // 用 ref 持有最新出牌状态，避免 AI 出牌 / 收墩时的闭包陷阱
  const playStateRef = useRef<PlayState | null>(null);
  playStateRef.current = playState;

  // 用 ref 持有最新底牌，避免收墩结算抠底时的闭包陷阱
  const buriedCardsRef = useRef<Card[]>([]);
  buriedCardsRef.current = buriedCards;

  // 本局**预定庄家**（「下一局」预设）：在 dealRound 里**同步**写入，
  // 与 React 渲染时序无关，因此不可能出现「预设丢了 → 退化成东家」的情况。
  // null = 本局庄家由叫主（亮主者）决定（首局 / 新游戏 / 抢庄局）。
  const presetBankerRef = useRef<PlayerPosition | null>(null);
  // 本局发牌开始时展示的庄家（「重新发牌」保留原庄家；抢庄局下仍可被亮主者取代）
  const initialBankerRef = useRef<PlayerPosition | null>(null);

  /** 本局出牌记录（每局重建；下一局发牌时清空） */
  const logRef = useRef<RoundRecord | null>(null);
  /** 运行时 card.id → 稳定 ID（如 S5#0） */
  const cardIdMapRef = useRef<Map<string, string>>(new Map());
  /** 本局日志的 gameId（导出用） */
  const gameIdRef = useRef('');
  /** 出牌记录弹窗 */
  const [playLogOpen, setPlayLogOpen] = useState(false);
  const [playLogMode, setPlayLogMode] = useState<'plays' | 'full'>('plays');
  /** 结算里的「四家初始手牌」弹窗 */
  const [initialHandsOpen, setInitialHandsOpen] = useState(false);
  const [stateExportOpen, setStateExportOpen] = useState(false);
  const [stateImportOpen, setStateImportOpen] = useState(false);
  const [confirmStateImport, setConfirmStateImport] = useState(false);
  const [pendingImportedState, setPendingImportedState] = useState<ParsedGameState | null>(null);
  const importedStateRef = useRef<ParsedGameState | null>(null);

  /** 记录一次动作前的状态（玩家 / 托管的埋底、出牌都记录） */
  function pushSnapshot(
    kind: 'bury' | 'play',
    manual: boolean,
    snapHands: Hands,
    snapPlayState: PlayState | null,
    snapPhase: GamePhase,
  ) {
    const rec = logRef.current;
    // 必须在 setHistory 之前取值：updater 是延迟执行的，届时日志已经写入了这一手
    const logTricks = rec?.tricks.length ?? 0;
    const logLastPlays = rec && rec.tricks.length > 0
      ? rec.tricks[rec.tricks.length - 1].plays.length
      : 0;
    setHistory(prev => [...prev, {
      kind,
      manual,
      hands: snapHands,
      playState: snapPlayState,
      phase: snapPhase,
      buriedCards: buriedCardsRef.current,
      bottom: bottomRef.current,
      logTricks,
      logLastPlays,
    }]);
  }

  // ---- 重新发牌 ----
  // presetBanker 非空时以它为庄家（用于「下一局」：庄家由升级规则预定，叫主只定主花色）；
  // 为空时庄家仍由叫主（亮主者）决定（用于首局 / 新游戏 / 抢庄局）。
  // keepDeal = true 时**不洗牌**，沿用上一次发好的手牌与底部（「重新发牌 · 使用当前种子」）。
  // initialBanker：发牌开始时已有的庄家（「重新发牌」沿用原庄家），默认等于 presetBanker。
  // fixedSeed：指定了就用这个种子洗牌（「重新发牌 · 指定种子」），否则随机生成。
  // levelOverride：只影响日志里的本局级牌（「新的一局」刚改过 levels，state 还是旧值）。
  function dealRound(
    presetBanker: PlayerPosition | null,
    keepDeal = false,
    initialBanker: PlayerPosition | null = presetBanker,
    fixedSeed?: Seed,
    levelOverride?: Rank,
  ) {
    importedStateRef.current = null;
    presetBankerRef.current = presetBanker;
    initialBankerRef.current = initialBanker;
    // 发牌 = 正式开局（从开始界面进入对局、「下一局」、重新发牌都走这里）
    setStarted(true);

    let nextHands: Hands;
    let nextBottom: Card[];
    if (keepDeal && fullHandsRef.current && originalBottomRef.current.length > 0) {
      nextHands = fullHandsRef.current;
      nextBottom = originalBottomRef.current;
    } else {
      // 指定种子时用固定种子，否则每局随机生成；种子写进日志，「查看种子」可复制
      const seed = fixedSeed ?? randomSeed();
      seedRef.current = seed;
      setDealSeed(seed);
      const deck = createDecks();
      shuffleCards(deck, seed);
      const result = dealCards(deck, BOTTOM_COUNT);
      nextHands = {
        E: result.hands.E,
        S: result.hands.S,
        W: result.hands.W,
        N: result.hands.N,
      };
      nextBottom = result.bottom;
      originalBottomRef.current = nextBottom;
    }

    // 保存完整发牌结果，稍后逐张揭示
    fullHandsRef.current = nextHands;
    bottomRef.current = nextBottom;

    // 本局日志：每次发牌重建（上一局的记录随之清空）
    cardIdMapRef.current = buildCardIdMap(nextHands, nextBottom);
    gameIdRef.current = `G-${Math.random().toString(36).slice(2, 10)}`;
    logRef.current = createRoundRecord({
      level: levelOverride ?? levels[teamOf(initialBanker ?? PlayerPosition.South)],
      playerModes: { ...playerModes },
      deal: {
        mode: keepDeal ? 'sameDeal' : 'shuffle',
        seed: seedRef.current ?? undefined,
        hands: {
          E: encodeCards(cardIdMapRef.current, nextHands.E),
          N: encodeCards(cardIdMapRef.current, nextHands.N),
          W: encodeCards(cardIdMapRef.current, nextHands.W),
          S: encodeCards(cardIdMapRef.current, nextHands.S),
        },
        bottom: encodeCards(cardIdMapRef.current, nextBottom),
      },
    });

    setHands({ E: [], S: [], W: [], N: [] });
    setRevealed(0);
    setDeclareToast(null);
    setSelectedIndices(new Set());
    setTrumpSuit(null);
    setBanker(initialBanker);
    setBottomTrump(false);
    setBidSeconds(BID_WINDOW_SECONDS);
    setFlipping(false);
    setFlipCount(0);
    setFlipLog([]);
    setFlipTrumpCard(null);
    setShowFlipLog(false);
    setBuriedCards([]);
    setPlayState(null);
    setHistory([]);
    setAutoPaused(false);
    setBidState(createBidState(0));
    setPhase(GamePhase.Dealing);
  }

  // ---- 新游戏：等级回到起始级牌（默认 2），周目重新从 1 开始 ----
  // options.banker 省略 / null → 抢庄（庄家由亮主者决定）；指定则固定庄家（叫主只定主花色）。
  // options.seed 省略 → 随机种子。
  function startNewGame(
    level: Rank = startLevel,
    options?: { seed?: Seed; banker?: PlayerPosition | null },
  ) {
    const bankerOption = options?.banker ?? null;
    setLevels(initialLevelBoard(level));
    setLaps(initialLapBoard());
    dealRound(bankerOption, false, bankerOption, options?.seed, level);
  }

  // ---- 重新发牌：清除报主记录，按种子重新发牌 ----
  // seed = null  → 使用当前种子（牌序不变：直接复用已发好的手牌与底牌）
  // seed = 种子  → 用指定种子重新洗牌（四家手牌与底牌都会变）
  // 等级 / 周目 / 庄家 / 级牌全部不变；本局是否「抢庄局」也保持不变：
  // 抢庄局（首局）庄家仍由亮主者决定，非抢庄局庄家固定、叫主只定主花色。
  function redealRound(seed: Seed | null) {
    if (importedStateRef.current && seed === null) {
      applyImportedState(importedStateRef.current);
      return;
    }
    if (seed === null) {
      dealRound(presetBankerRef.current, true, banker);
      return;
    }
    dealRound(presetBankerRef.current, false, banker, seed);
  }

  /** 「指定种子」的解析结果（非法 = null） */
  const redealCustomSeed = parseSeed(redealSeedInput);
  const redealSeedValid = redealCustomSeed !== null;

  /** 「新的一局 · 指定种子」的解析结果（其他模式不需要校验） */
  const draftNewGameSeed = parseSeed(draftSeedInput);
  const draftNewGameSeedValid = draftSeedMode !== 'custom' || draftNewGameSeed !== null;

  /** 打开「重新发牌」：默认「使用当前种子」（导入局面没有种子时改为「指定种子」） */
  function openRedealDialog() {
    setRedealMode(dealSeed === null ? 'custom' : 'current');
    setRedealSeedInput(dealSeed === null ? '' : String(dealSeed));
    setConfirmRedeal(true);
  }

  function confirmRedealRound() {
    setConfirmRedeal(false);
    if (redealMode === 'random') {
      redealRound(randomSeed());
      return;
    }
    const useCurrent = redealMode === 'current' && seedRef.current !== null;
    redealRound(useCurrent ? null : redealCustomSeed);
  }

  /** 「新的一局」确认：按草稿的等级 / 规则 / 种子 / 庄家开新局 */
  function startNewGameFromDialog() {
    setConfirmNewGame(false);
    setRules(draftRules);
    setStartLevel(draftStartLevel);
    const seed = draftSeedMode === 'custom'
      ? draftNewGameSeed ?? undefined
      : draftSeedMode === 'current'
        ? seedRef.current ?? undefined
        : undefined;
    startNewGame(draftStartLevel, {
      seed,
      banker: draftBankerMode === 'bid' ? null : draftBankerMode,
    });
  }

  // ---- 逐张发牌动画 ----
  useEffect(() => {
    if (phase !== GamePhase.Dealing) return;
    const full = fullHandsRef.current;
    if (!full) return;

    const total = full.S.length;
    if (revealed >= total) {
      // 发牌结束 → 进入叫主
      setPhase(GamePhase.BiddingTrump);
      return;
    }

    const timer = setTimeout(() => {
      const next = Math.min(revealed + 1, total);
      setHands({
        E: full.E.slice(0, next),
        S: full.S.slice(0, next),
        W: full.W.slice(0, next),
        N: full.N.slice(0, next),
      });
      setRevealed(next);
    }, gameDelay(500));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, revealed]);

  // ---- 报主泡泡：到时间自动消失（时长与 _base.scss 的 declareBubble 动画一致） ----
  useEffect(() => {
    if (!declareToast) return;
    const timer = setTimeout(() => setDeclareToast(null), DECLARE_TOAST_MS);
    return () => clearTimeout(timer);
  }, [declareToast]);

  // ---- 跟牌必出牌（自动选中，且不可取消） ----
  function currentForcedIndices(): Set<number> {
    const ps = playStateRef.current;
    const hs = handsRef.current;
    if (phase !== GamePhase.Playing || !ps || !hs) return new Set();
    if (ps.trick.complete) return new Set();
    if (playerModes[ps.turn] !== PlayerMode.Manual) return new Set();
    return forcedFollowIndicesOf(
      hs[ps.turn],
      ps.trick,
      trumpSuitRef.current,
      levelRank,
    );
  }

  // ---- 选中/取消 ----
  function toggleCard(index: number) {
    setSelectedIndices(prev => {
      const forced = currentForcedIndices();
      // 必出的牌始终算作已选，且点击不能取消
      const next = new Set(prev);
      for (const i of forced) next.add(i);
      if (next.has(index)) {
        if (forced.has(index)) return prev;
        next.delete(index);
      }
      else {
        // 埋底阶段：最多选择与底牌等量的牌
        if (phase === GamePhase.Burying && next.size >= BOTTOM_COUNT) return prev;
        // 出牌跟出阶段：选满首出张数后继续点新牌 = 队列，挤掉最早选中的一张（必出牌不可挤）
        if (phase === GamePhase.Playing) {
          const ps = playStateRef.current;
          if (ps && !isLeading(ps) && next.size >= ps.trick.leadCount) {
            return enqueueSelection(next, index, ps.trick.leadCount, forced) ?? prev;
          }
        }
        next.add(index);
      }
      return next;
    });
  }

  // ---- 切换玩家模式 ----
  function toggleMode(pos: PlayerPosition) {
    setAutoPaused(false);
    if (playerModes[pos] === PlayerMode.Auto) {
      setVisibility(prev => prev[pos] ? prev : { ...prev, [pos]: true });
    }
    setPlayerModes(prev => ({
      ...prev,
      [pos]: prev[pos] === PlayerMode.Manual ? PlayerMode.Auto : PlayerMode.Manual,
    }));
  }

  // ---- 切换牌面可见 ----
  function toggleVisibility(pos: PlayerPosition) {
    setVisibility(prev => ({
      ...prev,
      [pos]: !prev[pos],
    }));
  }

  // ---- 应用一次声明（南家点击 / AI 抢反） ----
  function applyDeclare(decl: Declaration) {
    const prev = bidStateRef.current;
    setBidState({ ...prev, current: decl, history: [...prev.history, decl] });
    // 报主所用的牌（仅用于写入出牌记录）
    const handNow = handsRef.current?.[decl.player] ?? [];
    const handFull = fullHandsRef.current?.[decl.player] ?? [];
    const byId = new Map<string, Card>();
    for (const card of [...handFull, ...handNow]) byId.set(card.id, card);
    const bidCards = decl.cardIds
      .map(id => byId.get(id))
      .filter((card): card is Card => card !== undefined);
    if (logRef.current) {
      logRef.current.trump = {
        suit: decl.suit,
        declaredBy: decl.player,
        strength: decl.strength as 1 | 2 | 3 | 4,
        cards: encodeCards(cardIdMapRef.current, bidCards),
        decidedBy: 'bid',
        atDealt: revealed * 4,
      };
    }
    if (phase === GamePhase.BiddingTrump) {
      setBidSeconds(seconds =>
        seconds < FIRST_BID_MIN_REMAINING_SECONDS
          ? FIRST_BID_MIN_REMAINING_SECONDS
          : seconds,
      );
    }
    setTrumpSuit(decl.suit);
    // 桌面中央的报主泡泡：只做提示，**不打断发牌**
    declareToastSeqRef.current += 1;
    setDeclareToast({
      seq: declareToastSeqRef.current,
      player: decl.player,
      action: prev.current ? '反主' : '亮主',
      suit: decl.suit,
      strength: decl.strength,
      count: decl.cardIds.length,
    });
    // 已有预定庄家（「下一局」预设）时，叫主只定主花色，**绝不动庄家**
    if (presetBankerRef.current === null) setBanker(decl.player);
  }

  // ---- 结束叫主 ----
  function finishBidding(state: BidState) {
    const presetBanker = presetBankerRef.current;
    if (state.current) {
      // 有人报主：以最终声明定主
      setTrumpSuit(state.current.suit);
      setBottomTrump(false);
      startBurying(presetBanker ?? state.current.player);
    }
    else {
      // 无人报主：逐张翻底牌定主（此后不可再反主）
      setFlipCount(0);
      setFlipping(true);
    }
  }

  // ---- 「不反主」：立即结束等待反主，以当前声明定主并进入埋底 ----
  function passBidding() {
    if (phase !== GamePhase.BiddingTrump) return;
    finishBidding(bidStateRef.current);
  }

  // ---- 进入埋底：庄家收走底牌（手牌 25 → 33），等待埋底 ----
  function startBurying(bankerPos: PlayerPosition) {
    setBanker(bankerPos);
    // 庄家确定后，本局级牌取庄家队的等级
    if (logRef.current) logRef.current.level = levels[teamOf(bankerPos)];
    setSelectedIndices(new Set());
    // 庄家收走 8 张底牌
    setHands(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        [bankerPos]: [...prev[bankerPos], ...bottomRef.current],
      };
    });
    setPhase(GamePhase.Burying);
  }

  // ---- 执行埋底：埋入的牌成为新底牌，庄家手牌回到 25 张 ----
  function applyBury(bankerPos: PlayerPosition, buried: Card[]) {
    const buriedIds = new Set(buried.map(c => c.id));
    setHands(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        [bankerPos]: prev[bankerPos].filter(c => !buriedIds.has(c.id)),
      };
    });
    bottomRef.current = buried;
    setBuriedCards(buried);
    if (logRef.current) {
      logRef.current.buried = {
        player: bankerPos,
        cards: encodeCards(cardIdMapRef.current, buried),
        points: countPoints(buried),
      };
    }
    setSelectedIndices(new Set());
    setAutoPaused(false);
    setPhase(GamePhase.Playing);
  }

  // ---- 手动庄家确认埋底 ----
  function confirmBury() {
    if (!banker || !hands) return;
    const flat = groupCardsForDisplay(hands[banker], trumpSuit, levelRank)
      .flatMap(g => g.cards);
    const buried = flat.filter((_, i) => selectedIndices.has(i));
    if (buried.length !== BOTTOM_COUNT) return;
    // 压入撤销点（埋底前的状态：庄家 33 张、底牌未变）
    pushSnapshot('bury', true, hands, playState, phase);
    applyBury(banker, buried);
  }

  // ---- 翻底牌动画：依次翻开，直到级牌或王 ----
  useEffect(() => {
    if (!flipping) return;
    const bottom = bottomRef.current;
    const dec = decisiveBottomIndex(bottom, levelRank);
    const stopAt = dec >= 0 ? dec + 1 : bottom.length;

    if (flipCount < stopAt) {
      const t = setTimeout(() => setFlipCount(c => c + 1), gameDelay(650));
      return () => clearTimeout(t);
    }

    // 翻完 → 记录翻牌顺序，无论有无级牌/王都等 3 秒再定主
    setFlipLog(bottom.slice(0, stopAt));
    const t = setTimeout(() => {
      const suit = determineTrumpFromBottom(bottom, levelRank);
      setTrumpSuit(suit);
      setBottomTrump(true);
      setFlipping(false);
      // 翻底定主：庄家仍取预定庄家（「下一局」）或发牌时已有的庄家（「重新发牌」），
      // 都没有（真正的首局）才退回东家
      const flipBanker = presetBankerRef.current
        ?? initialBankerRef.current
        ?? ALL_POSITIONS[0];
      const decisive = decisiveBottomIndex(bottom, levelRank);
      let trumpCard: Card | undefined = bottom[0];
      if (decisive >= 0) {
        trumpCard = bottom[decisive];
      }
      else {
        for (const card of bottom) {
          if (trumpCard === undefined || card.rank > trumpCard.rank) trumpCard = card;
        }
      }
      if (logRef.current) {
        logRef.current.trump = {
          suit,
          declaredBy: flipBanker,
          strength: null,
          cards: trumpCard
            ? encodeCards(cardIdMapRef.current, [trumpCard])
            : [],
          decidedBy: 'bottomFlip',
          atDealt: 100,
        };
      }
      setFlipTrumpCard(trumpCard ?? null);
      startBurying(flipBanker);
    }, gameDelay(3000));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipping, flipCount]);

  // ---- 叫主窗口：进入时重置倒计时 ----
  useEffect(() => {
    if (phase !== GamePhase.BiddingTrump) return;
    setBidSeconds(BID_WINDOW_SECONDS);
     
  }, [phase]);

  // ---- 叫主窗口：倒计时 tick ----
  useEffect(() => {
    if (phase !== GamePhase.BiddingTrump) return;
    if (bidSeconds <= 0) return;
    const t = setTimeout(() => setBidSeconds(s => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [phase, bidSeconds]);

  // ---- 叫主窗口结束 → 定主 ----
  useEffect(() => {
    if (phase !== GamePhase.BiddingTrump) return;
    if (bidSeconds > 0) return;
    finishBidding(bidStateRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, bidSeconds]);

  // ---- 托管玩家：AI 自动报主 ----
  // 发牌阶段按「当前已翻开的牌」评估，牌每翻一张都会重新评估；
  // 叫主阶段每次当前声明变化后重新评估，因此可以连续出现「亮主 → 反主 → 无主」。
  useEffect(() => {
    if (phase !== GamePhase.Dealing && phase !== GamePhase.BiddingTrump) return;
    if (flipping) return;
    const hs = handsRef.current;
    if (!hs) return;

    const current = bidState.current;
    // 同花色补强（自保）始终允许；换门 / 改无主是否允许由规则决定
    let chosen: Declaration | null = null;
    for (const pos of ALL_POSITIONS) {
      if (playerModes[pos] !== PlayerMode.Auto) continue;
      const decl = aiChooseDeclare(hs[pos], levelRank, current, pos, rules);
      if (decl && canOverride(decl, current, rules)) {
        chosen = decl;
        break;
      }
    }
    if (!chosen) return;

    const decl = chosen;
    // 发牌期间：直接亮主。若用延迟，下一次翻牌的 effect 会清掉定时器，导致永远报不出来。
    if (phase === GamePhase.Dealing) {
      if (canOverride(decl, bidStateRef.current.current, rules)) applyDeclare(decl);
      return;
    }

    const timer = setTimeout(() => {
      // 延迟期间可能已有南家 / 其他 AI 叫了更高的主
      if (!canOverride(decl, bidStateRef.current.current, rules)) return;
      applyDeclare(decl);
    }, gameDelay(800));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, bidState, playerModes, flipping, levelRank, hands, rules]);

  // ---- 托管庄家：AI 自动埋底 ----
  useEffect(() => {
    if (phase !== GamePhase.Burying) return;
    if (autoPaused) return;
    if (!banker) return;
    if (playerModes[banker] !== PlayerMode.Auto) return;

    const t = setTimeout(() => {
      const hs = handsRef.current;
      const hand = hs?.[banker];
      if (!hs || !hand) return;
      // 埋底分风格暂时固定为 0（正常）；后续再接入设置 UI
      const buried = aiChooseBury(
        hand,
        BOTTOM_COUNT,
        trumpSuitRef.current,
        levelRank,
        0,
        { partnerHand: hs[partnerOf(banker)] },
      );
      pushSnapshot('bury', false, hs, playStateRef.current, GamePhase.Burying);
      applyBury(banker, buried);
    }, gameDelay(900));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, banker, autoPaused, playerModes]);

  // ---- 出牌阶段：进入后由庄家领出 ----
  useEffect(() => {
    if (phase !== GamePhase.Playing) return;
    if (playState) return;
    setPlayState(createPlayState(banker ?? PlayerPosition.South));
     
  }, [phase, playState, banker]);

  /** 把一次已生效的出牌写入日志（以 applyPlay 后的实际牌为准） */
  function recordAppliedPlay(before: PlayState, after: PlayState) {
    const record = logRef.current;
    if (!record) return;
    const play = after.trick.plays[after.trick.plays.length - 1];
    if (!play) return;
    appendPlay(
      record,
      play.player,
      play.cards,
      trumpSuitRef.current,
      levelRank,
      isLeading(before),
      after.trick.throwAttempt,
      cardIdMapRef.current,
    );
  }

  /** 局末：把抠底与升级结算写入日志 */
  function finalizeRoundLog(state: PlayState) {
    const record = logRef.current;
    if (!record) return;
    if (state.bottom) {
      record.bottom = {
        taken: state.bottom.taken,
        winner: state.bottom.winner,
        tractorLength: state.bottom.tractorLength,
        multiplier: state.bottom.multiplier,
        cardPoints: state.bottom.bottomCardPoints,
        points: state.bottom.points,
      };
    }
    const settlement = settleLevel(state.defendingPoints, state.banker, levels);
    record.result = {
      defendingPoints: state.defendingPoints,
      bankerPoints: state.bankerPoints,
      levelChange: {
        upgradingTeam: settlement.upgradingTeam,
        side: settlement.side,
        steps: settlement.steps,
        switchBanker: settlement.switchBanker,
      },
      fromLevel: settlement.fromLevel,
      toLevel: settlement.toLevel,
      lapsGained: settlement.lapsGained,
      nextBanker: settlement.nextBanker,
    };
  }

  // ---- 托管玩家：AI 自动出牌 ----
  useEffect(() => {
    if (phase !== GamePhase.Playing) return;
    if (autoPaused) return;
    const ps = playState;
    if (!ps || ps.trick.complete) return;
    if (playerModes[ps.turn] !== PlayerMode.Auto) return;

    const t = setTimeout(() => {
      const cur = playStateRef.current;
      const hs = handsRef.current;
      if (!cur || !hs || cur.trick.complete) return;
      if (playerModes[cur.turn] !== PlayerMode.Auto) return;
      const cards = aiChoosePlay(cur, hs, trumpSuitRef.current, levelRank);
      if (cards.length === 0) return;
      // 自检：托管出牌必须合法（规则回归的早期预警）
      const chk = validatePlay(cur, hs[cur.turn], cards, trumpSuitRef.current, levelRank);
      if (!chk.ok) {
        console.warn('[AI] 非法出牌：', chk.reason, cards);
      }
      pushSnapshot('play', false, hs, cur, GamePhase.Playing);
      const res = applyPlay(hs, cur, cur.turn, cards, trumpSuitRef.current, levelRank);
      recordAppliedPlay(cur, res.state);
      const appliedPlay = res.state.trick.plays[res.state.trick.plays.length - 1];
      if (appliedPlay) animatePlayedCards(cur.turn, appliedPlay.cards);
      setHands(res.hands);
      setPlayState(res.state);
    }, gameDelay(800));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, playState, playerModes, autoPaused]);

  // ---- 四家出满 → 收墩，赢家继续领出 ----
  useEffect(() => {
    if (phase !== GamePhase.Playing) return;
    if (!playState?.trick.complete) return;

    let cancelled = false;
    const collectCurrentTrick = () => {
      if (cancelled) return;
      const cur = playStateRef.current;
      const hs = handsRef.current;
      if (!cur || !hs || !cur.trick.complete) return;
      const res = collectTrick(
        hs, cur, buriedCardsRef.current, trumpSuitRef.current, levelRank,
      );
      const collected = res.state.tricks[res.state.tricks.length - 1];
      if (logRef.current && collected?.winner) {
        closeLastTrick(
          logRef.current,
          collected.winner,
          collected.points,
          res.state.defendingPoints,
          res.state.bankerPoints,
        );
      }
      if (res.roundOver) finalizeRoundLog(res.state);
      setHands(res.hands);
      setPlayState(res.state);
      if (res.roundOver) setPhase(GamePhase.RoundEnd);
    };

    const t = setTimeout(() => {
      const cur = playStateRef.current;
      if (!cur || !cur.trick.complete) return;
      const winner = cur.trick.winner;
      if (winner) {
        const cards = cur.trick.plays.flatMap(play => play.cards);
        void animateTrickToWinner(cards, winner).then(collectCurrentTrick);
      }
      else {
        collectCurrentTrick();
      }
    }, gameDelay(1100));
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, playState]);

  // ---- 手动玩家确认出牌 ----
  function commitPlay() {
    if (!playState || !hands) return;
    const flat = groupCardsForDisplay(hands[playState.turn], trumpSuit, levelRank)
      .flatMap(g => g.cards);
    // 必出的牌与 UI 的自动选中一致：即使 state 里没有，也要计入本次出牌
    const chosen = new Set(selectedIndices);
    for (const i of forcedFollowIndicesOf(
      hands[playState.turn],
      playState.trick,
      trumpSuit,
      levelRank,
    )) {
      chosen.add(i);
    }
    const cards = flat.filter((_, i) => chosen.has(i));
    const v = validatePlay(playState, hands[playState.turn], cards, trumpSuit, levelRank);
    if (!v.ok) return;
    // 压入撤销点（玩家出牌前的状态）
    pushSnapshot('play', true, hands, playState, phase);
    const res = applyPlay(hands, playState, playState.turn, cards, trumpSuit, levelRank);
    recordAppliedPlay(playState, res.state);
    const appliedPlay = res.state.trick.plays[res.state.trick.plays.length - 1];
    if (appliedPlay) animatePlayedCards(playState.turn, appliedPlay.cards);
    if (playerModes[playState.turn] === PlayerMode.Manual) {
      setVisibility(prev => prev[playState.turn]
        ? prev
        : { ...prev, [playState.turn]: true });
    }
    setHands(res.hands);
    setPlayState(res.state);
    setSelectedIndices(new Set());
    setAutoPaused(false);
  }

  // ---- 提示：让 AI 选出建议的牌并选中（不打出 / 不确认） ----
  /** 把一手牌（Card[]）映射为 UI 选中下标（与 groupCardsForDisplay 顺序一致） */
  function indicesOfCards(hand: Card[], cards: Card[]): Set<number> {
    const ids = new Set(cards.map(c => c.id));
    const flat = groupCardsForDisplay(hand, trumpSuit, levelRank)
      .flatMap(g => g.cards);
    const result = new Set<number>();
    flat.forEach((card, index) => {
      if (ids.has(card.id)) result.add(index);
    });
    return result;
  }

  /** 出牌提示：用与托管完全相同的 AI 决策，只选中不出牌 */
  function hintPlay() {
    if (!playState || !hands) return;
    if (playerModes[playState.turn] !== PlayerMode.Manual) return;
    if (playState.trick.complete) return;
    const cards = aiChoosePlay(playState, hands, trumpSuit, levelRank);
    if (cards.length === 0) return;
    setSelectedIndices(indicesOfCards(hands[playState.turn], cards));
  }

  /** 埋底提示：用与托管埋底相同的 AI 决策，只选中不确认 */
  function hintBury() {
    if (!banker || !hands) return;
    if (playerModes[banker] !== PlayerMode.Manual) return;
    const cards = aiChooseBury(
      hands[banker],
      BOTTOM_COUNT,
      trumpSuit,
      levelRank,
      0,
      { partnerHand: hands[partnerOf(banker)] },
    );
    if (cards.length !== BOTTOM_COUNT) return;
    setSelectedIndices(indicesOfCards(hands[banker], cards));
  }

  /** 这个快照恢复后，轮到的是不是「非托管（手动）」玩家（埋底阶段看庄家） */
  function isManualTurnSnapshot(snap: UndoSnapshot): boolean {
    if (snap.phase === GamePhase.Playing && snap.playState !== null) {
      return playerModes[snap.playState.turn] === PlayerMode.Manual;
    }
    if (snap.phase === GamePhase.Burying && banker !== null) {
      return playerModes[banker] === PlayerMode.Manual;
    }
    return false;
  }

  /**
   * 撤销目标：回到「上一个非托管（手动）玩家」的决策点。
   *   1. 从 history 末尾向前找最近一个「恢复后由手动玩家行动」的快照 → 就是它；
   *   2. 本局还没轮到过手动玩家（如开局都是 AI 在动）：退到**出牌阶段起点**（第一次出牌之前）；
   *   3. 整局都没有手动玩家（全托管）：仍只退一步，方便「末墩之后 / 托管埋底之后」回看。
   * pauseAuto：恢复点仍由托管行动时需要暂停 AI，避免它立刻把撤销的动作重做。
   */
  function resolveUndo(): { idx: number; steps: number; pauseAuto: boolean } | null {
    if (history.length === 0) return null;
    for (let i = history.length - 1; i >= 0; i--) {
      if (isManualTurnSnapshot(history[i])) {
        return { idx: i, steps: history.length - i, pauseAuto: false };
      }
    }
    const hasManualSeat = ALL_POSITIONS.some(pos => playerModes[pos] === PlayerMode.Manual);
    if (hasManualSeat) {
      const firstPlay = history.findIndex(snap => snap.phase === GamePhase.Playing);
      if (firstPlay >= 0) {
        return { idx: firstPlay, steps: history.length - firstPlay, pauseAuto: true };
      }
    }
    const last = history.length - 1;
    return { idx: last, steps: 1, pauseAuto: true };
  }

  const undoTarget = resolveUndo();
  /** 将被撤回的最后一个动作（出牌 / 埋底），只用于按钮提示 */
  const undoKind = history[history.length - 1]?.kind === 'bury' ? '埋底' : '出牌';
  const undoTitle = !undoTarget
    ? '暂无可撤销的操作'
    : undoTarget.pauseAuto
      ? `撤销${undoKind} ${undoTarget.steps} 步：本局还没有你的操作，退到上一手 / 出牌开始（托管将暂停）`
      : `撤销${undoKind} ${undoTarget.steps} 步，回到上一次非托管玩家的操作之前`;

  // ---- 撤销：回到「上一个非托管（手动）玩家」的决策点（见 resolveUndo） ----
  function undo() {
    if (!undoTarget) return;
    const snap = history[undoTarget.idx];
    if (!snap) return;
    setHistory(prev => prev.slice(0, undoTarget.idx));
    setHands(snap.hands);
    setPlayState(snap.playState);
    setPhase(snap.phase);
    setBuriedCards(snap.buriedCards);
    bottomRef.current = snap.bottom;
    setSelectedIndices(new Set());
    if (logRef.current) {
      truncateRecord(
        logRef.current,
        snap.logTricks,
        snap.logLastPlays,
        snap.phase === GamePhase.Burying,
      );
    }
    setAutoPaused(undoTarget.pauseAuto);
  }

  // ---- 离开 / 刷新页面时弹窗确认 ----
  // 浏览器只显示自带的通用提示文案（无法自定义内容）；
  // 需同时 preventDefault 并设置 returnValue，旧版浏览器只看 returnValue。
  useEffect(() => {
    // 还没开始游戏（开始界面）时不需要阻拦刷新：没有任何进度会丢
    if (!started) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [started]);

  // ---- 「查看种子」：复制种子到剪贴板（非安全上下文回退 execCommand） ----
  async function copySeed() {
    if (dealSeed === null) return;
    const text = String(dealSeed);
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    }
    catch {
      // 权限被拒 / 非安全上下文：走下面的回退
    }
    if (!done) {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
      }
      finally {
        area.remove();
      }
    }
    setSeedCopied(true);
    window.setTimeout(() => setSeedCopied(false), 1600);
  }

  // ---- 顶部菜单栏（开始界面与对局中共用） ----
  // 还没开局时（开始界面）菜单仍保留：可开新局 / 导入局面 / 看规则 / 调速度；
  // 依赖「本局已发牌」的项（重新发牌 / 导出局面 / 出牌记录 / 记牌器）由 hasActiveRound 置灰。
  const menuBar = (
    <MenuBar
      onNewGame={() => {
        setDraftRules(rules);
        setDraftStartLevel(startLevel);
        setDraftSeedMode('random');
        setDraftSeedInput(dealSeed ?? '');
        setDraftBankerMode('bid');
        setConfirmNewGame(true);
      }}
      onRedeal={openRedealDialog}
      onViewRules={() => setShowRules(true)}
      onViewPlayLog={() => openPlayLog('plays')}
      onExportState={() => setStateExportOpen(true)}
      onImportState={() => setStateImportOpen(true)}
      onViewTracker={() => setShowTracker(true)}
      onViewSeed={() => {
        setSeedCopied(false);
        setShowSeed(true);
      }}
      gameSpeed={gameSpeed}
      onChangeSpeed={setGameSpeed}
      rightClickConfirm={rightClickConfirm}
      onChangeRightClick={setRightClickConfirm}
      hasActiveRound={started}
    />
  );

  // ---- 开始界面内容（载入页面后先不开始新游戏，等玩家点「开始游戏」） ----
  // 注意：它渲染在主页面的 `.app` 里（菜单栏与各种弹窗始终可用）。
  const startScreen = (
    <div className="start-screen">
      <div className="start-screen__title">
        升级
      </div>
      <div className="start-screen__subtitle">
        拖拉机 · 80 分 · 四人两副牌
      </div>
      <button
        type="button"
        className="start-screen__button"
        onClick={() => startNewGame()}
      >
        开始游戏
      </button>
      <div className="start-screen__hint">
        点击开始后由叫主定庄，双方从打 {RANK_NAME[startLevel]} 起打。
      </div>
      <div className="start-screen__hint start-screen__hint--dim">
        起始等级可在开始后通过「游戏 → 新的一局」调整。
      </div>
    </div>
  );

  // ---- 渲染 ----
  if (started && !hands) return null;

  /** 渲染期手牌：开始界面（未发牌）时按空手牌处理 */
  const shownHands = hands ?? EMPTY_HANDS;

  const isBidding = phase === GamePhase.BiddingTrump;
  const isDealing = phase === GamePhase.Dealing;
  const isBurying = phase === GamePhase.Burying;
  const isPlaying = phase === GamePhase.Playing;
  const isRoundEnd = phase === GamePhase.RoundEnd;

  // 本局等级结算（含周目：升过 A → 周目 +1、级牌从 2 重新开始并累加剩余级数）
  const levelSettlement = isRoundEnd && playState && banker
    ? settleLevel(playState.defendingPoints, banker, levels)
    : null;

  // ---- 下一局：应用升级结果（新级牌 / 新庄家 / 周目）后重新发牌 ----
  // 该局打「新庄家方」的级牌（两队等级可不同）。
  function startNextRound() {
    if (!levelSettlement) return;
    const team = levelSettlement.upgradingTeam;
    setLevels(prev => ({
      ...prev,
      [team]: levelSettlement.toLevel,
    }));
    if (levelSettlement.lapUp) {
      setLaps(prev => ({
        ...prev,
        [team]: prev[team] + levelSettlement.lapsGained,
      }));
    }
    dealRound(levelSettlement.nextBanker);
  }

  // ---- 出牌记录：展示 / 导出 ----
  function currentPlayLog() {
    return buildPlayLog({
      gameId: gameIdRef.current,
      rules,
      startLevel,
      record: logRef.current,
    });
  }

  function serializeLog(format: 'json' | 'jsonc'): string {
    return serializePlayLog(currentPlayLog(), format);
  }

  function exportLog(format: 'json' | 'jsonc') {
    const blob = new Blob([serializeLog(format)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${gameIdRef.current || 'shengji'}.${
      format === 'jsonc' ? 'jsonc' : 'json'
    }`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function openPlayLog(mode: 'plays' | 'full') {
    setPlayLogMode(mode);
    setPlayLogOpen(true);
  }

  function serializeState(format: 'json' | 'jsonc'): string {
    const dealtHands = phase === GamePhase.Dealing
      ? fullHandsRef.current
      : hands ?? fullHandsRef.current;
    const currentHands = dealtHands ?? EMPTY_HANDS;
    const isTrumpUndecided = phase === GamePhase.Dealing
      || phase === GamePhase.BiddingTrump;
    // 导出全部使用 ASCII 键 / 值（方位代码、队伍代码、花色代码），导入端同时兼容旧中文格式
    const state = buildStateSnapshot({
      phase,
      levels,
      laps,
      banker,
      trumpSuit,
      trumpDecided: !isTrumpUndecided,
      defendingPoints: playState?.defendingPoints ?? 0,
      bankerEscapePoints: playState?.bankerPoints ?? 0,
      bottomCards: buriedCards.length > 0 ? buriedCards : originalBottomRef.current,
      hands: currentHands,
      currentTrick: playState
        ? {
            leader: playState.trick.leadPlayer,
            plays: playState.trick.plays.map(play => ({
              player: play.player,
              cards: play.cards,
            })),
            turn: playState.trick.complete ? null : playState.turn,
          }
        : null,
      cardIdMap: cardIdMapRef.current,
    });
    return format === 'jsonc'
      ? toJsonc(state)
      : `${JSON.stringify(state, null, 2)}\n`;
  }

  function applyImportedState(state: ParsedGameState) {
    importedStateRef.current = state;
    setStarted(true);
    presetBankerRef.current = state.banker;
    initialBankerRef.current = state.banker;
    fullHandsRef.current = null;
    bottomRef.current = state.bottomCards;
    originalBottomRef.current = state.bottomCards;
    cardIdMapRef.current = state.cardIdMap;
    gameIdRef.current = `G-import-${Math.random().toString(36).slice(2, 8)}`;
    // 导入局面只有牌面快照，没有种子
    seedRef.current = null;
    setDealSeed(null);

    const levelRankForRound = state.levels[teamOf(state.banker)];
    const record = createRoundRecord({
      level: levelRankForRound,
      playerModes: { ...playerModes },
      deal: {
        mode: 'shuffle',
        hands: {
          E: encodeCards(state.cardIdMap, state.hands.E),
          N: encodeCards(state.cardIdMap, state.hands.N),
          W: encodeCards(state.cardIdMap, state.hands.W),
          S: encodeCards(state.cardIdMap, state.hands.S),
        },
        bottom: encodeCards(state.cardIdMap, state.bottomCards),
      },
    });
    const firstPlay = state.playState.trick.plays[0];
    if (firstPlay) {
      state.playState.trick.plays.forEach((play, index) => {
        appendPlay(
          record,
          play.player,
          play.cards,
          state.trumpSuit,
          levelRankForRound,
          index === 0,
          [],
          state.cardIdMap,
        );
      });
    }
    logRef.current = record;

    setLevels(state.levels);
    setLaps(state.laps);
    setBanker(state.banker);
    setTrumpSuit(state.trumpSuit);
    setHands(state.hands);
    setBuriedCards(state.bottomCards);
    setPlayState(state.playState);
    setPhase(GamePhase.Playing);
    setSelectedIndices(new Set());
    setHistory([]);
    setAutoPaused(false);
    setRevealed(0);
    setDeclareToast(null);
    setBottomTrump(false);
    setBidSeconds(BID_WINDOW_SECONDS);
    setFlipping(false);
    setFlipCount(0);
    setFlipLog([]);
    setFlipTrumpCard(null);
    setShowFlipLog(false);
    setBidState(createBidState(0));
    setPlayLogOpen(false);
    setStateImportOpen(false);
    setPendingImportedState(null);
    setConfirmStateImport(false);
  }

  function exportState(format: 'json' | 'jsonc') {
    const blob = new Blob([serializeState(format)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${gameIdRef.current || 'shengji'}-state.${
      format === 'jsonc' ? 'jsonc' : 'json'
    }`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  // 南家报主栏：发牌/叫主阶段显示（仅南家为手动时），窗口内始终可操作
  const southManual = playerModes[PlayerPosition.South] === PlayerMode.Manual;
  const showBar = southManual && (isDealing || (isBidding && !flipping));
  const barCanAct = !flipping && (isDealing || isBidding);

  /** 被后来的声明盖过的报主记录（含被反主 / 被自己补强），按发生顺序 */
  const earlierDeclarations = bidState.current
    ? bidState.history.filter(decl => decl !== bidState.current)
    : bidState.history;
  /** 面板高度有限：只展示最近 4 条更早的记录（完整记录仍保留在 bidState.history） */
  const shownEarlierDeclarations = earlierDeclarations.slice(-4);
  const hiddenEarlierDeclarationCount =
    earlierDeclarations.length - shownEarlierDeclarations.length;

  /** 报主栏（每家在各自位置）：该家为手动、发牌/叫主阶段（翻底时不可报）才显示 */
  function renderBiddingBar(position: PlayerPosition, vertical = false) {
    if (playerModes[position] !== PlayerMode.Manual) return null;
    if (isBurying || !(isDealing || (isBidding && !flipping))) return null;
    return (
      <BiddingBar
        player={position}
        hand={shownHands[position]}
        levelRank={levelRank}
        current={bidState.current}
        canAct={barCanAct}
        rules={rules}
        vertical={vertical}
        onBid={applyDeclare}
        // 「不反主」是全局动作，只放在南家栏上（避免同时出现四个）
        onPass={position === PlayerPosition.South
          && isBidding && !flipping && bidState.current !== null
          ? passBidding
          : undefined}
      />
    );
  }

  // 埋底：显示庄家手牌（南家为庄家时即南家手牌）
  const bankerIsAuto = banker !== null && playerModes[banker] === PlayerMode.Auto;
  const buryingManualBanker = isBurying && banker !== null && !bankerIsAuto;
  const bottomOriginIds = buryingManualBanker
    ? new Set(bottomRef.current.map(card => card.id))
    : undefined;

  // 出牌时南家手牌留在底部，其他玩家在各自方位操作手牌
  const playingTurn = playState?.turn ?? null;
  const turnIsManual = isPlaying && playingTurn !== null
    && playerModes[playingTurn] === PlayerMode.Manual;

  // ---- 出牌栏占位 ----
  // 牌桌高度必须恒定：否则「撤销 / 查看底牌 / 显示上轮」会随出牌栏出现或消失上下跳动。
  // 北家 / 南家的出牌栏都放在底部同一行（同一时刻只有一家轮到），并始终占位；
  // 西家 / 东家的出牌栏在各自侧栏里，不参与牌桌高度。
  const reservePlayBarRow = isPlaying;
  const showBottomPlayBar = turnIsManual && playingTurn === PlayerPosition.South;

  const handForDisplay = shownHands.S;

  const canSelectHand = (
    (isBurying && banker === PlayerPosition.South && !bankerIsAuto)
    || (turnIsManual && playingTurn === PlayerPosition.South)
  );

  const canSelectPosition = (position: PlayerPosition) =>
    (buryingManualBanker && banker === position)
    || (turnIsManual && playingTurn === position);

  const buryFlat = isBurying
    ? groupCardsForDisplay(
      banker ? shownHands[banker] : [],
      trumpSuit,
      levelRank,
    ).flatMap(g => g.cards)
    : [];
  const selectedBuriedPoints = countPoints(
    buryFlat.filter((_, i) => selectedIndices.has(i)),
  );

  // 出牌：已选牌（含自动选中的必出牌）+ 合法性
  const playFlat = isPlaying
    ? groupCardsForDisplay(
      playState && playingTurn ? shownHands[playingTurn] : [],
      trumpSuit,
      levelRank,
    ).flatMap(g => g.cards)
    : [];
  const forcedPlayIndices = isPlaying && playState && turnIsManual
    && !playState.trick.complete
    ? forcedFollowIndicesOf(shownHands[playState.turn], playState.trick, trumpSuit, levelRank)
    : new Set<number>();
  const effectiveSelectedIndices = forcedPlayIndices.size === 0
    ? selectedIndices
    : new Set([...selectedIndices, ...forcedPlayIndices]);
  const selectedPlayCards = playFlat.filter((_, i) => effectiveSelectedIndices.has(i));
  const playValidation = isPlaying && playState
    ? validatePlay(playState, shownHands[playState.turn], selectedPlayCards, trumpSuit, levelRank)
    : null;
  const selectedCanBeatCurrent = playValidation?.ok && playState
    ? canBeatCurrentPlay(playState, selectedPlayCards, trumpSuit, levelRank)
    : null;
  /** 本墩当前最大者是否为自己的对家（打不过队友时不必红色警示） */
  const beatLeaderIsPartner = (() => {
    if (!playState) return false;
    const leader = currentTrickLeader(playState.trick, trumpSuit, levelRank);
    if (leader === null || leader === playState.turn) return false;
    return teamOf(leader) === teamOf(playState.turn);
  })();

  /** 是否有可撤销的玩家操作 */
  const canUndo = undoTarget !== null;

  // 本局主牌颜色：无主用紫色（与牌面一致），其余按花色
  const trumpTextColor = trumpSuit === null
    ? TRUMP_TEXT_COLORS[Suit.Joker]
    : TRUMP_TEXT_COLORS[trumpSuit];

  function renderPlayBar(compact = false) {
    if (!turnIsManual || !playingTurn || !playState) return null;
    return (
      <PlayBar
        player={playingTurn}
        isLeading={isLeading(playState)}
        requiredCount={isLeading(playState) ? null : playState.trick.leadCount}
        selectedCount={effectiveSelectedIndices.size}
        reason={selectedPlayCards.length > 0 ? (playValidation?.reason ?? null) : null}
        onPlay={commitPlay}
        onClear={() => setSelectedIndices(new Set())}
        onHint={hintPlay}
        compact={compact}
        canBeatCurrent={selectedCanBeatCurrent}
        leaderIsPartner={beatLeaderIsPartner}
      />
    );
  }

  // 各家报主栏（该家为手动且处于发牌/叫主阶段时才非 null）；东/西家竖排
  const northBidBar = renderBiddingBar(PlayerPosition.North);
  const westBidBar = renderBiddingBar(PlayerPosition.West, true);
  const eastBidBar = renderBiddingBar(PlayerPosition.East, true);
  // 北家出牌栏：放在北家手牌旁边（不再与南家共用底部那一行）；尺寸与南家一致
  const northPlayBar = playingTurn === PlayerPosition.North
    ? renderPlayBar()
    : null;

  /**
   * 增强鼠标右键：右键 = 点「出牌 / 埋底」。
   * 开关打开时屏蔽浏览器右键菜单（弹窗里也只屏蔽，不触发动作）；
   * 只在「轮到自己 / 自己埋底」时生效，其余时候右键什么也不做。
   */
  function handleContextMenu(event: React.MouseEvent<HTMLDivElement>) {
    if (!rightClickConfirm) return;
    event.preventDefault();
    const target = event.target;
    if (target instanceof Element && target.closest('.dialog-overlay, .log-overlay')) {
      return;
    }
    if (turnIsManual && playState && !playState.trick.complete) {
      commitPlay();
      return;
    }
    if (buryingManualBanker) confirmBury();
  }

  return (
    <div
      className="app"
      style={uiScaleStyle}
      onContextMenu={handleContextMenu}
    >
      {/* ---- 顶部菜单栏 ---- */}
      {menuBar}

      {/* ---- 未开局：开始界面（菜单栏保留在顶部） ---- */}
      {!started && startScreen}

      {/* ---- 对局界面：发牌后才渲染（开始界面不显示等级面板 / 牌桌） ---- */}
      {started && (
        <>
      {/* ---- 左上角：双方等级（打几 / 级牌） ---- */}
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
                  ? 'level-panel__row level-panel__row--current'
                  : 'level-panel__row'}
              >
                <span className="level-panel__team">
                  {TEAM_NAME_ZH[team]}
                </span>
                <span className={isCurrent
                  ? 'level-panel__level level-panel__level--current'
                  : 'level-panel__level'}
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
                    ? 'level-panel__trump-suit level-panel__trump-suit--text'
                    : 'level-panel__trump-suit'}
                  style={cssVars({ '--trump-color': trumpTextColor })}
                >
                  {trumpOfDeclaration(bidState.current)}
                </b>
                <span className="level-panel__trump-count">
                  {bidState.current.cardIds.length} 张
                </span>
              </>
            )
            : bottomTrump
              ? (
                <>
                  <b
                    className={trumpSuit === null
                      ? 'level-panel__trump-suit level-panel__trump-suit--text'
                      : 'level-panel__trump-suit'}
                    style={cssVars({ '--trump-color': trumpTextColor })}
                  >
                    {trumpOfBottomFlip(trumpSuit, flipTrumpCard)}
                  </b>
                  <span
                    onClick={() => setShowFlipLog(v => !v)}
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
                      ? 'level-panel__bid-suit level-panel__bid-suit--text'
                      : 'level-panel__bid-suit'}
                    style={cssVars({
                      '--trump-color': TRUMP_TEXT_COLORS[decl.suit ?? Suit.Joker],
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
            ? 'level-panel__banker level-panel__banker--set'
            : 'level-panel__banker'}
          >
            {banker ? `${POSITION_NAME_ZH[banker]}家` : '—'}
          </b>
        </div>
        </div>

      </div>

      {/* ---- 右上角：比分 / 断门（放在北家手牌右侧的空白处，避免压住手牌） ---- */}
      {playState && (
        <div className="level-panel level-panel--right">
          <div className="level-panel__col level-panel__col--stats">
            {/* 得分 / 逃分（出牌阶段起显示） */}
            <div className="level-panel__scores">
              {/* 庄家逃分（次要）/ 闲家得分（重点：字号大、颜色随分值渐变） */}
              <div className="level-panel__score-line">
                <span className="level-panel__score-label">庄家逃分</span>
                <b className="level-panel__score-value">
                  {playState.bankerPoints}
                </b>
              </div>
              <div className="level-panel__score-line">
                <span className="level-panel__score-label">闲家得分</span>
                <b
                  className="level-panel__score-value level-panel__score-value--defending"
                  style={cssVars({
                    '--score-color': defendingScoreColor(playState.defendingPoints),
                  })}
                >
                  {playState.defendingPoints}
                </b>
                <span className="level-panel__score-max">/80</span>
              </div>
            </div>

            {/* 断门：按出牌推断（算牌），任一家断门即列出 */}
            {voids && (
              <div className="level-panel__row level-panel__row--section">
                <span className="level-panel__label">断门</span>
                <div className="level-panel__voids">
                  {ALL_POSITIONS.filter(pos => voids[pos].length > 0).map(pos => (
                    <div key={pos} className="level-panel__void-row">
                      <span className="level-panel__void-seat">
                        {POSITION_NAME_ZH[pos]}家
                      </span>
                      {voids[pos].map(door => (
                        <span
                          key={door}
                          className="level-panel__void-door"
                          style={cssVars({ '--void-color': VOID_DOOR_COLOR[door] })}
                        >
                          {voidDoorLabel(door)}
                        </span>
                      ))}
                    </div>
                  ))}
                  {ALL_POSITIONS.every(pos => voids[pos].length === 0) && (
                    <span className="level-panel__void-none">暂无</span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---- 顶部：北家 ---- */}
      <div className="stage">
        <div className="stage__line">
        <OpponentHand
          position={PlayerPosition.North}
          cards={shownHands.N}
          levelRank={levelRank}
          trumpSuit={trumpSuit}
          faceUp={visibility.N}
          showToggle={true}
          onToggleVisibility={() => toggleVisibility(PlayerPosition.North)}
          playerMode={playerModes[PlayerPosition.North]}
          onToggleMode={() => toggleMode(PlayerPosition.North)}
          sourceCardIds={buryingManualBanker && banker === PlayerPosition.North
            ? bottomOriginIds
            : undefined}
          selectedIndices={canSelectPosition(PlayerPosition.North)
            ? effectiveSelectedIndices
            : undefined}
          onToggleCard={canSelectPosition(PlayerPosition.North)
            ? toggleCard
            : undefined}
        />
        </div>
        {/* 北家报主栏：放在手牌下方（浮层，不占布局，与手牌张数无关） */}
        {northBidBar && (
          <div className="stage__under">
            {northBidBar}
          </div>
        )}
        {/* 北家出牌栏：放在北家手牌下方（手牌翻开后很宽，没法并排） */}
        {northPlayBar && (
          <div className="stage__under">
            {northPlayBar}
          </div>
        )}
      </div>

      {/* ---- 中部：西家 + 牌桌 + 东家 ---- */}
      <div className="table">
        {/* 西家 */}
        <div className="table__west">
          <div className={northBidBar && visibility.W
            ? 'side-line side-line--below-bid'
            : 'side-line'}
          >
          {/* 报主栏放在最外侧（牌桌左沿）：位置不随手牌宽窄变化 */}
          {westBidBar}
          <OpponentHand
            position={PlayerPosition.West}
            cards={shownHands.W}
            levelRank={levelRank}
            trumpSuit={trumpSuit}
            faceUp={visibility.W}
            showToggle={true}
            onToggleVisibility={() => toggleVisibility(PlayerPosition.West)}
            playerMode={playerModes[PlayerPosition.West]}
            onToggleMode={() => toggleMode(PlayerPosition.West)}
            sourceCardIds={buryingManualBanker && banker === PlayerPosition.West
              ? bottomOriginIds
              : undefined}
            selectedIndices={canSelectPosition(PlayerPosition.West)
              ? effectiveSelectedIndices
              : undefined}
            onToggleCard={canSelectPosition(PlayerPosition.West)
              ? toggleCard
              : undefined}
          />
          </div>
          {playingTurn === PlayerPosition.West && (
            <div className="table__west-playbar">
              {renderPlayBar(true)}
            </div>
          )}
        </div>

        {/* 牌桌中心 */}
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
                  ? 'declare-bubble__trump declare-bubble__trump--text'
                  : 'declare-bubble__trump'}
                style={cssVars({
                  '--trump-color': TRUMP_TEXT_COLORS[declareToast.suit ?? Suit.Joker],
                })}
              >
                {declareToast.suit === null
                  ? (declareToast.strength === BidStrength.BigJokerPair
                    ? '无主·大王'
                    : '无主·小王')
                  : SUIT_SYMBOL[declareToast.suit]}
              </b>
              <span className="declare-bubble__count">
                {declareToast.count} 张
              </span>
            </div>
          )}

          {/* 游戏标题（出牌阶段让位给出牌区；北家报主栏浮在手牌下方时会盖住标题，直接不渲染） */}
          {!isPlaying && !isRoundEnd && !northBidBar && (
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
          {(isDealing || isBidding || isBurying || autoPaused) && (
            <div className={isPlaying ? 'phase-hint phase-hint--floating' : 'phase-hint'}>
              {isDealing && (
                <div>
                  发牌中… 可抢亮
                  {bidState.current && (
                    <span className="phase-hint__inline">
                      · 当前主牌：{trumpOfDeclaration(bidState.current)}
                      （{POSITION_NAME_ZH[bidState.current.player]}）
                    </span>
                  )}
                </div>
              )}
              {isBidding && (
                <div>
                  {flipping
                    ? '翻底牌定主…'
                    : (
                      <>
                        叫主倒计时 <b className="phase-hint__gold">{bidSeconds}</b> 秒
                        {bidState.current
                          ? (
                            <span className="phase-hint__detail">
                              （当前 {POSITION_NAME_ZH[bidState.current.player]}家：
                              {trumpOfDeclaration(bidState.current)}
                              {' '}{bidState.current.suit === null
                                ? ''
                                : bidState.current.strength === BidStrength.Pair
                                  ? '反主'
                                  : '亮主'}）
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
                  {bankerIsAuto
                    ? autoPaused
                      ? '庄家托管（已暂停，点「继续托管」恢复）'
                      : '庄家托管，自动埋底中…'
                    : `请选 ${BOTTOM_COUNT} 张埋入底牌（已选 ${selectedIndices.size} 张）`}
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
              onViewPlayLog={() => openPlayLog('full')}
              onViewInitialHands={fullHandsRef.current
                ? () => setInitialHandsOpen(true)
                : undefined}
              onNextRound={startNextRound}
            />
          )}

          {/* 翻底牌逐张展示 */}
          {flipping && (
            <div className="flip-strip">
              {bottomRef.current.slice(0, flipCount).map(c => (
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
          <div className="action-row">
            <BottomReveal cards={buriedCards} />
            <button
              className="undo-button"
              onClick={undo}
              disabled={!canUndo}
              title={undoTitle}
            >
              ↩ 撤销{canUndo ? `（${undoTarget.steps}）` : ''}
            </button>
            {autoPaused && (
              <button
                className="resume-button"
                onClick={() => setAutoPaused(false)}
                title="恢复托管：让 AI 继续自动埋底 / 出牌"
              >
                ▶ 继续托管
              </button>
            )}
          </div>

        </div>

        {/* 东家 */}
        <div className="table__east">
          <div className={northBidBar && visibility.E
            ? 'side-line side-line--below-bid'
            : 'side-line'}
          >
          <OpponentHand
            position={PlayerPosition.East}
            cards={shownHands.E}
            levelRank={levelRank}
            trumpSuit={trumpSuit}
            faceUp={visibility.E}
            showToggle={true}
            onToggleVisibility={() => toggleVisibility(PlayerPosition.East)}
            playerMode={playerModes[PlayerPosition.East]}
            onToggleMode={() => toggleMode(PlayerPosition.East)}
            sourceCardIds={buryingManualBanker && banker === PlayerPosition.East
              ? bottomOriginIds
              : undefined}
            selectedIndices={canSelectPosition(PlayerPosition.East)
              ? effectiveSelectedIndices
              : undefined}
            onToggleCard={canSelectPosition(PlayerPosition.East)
              ? toggleCard
              : undefined}
          />
          {eastBidBar}
          </div>
          {playingTurn === PlayerPosition.East && (
            <div className="table__east-playbar">
              {renderPlayBar(true)}
            </div>
          )}
        </div>
      </div>

      {/* ---- 底部：南家（玩家）/ 庄家埋底 ---- */}
      <div className="bottom-area">
        <div className="bottom-header">
          <div className="bottom-header__left">
            <span className="bottom-title">
              {isBurying && banker === PlayerPosition.South
                ? `庄家（${POSITION_NAME_ZH[banker]}家）埋底`
                : '南家（你）'}
            </span>
            <PlayerModeButton
              position={PlayerPosition.South}
              mode={playerModes[PlayerPosition.South]}
              onToggle={() => toggleMode(PlayerPosition.South)}
            />
          </div>
          <span className="bottom-count">
            {handForDisplay.length} 张
          </span>
        </div>

        {/* 埋底控制栏 */}
        {isBurying && banker && (
          <div className="center-row center-row--spaced">
            <BottomCards
              banker={banker}
              auto={bankerIsAuto}
              paused={autoPaused}
              selectedCount={selectedIndices.size}
              requiredCount={BOTTOM_COUNT}
              buriedPoints={selectedBuriedPoints}
              onConfirm={confirmBury}
              onClear={() => setSelectedIndices(new Set())}
              onHint={hintBury}
            />
          </div>
        )}

        {/* 出牌控制栏（南家）：始终占位（牌桌高度不随轮次变化） */}
        {reservePlayBarRow && playState && (
          <div className="center-row center-row--spaced center-row--playbar">
            {showBottomPlayBar && renderPlayBar()}
          </div>
        )}

        {/* 南家报主栏（发牌/叫主阶段） */}
        <div className="center-row">
          {!isBurying && showBar && renderBiddingBar(PlayerPosition.South)}
          {/* 南家非手动时不显示报主栏：给出原因（否则容易以为「报主框消失了」） */}
          {!isBurying && !showBar && !southManual && (isDealing || isBidding) && (
            <div className="bid-placeholder">
              南家当前为托管，AI 将自动参与亮主
            </div>
          )}
        </div>

        <div className="hand-row" data-player-hand={PlayerPosition.South}>
          {isBurying && bankerIsAuto ? (
            <div className="auto-bury">
              {autoPaused
                ? '⏸ 托管已暂停（点「继续托管」或把庄家切为手动）'
                : `🤖 ${banker ? `${POSITION_NAME_ZH[banker]}家` : ''}托管埋底中…`}
            </div>
          ) : (
            <PlayerHand
              groups={groupCardsForDisplay(handForDisplay, trumpSuit, levelRank)}
              trumpSuit={trumpSuit}
              levelRank={levelRank}
              selectedIndices={canSelectHand ? effectiveSelectedIndices : undefined}
              onToggleCard={canSelectHand ? toggleCard : undefined}
              sourceCardIds={buryingManualBanker && banker === PlayerPosition.South
                ? bottomOriginIds
                : undefined}
            />
          )}
        </div>
      </div>

      {/* 甩牌被拦：只告知出牌者「被拦了」，不透露是谁 / 哪些牌 / 对方持有什么 */}
      {isPlaying && playState?.trick.throwBlocked && (
        <div className="throw-blocked">
          ⛔ 甩牌被拦了，已自动出小
        </div>
      )}

        </>
      )}

      {/* 以下弹窗 / 对话框两种界态都要渲染（开始界面也能「新的一局」「导入局面」等） */}
      {/* 出牌记录：菜单「查看」= 仅出牌；结算 = 完整日志 + 导出 */}
      <PlayLogDialog
        open={playLogOpen}
        mode={playLogMode}
        record={logRef.current}
        banker={banker}
        serialize={serializeLog}
        onExport={exportLog}
        onClose={() => setPlayLogOpen(false)}
      />

      <StateExportDialog
        open={stateExportOpen}
        serialize={serializeState}
        onExport={exportState}
        onClose={() => setStateExportOpen(false)}
      />

      <StateImportDialog
        open={stateImportOpen}
        onImportReady={state => {
          setPendingImportedState(state);
          setStateImportOpen(false);
          setConfirmStateImport(true);
        }}
        onClose={() => setStateImportOpen(false)}
      />

      {/* 四家初始手牌（结算里点「🃏 初始手牌」打开）：可切换埋底前 / 埋底后 */}
      <InitialHandsDialog
        open={initialHandsOpen}
        hands={fullHandsRef.current}
        bottomCards={originalBottomRef.current}
        buriedCards={buriedCards}
        banker={banker}
        trumpSuit={trumpSuit}
        levelRank={levelRank}
        onClose={() => setInitialHandsOpen(false)}
      />

      <ConfirmDialog
        open={confirmStateImport}
        title="导入局面？"
        description="导入会终止当前对局并替换为粘贴的局面。当前进度无法恢复，确定继续吗？"
        confirmLabel="导入局面"
        cancelLabel="取消"
        danger={true}
        onConfirm={() => {
          if (pendingImportedState) applyImportedState(pendingImportedState);
          else setConfirmStateImport(false);
        }}
        onCancel={() => {
          setConfirmStateImport(false);
          setPendingImportedState(null);
        }}
      />

      {/* 记牌器：按门统计已出 / 剩余（按视角排除本家手牌） */}
      <CardTrackerDialog
        open={showTracker}
        plays={playedPlaysOf(playState)}
        hands={hands ?? EMPTY_HANDS}
        trumpSuit={trumpSuit}
        levelRank={levelRank}
        onClose={() => setShowTracker(false)}
      />

      {/* 自定义规则（只读）：说明「新的一局」里的可选规则 */}
      <ConfirmDialog
        open={showRules}
        title="自定义规则"
        description={"以下选项可在「游戏 → 新的一局」中设置，此处仅作说明（只读）。"}
        width={420}
        confirmLabel="知道了"
        hideCancel={true}
        onConfirm={() => setShowRules(false)}
        onCancel={() => setShowRules(false)}
      >
        <div className="rules-dialog__list">
          {[{
            name: '初始等级',
            value: `打 ${RANK_NAME[startLevel]}`,
            desc: '新开一局时南北与东西双方都从这个级牌开始打，可选 2 – A，默认打 2。'
              + '只决定「新的一局」的起点，之后按升级结果继续。',
          }, {
            name: '允许反自己亮的主',
            value: rules.allowSelfOverride ? '开启' : '关闭',
            desc: '默认关闭：只能反别人亮的主。开启后可以用更强的报品压掉自己亮的主。'
              + '同一报品内的补强（单张 → 对子、对子 → 对王）始终允许，不受此开关影响。',
          }].map(item => (
            <div key={item.name}>
              <div className="rules-dialog__item-head">
                <span className="rules-dialog__name">{item.name}</span>
                <span className="rules-dialog__value">
                  {item.value}
                </span>
              </div>
              <div className="rules-dialog__desc">
                {item.desc}
              </div>
            </div>
          ))}
        </div>
      </ConfirmDialog>

      {/* 本局洗牌种子（只读）：每局随机生成；重新发牌时可指定 */}
      <ConfirmDialog
        open={showSeed}
        title="本局种子"
        description={dealSeed === null
          ? '当前局面是导入的，没有种子记录。'
          : '128 位洗牌种子（IPv6 式 8 组十六进制）。\n种子固定时，四家手牌与 8 张底牌完全相同。'}
        width={480}
        confirmLabel="知道了"
        hideCancel={true}
        onConfirm={() => setShowSeed(false)}
        onCancel={() => setShowSeed(false)}
      >
        {dealSeed !== null && (
          <div className="seed-dialog">
            <span className="seed-dialog__value">
              {dealSeed}
            </span>
            <button
              type="button"
              className="seed-dialog__copy"
              onClick={copySeed}
            >
              {seedCopied ? '✅ 已复制' : '📋 复制'}
            </button>
          </div>
        )}
      </ConfirmDialog>

      {/* 重新发牌确认框：随机种子 / 使用当前种子 / 指定种子 */}
      <ConfirmDialog
        open={confirmRedeal}
        title="重新发牌？"
        description={'会清除报主记录并重新发牌；庄家与级牌都不变。\n（抢庄局仍为抢庄局：庄家由亮主者决定。）'}
        width={460}
        confirmLabel="重新发牌"
        cancelLabel="取消"
        danger={true}
        confirmDisabled={redealMode === 'custom' && !redealSeedValid}
        onConfirm={confirmRedealRound}
        onCancel={() => setConfirmRedeal(false)}
      >
        <div className="rules-dialog__caption">
          洗牌种子
        </div>
        <div className="rules-dialog__list rules-dialog__list--options">
          <label className="option-radio">
            <input
              type="radio"
              name="redeal-seed-mode"
              className="option-radio__control"
              checked={redealMode === 'random'}
              onChange={() => setRedealMode('random')}
            />
            <span className="option-radio__text">
              随机种子
            </span>
          </label>

          <label className={dealSeed === null ? 'option-radio option-radio--disabled' : 'option-radio'}>
            <input
              type="radio"
              name="redeal-seed-mode"
              className="option-radio__control"
              checked={redealMode === 'current'}
              disabled={dealSeed === null}
              onChange={() => setRedealMode('current')}
            />
            <span className="option-radio__text">
              使用当前种子
              <span className="option-radio__value">
                {dealSeed === null ? '（导入局面，无种子）' : dealSeed}
              </span>
            </span>
          </label>

          <label className="option-radio">
            <input
              type="radio"
              name="redeal-seed-mode"
              className="option-radio__control"
              checked={redealMode === 'custom'}
              onChange={() => setRedealMode('custom')}
            />
            <span className="option-radio__text">
              指定种子
            </span>
          </label>

          <input
            type="text"
            inputMode="text"
            maxLength={39}
            spellCheck={false}
            className="option-input"
            value={redealSeedInput}
            placeholder="9f86:d0e4:6a2e:7b12:4c1f:88aa:0b3d:5e71"
            disabled={redealMode !== 'custom'}
            onChange={event => setRedealSeedInput(
              event.target.value.toLowerCase().replace(/[^0-9a-f:]/g, '').slice(0, 39),
            )}
          />

          <div className="option-format">
            128 位 · IPv6 式 8 组十六进制（每组 1~4 位，可用 :: 压缩）
          </div>

          <div className={redealMode === 'custom' && !redealSeedValid
            ? 'option-hint option-hint--bad option-hint--indent'
            : 'option-hint option-hint--indent'}
          >
            {redealMode === 'custom' && !redealSeedValid
              ? '种子格式不正确：需 128 位（8 组十六进制，或 0 ~ 2^128-1 的十进制整数）'
              : '同一种子每次发到的牌完全相同；当前种子可在「查看 → 查看种子」里看到。'}
          </div>
        </div>
      </ConfirmDialog>

      {/* 新的一局确认框：起始等级 / 规则 / 种子 / 庄家 */}
      <ConfirmDialog
        open={confirmNewGame}
        title="开始新的一局？"
        description={`当前这局的进度将全部清空：手牌、分数、等级都会重置，\n双方从打 ${RANK_NAME[draftStartLevel]} 重新开始。`}
        width={460}
        confirmLabel="开始新的一局"
        cancelLabel="取消"
        danger={true}
        confirmDisabled={!draftNewGameSeedValid}
        onConfirm={startNewGameFromDialog}
        onCancel={() => setConfirmNewGame(false)}
      >
        <div className="rules-dialog__caption">
          规则选项
        </div>
        <div className="rules-dialog__list rules-dialog__list--options">
          <label className="option-row">
            初始等级
            <select
              className="option-select"
              value={draftStartLevel}
              onChange={event => setDraftStartLevel(Number(event.target.value) as Rank)}
            >
              {LEVEL_RANKS.map(rank => (
                <option key={rank} value={rank} className="option-item">
                  {RANK_NAME[rank]}
                </option>
              ))}
            </select>
            <span className="option-hint">默认 2</span>
          </label>

          <label className="option-row">
            <input
              type="checkbox"
              className="option-checkbox"
              checked={draftRules.allowSelfOverride}
              onChange={event => setDraftRules(prev => ({
                ...prev,
                allowSelfOverride: event.target.checked,
              }))}
            />
            允许反自己亮的主
          </label>
        </div>

        <div className="rules-dialog__caption rules-dialog__caption--spaced">
          洗牌种子
        </div>
        <div className="rules-dialog__list rules-dialog__list--options">
          <label className="option-radio">
            <input
              type="radio"
              name="new-game-seed-mode"
              className="option-radio__control"
              checked={draftSeedMode === 'random'}
              onChange={() => setDraftSeedMode('random')}
            />
            <span className="option-radio__text">
              随机种子
            </span>
          </label>

          <label className={dealSeed === null
            ? 'option-radio option-radio--disabled'
            : 'option-radio'}
          >
            <input
              type="radio"
              name="new-game-seed-mode"
              className="option-radio__control"
              checked={draftSeedMode === 'current'}
              disabled={dealSeed === null}
              onChange={() => setDraftSeedMode('current')}
            />
            <span className="option-radio__text">
              使用当前种子
              <span className="option-radio__value">
                {dealSeed === null ? '（导入局面，无种子）' : dealSeed}
              </span>
            </span>
          </label>

          <label className="option-radio">
            <input
              type="radio"
              name="new-game-seed-mode"
              className="option-radio__control"
              checked={draftSeedMode === 'custom'}
              onChange={() => setDraftSeedMode('custom')}
            />
            <span className="option-radio__text">
              指定种子
            </span>
          </label>

          <input
            type="text"
            inputMode="text"
            maxLength={39}
            spellCheck={false}
            className="option-input"
            value={draftSeedInput}
            placeholder="9f86:d0e4:6a2e:7b12:4c1f:88aa:0b3d:5e71"
            disabled={draftSeedMode !== 'custom'}
            onChange={event => setDraftSeedInput(
              event.target.value.toLowerCase().replace(/[^0-9a-f:]/g, '').slice(0, 39),
            )}
          />

          <div className="option-format">
            128 位 · IPv6 式 8 组十六进制（每组 1~4 位，可用 :: 压缩）
          </div>

          <div className={draftSeedMode === 'custom' && !draftNewGameSeedValid
            ? 'option-hint option-hint--bad option-hint--indent'
            : 'option-hint option-hint--indent'}
          >
            {draftSeedMode === 'custom' && !draftNewGameSeedValid
              ? '种子格式不正确：需 128 位（8 组十六进制，或 0 ~ 2^128-1 的十进制整数）'
              : '同一种子每次发到的牌完全相同；「指定种子」可复现某一局。'}
          </div>
        </div>

        <div className="rules-dialog__caption rules-dialog__caption--spaced">
          庄家
        </div>
        <div className="rules-dialog__list rules-dialog__list--options">
          <label className="option-radio">
            <input
              type="radio"
              name="new-game-banker"
              className="option-radio__control"
              checked={draftBankerMode === 'bid'}
              onChange={() => setDraftBankerMode('bid')}
            />
            <span className="option-radio__text">
              抢庄（庄家由亮主者决定）
            </span>
          </label>

          <label className="option-radio">
            <input
              type="radio"
              name="new-game-banker"
              className="option-radio__control"
              checked={draftBankerMode !== 'bid'}
              onChange={() => setDraftBankerMode(PlayerPosition.East)}
            />
            <span className="option-radio__text">
              指定庄家
            </span>
          </label>

          <label className="option-row option-row--indent">
            <select
              className="option-select"
              value={draftBankerMode === 'bid' ? PlayerPosition.East : draftBankerMode}
              disabled={draftBankerMode === 'bid'}
              onChange={event => setDraftBankerMode(event.target.value as PlayerPosition)}
            >
              {ALL_POSITIONS.map(position => (
                <option key={position} value={position} className="option-item">
                  {POSITION_NAME_ZH[position]}家
                </option>
              ))}
            </select>
            <span className="option-hint">
              {draftBankerMode === 'bid' ? '默认：亮主者坐庄' : '叫主只定主花色，不改庄家'}
            </span>
          </label>
        </div>
      </ConfirmDialog>
    </div>
  );
}

export default App;
