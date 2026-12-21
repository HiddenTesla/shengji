import {
  type Card,
  type PlayerPosition,
  type PlayedCards,
  type Suit,
  type Trick,
  ALL_POSITIONS,
  GamePhase,
  HandType,
  PlayerPosition as Position,
  RANK_NAME,
  Rank,
  Suit as CardSuit,
  Team,
  nextPlayer,
  teamOf,
} from './types.ts';
import { type BidStrength } from './bidding.ts';
import { type LapBoard, type LevelBoard } from './rank.ts';
import { analyzeShape, sortPlayedDesc } from './hand.ts';
import { type JsonCardId, encodeCards } from './playlog.ts';
import {
  type Hands,
  type PlayState,
  type TrickState,
  applyPlay,
  collectTrick,
  createPlayState,
  doorOf,
  judgeTrick,
} from './play.ts';

/** 导入结果里的报主记录 */
export interface ParsedBidRecord {
  player: PlayerPosition;
  /** null = 无主 */
  suit: Suit | null;
  strength: BidStrength;
  cards: Card[];
}

/** 导入结果里的一墩已完成出牌 */
export interface ParsedTrickRecord {
  leadPlayer: PlayerPosition;
  winner: PlayerPosition | null;
  points: number;
  scoreAfter: { defendingPoints: number; bankerEscapePoints: number } | null;
  plays: { player: PlayerPosition; cards: Card[] }[];
}

export interface ParsedGameState {
  levels: LevelBoard;
  laps: LapBoard;
  banker: PlayerPosition;
  trumpSuit: Suit | null;
  bottomCards: Card[];
  hands: Hands;
  playState: PlayState;
  cardIdMap: Map<string, string>;
  /** 本局已完成墩的出牌记录；老格式 / 缺失时为 null（无法悔牌） */
  playHistory: ParsedTrickRecord[] | null;
  /** 报主历史（含被反主覆盖的声明）；缺失时为 null */
  bidHistory: ParsedBidRecord[] | null;
}

const POSITIONS = [
  Position.East,
  Position.South,
  Position.West,
  Position.North,
] as const;

const TEAMS = [
  [Team.NS, '南北'],
  [Team.EW, '东西'],
] as const;

function objectValue(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${path} 必须是对象`);
  }
  return value as Record<string, unknown>;
}

function arrayValue(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path} 必须是数组`);
  return value;
}

function stringValue(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new Error(`${path} 必须是字符串`);
  return value;
}

function positionValue(value: unknown, path: string): PlayerPosition {
  const text = stringValue(value, path);
  const byName = POSITIONS.find(pos => text === `${positionName(pos)}家`);
  const byCode = POSITIONS.find(pos => text === pos);
  const position = byName ?? byCode;
  if (!position) throw new Error(`${path} 不是有效的玩家方位`);
  return position;
}

function positionName(position: PlayerPosition): string {
  switch (position) {
    case Position.East:
      return '东';
    case Position.South:
      return '南';
    case Position.West:
      return '西';
    case Position.North:
      return '北';
  }
}

function rankValue(value: unknown, path: string): Rank {
  const text = typeof value === 'string' ? value : String(value);
  const trimmed = text.trim();
  // 「无主」等级（位于 A 之上）：兼容中文与 ASCII 写法
  if (trimmed === '无主' || trimmed.toLowerCase() === 'none') return Rank.NoTrump;
  const ranks: Record<string, Rank> = {
    '2': Rank.Two,
    '3': Rank.Three,
    '4': Rank.Four,
    '5': Rank.Five,
    '6': Rank.Six,
    '7': Rank.Seven,
    '8': Rank.Eight,
    '9': Rank.Nine,
    '10': Rank.Ten,
    J: Rank.Jack,
    Q: Rank.Queen,
    K: Rank.King,
    A: Rank.Ace,
  };
  const rank = ranks[text];
  if (rank === undefined) throw new Error(`${path} 不是有效级牌`);
  return rank;
}

const SUIT_BY_TEXT: Record<string, Suit> = {
  S: CardSuit.Spade,
  H: CardSuit.Heart,
  C: CardSuit.Club,
  D: CardSuit.Diamond,
  '♠': CardSuit.Spade,
  '♥': CardSuit.Heart,
  '♣': CardSuit.Club,
  '♦': CardSuit.Diamond,
};

