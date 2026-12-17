// ============================================================
// 根组件 — 游戏主面板
// ============================================================

import { useState, useMemo, useEffect, useRef } from "react";
import {
  type Card,
  type RuleOptions,
  Rank,
  PlayerPosition,
  PlayerMode,
  GamePhase,
  GAME_VARIANT_CHAODIPI,
  Suit,
  Team,
  ALL_POSITIONS,
  RANK_NAME,
  DEFAULT_RULE_OPTIONS,
  partnerOf,
  teamOf,
} from "./core/types.ts";
import { groupCardsForDisplay } from "./core/card.ts";
import { applyRangeSelection, enqueueSelection } from "./utils/selection.ts";
import { createDecks, shuffleCards, dealCards, randomSeed, parseSeed, type Seed } from "./core/deck.ts";
import {
  type Declaration,
  type BidState,
  aiChooseRob,
  canDeclareWhileDealing,
  canOverride,
  createBidState,
  decisiveBottomIndex,
  determineTrumpFromBottom,
  getPossibleDeclarations,
  isSelfOverride,
  robbingQueue,
} from "./core/bidding.ts";
import {
  type DeclareStrategyId,
  DECLARE_STRATEGY_OMNISCIENT,
  DEFAULT_DECLARE_STRATEGY,
  chooseDeclaration,
} from "./core/declare/index.ts";
import { aiChooseBury, countPoints } from "./core/bury.ts";
import {
  type LapBoard,
  type LevelBoard,
  initialLapBoard,
  initialLevelBoard,
  isNoTrumpLevel,
  requiresSpecifiedBanker,
  settleLevel,
} from "./core/rank.ts";
import {
  type PlayState,
  applyPlay,
  canBeatCurrentPlay,
  collectTrick,
  createPlayState,
  currentTrickLeader,
  isLeading,
  validatePlay,
} from "./core/play.ts";
import { aiChoosePlay } from "./core/ai.ts";
import { useUiScale } from "./hooks/useUiScale.ts";
import { useLayoutMode } from "./hooks/useLayoutMode.ts";
import MobileStatusBar from "./components/MobileStatusBar.tsx";
import { SPEED_MULTIPLIERS } from "./utils/speed.ts";
import {
  inferVoids,
} from "./core/voids.ts";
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
} from "./core/playlog.ts";
import {
  type ExportLineEnding,
  type ParsedGameState,
  buildStateSnapshot,
  replayPlayHistory,
  serializeStateSnapshot,
} from "./core/state.ts";
import OpponentHand from "./components/OpponentHand.tsx";
import MenuBar from "./components/MenuBar.tsx";
import ConfirmDialog from "./components/ConfirmDialog.tsx";
import BiddingBar from "./components/BiddingBar.tsx";
import PlayBar from "./components/PlayBar.tsx";
import InitialHandsDialog from "./components/InitialHandsDialog.tsx";
import PlayLogDialog from "./components/PlayLogDialog.tsx";
import CardTrackerDialog from "./components/CardTrackerDialog.tsx";
import StateExportDialog from "./components/StateExportDialog.tsx";
import StateImportDialog from "./components/StateImportDialog.tsx";
import LevelPanel from "./components/LevelPanel.tsx";
import StatusPanel from "./components/StatusPanel.tsx";
import NorthStage from "./components/NorthStage.tsx";
import BottomArea from "./components/BottomArea.tsx";
import TableCenter from "./components/TableCenter.tsx";
import NewGameDialog from "./components/dialogs/NewGameDialog.tsx";
import RedealDialog from "./components/dialogs/RedealDialog.tsx";
import SeedDialog from "./components/dialogs/SeedDialog.tsx";
import RulesDialog from "./components/dialogs/RulesDialog.tsx";
import { type DeclareToast, type Hands, type UndoSnapshot } from "./app/types.ts";
import { copyText, exitApp, onBackButton, saveTextFile } from "./app/platform.ts";
import {
  BID_WINDOW_SECONDS,
  BOTTOM_COUNT,
  CHAODIPI_DEAL_END_PAUSE_MS,
  CHAODIPI_SCORE_CAP,
  DECLARE_TOAST_MS,
  EMPTY_HANDS,
  FIRST_BID_MIN_REMAINING_SECONDS,
} from "./app/constants.ts";
import { forcedFollowIndicesOf, playedPlaysOf } from "./app/cards.ts";
import { animatePlayedCards, animateTrickToWinner } from "./app/cardAnimation.ts";