/** 花色文本 → 花色（兼容 `S` / `♠` / `♠（S）`；无主由调用方处理） */
function suitText(text: string): Suit | undefined {
  const match = /^(?:([SHCD])|([♠♥♣♦]))(?:（([SHCD])）)?$/.exec(text);
  const code = match?.[1] ?? match?.[3] ?? match?.[2];
  if (match?.[1] && match[3] && match[1] !== match[3]) return undefined;
  return code ? SUIT_BY_TEXT[code] : undefined;
}

function suitValue(value: unknown): Suit | null {
  const text = stringValue(value, 'trumpSuit').trim();
  // 新导出格式：“none” = 无主，“undecided” = 尚未叫主
  if (text === '无主' || text.toLowerCase() === 'none') return null;
  if (text.toLowerCase() === 'undecided') {
    throw new Error('trumpSuit 未定，请先在叫主完成后导出 / 导入局面');
  }
  const suit = suitText(text);
  if (!suit) throw new Error('trumpSuit 必须是有效花色或“无主”');
  return suit;
}

/** 报主记录里的花色：null / `none` / `无主` = 无主 */
function bidSuitValue(value: unknown, path: string): Suit | null {
  if (value === null || value === undefined) return null;
  const text = stringValue(value, path).trim();
  if (text === '无主' || text.toLowerCase() === 'none') return null;
  const suit = suitText(text);
  if (!suit) throw new Error(`${path} 必须是有效花色或 null（无主）`);
  return suit;
}

function parseCard(value: unknown, path: string): Card {
  const id = stringValue(value, path);
  const match = /^([SHCDJ])(2|3|4|5|6|7|8|9|10|11|12|13|14|16|17)#([01])$/.exec(id);
  if (!match) throw new Error(`${path} 卡牌 ID 无效：${id}`);
  const suit = match[1] as Suit;
  const rank = Number(match[2]) as Rank;
  if ((suit === CardSuit.Joker) !== (rank === Rank.SmallJoker || rank === Rank.BigJoker)) {
    throw new Error(`${path} 卡牌花色与牌面不匹配：${id}`);
  }
  return { id, suit, rank };
}

function cardsValue(value: unknown, path: string): Card[] {
  return arrayValue(value, path).map((card, index) => parseCard(card, `${path}[${index}]`));
}

function integerValue(value: unknown, path: string, minimum: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < minimum) {
    throw new Error(`${path} 必须是大于等于 ${minimum} 的整数`);
  }
  return value;
}

/** 可选数组：undefined / null → null（老格式没有这些段） */
function optionalArray(value: unknown, path: string): unknown[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new Error(`${path} 必须是数组`);
  return value;
}

/** 可选：`{ defendingPoints, bankerEscapePoints }` */
function scoreAfterValue(
  value: unknown,
  path: string,
): { defendingPoints: number; bankerEscapePoints: number } | null {
  if (value === undefined || value === null) return null;
  const object = objectValue(value, path);
  return {
    defendingPoints: integerValue(object.defendingPoints, `${path}.defendingPoints`, 0),
    bankerEscapePoints: integerValue(object.bankerEscapePoints, `${path}.bankerEscapePoints`, 0),
  };
}

/**
 * 可选段 `playHistory`：本局已完成墩的出牌记录。
 * 缺失 / null → null（导入照常进行，只是没有记录、不能悔牌）。
 */
function parsePlayHistory(value: unknown): ParsedTrickRecord[] | null {
  const entries = optionalArray(value, 'playHistory');
  if (entries === null) return null;
  return entries.map((entry, index): ParsedTrickRecord => {
    const path = `playHistory[${index}]`;
    const trick = objectValue(entry, path);
    const plays = arrayValue(trick.plays, `${path}.plays`)
      .map((playValue, playIndex) => {
        const playPath = `${path}.plays[${playIndex}]`;
        const play = objectValue(playValue, playPath);
        return {
          player: positionValue(play.player, `${playPath}.player`),
          cards: cardsValue(play.cards, `${playPath}.cards`),
        };
      });
    if (plays.length === 0 || plays.length > POSITIONS.length) {
      throw new Error(`${path}.plays 必须有 1~4 手牌`);
    }
    if (new Set(plays.map(play => play.player)).size !== plays.length) {
      throw new Error(`${path}.plays 中同一家不能重复出牌`);
    }
    const winner = trick.winner === undefined || trick.winner === null
      ? null
      : positionValue(trick.winner, `${path}.winner`);
    return {
      leadPlayer: positionValue(trick.leadPlayer, `${path}.leadPlayer`),
      winner,
      points: trick.points === undefined
        ? 0
        : integerValue(trick.points, `${path}.points`, 0),
      scoreAfter: scoreAfterValue(trick.scoreAfter, `${path}.scoreAfter`),
      plays,
    };
  });
}

/**
 * 可选段 `bidHistory`：报主历史（含被反主覆盖的声明）。
 * 缺失 / null → null。
 */
function parseBidHistory(value: unknown): ParsedBidRecord[] | null {
  const entries = optionalArray(value, 'bidHistory');
  if (entries === null) return null;
  return entries.map((entry, index): ParsedBidRecord => {
    const path = `bidHistory[${index}]`;
    const declaration = objectValue(entry, path);
    const strength = integerValue(declaration.strength, `${path}.strength`, 1);
    if (strength > 4) throw new Error(`${path}.strength 必须是 1~4`);
    return {
      player: positionValue(declaration.player, `${path}.player`),
      suit: bidSuitValue(declaration.suit, `${path}.suit`),
      strength: strength as BidStrength,
      cards: cardsValue(declaration.cards, `${path}.cards`),
    };
  });
}

function parseJsonc(text: string): unknown {
  let withoutComments = '';
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];
    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      withoutComments += char;
    }
    else if (char === '/' && next === '/') {
      while (index < text.length && text[index] !== '\n') index++;
      withoutComments += '\n';
    }
    else if (char === '/' && next === '*') {
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
        if (text[index] === '\n') withoutComments += '\n';
        index++;
      }
      if (index >= text.length) throw new Error('JSONC 注释未闭合');
      index++;
    }
    else {
      withoutComments += char;
    }
  }

  let withoutTrailingCommas = '';
  inString = false;
  escaped = false;
  for (let index = 0; index < withoutComments.length; index++) {
    const char = withoutComments[index];
    if (inString) {
      withoutTrailingCommas += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    if (char === ',') {
      let nextIndex = index + 1;
      while (/\s/.test(withoutComments[nextIndex] ?? '')) nextIndex++;
      if (withoutComments[nextIndex] === '}' || withoutComments[nextIndex] === ']') continue;
    }
    withoutTrailingCommas += char;
  }

  try {
    return JSON.parse(withoutTrailingCommas) as unknown;
  }
  catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`局面 JSON/JSONC 格式错误：${detail}`);
  }
}