function App() {
  /** 桌面 / 手机布局模式：触屏且视口短边 < 560 视为手机 */
  const layoutMode = useLayoutMode();
  const mobileLayout = layoutMode.mode === "mobile";
  // ---- 桌面：窗口较矮时整体缩放；手机：按真实视口排版（scale = 1） ----
  const uiScaleStyle = useUiScale(layoutMode.mode);
  const appClassName = layoutMode.mode === "mobile"
    ? "app app--touch app--mobile"
    : layoutMode.touch
      ? "app app--touch"
      : "app";

  // ---- 游戏状态 ----
  /** 是否已开始游戏：载入页面时停在开始界面，点「开始游戏」才发牌 */
  const [started, setStarted] = useState(false);
  const [hands, setHands] = useState<Hands | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [animatingCardIds, setAnimatingCardIds] = useState<Set<string>>(new Set());
  const [gameSpeed, setGameSpeed] = useState(3);
  /** 增强鼠标右键：开启后右键 = 点「出牌 / 埋底」（同时屏蔽浏览器右键菜单） */
  const [rightClickConfirm, setRightClickConfirm] = useState(() => !layoutMode.touch);
  /** 托管 AI 的报主策略（「AI → 报主策略」），默认沿用原来的「原始人」 */
  const [declareStrategy, setDeclareStrategy] = useState<DeclareStrategyId>(
    DEFAULT_DECLARE_STRATEGY,
  );
  const [playerModes, setPlayerModes] = useState<Record<PlayerPosition, PlayerMode>>(() => ({
    E: PlayerMode.Auto,
    S: PlayerMode.Manual,
    W: PlayerMode.Auto,
    // 桌面：北家默认手动；手机：北家默认托管（不显示报主框 / 出牌框，把牌桌高度让给手牌）
    N: mobileLayout ? PlayerMode.Auto : PlayerMode.Manual,
  }));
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
  /** 炒地皮：发牌结束后的短暂停顿（不立即拿底牌，给玩家反应时间） */
  const [dealEnding, setDealEnding] = useState(false);
  /** 是否展开翻底记录 */
  const [showFlipLog, setShowFlipLog] = useState(false);
  /** 埋底后的底牌 */
  const [buriedCards, setBuriedCards] = useState<Card[]>([]);
  /** 本局实际埋底的人（常规 = 庄家；炒地皮反主后可能不是庄家） */
  const [burier, setBurier] = useState<PlayerPosition | null>(null);
  /** 炒地皮 · 等待决定是否反主的玩家队列（队首为当前询问对象） */
  const [robQueue, setRobQueue] = useState<PlayerPosition[]>([]);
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
  /** 退出确认框（Android 返回键触发；Web 上不会出现） */
  const [confirmExit, setConfirmExit] = useState(false);
  /** 重新发牌：随机种子 / 使用当前种子 / 指定种子 */
  const [redealMode, setRedealMode] = useState<"random" | "current" | "custom">("current");
  /** 重新发牌：「指定种子」的输入（字符串，便于编辑与校验） */
  const [redealSeedInput, setRedealSeedInput] = useState("");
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
  /** 新游戏起始级牌（南北 / 东西可分别指定，默认都是 2） */
  const [startLevels, setStartLevels] = useState<LevelBoard>(() => initialLevelBoard());
  /** 「新的一局」对话框中待确认的起始级牌 */
  const [draftStartLevels, setDraftStartLevels] = useState<LevelBoard>(() => initialLevelBoard());
  /** 「新的一局」对话框中待确认的洗牌种子来源 */
  const [draftSeedMode, setDraftSeedMode] = useState<"random" | "current" | "custom">("random");
  /** 「新的一局」对话框中「指定种子」的输入 */
  const [draftSeedInput, setDraftSeedInput] = useState("");
  /** 「新的一局」的庄家：'bid' = 抢庄（由亮主者决定），否则为指定庄家 */
  const [draftBankerMode, setDraftBankerMode] = useState<"bid" | PlayerPosition>("bid");

  /** 两队各自的级牌（标准双升：本局打庄家队的级牌） */
  const [levels, setLevels] = useState<LevelBoard>(() => initialLevelBoard());
  /** 两队各自的周目数（升过无主后 +1，从 1 开始） */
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

  // 埋底人 / 反主队列 / 主牌来源 / 规则：供延时回调与撤销快照同步读取
  const burierRef = useRef<PlayerPosition | null>(null);
  burierRef.current = burier;
  const robQueueRef = useRef<PlayerPosition[]>([]);
  robQueueRef.current = robQueue;
  const bottomTrumpRef = useRef(false);
  bottomTrumpRef.current = bottomTrump;
  const rulesRef = useRef<RuleOptions>(DEFAULT_RULE_OPTIONS);
  rulesRef.current = rules;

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
  const gameIdRef = useRef("");
  /** 出牌记录弹窗 */
  const [playLogOpen, setPlayLogOpen] = useState(false);
  const [playLogMode, setPlayLogMode] = useState<"plays" | "full">("plays");
  /** 结算里的「四家初始手牌」弹窗 */
  const [initialHandsOpen, setInitialHandsOpen] = useState(false);
  /** 「查看底牌」弹窗（菜单 / 桌面按钮共用） */
  const [bottomRevealOpen, setBottomRevealOpen] = useState(false);
  const [stateExportOpen, setStateExportOpen] = useState(false);
  const [stateImportOpen, setStateImportOpen] = useState(false);
  const [confirmStateImport, setConfirmStateImport] = useState(false);
  const [pendingImportedState, setPendingImportedState] = useState<ParsedGameState | null>(null);
  const importedStateRef = useRef<ParsedGameState | null>(null);

  /** 记录一次动作前的状态（玩家 / 托管的埋底、出牌都记录） */
  function pushSnapshot(
    kind: "bury" | "play",
    manual: boolean,
    snapHands: Hands,
    snapPlayState: PlayState | null,
    snapPhase: GamePhase,
    actionCards?: { buried?: Card[]; played?: Card[] },
  ) {
    const rec = logRef.current;
    // 必须在 setHistory 之前取值：updater 是延迟执行的，届时日志 / 底牌已经被这一步改动
    // （尤其 bottomRef 会被 applyBury 覆盖成新埋的底牌，撤销后「底」标记会标错牌）
    const logTricks = rec?.tricks.length ?? 0;
    const logLastPlays = rec && rec.tricks.length > 0
      ? rec.tricks[rec.tricks.length - 1].plays.length
      : 0;
    const snapBuriedCards = buriedCardsRef.current;
    const snapBottom = bottomRef.current;
    const snapBurier = burierRef.current;
    const snapRobQueue = robQueueRef.current;
    const snapBidState = bidStateRef.current;
    const snapTrumpSuit = trumpSuitRef.current;
    const snapBottomTrump = bottomTrumpRef.current;
    const snapLogTrump = rec?.trump;
    setHistory(prev => [...prev, {
      kind,
      manual,
      buried: actionCards?.buried,
      played: actionCards?.played,
      hands: snapHands,
      playState: snapPlayState,
      phase: snapPhase,
      buriedCards: snapBuriedCards,
      bottom: snapBottom,
      burier: snapBurier,
      robQueue: snapRobQueue,
      bidState: snapBidState,
      trumpSuit: snapTrumpSuit,
      bottomTrump: snapBottomTrump,
      logTricks,
      logLastPlays,
      logTrump: snapLogTrump,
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
    // 本局级牌：以「新的一局」传入的 levelOverride 为准（levels 状态此时可能还是旧值）
    const roundLevel = levelOverride
      ?? levels[teamOf(initialBanker ?? PlayerPosition.South)];
    // 无主等级没有级牌、没有主花色：跳过发牌 / 叫主 / 翻底，直接进入埋底；
    // 且不能抢庄，必须有指定庄家（缺省回退到东家）。
    const noTrumpRound = isNoTrumpLevel(roundLevel);
    const resolvedBanker = noTrumpRound
      ? (initialBanker ?? presetBanker ?? PlayerPosition.East)
      : initialBanker;
    presetBankerRef.current = noTrumpRound ? resolvedBanker : presetBanker;
    initialBankerRef.current = resolvedBanker;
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
      level: roundLevel,
      playerModes: { ...playerModes },
      deal: {
        mode: keepDeal ? "sameDeal" : "shuffle",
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
    setBanker(resolvedBanker);
    setBottomTrump(false);
    setBidSeconds(BID_WINDOW_SECONDS);
    setFlipping(false);
    setFlipCount(0);
    setFlipLog([]);
    setFlipTrumpCard(null);
    setShowFlipLog(false);
    setDealEnding(false);
    setBuriedCards([]);
    setBurier(null);
    setRobQueue([]);
    setPlayState(null);
    setHistory([]);
    setAutoPaused(false);
    setBidState(createBidState(0));

    if (noTrumpRound) {
      // 无主等级：直接展示完整手牌并进入埋底（没有级牌可亮，也无主可翻）
      const bankerPos = resolvedBanker ?? PlayerPosition.East;
      setHands({
        E: [...nextHands.E],
        S: [...nextHands.S],
        W: [...nextHands.W],
        N: [...nextHands.N],
      });
      setRevealed(nextHands.S.length);
      setBottomTrump(true);
      if (logRef.current) {
        logRef.current.trump = {
          suit: null,
          declaredBy: bankerPos,
          strength: null,
          cards: [],
          decidedBy: "level",
          atDealt: 100,
        };
      }
      startBurying(bankerPos, { level: roundLevel });
      return;
    }
    setPhase(GamePhase.Dealing);
  }

  // ---- 新游戏：等级回到起始级牌（默认 2），周目重新从 1 开始 ----
  // start 可传单个等级（两队相同）或分别指定两队等级。
  // options.banker 省略 / null → 抢庄（庄家由亮主者决定）；指定则固定庄家（叫主只定主花色）。
  // 双方等级不同或含无主等级时需要指定庄家：未指定时回退到东家。
  // options.seed 省略 → 随机种子。
  function startNewGame(
    start: Rank | LevelBoard = startLevels,
    options?: {
      seed?: Seed;
      banker?: PlayerPosition | null;
      includeNoTrumpLevel?: boolean;
    },
  ) {
    const includeNoTrumpLevel = options?.includeNoTrumpLevel
      ?? rules.includeNoTrumpLevel;
    const board = initialLevelBoard(start, includeNoTrumpLevel);
    const mustSpecifyBanker = requiresSpecifiedBanker(board);
    const bankerOption = mustSpecifyBanker
      ? (options?.banker ?? PlayerPosition.East)
      : (options?.banker ?? null);
    // 本局打的级牌 = 庄家队的级牌（未定庄时两队等级相同）
    const roundLevel = bankerOption !== null
      ? board[teamOf(bankerOption)]
      : board[Team.NS];
    setLevels(board);
    setLaps(initialLapBoard());
    dealRound(bankerOption, false, bankerOption, options?.seed, roundLevel);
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
  const draftNewGameSeedValid = draftSeedMode !== "custom" || draftNewGameSeed !== null;

  /** 打开「重新发牌」：默认「使用当前种子」（导入局面没有种子时改为「指定种子」） */
  function openRedealDialog() {
    setRedealMode(dealSeed === null ? "custom" : "current");
    setRedealSeedInput(dealSeed === null ? "" : String(dealSeed));
    setConfirmRedeal(true);
  }

  function confirmRedealRound() {
    setConfirmRedeal(false);
    if (redealMode === "random") {
      redealRound(randomSeed());
      return;
    }
    const useCurrent = redealMode === "current" && seedRef.current !== null;
    redealRound(useCurrent ? null : redealCustomSeed);
  }

  /** 「新的一局」确认：按草稿的等级 / 规则 / 种子 / 庄家开新局 */
  function startNewGameFromDialog() {
    setConfirmNewGame(false);
    setRules(draftRules);
    const board = initialLevelBoard(draftStartLevels, draftRules.includeNoTrumpLevel);
    setStartLevels(board);
    const seed = draftSeedMode === "custom"
      ? draftNewGameSeed ?? undefined
      : draftSeedMode === "current"
        ? seedRef.current ?? undefined
        : undefined;
    // 双方等级不同或含无主等级时必须指定庄家（不能抢庄）
    const banker = draftBankerMode === "bid"
      ? (requiresSpecifiedBanker(board) ? PlayerPosition.East : null)
      : draftBankerMode;
    startNewGame(board, {
      seed,
      banker,
      includeNoTrumpLevel: draftRules.includeNoTrumpLevel,
    });
  }

  // ---- 逐张发牌动画 ----
  useEffect(() => {
    if (phase !== GamePhase.Dealing) return;
    const full = fullHandsRef.current;
    if (!full) return;

    const total = full.S.length;
    if (revealed >= total) {
      if (rules.variant === GAME_VARIANT_CHAODIPI) {
        // 炒地皮：发牌阶段结束即定主（此阶段不允许再反主），
        // 但先停顿一下再拿底牌，否则玩家反应不过来。
        setDealEnding(true);
        const timer = setTimeout(() => {
          setDealEnding(false);
          finishBidding(bidStateRef.current);
        }, gameDelay(CHAODIPI_DEAL_END_PAUSE_MS));
        return () => clearTimeout(timer);
      }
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

  /** 拖选一段连续的牌：把 [from, to] 区间设为选中（select = true）/ 取消 */
  function selectRange(from: number, to: number, select: boolean) {
    setSelectedIndices(prev => {
      const forced = currentForcedIndices();
      const ps = playStateRef.current;
      const limit = phase === GamePhase.Burying
        ? BOTTOM_COUNT
        : phase === GamePhase.Playing && ps && !ps.trick.complete && !isLeading(ps)
          ? ps.trick.leadCount
          : Number.POSITIVE_INFINITY;
      const next = applyRangeSelection(prev, from, to, select, {
        locked: forced,
        limit,
        queueOverflow: phase === GamePhase.Playing,
      });
      if (next.size === prev.size && [...next].every(i => prev.has(i))) return prev;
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

  // ---- 应用一次声明（南家点击 / AI 抢反 / 炒地皮反主） ----
  // options.asRob = true：炒地皮「反主」阶段的声明（只改主牌，**绝不改庄家**）
  function applyDeclare(decl: Declaration, options?: { asRob?: boolean }) {
    const prev = bidStateRef.current;
    // 炒地皮发牌阶段：只有庄家可以在叫品更大时反主，其他人不能反主；
    // 亮主者只能同花色自保（不能反自己）。抢庄局此时庄家 = 当前亮主者。
    if (phase === GamePhase.Dealing && rules.variant === GAME_VARIANT_CHAODIPI) {
      const dealRules = { ...rules, allowSelfOverride: false };
      const biddingBanker = presetBankerRef.current ?? prev.current?.player ?? null;
      if (!canDeclareWhileDealing(decl, prev.current, rules.variant, biddingBanker)
        || !canOverride(decl, prev.current, dealRules)) {
        return;
      }
    }
    setBidState({ ...prev, current: decl, history: [...prev.history, decl] });
    // 「无主」等级没有主花色（只有大小王为主牌）
    const effectiveSuit = isNoTrumpLevel(levelRank) ? null : decl.suit;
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
        suit: effectiveSuit,
        declaredBy: decl.player,
        strength: decl.strength as 1 | 2 | 3 | 4,
        cards: encodeCards(cardIdMapRef.current, bidCards),
        decidedBy: "bid",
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
    setTrumpSuit(effectiveSuit);
    // 桌面中央的报主泡泡：只做提示，**不打断发牌**
    declareToastSeqRef.current += 1;
    // 自己同花色「单张 → 对子」属于自保，不是反主
    const prevDecl = prev.current;
    const toastAction: DeclareToast["action"] = prevDecl === null
      ? "亮主"
      : (prevDecl.player === decl.player && !isSelfOverride(decl, prevDecl))
        ? "自保"
        : "反主";
    setDeclareToast({
      seq: declareToastSeqRef.current,
      player: decl.player,
      action: toastAction,
      suit: decl.suit,
      strength: decl.strength,
      count: decl.cardIds.length,
    });
    // 已有预定庄家（「下一局」预设）时，叫主只定主花色，**绝不动庄家**
    if (!options?.asRob && presetBankerRef.current === null) setBanker(decl.player);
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

  // ---- 进入埋底：埋底人收走底牌（手牌 25 → 33），等待埋底 ----
  // 常规升级：埋底人 = 庄家；炒地皮反主后：埋底人 = 反主者（庄家不变，传 setBanker=false）。
  function startBurying(
    buryPos: PlayerPosition,
    options?: { setBanker?: boolean; level?: Rank },
  ) {
    if (options?.setBanker !== false) setBanker(buryPos);
    setBurier(buryPos);
    // 庄家确定后，本局级牌取庄家队的等级
    if (logRef.current && options?.setBanker !== false) {
      logRef.current.level = options?.level ?? levels[teamOf(buryPos)];
    }
    setSelectedIndices(new Set());
    // 埋底人收走 8 张底牌
    setHands(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        [buryPos]: [...prev[buryPos], ...bottomRef.current],
      };
    });
    setPhase(GamePhase.Burying);
  }

  // ---- 执行埋底：埋入的牌成为新底牌，埋底人手牌回到 25 张 ----
  function applyBury(buryPos: PlayerPosition, buried: Card[]) {
    const buriedIds = new Set(buried.map(c => c.id));
    setHands(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        [buryPos]: prev[buryPos].filter(c => !buriedIds.has(c.id)),
      };
    });
    bottomRef.current = buried;
    setBuriedCards(buried);
    if (logRef.current) {
      logRef.current.buried = {
        player: buryPos,
        cards: encodeCards(cardIdMapRef.current, buried),
        points: countPoints(buried),
      };
    }
    setSelectedIndices(new Set());
    setAutoPaused(false);

    // 炒地皮：埋完底后，其他玩家可以反主（炒底），反主者拿这 8 张底牌重埋。
    // 翻底定主（没有叫品）时不进入炒底；手上没有能压过当前叫品的牌的人直接跳过。
    const current = bidStateRef.current.current;
    const hs = handsRef.current;
    let nextQueue: PlayerPosition[] = [];
    if (rulesRef.current.variant === GAME_VARIANT_CHAODIPI
      && current !== null
      && !bottomTrumpRef.current
      && hs !== null) {
      const handsAfter = {
        ...hs,
        [buryPos]: hs[buryPos].filter(c => !buriedIds.has(c.id)),
      };
      nextQueue = robbingQueue(buryPos, current).filter(pos =>
        getPossibleDeclarations(handsAfter[pos], levelRank, pos)
          .some(decl => canOverride(decl, current, rulesRef.current)));
    }
    setRobQueue(nextQueue);
    setPhase(nextQueue.length > 0 ? GamePhase.Robbing : GamePhase.Playing);
  }

  // ---- 手动埋底人确认埋底 ----
  function confirmBury() {
    const buryPos = burier ?? banker;
    if (!buryPos || !hands) return;
    const flat = groupCardsForDisplay(hands[buryPos], trumpSuit, levelRank)
      .flatMap(g => g.cards);
    const buried = flat.filter((_, i) => selectedIndices.has(i));
    if (buried.length !== BOTTOM_COUNT) return;
    // 压入撤销点（埋底前的状态：埋底人 33 张、底牌未变）；记录埋入的牌，撤销后自动选中
    pushSnapshot("bury", true, hands, playState, phase, { buried });
    applyBury(buryPos, buried);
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
          decidedBy: "bottomFlip",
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
  // 全知策略（预知全场手牌）需要完整的四手牌，所以等发牌结束、进入叫主阶段才评估。
  useEffect(() => {
    if (phase !== GamePhase.Dealing && phase !== GamePhase.BiddingTrump) return;
    if (flipping) return;
    const hs = handsRef.current;
    if (!hs) return;
    if (
      declareStrategy === DECLARE_STRATEGY_OMNISCIENT
      && rules.variant !== GAME_VARIANT_CHAODIPI
      && phase === GamePhase.Dealing
    ) {
      return;
    }

    const current = bidState.current;
    // 炒地皮发牌阶段的庄家：已指定庄家时用预设值；抢庄局 = 当前亮主者。
    const biddingBanker = presetBankerRef.current ?? current?.player ?? null;
    // 全知策略要「预知」整副手牌：发牌阶段 hands 只是已翻开的前缀
    const fullHands = fullHandsRef.current ?? hs;
    // 同花色补强（自保）始终允许；换门 / 改无主是否允许由规则决定
    let chosen: Declaration | null = null;
    for (const pos of ALL_POSITIONS) {
      if (playerModes[pos] !== PlayerMode.Auto) continue;
      const decl = chooseDeclaration({
        visibleHands: hs,
        fullHands,
        levelRank,
        current,
        player: pos,
        rules,
        strategy: declareStrategy,
      });
      if (!decl || !canOverride(decl, current, rules)) continue;
      // 炒地皮发牌阶段：只有庄家可以反主，其他人不能反主
      if (!canDeclareWhileDealing(decl, current, rules.variant, biddingBanker)) continue;
      chosen = decl;
      break;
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
  }, [phase, bidState, playerModes, flipping, levelRank, hands, rules, declareStrategy]);

  // ---- 炒地皮 · 反主（炒底） ----
  const robTurn: PlayerPosition | null = robQueue[0] ?? null;

  /** 当前被询问的玩家反主：拿走上一家埋的底牌，换主后重埋 */
  function commitRob(player: PlayerPosition, decl: Declaration) {
    if (phase !== GamePhase.Robbing) return;
    if (robQueueRef.current[0] !== player) return;
    if (!canOverride(decl, bidStateRef.current.current, rules)) return;
    const hs = handsRef.current;
    if (!hs) return;
    // 撤销点：回到「反主之前」（包含上一家埋好的底牌 / 原叫品 / 原队列）
    pushSnapshot(
      "bury",
      playerModes[player] === PlayerMode.Manual,
      hs,
      playStateRef.current,
      GamePhase.Robbing,
    );
    // 只改主牌与报主记录，不改庄家
    applyDeclare(decl, { asRob: true });
    setRobQueue([]);
    startBurying(player, { setBanker: false });
  }

  /** 当前被询问的玩家选择不反主 */
  function passRob(player: PlayerPosition) {
    if (phase !== GamePhase.Robbing) return;
    if (robQueueRef.current[0] !== player) return;
    setRobQueue(prev => (prev[0] === player ? prev.slice(1) : prev));
  }

  // ---- 炒地皮：没人愿意再反主 → 进入出牌 ----
  useEffect(() => {
    if (phase !== GamePhase.Robbing) return;
    if (robQueue.length > 0) return;
    setPhase(GamePhase.Playing);
  }, [phase, robQueue]);

  // ---- 炒地皮：托管玩家自动决定是否反主 ----
  useEffect(() => {
    if (phase !== GamePhase.Robbing) return;
    if (autoPaused) return;
    const turn = robQueue[0];
    if (!turn) return;
    if (playerModes[turn] !== PlayerMode.Auto) return;

    const t = setTimeout(() => {
      if (robQueueRef.current[0] !== turn) return;
      const hs = handsRef.current;
      if (!hs) return;
      const current = bidStateRef.current.current;
      const decl = aiChooseRob(hs[turn], levelRank, current, turn, rules);
      if (decl && canOverride(decl, current, rules)) {
        commitRob(turn, decl);
      }
      else {
        passRob(turn);
      }
    }, gameDelay(700));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, robQueue, autoPaused, playerModes, rules, levelRank]);

  // ---- 托管埋底人：AI 自动埋底（炒地皮时可能是反主者） ----
  useEffect(() => {
    if (phase !== GamePhase.Burying) return;
    if (autoPaused) return;
    const buryPos = burier ?? banker;
    if (!buryPos) return;
    if (playerModes[buryPos] !== PlayerMode.Auto) return;

    const t = setTimeout(() => {
      const hs = handsRef.current;
      const hand = hs?.[buryPos];
      if (!hs || !hand) return;
      // 埋底分风格暂时固定为 0（正常）；后续再接入设置 UI
      const buried = aiChooseBury(
        hand,
        BOTTOM_COUNT,
        trumpSuitRef.current,
        levelRank,
        0,
        { partnerHand: hs[partnerOf(buryPos)] },
      );
      pushSnapshot(
        "bury",
        false,
        hs,
        playStateRef.current,
        GamePhase.Burying,
        { buried },
      );
      applyBury(buryPos, buried);
    }, gameDelay(900));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, banker, burier, autoPaused, playerModes]);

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
    const settlement = settleLevel(
      state.defendingPoints,
      state.banker,
      levels,
      rulesRef.current.variant === GAME_VARIANT_CHAODIPI ? CHAODIPI_SCORE_CAP : null,
      rulesRef.current.includeNoTrumpLevel,
    );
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
        console.warn("[AI] 非法出牌：", chk.reason, cards);
      }
      pushSnapshot("play", false, hs, cur, GamePhase.Playing, { played: cards });
      const res = applyPlay(hs, cur, cur.turn, cards, trumpSuitRef.current, levelRank);
      recordAppliedPlay(cur, res.state);
      const appliedPlay = res.state.trick.plays[res.state.trick.plays.length - 1];
      if (appliedPlay) animatePlayedCards(cur.turn, appliedPlay.cards, setAnimatingCardIds);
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
        hs,
        cur,
        buriedCardsRef.current,
        trumpSuitRef.current,
        levelRank,
        {
          enabled: rulesRef.current.variant === GAME_VARIANT_CHAODIPI
            && rulesRef.current.chaodipiCounterBottom,
          burier: burierRef.current,
        },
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
        void animateTrickToWinner(cards, winner, setAnimatingCardIds).then(collectCurrentTrick);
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
    // 压入撤销点（玩家出牌前的状态）；记录打出的牌，撤销后自动选中
    pushSnapshot("play", true, hands, playState, phase, { played: cards });
    const res = applyPlay(hands, playState, playState.turn, cards, trumpSuit, levelRank);
    recordAppliedPlay(playState, res.state);
    const appliedPlay = res.state.trick.plays[res.state.trick.plays.length - 1];
    if (appliedPlay) animatePlayedCards(playState.turn, appliedPlay.cards, setAnimatingCardIds);
    // 桌面：手动玩家出牌后自动翻开他的手牌；手机布局底部已经显示当前操作者的手牌，不再重复翻开
    if (!mobileLayout && playerModes[playState.turn] === PlayerMode.Manual) {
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
  function indicesOfCards(
    hand: Card[],
    cards: Card[],
    suit: Suit | null = trumpSuit,
    rank: Rank = levelRank,
  ): Set<number> {
    const ids = new Set(cards.map(c => c.id));
    const flat = groupCardsForDisplay(hand, suit, rank)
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
    const buryPos = burier ?? banker;
    if (!buryPos || !hands) return;
    if (playerModes[buryPos] !== PlayerMode.Manual) return;
    const cards = aiChooseBury(
      hands[buryPos],
      BOTTOM_COUNT,
      trumpSuit,
      levelRank,
      0,
      { partnerHand: hands[partnerOf(buryPos)] },
    );
    if (cards.length !== BOTTOM_COUNT) return;
    setSelectedIndices(indicesOfCards(hands[buryPos], cards));
  }

  /** 这个快照恢复后，轮到的是不是「非托管（手动）」玩家（埋底看埋底人；炒底看队首） */
  function isManualTurnSnapshot(snap: UndoSnapshot): boolean {
    if (snap.phase === GamePhase.Playing && snap.playState !== null) {
      return playerModes[snap.playState.turn] === PlayerMode.Manual;
    }
    if (snap.phase === GamePhase.Burying && snap.burier !== null) {
      return playerModes[snap.burier] === PlayerMode.Manual;
    }
    if (snap.phase === GamePhase.Robbing) {
      const turn = snap.robQueue[0];
      return turn !== undefined && playerModes[turn] === PlayerMode.Manual;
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
  const undoKind = history[history.length - 1]?.kind === "bury" ? "埋底" : "出牌";
  const undoTitle = !undoTarget
    ? "暂无可撤销的操作"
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
    setBurier(snap.burier);
    setRobQueue(snap.robQueue);
    setBidState(snap.bidState);
    setTrumpSuit(snap.trumpSuit);
    setBottomTrump(snap.bottomTrump);
    bottomRef.current = snap.bottom;
    // 撤销回到埋底 / 出牌阶段：把刚操作过的牌放回手牌后保持选中
    const buryPos = snap.phase === GamePhase.Burying ? snap.burier : null;
    const playTurn = snap.phase === GamePhase.Playing && snap.manual
      ? (snap.playState?.turn ?? null)
      : null;
    if (buryPos !== null && snap.buried && snap.buried.length > 0) {
      setSelectedIndices(
        indicesOfCards(snap.hands[buryPos], snap.buried, snap.trumpSuit, levelRank),
      );
    }
    else if (playTurn !== null && snap.played && snap.played.length > 0) {
      setSelectedIndices(
        indicesOfCards(snap.hands[playTurn], snap.played, snap.trumpSuit, levelRank),
      );
    }
    else {
      setSelectedIndices(new Set());
    }
    if (logRef.current) {
      logRef.current.trump = snap.logTrump;
      truncateRecord(
        logRef.current,
        snap.logTricks,
        snap.logLastPlays,
        snap.phase === GamePhase.Burying || snap.phase === GamePhase.Robbing,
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
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [started]);

  // ---- Android 返回键：先关最上层弹窗，其次确认退出（Web 上不触发） ----
  /** 关掉最上层弹窗；返回是否关掉了一个（返回键的第一优先级） */
  function closeTopmostOverlay(): boolean {
    if (confirmStateImport) {
      setConfirmStateImport(false);
      setPendingImportedState(null);
      return true;
    }
    if (stateImportOpen) {
      setStateImportOpen(false);
      return true;
    }
    if (stateExportOpen) {
      setStateExportOpen(false);
      return true;
    }
    if (playLogOpen) {
      setPlayLogOpen(false);
      return true;
    }
    if (initialHandsOpen) {
      setInitialHandsOpen(false);
      return true;
    }
    if (showTracker) {
      setShowTracker(false);
      return true;
    }
    if (showSeed) {
      setShowSeed(false);
      return true;
    }
    if (showRules) {
      setShowRules(false);
      return true;
    }
    if (showFlipLog) {
      setShowFlipLog(false);
      return true;
    }
    if (confirmRedeal) {
      setConfirmRedeal(false);
      return true;
    }
    if (confirmNewGame) {
      setConfirmNewGame(false);
      return true;
    }
    if (confirmExit) {
      setConfirmExit(false);
      return true;
    }
    return false;
  }

  // 返回键回调要通过 ref 读最新的 state（监听只注册一次）
  const backHandlerRef = useRef<() => void>(() => {});
  useEffect(() => {
    backHandlerRef.current = () => {
      if (closeTopmostOverlay()) return;
      // 开始界面没有进度可丢 → 直接退出；对局中先确认
      if (started) {
        setConfirmExit(true);
        return;
      }
      void exitApp();
    };
  });
  useEffect(() => onBackButton(() => backHandlerRef.current()), []);

  // ---- 「查看种子」：复制种子到剪贴板（原生 / Web 差异交给 platform.copyText） ----
  async function copySeed() {
    if (dealSeed === null) return;
    await copyText(String(dealSeed));
    setSeedCopied(true);
    window.setTimeout(() => setSeedCopied(false), 1600);
  }

  // ---- 顶部菜单栏（开始界面与对局中共用） ----
  // 还没开局时（开始界面）菜单仍保留：可开新局 / 导入局面 / 看规则 / 调速度；
  // 依赖「本局已发牌」的项（重新发牌 / 导出局面 / 出牌记录 / 记牌器）由 hasActiveRound 置灰。
  const menuBar = (
    <MenuBar
      onNewGame={() => {
        const initialLevels = initialLevelBoard(startLevels, rules.includeNoTrumpLevel);
        setDraftRules(rules);
        setDraftStartLevels(initialLevels);
        setDraftSeedMode("random");
        setDraftSeedInput(dealSeed ?? "");
        // 双方等级不同或含无主等级时必须指定庄家（不能抢庄）
        setDraftBankerMode(
          requiresSpecifiedBanker(initialLevels) ? PlayerPosition.East : "bid",
        );
        setConfirmNewGame(true);
      }}
      onRedeal={openRedealDialog}
      onViewRules={() => setShowRules(true)}
      onViewPlayLog={() => openPlayLog("plays")}
      onExportState={() => setStateExportOpen(true)}
      onImportState={() => setStateImportOpen(true)}
      onViewTracker={() => setShowTracker(true)}
      onViewInitialHands={() => setInitialHandsOpen(true)}
      hasInitialHands={fullHandsRef.current !== null}
      onViewBottomCards={() => setBottomRevealOpen(true)}
      hasBottomCards={originalBottomRef.current.length > 0 || buriedCards.length > 0}
      showPrivilegeMarks={phase !== GamePhase.RoundEnd}
      onViewSeed={() => {
        setSeedCopied(false);
        setShowSeed(true);
      }}
      gameSpeed={gameSpeed}
      onChangeSpeed={setGameSpeed}
      rightClickConfirm={rightClickConfirm}
      onChangeRightClick={setRightClickConfirm}
      declareStrategy={declareStrategy}
      onChangeDeclareStrategy={setDeclareStrategy}
      hasActiveRound={started}
      mobile={mobileLayout}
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
        {startLevels[Team.NS] === startLevels[Team.EW]
          ? `点击开始后由叫主定庄，双方从打 ${RANK_NAME[startLevels[Team.NS]]} 起打。`
          : `点击开始后由指定庄家开打：南北从打 ${RANK_NAME[startLevels[Team.NS]]}、东西从打 ${RANK_NAME[startLevels[Team.EW]]} 起打。`}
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
  const isRobbing = phase === GamePhase.Robbing;
  const isPlaying = phase === GamePhase.Playing;
  const isRoundEnd = phase === GamePhase.RoundEnd;

  // 本局等级结算（含周目：升过无主 → 周目 +1、级牌从 2 重新开始并累加剩余级数）
  const levelSettlement = isRoundEnd && playState && banker
    ? settleLevel(
      playState.defendingPoints,
      banker,
      levels,
      rules.variant === GAME_VARIANT_CHAODIPI ? CHAODIPI_SCORE_CAP : null,
      rules.includeNoTrumpLevel,
    )
    : null;
  /** 等级判定实际使用的闲家分数（炒地皮封顶 ±200；显示仍用实际分数） */
  const levelPoints = playState
    ? rules.variant === GAME_VARIANT_CHAODIPI
      ? Math.max(-200, Math.min(playState.defendingPoints, 200))
      : playState.defendingPoints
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
    // 下一局庄家必属升级方，因此新级牌就是升级后的 toLevel（显式传入，避免 levels 状态滞后）
    dealRound(
      levelSettlement.nextBanker,
      false,
      levelSettlement.nextBanker,
      undefined,
      levelSettlement.toLevel,
    );
  }

  // ---- 出牌记录：展示 / 导出 ----
  function currentPlayLog() {
    return buildPlayLog({
      gameId: gameIdRef.current,
      rules,
      startLevel: startLevels[Team.NS],
      record: logRef.current,
    });
  }

  function serializeLog(format: "json" | "jsonc"): string {
    return serializePlayLog(currentPlayLog(), format);
  }

  function exportLog(format: "json" | "jsonc") {
    const fileName = `${gameIdRef.current || "shengji"}.${
      format === "jsonc" ? "jsonc" : "json"
    }`;
    // Web = 浏览器下载；原生 = 写缓存 + 系统分享（WebView 里 <a download> 无效）
    void saveTextFile(fileName, serializeLog(format));
  }

  function openPlayLog(mode: "plays" | "full") {
    setPlayLogMode(mode);
    setPlayLogOpen(true);
  }

  function serializeState(
    format: "json" | "jsonc",
    comment = "",
    lineEnding: ExportLineEnding = "lf",
  ): string {
    const dealtHands = phase === GamePhase.Dealing
      ? fullHandsRef.current
      : hands ?? fullHandsRef.current;
    const currentHands = dealtHands ?? EMPTY_HANDS;
    const isTrumpUndecided = phase === GamePhase.Dealing
      || phase === GamePhase.BiddingTrump;
    // 导出全部使用 ASCII 键 / 值（方位代码、队伍代码、花色代码），导入端同时兼容旧中文格式
    const state = buildStateSnapshot({
      comment,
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
      // 本局出牌记录（只含已收墩的，当前墩在 currentTrick 里）+ 报主历史
      playHistory: (logRef.current?.tricks ?? []).flatMap(trick => (
        trick.winner !== undefined && trick.scoreAfter !== undefined
          ? [{
              leadPlayer: trick.leadPlayer,
              winner: trick.winner,
              points: trick.points ?? 0,
              scoreAfter: {
                defendingPoints: trick.scoreAfter.defending,
                bankerEscapePoints: trick.scoreAfter.banker,
              },
              plays: trick.plays.map(play => ({
                player: play.player,
                cards: play.cards,
              })),
            }]
          : []
      )),
      bidHistory: bidState.history.map(declaration => ({
        player: declaration.player,
        suit: declaration.suit,
        strength: declaration.strength,
        cards: declaration.cardIds.map(id => cardIdMapRef.current.get(id) ?? id),
      })),
      cardIdMap: cardIdMapRef.current,
    });
    return serializeStateSnapshot(state, format, lineEnding);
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
        mode: "shuffle",
        hands: {
          E: encodeCards(state.cardIdMap, state.hands.E),
          N: encodeCards(state.cardIdMap, state.hands.N),
          W: encodeCards(state.cardIdMap, state.hands.W),
          S: encodeCards(state.cardIdMap, state.hands.S),
        },
        bottom: encodeCards(state.cardIdMap, state.bottomCards),
      },
    });
    // 出牌记录（可选段）：重建出牌日志 → 导入后仍能回看之前的墩 / 完整日志
    for (const trick of state.playHistory ?? []) {
      trick.plays.forEach((play, index) => {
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
      if (trick.winner !== null && trick.scoreAfter !== null) {
        closeLastTrick(
          record,
          trick.winner,
          trick.points,
          trick.scoreAfter.defendingPoints,
          trick.scoreAfter.bankerEscapePoints,
        );
      }
    }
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
    logRef.current = record;

    // 用出牌记录重放出「每一手出牌前」的状态 → 导入后依然可以悔牌。
    // 记录缺失 / 与快照不一致 → replay 为 null，退化为「无历史、不能悔牌」。
    const replay = state.playHistory !== null
      && (state.playHistory.length > 0 || state.playState.trick.plays.length > 0)
      ? replayPlayHistory({
          hands: state.hands,
          playState: state.playState,
          playHistory: state.playHistory,
          banker: state.banker,
          trumpSuit: state.trumpSuit,
          levelRank: levelRankForRound,
          bottomCards: state.bottomCards,
        })
      : null;
    setHistory(replay
      ? replay.map(snapshot => ({
          kind: "play" as const,
          manual: playerModes[snapshot.player] === PlayerMode.Manual,
          hands: snapshot.hands,
          playState: snapshot.playState,
          phase: GamePhase.Playing,
          buriedCards: state.bottomCards,
          bottom: state.bottomCards,
          burier: state.banker,
          robQueue: [],
          bidState: {
            current: null,
            passes: 0,
            turnIndex: 0,
            history: [],
          },
          trumpSuit: state.trumpSuit,
          bottomTrump: false,
          // 与实时出牌一致：本墩已开打时日志里已有这一墩
          logTricks: snapshot.completedTricks + (snapshot.playsInTrick > 0 ? 1 : 0),
          logLastPlays: snapshot.playsInTrick > 0
            ? snapshot.playsInTrick
            : (snapshot.completedTricks > 0 ? 4 : 0),
        }))
      : []);

    setLevels(state.levels);
    setLaps(state.laps);
    setBanker(state.banker);
    setBurier(state.banker);
    setRobQueue([]);
    setTrumpSuit(state.trumpSuit);
    setHands(state.hands);
    setBuriedCards(state.bottomCards);
    setPlayState(state.playState);
    setPhase(GamePhase.Playing);
    setSelectedIndices(new Set());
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
    setDealEnding(false);
    // 报主历史（可选段）：恢复「亮主 / 先前」面板；没有则回到空状态
    const bidRecords = (state.bidHistory ?? []).map(declaration => ({
      player: declaration.player,
      suit: declaration.suit,
      strength: declaration.strength,
      cardIds: declaration.cards.map(card => card.id),
    }));
    setBidState({
      current: bidRecords.length > 0 ? bidRecords[bidRecords.length - 1] : null,
      passes: 0,
      turnIndex: 0,
      history: bidRecords,
    });
    setPlayLogOpen(false);
    setStateImportOpen(false);
    setPendingImportedState(null);
    setConfirmStateImport(false);
  }

  function exportState(
    format: "json" | "jsonc",
    comment = "",
    lineEnding: ExportLineEnding = "lf",
  ) {
    const fileName = `${gameIdRef.current || "shengji"}-state.${
      format === "jsonc" ? "jsonc" : "json"
    }`;
    void saveTextFile(fileName, serializeState(format, comment, lineEnding));
  }

  // 南家报主栏：发牌/叫主/炒底阶段显示（仅南家为手动时），窗口内始终可操作
  const southManual = playerModes[PlayerPosition.South] === PlayerMode.Manual;
  const southIsRobTurn = isRobbing && robTurn === PlayerPosition.South;
  const showBar = southManual
    && (isDealing || (isBidding && !flipping) || southIsRobTurn);
  const barCanAct = !flipping && (isDealing || isBidding || southIsRobTurn);

  /** 被后来的声明盖过的报主记录（含被反主 / 被自己补强），按发生顺序 */
  const earlierDeclarations = bidState.current
    ? bidState.history.filter(decl => decl !== bidState.current)
    : bidState.history;
  /** 面板高度有限：只展示最近 4 条更早的记录（完整记录仍保留在 bidState.history） */
  const shownEarlierDeclarations = earlierDeclarations.slice(-4);
  const hiddenEarlierDeclarationCount =
    earlierDeclarations.length - shownEarlierDeclarations.length;

  /** 报主栏（每家在各自位置）：发牌/叫主阶段 + 炒地皮反主阶段（仅当前询问对象） */
  function renderBiddingBar(position: PlayerPosition, vertical = false) {
    if (playerModes[position] !== PlayerMode.Manual) return null;
    if (isRobbing) {
      if (robTurn !== position) return null;
      return (
        <BiddingBar
          player={position}
          hand={shownHands[position]}
          levelRank={levelRank}
          current={bidState.current}
          canAct={!autoPaused}
          rules={rules}
          vertical={vertical}
          onBid={decl => commitRob(position, decl)}
          onPass={() => passRob(position)}
        />
      );
    }
    if (isBurying || !(isDealing || (isBidding && !flipping))) return null;
    // 炒地皮发牌阶段：只有庄家可以反主；亮主者可以同花色自保，其他人不能报主。
    const chaodipiDeal = rules.variant === GAME_VARIANT_CHAODIPI && isDealing;
    const biddingBanker = presetBankerRef.current ?? bidState.current?.player ?? null;
    const dealLocked = chaodipiDeal
      && bidState.current !== null
      && position !== bidState.current.player
      && position !== biddingBanker;
    // 任何人不能反自己（换门 / 改无主）；同花色自保不受影响。
    const barRules = chaodipiDeal
      ? { ...rules, allowSelfOverride: false }
      : rules;
    return (
      <BiddingBar
        player={position}
        hand={shownHands[position]}
        levelRank={levelRank}
        current={bidState.current}
        canAct={barCanAct && !dealLocked}
        rules={barRules}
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

  // 埋底：显示埋底人的手牌（常规 = 庄家；炒地皮反主后可能不是庄家）
  const burierIsAuto = burier !== null && playerModes[burier] === PlayerMode.Auto;
  const buryingManual = isBurying && burier !== null && !burierIsAuto;
  const bottomOriginIds = buryingManual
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
  // 手机布局：所有手动玩家的出牌栏都统一放在底部（桌面：南家在底部，北家浮在牌桌上方）
  const showBottomPlayBar = turnIsManual
    && (mobileLayout || playingTurn === PlayerPosition.South);

  /** 底部固定显示南家手牌（与桌面一致）；北家/东西家在自己的回合点牌桌内自己的手牌 */
  const handForDisplay = shownHands.S;

  const canSelectHand = (
    (isBurying && burier === PlayerPosition.South && !burierIsAuto)
    || (turnIsManual && playingTurn === PlayerPosition.South)
  );

  // 牌桌上的手牌在自己的回合可点（桌面 / 手机一致）；南家同时可在底部选
  const canSelectPosition = (position: PlayerPosition) => (
    (buryingManual && burier === position)
    || (turnIsManual && playingTurn === position)
  );

  const buryFlat = isBurying
    ? groupCardsForDisplay(
      burier ? shownHands[burier] : [],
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
  // 北家出牌栏：桌面下浮在牌桌上方；手机上统一用底部出牌栏，不再显示这个浮层
  const northPlayBar = !mobileLayout && playingTurn === PlayerPosition.North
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
    if (target instanceof Element && target.closest(".dialog-overlay, .log-overlay")) {
      return;
    }
    if (turnIsManual && playState && !playState.trick.complete) {
      commitPlay();
      return;
    }
    if (buryingManual) confirmBury();
  }

  return (
    <div
      className={appClassName}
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
      {/* ---- 顶部状态信息：桌面两个角落面板；手机压缩成一行 ---- */}
      {mobileLayout
        ? (
          <MobileStatusBar
            levels={levels}
            laps={laps}
            levelRank={levelRank}
            banker={banker}
            trumpSuit={trumpSuit}
            bottomTrump={bottomTrump}
            bidState={bidState}
            flipTrumpCard={flipTrumpCard}
            shownEarlierDeclarations={shownEarlierDeclarations}
            hiddenEarlierDeclarationCount={hiddenEarlierDeclarationCount}
            onToggleFlipLog={() => setShowFlipLog(v => !v)}
            playState={playState}
            voids={voids}
            throwBlocked={isPlaying && Boolean(playState?.trick.throwBlocked)}
            handPosition={PlayerPosition.South}
            handMode={playerModes[PlayerPosition.South]}
            handCount={handForDisplay.length}
            onToggleHandMode={() => toggleMode(PlayerPosition.South)}
          />
        )
        : (
          <>
            {/* ---- 左上角：双方等级（打几 / 级牌） ---- */}
            <LevelPanel
              levels={levels}
              laps={laps}
              banker={banker}
              bidState={bidState}
              bottomTrump={bottomTrump}
              trumpSuit={trumpSuit}
              flipTrumpCard={flipTrumpCard}
              shownEarlierDeclarations={shownEarlierDeclarations}
              hiddenEarlierDeclarationCount={hiddenEarlierDeclarationCount}
              onToggleFlipLog={() => setShowFlipLog(v => !v)}
            />

            {/* ---- 右上角：比分 / 断门（放在北家手牌右侧的空白处，避免压住手牌） ---- */}
            <StatusPanel playState={playState} voids={voids} />
          </>
        )}

      {/* ---- 顶部：北家 ---- */}
      <NorthStage
        cards={shownHands.N}
        levelRank={levelRank}
        trumpSuit={trumpSuit}
        faceUp={visibility.N || (isRobbing && robTurn === PlayerPosition.North)}
        playerMode={playerModes[PlayerPosition.North]}
        sourceCardIds={buryingManual && burier === PlayerPosition.North
          ? bottomOriginIds
          : undefined}
        selectedIndices={canSelectPosition(PlayerPosition.North)
          ? effectiveSelectedIndices
          : undefined}
        onToggleVisibility={() => toggleVisibility(PlayerPosition.North)}
        onToggleMode={() => toggleMode(PlayerPosition.North)}
        onToggleCard={canSelectPosition(PlayerPosition.North)
          ? toggleCard
          : undefined}
        onRangeSelect={canSelectPosition(PlayerPosition.North)
          ? selectRange
          : undefined}
        bidBar={northBidBar}
        playBar={northPlayBar}
        dense={mobileLayout}
        handFitWidth={mobileLayout ? layoutMode.width - 20 : undefined}
      />

      {/* ---- 中部：西家 + 牌桌 + 东家 ---- */}
      <div className={mobileLayout && isRoundEnd ? "table table--round-end" : "table"}>
        {/* 西家 */}
        <div className="table__west">
          <div className={northBidBar && visibility.W
            ? "side-line side-line--below-bid"
            : "side-line"}
          >
          {/* 报主栏放在最外侧（牌桌左沿）：位置不随手牌宽窄变化 */}
          {westBidBar}
          <OpponentHand
            position={PlayerPosition.West}
            cards={shownHands.W}
            levelRank={levelRank}
            trumpSuit={trumpSuit}
            faceUp={visibility.W || (isRobbing && robTurn === PlayerPosition.West)}
            showToggle={true}
            onToggleVisibility={() => toggleVisibility(PlayerPosition.West)}
            playerMode={playerModes[PlayerPosition.West]}
            onToggleMode={() => toggleMode(PlayerPosition.West)}
            sourceCardIds={buryingManual && burier === PlayerPosition.West
              ? bottomOriginIds
              : undefined}
            selectedIndices={canSelectPosition(PlayerPosition.West)
              ? effectiveSelectedIndices
              : undefined}
            onToggleCard={canSelectPosition(PlayerPosition.West)
              ? toggleCard
              : undefined}
            dense={mobileLayout}
          />
          </div>
          {!mobileLayout && playingTurn === PlayerPosition.West && (
            <div className="table__west-playbar">
              {renderPlayBar(true)}
            </div>
          )}
        </div>

        {/* 牌桌中心 */}
        <TableCenter
          declareToast={declareToast}
          isPlaying={isPlaying}
          isRoundEnd={isRoundEnd}
          isDealing={isDealing}
          isDealEnding={dealEnding}
          isBidding={isBidding}
          isBurying={isBurying}
          isRobbing={isRobbing}
          robTurn={robTurn}
          robTurnIsAuto={robTurn !== null && playerModes[robTurn] === PlayerMode.Auto}
          autoPaused={autoPaused}
          hasNorthBidBar={northBidBar !== null}
          bidState={bidState}
          trumpSuit={trumpSuit}
          levelRank={levelRank}
          bidSeconds={bidSeconds}
          flipping={flipping}
          burierIsAuto={burierIsAuto}
          burier={burier}
          banker={banker}
          selectedCount={selectedIndices.size}
          playState={playState}
          animatingCardIds={animatingCardIds}
          levels={levels}
          laps={laps}
          levelSettlement={levelSettlement}
          levelPoints={levelPoints}
          buriedCards={buriedCards}
          bottom={bottomRef.current}
          originalBottom={fullHandsRef.current
            ? originalBottomRef.current
            : null}
          bottomRevealOpen={bottomRevealOpen}
          onOpenBottomReveal={() => setBottomRevealOpen(true)}
          onCloseBottomReveal={() => setBottomRevealOpen(false)}
          flipCount={flipCount}
          flipLog={flipLog}
          showFlipLog={showFlipLog}
          canUndo={canUndo}
          undoSteps={undoTarget?.steps ?? 0}
          undoTitle={undoTitle}
          onUndo={undo}
          onResumeAuto={() => setAutoPaused(false)}
          onViewPlayLog={() => openPlayLog("full")}
          onViewInitialHands={fullHandsRef.current
            ? () => setInitialHandsOpen(true)
            : undefined}
          onNextRound={startNextRound}
          dense={mobileLayout}
        />

        {/* 东家 */}
        <div className="table__east">
          <div className={northBidBar && visibility.E
            ? "side-line side-line--below-bid"
            : "side-line"}
          >
          <OpponentHand
            position={PlayerPosition.East}
            cards={shownHands.E}
            levelRank={levelRank}
            trumpSuit={trumpSuit}
            faceUp={visibility.E || (isRobbing && robTurn === PlayerPosition.East)}
            showToggle={true}
            onToggleVisibility={() => toggleVisibility(PlayerPosition.East)}
            playerMode={playerModes[PlayerPosition.East]}
            onToggleMode={() => toggleMode(PlayerPosition.East)}
            sourceCardIds={buryingManual && burier === PlayerPosition.East
              ? bottomOriginIds
              : undefined}
            selectedIndices={canSelectPosition(PlayerPosition.East)
              ? effectiveSelectedIndices
              : undefined}
            onToggleCard={canSelectPosition(PlayerPosition.East)
              ? toggleCard
              : undefined}
            dense={mobileLayout}
          />
          {eastBidBar}
          </div>
          {!mobileLayout && playingTurn === PlayerPosition.East && (
            <div className="table__east-playbar">
              {renderPlayBar(true)}
            </div>
          )}
        </div>
      </div>

      {/* ---- 底部：南家（玩家）/ 庄家埋底 ---- */}
      <BottomArea
        isBurying={isBurying}
        isDealing={isDealing}
        isBidding={isBidding}
        banker={banker}
        burier={burier}
        burierIsAuto={burierIsAuto}
        autoPaused={autoPaused}
        selectedCount={selectedIndices.size}
        selectedBuriedPoints={selectedBuriedPoints}
        onConfirmBury={confirmBury}
        onClearSelection={() => setSelectedIndices(new Set())}
        onHintBury={hintBury}
        reservePlayBarRow={reservePlayBarRow}
        playState={playState}
        playBar={showBottomPlayBar ? renderPlayBar() : null}
        showBar={showBar}
        southManual={southManual}
        southBidBar={!isBurying && showBar
          ? renderBiddingBar(PlayerPosition.South)
          : null}
        requiredBottomCount={BOTTOM_COUNT}
        hand={handForDisplay}
        handPosition={PlayerPosition.South}
        trumpSuit={trumpSuit}
        levelRank={levelRank}
        canSelectHand={canSelectHand}
        selectedIndices={effectiveSelectedIndices}
        onToggleCard={toggleCard}
        onRangeSelect={selectRange}
        buryingManual={buryingManual}
        bottomOriginIds={bottomOriginIds}
        handMode={playerModes[PlayerPosition.South]}
        onToggleMode={() => toggleMode(PlayerPosition.South)}
        dense={mobileLayout}
        handFitWidth={mobileLayout ? layoutMode.width - 20 : undefined}
      />

      {/* 甩牌被拦：只告知出牌者「被拦了」，不透露是谁 / 哪些牌 / 对方持有什么；
          手机布局把这个提示并入顶部状态条（见 MobileStatusBar） */}
      {!mobileLayout && isPlaying && playState?.trick.throwBlocked && (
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
        showPrivilegeMark={phase !== GamePhase.RoundEnd}
        record={logRef.current}
        banker={banker}
        serialize={serializeLog}
        onExport={exportLog}
        onClose={() => setPlayLogOpen(false)}
        dense={mobileLayout}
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

      {/* 四家初始手牌（查看菜单或结算里打开）：可切换埋底前 / 埋底后 */}
      <InitialHandsDialog
        open={initialHandsOpen}
        hands={fullHandsRef.current}
        bottomCards={originalBottomRef.current}
        buriedCards={buriedCards}
        banker={banker}
        trumpSuit={trumpSuit}
        levelRank={levelRank}
        onClose={() => setInitialHandsOpen(false)}
        dense={mobileLayout}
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

      {/* 退出确认：Android 返回键在对局中触发（Web 上没有这个入口） */}
      <ConfirmDialog
        open={confirmExit}
        title="退出游戏？"
        description="当前对局进度不会保存，退出后需要重新开局。确定退出吗？"
        confirmLabel="退出"
        cancelLabel="继续玩"
        danger={true}
        onConfirm={() => {
          setConfirmExit(false);
          void exitApp();
        }}
        onCancel={() => setConfirmExit(false)}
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
      <RulesDialog
        open={showRules}
        startLevels={startLevels}
        rules={rules}
        onClose={() => setShowRules(false)}
      />

      {/* 本局洗牌种子（只读）：每局随机生成；重新发牌时可指定 */}
      <SeedDialog
        open={showSeed}
        dealSeed={dealSeed}
        copied={seedCopied}
        onCopy={copySeed}
        onClose={() => setShowSeed(false)}
      />

      {/* 重新发牌确认框：随机种子 / 使用当前种子 / 指定种子 */}
      <RedealDialog
        open={confirmRedeal}
        dealSeed={dealSeed}
        mode={redealMode}
        seedInput={redealSeedInput}
        seedValid={redealSeedValid}
        onModeChange={setRedealMode}
        onSeedInputChange={setRedealSeedInput}
        onConfirm={confirmRedealRound}
        onCancel={() => setConfirmRedeal(false)}
      />

      {/* 新的一局确认框：起始等级 / 规则 / 种子 / 庄家 */}
      <NewGameDialog
        open={confirmNewGame}
        dealSeed={dealSeed}
        startLevels={draftStartLevels}
        rules={draftRules}
        seedMode={draftSeedMode}
        seedInput={draftSeedInput}
        bankerMode={draftBankerMode}
        seedValid={draftNewGameSeedValid}
        onStartLevelChange={(team, level) => {
          const next = { ...draftStartLevels, [team]: level };
          setDraftStartLevels(next);
          if (requiresSpecifiedBanker(next) && draftBankerMode === "bid") {
            setDraftBankerMode(PlayerPosition.East);
          }
        }}
        onRulesChange={next => {
          setDraftRules(next);
          const normalized = initialLevelBoard(
            draftStartLevels,
            next.includeNoTrumpLevel,
          );
          setDraftStartLevels(normalized);
          if (requiresSpecifiedBanker(normalized) && draftBankerMode === "bid") {
            setDraftBankerMode(PlayerPosition.East);
          }
        }}
        onSeedModeChange={setDraftSeedMode}
        onSeedInputChange={setDraftSeedInput}
        onBankerModeChange={setDraftBankerMode}
        onConfirm={startNewGameFromDialog}
        onCancel={() => setConfirmNewGame(false)}
      />
    </div>
  );
}

export default App;