/** Parse and validate an exported playing snapshot for replay or AI analysis. */
export function parseGameState(text: string): ParsedGameState {
  const root = objectValue(parseJsonc(text), '局面');
  if (root.schemaVersion !== 1) {
    throw new Error('不支持的局面格式版本（schemaVersion 必须为 1）');
  }
  if (root.phase !== GamePhase.Playing) {
    throw new Error('仅支持导入出牌阶段的局面，请先在出牌阶段导出局面');
  }

  const levelObject = objectValue(root.levels, 'levels');
  const lapObject = objectValue(root.laps, 'laps');
  const levels = {} as LevelBoard;
  const laps = {} as LapBoard;
  for (const [team, name] of TEAMS) {
    // 新格式的键是队伍代码（NS / EW），旧格式是中文（南北 / 东西）
    levels[team] = rankValue(
      levelObject[team] ?? levelObject[name],
      `levels.${team}`,
    );
    laps[team] = integerValue(
      lapObject[team] ?? lapObject[name],
      `laps.${team}`,
      1,
    );
  }

  const banker = positionValue(root.banker, 'banker');
  const trumpSuit = suitValue(root.trumpSuit);
  const levelRank = levels[teamOf(banker)];
  if (levelRank === Rank.NoTrump && trumpSuit !== null) {
    throw new Error('无主等级下没有主花色（trumpSuit 必须为 none）');
  }
  // 可选段：老格式没有这些字段 → null（仍可导入，只是没有记录 / 不能悔牌）
  const playHistory = parsePlayHistory(root.playHistory)?.map(trick => ({
    ...trick,
    plays: trick.plays.map(play => ({
      player: play.player,
      cards: sortPlayedDesc(play.cards, trumpSuit, levelRank),
    })),
  })) ?? null;
  const bidHistory = parseBidHistory(root.bidHistory);
  const score = objectValue(root.score, 'score');
  const defendingPoints = integerValue(score.defendingPoints, 'score.defendingPoints', 0);
  const bankerPoints = integerValue(score.bankerEscapePoints, 'score.bankerEscapePoints', 0);
  const bottomCards = cardsValue(root.bottomCards, 'bottomCards');
  if (bottomCards.length !== 8) throw new Error('bottomCards 必须包含 8 张底牌');

  const handsObject = objectValue(root.remainingHands, 'remainingHands');
  const hands = {} as Hands;
  for (const position of POSITIONS) {
    // 新格式用方位代码（E / S / W / N），旧格式用中文（东家 / 南家 / ...）
    hands[position] = cardsValue(
      handsObject[position] ?? handsObject[`${positionName(position)}家`],
      `remainingHands.${position}`,
    );
  }

  const currentTrickObject = objectValue(root.currentTrick, 'currentTrick');
  const leadPlayer = positionValue(currentTrickObject.leader, 'currentTrick.leader');
  const played = arrayValue(currentTrickObject.played, 'currentTrick.played')
    .map((value, index): PlayedCards => {
      const path = `currentTrick.played[${index}]`;
      const play = objectValue(value, path);
      // 与 applyPlay 一致：导入的出牌也按「展示顺序」规范化（同门聚拢、从大到小）
      const cards = sortPlayedDesc(
        cardsValue(play.cards, `${path}.cards`),
        trumpSuit,
        levelRank,
      );
      if (cards.length === 0) throw new Error(`${path}.cards 不能为空`);
      return {
        player: positionValue(play.player, `${path}.player`),
        cards,
        handType: analyzeShape(cards, trumpSuit, levelRank).type,
      };
    });
  if (played.length > POSITIONS.length) throw new Error('当前墩最多只能有四家出牌');
  if (new Set(played.map(play => play.player)).size !== played.length) {
    throw new Error('当前墩中同一家不能重复出牌');
  }

  for (let index = 0; index < played.length; index++) {
    const expected = index === 0 ? leadPlayer : nextPlayer(played[index - 1].player);
    if (played[index].player !== expected) {
      throw new Error('当前墩的出牌顺序与领出者不匹配');
    }
    if (played[index].cards.length !== played[0].cards.length) {
      throw new Error('当前墩每家的出牌张数必须一致');
    }
  }

  const complete = played.length === POSITIONS.length;
  const turn = currentTrickObject.turn === null
    ? null
    : positionValue(currentTrickObject.turn, 'currentTrick.turn');
  const expectedTurn = played.length === 0
    ? leadPlayer
    : nextPlayer(played[played.length - 1].player);
  if (complete ? turn !== null : turn !== expectedTurn) {
    throw new Error('currentTrick.turn 与当前墩出牌顺序不匹配');
  }

  const allCurrentCards = [
    ...bottomCards,
    ...POSITIONS.flatMap(position => hands[position]),
    ...played.flatMap(play => play.cards),
    ...(playHistory ?? []).flatMap(trick => trick.plays.flatMap(play => play.cards)),
  ];
  const cardIds = allCurrentCards.map(card => card.id);
  if (new Set(cardIds).size !== cardIds.length) {
    throw new Error('底牌、剩余手牌、当前墩与出牌记录不能包含重复卡牌 ID');
  }
  const cardIdMap = new Map(cardIds.map(id => [id, id]));

  const leadCards = played[0]?.cards;
  const leadShape = leadCards
    ? analyzeShape(leadCards, trumpSuit, levelRank)
    : null;
  const leadCard = leadCards?.[0] ?? null;
  const trick: TrickState = {
    leadPlayer,
    leadDoor: leadShape && leadCard ? doorOf(leadCard, trumpSuit, levelRank) : null,
    leadCount: leadCards?.length ?? 0,
    leadType: leadShape?.type ?? HandType.Single,
    leadPairs: leadShape?.pairs ?? 0,
    leadTractor: leadShape?.tractor ?? 0,
    leadMaxTractor: leadShape?.maxTractor ?? 0,
    leadTractorRuns: leadShape?.tractorRuns ?? [],
    throwBlocked: false,
    throwAttempt: [],
    plays: played,
    complete,
    winner: null,
  };
  if (complete) trick.winner = judgeTrick(trick, trumpSuit, levelRank);

  const tricks: Trick[] = (playHistory ?? []).map((record): Trick => ({
    plays: record.plays.map(play => ({
      player: play.player,
      cards: play.cards,
      handType: analyzeShape(play.cards, trumpSuit, levelRank).type,
    })),
    leadPlayer: record.leadPlayer,
    winner: record.winner,
    points: record.points,
  }));

  return {
    levels,
    laps,
    banker,
    trumpSuit,
    bottomCards,
    hands,
    cardIdMap,
    playHistory,
    bidHistory,
    playState: {
      banker,
      turn: complete ? leadPlayer : expectedTurn,
      trick,
      tricks,
      defendingPoints,
      bankerPoints,
      bottom: null,
    },
  };
}

// ------------------------------------------------------------
// 导出局面（纯 ASCII）
// ------------------------------------------------------------

/** 导出快照里的当前墩 */
export interface ExportTrick {
  leader: PlayerPosition;
  plays: { player: PlayerPosition; cards: Card[] }[];
  turn: PlayerPosition | null;
}

/** 导出：本局已完成墩的出牌记录（导入后用于回看 / 重建撤销栈） */
export interface ExportTrickRecord {
  leadPlayer: PlayerPosition;
  winner: PlayerPosition;
  points: number;
  scoreAfter: { defendingPoints: number; bankerEscapePoints: number };
  plays: { player: PlayerPosition; cards: JsonCardId[] }[];
}

/** 导出：一次报主记录（含被反主覆盖的声明） */
export interface ExportBidRecord {
  player: PlayerPosition;
  /** null = 无主 */
  suit: Suit | null;
  /** 1 = 单张 / 2 = 一对 / 3 = 对小王 / 4 = 对大王 */
  strength: BidStrength;
  cards: JsonCardId[];
}

export interface ExportStateInput {
  /** 自由文本注释（写在导出文本最前，导入时完全忽略） */
  comment?: string;
  phase: GamePhase;
  levels: LevelBoard;
  laps: LapBoard;
  banker: PlayerPosition | null;
  trumpSuit: Suit | null;
  /** 主牌是否已确定（发牌 / 叫主阶段为 false → 导出 "undecided"） */
  trumpDecided: boolean;
  defendingPoints: number;
  bankerEscapePoints: number;
  /** 底牌（埋底后为已埋的 8 张，否则为原始底牌） */
  bottomCards: Card[];
  hands: Hands;
  currentTrick: ExportTrick | null;
  /** 本局已完成墩的出牌记录（可选；缺失时导入后退化为「无记录、不能悔牌」） */
  playHistory?: ExportTrickRecord[];
  /** 报主历史（可选；同 playHistory） */
  bidHistory?: ExportBidRecord[];
  /** 稳定卡牌 ID 映射（见 playlog.ts::encodeCards） */
  cardIdMap: Map<string, string>;
}

/**
 * 生成可导出的局面快照，**所有键与值都是 ASCII**（不含中文 / 花色符号）：
 * - `levels` / `laps` 的键是队伍代码 `NS` / `EW`；
 * - 方位是 `E` / `S` / `W` / `N`；
 * - `trumpSuit` 是 `S` / `H` / `C` / `D`、`none`（无主）或 `undecided`（未定）；
 * - 卡牌 ID 形如 `S5#0`。
 *
 * 第一个字段 `comment` 是自由文本说明（用户可写任意内容），`parseGameState` 完全忽略它。
 *
 * 导入端 `parseGameState` 同时兼容这种格式和旧的中文键格式。
 */
/** 导出用的等级文本：无主等级导出为 ASCII 的 none，其余用牌面名 */
function exportLevelName(level: Rank): string {
  return level === Rank.NoTrump ? 'none' : RANK_NAME[level];
}

export function buildStateSnapshot(
  input: ExportStateInput,
): Record<string, unknown> {
  const trumpSuit = input.trumpSuit !== null
    ? input.trumpSuit
    : input.trumpDecided ? 'none' : 'undecided';
  return {
    comment: input.comment ?? '',
    schemaVersion: 1,
    phase: input.phase,
    levels: {
      NS: exportLevelName(input.levels[Team.NS]),
      EW: exportLevelName(input.levels[Team.EW]),
    },
    laps: {
      NS: input.laps[Team.NS],
      EW: input.laps[Team.EW],
    },
    banker: input.banker,
    trumpSuit,
    score: {
      defendingPoints: input.defendingPoints,
      bankerEscapePoints: input.bankerEscapePoints,
    },
    bottomCards: encodeCards(input.cardIdMap, input.bottomCards),
    remainingHands: Object.fromEntries(ALL_POSITIONS.map(position => [
      position,
      encodeCards(input.cardIdMap, input.hands[position]),
    ])),
    currentTrick: input.currentTrick
      ? {
          leader: input.currentTrick.leader,
          played: input.currentTrick.plays.map(play => ({
            player: play.player,
            cards: encodeCards(input.cardIdMap, play.cards),
          })),
          turn: input.currentTrick.turn,
        }
      : null,
    // 出牌记录 / 报主历史：可选段，导入端缺失时仍能解析（但无法悔牌）
    playHistory: (input.playHistory ?? []).map(trick => ({
      leadPlayer: trick.leadPlayer,
      winner: trick.winner,
      points: trick.points,
      scoreAfter: {
        defendingPoints: trick.scoreAfter.defendingPoints,
        bankerEscapePoints: trick.scoreAfter.bankerEscapePoints,
      },
      plays: trick.plays.map(play => ({
        player: play.player,
        cards: play.cards,
      })),
    })),
    bidHistory: (input.bidHistory ?? []).map(declaration => ({
      player: declaration.player,
      suit: declaration.suit,
      strength: declaration.strength,
      cards: declaration.cards,
    })),
    cardIdFormat: 'suit code + rank#copy, e.g. S5#0',
  };
}

/** JSON 标量（字符串 / 数字 / 布尔 / null） */
function isJsonScalar(value: unknown): boolean {
  return value === null
    || typeof value === "string"
    || typeof value === "number"
    || typeof value === "boolean";
}

/**
 * 缩进 2 的 JSON 输出，但**纯标量数组压成一行**（如 `remainingHands` 的卡牌 ID 列表），
 * 避免每张牌各占一行。`jsonc` 时给多行对象 / 多行数组补尾逗号（与 `playlog.ts::toJsonc` 一致）。
 */
function formatJsonValue(value: unknown, indent: string, jsonc: boolean): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every(isJsonScalar)) {
      return `[${value.map(item => JSON.stringify(item)).join(", ")}]`;
    }
    const inner = `${indent}  `;
    const lines = value.map(item => `${inner}${formatJsonValue(item, inner, jsonc)}`);
    if (jsonc) lines[lines.length - 1] += ",";
    return `[\n${lines.join(",\n")}\n${indent}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    const inner = `${indent}  `;
    const lines = entries.map(([key, item]) => (
      `${inner}${JSON.stringify(key)}: ${formatJsonValue(item, inner, jsonc)}`
    ));
    if (jsonc) lines[lines.length - 1] += ",";
    return `{\n${lines.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** 导出文本的换行符：`lf`（Linux / 默认）、`crlf`（Windows）、`cr`（旧式 macOS） */
export type ExportLineEnding = "lf" | "crlf" | "cr";

const LINE_ENDING_TEXT: Record<ExportLineEnding, string> = {
  lf: "\n",
  crlf: "\r\n",
  cr: "\r",
};

/**
 * 局面快照 → 导出文本（JSON / JSONC）。
 * 与 `JSON.stringify(snapshot, null, 2)` 唯一的差别是**纯标量数组保持单行**，
 * 这样 `remainingHands` / `bottomCards` / `currentTrick.played[].cards` 里的牌不会一张一行。
 *
 * `lineEnding` 只影响输出文本的换行符（默认 LF）；导入端三种换行都能解析。
 */
export function serializeStateSnapshot(
  snapshot: Record<string, unknown>,
  format: "json" | "jsonc",
  lineEnding: ExportLineEnding = "lf",
): string {
  const body = formatJsonValue(snapshot, "", format === "jsonc");
  const ending = LINE_ENDING_TEXT[lineEnding];
  // 输出里不会有裸 \r（JSON.stringify 会把字符串内的 CR 转义成 \\r）
  return `${ending === "\n" ? body : body.split("\n").join(ending)}${ending}`;
}

// ------------------------------------------------------------
// 用出牌记录重放（导入后重建「可悔牌」的快照栈）
// ------------------------------------------------------------

/** 重放得到的一个决策点：某家出牌前的完整状态 */
export interface ReplaySnapshot {
  /** 出牌前的手牌 */
  hands: Hands;
  /** 出牌前的状态 */
  playState: PlayState;
  /** 该手由谁打出（供调用方判断是否托管） */
  player: PlayerPosition;
  /** 快照前已经收下的墩数 */
  completedTricks: number;
  /** 快照时本墩已出的手数（0 = 还没人出牌） */
  playsInTrick: number;
}

/**
 * 用导出的 `playHistory` + 当前墩从头重放，得到每一手出牌前的状态。
 * 重放结果与导入的快照（手牌 / 当前墩 / 分数 / 墩数）必须一致，否则返回 null
 * —— 调用方应退化为「没有记录、不能悔牌」，但导入本身仍然成功。
 */
export function replayPlayHistory(input: {
  hands: Hands;
  playState: PlayState;
  playHistory: ParsedTrickRecord[];
  banker: PlayerPosition;
  trumpSuit: Suit | null;
  levelRank: Rank;
  /** 底牌（最后一墩抠底用；埋底后传已埋的 8 张） */
  bottomCards: Card[];
}): ReplaySnapshot[] | null {
  const { hands, playState, playHistory, banker, trumpSuit, levelRank, bottomCards } = input;

  // 用当前手牌倒推开始时的 25 张：把已经打出的牌按人加回去
  const startHands: Hands = {
    [Position.East]: [...hands[Position.East]],
    [Position.South]: [...hands[Position.South]],
    [Position.West]: [...hands[Position.West]],
    [Position.North]: [...hands[Position.North]],
  };
  for (const trick of playHistory) {
    for (const play of trick.plays) startHands[play.player].push(...play.cards);
  }
  for (const play of playState.trick.plays) startHands[play.player].push(...play.cards);

  const snapshots: ReplaySnapshot[] = [];
  let replayHands = startHands;
  let state = createPlayState(banker);
  let completedTricks = 0;

  const takeSnapshot = (player: PlayerPosition) => {
    snapshots.push({
      hands: replayHands,
      playState: state,
      player,
      completedTricks,
      playsInTrick: state.trick.plays.length,
    });
  };

  for (const trick of playHistory) {
    for (const play of trick.plays) {
      takeSnapshot(play.player);
      const result = applyPlay(
        replayHands,
        state,
        play.player,
        play.cards,
        trumpSuit,
        levelRank,
      );
      replayHands = result.hands;
      state = result.state;
    }
    if (!state.trick.complete) return null;
    const collected = collectTrick(replayHands, state, bottomCards, trumpSuit, levelRank);
    const replayedWinner = collected.state.tricks[collected.state.tricks.length - 1]?.winner;
    if (trick.winner !== null && replayedWinner !== trick.winner) return null;
    replayHands = collected.hands;
    state = collected.state;
    completedTricks++;
  }

  // 当前墩：只重放，不收墩（引擎里它还在等收墩 / 结算）
  for (const play of playState.trick.plays) {
    takeSnapshot(play.player);
    const result = applyPlay(
      replayHands,
      state,
      play.player,
      play.cards,
      trumpSuit,
      levelRank,
    );
    replayHands = result.hands;
    state = result.state;
  }

  // ---- 与导入的快照比对：任何不一致都视为记录不可信 ----
  const samePlays = (a: PlayedCards[], b: PlayedCards[]) =>
    a.length === b.length
    && a.every((play, index) => (
      play.player === b[index].player
      && play.cards.length === b[index].cards.length
      && play.cards.every((card, cardIndex) => (
        card.id === b[index].cards[cardIndex].id
      ))
    ));
  if (!samePlays(state.trick.plays, playState.trick.plays)) return null;
  if (state.trick.complete !== playState.trick.complete) return null;
  if (state.trick.leadPlayer !== playState.trick.leadPlayer) return null;
  if (!state.trick.complete && state.turn !== playState.turn) return null;
  if (state.defendingPoints !== playState.defendingPoints) return null;
  if (state.bankerPoints !== playState.bankerPoints) return null;
  const sameHands = ALL_POSITIONS.every(position => {
    const replayIds = replayHands[position].map(card => card.id).sort();
    const expectedIds = hands[position].map(card => card.id).sort();
    return replayIds.length === expectedIds.length
      && replayIds.every((id, index) => id === expectedIds[index]);
  });
  return sameHands ? snapshots : null;
}
