import {
  buildStateSnapshot,
  parseGameState,
  replayPlayHistory,
  serializeStateSnapshot,
  type ExportStateInput,
} from '../state.ts';
import { expectEqual, expectTrue, it } from './harness.ts';
import {
  GamePhase,
  PlayerPosition,
  Rank,
  Suit,
  Team,
  teamOf,
  type Card,
} from '../types.ts';

const EMPTY_TRICK_STATE = {
  schemaVersion: 1,
  phase: 'playing',
  levels: { 南北: '2', 东西: '3' },
  laps: { 南北: 1, 东西: 2 },
  banker: '南家',
  trumpSuit: '♠（S）',
  score: { defendingPoints: 35, bankerEscapePoints: 5 },
  bottomCards: [
    'S2#0', 'S3#0', 'S4#0', 'S5#0',
    'H2#0', 'H3#0', 'C2#0', 'D2#0',
  ],
  remainingHands: { 东家: [], 南家: [], 西家: [], 北家: [] },
  currentTrick: { leader: '南家', played: [], turn: '南家' },
};

function expectThrows(fn: () => unknown, includes: string): void {
  try {
    fn();
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes(includes)) return;
    throw new Error(`错误信息“${message}”不包含“${includes}”`);
  }
  throw new Error(`预期抛出包含“${includes}”的错误`);
}

it('parses an exported state and its round metadata', () => {
  const parsed = parseGameState(JSON.stringify(EMPTY_TRICK_STATE));
  expectEqual(parsed.banker, 'S');
  expectEqual(parsed.levels, { NS: 2, EW: 3 });
  expectEqual(parsed.laps, { NS: 1, EW: 2 });
  expectEqual(parsed.trumpSuit, 'S');
  expectEqual(parsed.playState.turn, 'S');
  expectEqual(parsed.playState.trick.plays.length, 0);
});

it('accepts JSONC comments and trailing commas', () => {
  const jsonc = JSON.stringify(EMPTY_TRICK_STATE, null, 2)
    .replace('"phase": "playing",', '"phase": "playing", // active game')
    .replace('"turn": "南家"', '"turn": "南家",');
  expectEqual(parseGameState(jsonc).playState.trick.plays.length, 0);
});

it('reconstructs the current lead and detects a completed trick', () => {
  const parsed = parseGameState(JSON.stringify({
    ...EMPTY_TRICK_STATE,
    currentTrick: {
      leader: '南家',
      played: [
        { player: '南家', cards: ['S6#0'] },
        { player: '东家', cards: ['H4#0'] },
        { player: '北家', cards: ['C3#0'] },
        { player: '西家', cards: ['D3#0'] },
      ],
      turn: null,
    },
  }));
  expectEqual(parsed.playState.trick.complete, true);
  expectEqual(parsed.playState.trick.leadCount, 1);
  expectEqual(parsed.playState.trick.leadDoor, 'trump');
});

it('rejects non-playing snapshots and inconsistent turn positions', () => {
  expectThrows(
    () => parseGameState(JSON.stringify({ ...EMPTY_TRICK_STATE, phase: 'bidding_trump' })),
    '仅支持导入出牌阶段',
  );
  expectThrows(
    () => parseGameState(JSON.stringify({
      ...EMPTY_TRICK_STATE,
      currentTrick: { leader: '南家', played: [], turn: '北家' },
    })),
    '出牌顺序不匹配',
  );
});

// ---- 新导出格式（纯 ASCII） ----

const BOTTOM_IDS = [
  'S2#0', 'S3#0', 'S4#0', 'S5#0',
  'H2#0', 'H3#0', 'C2#0', 'D2#0',
];

function card(id: string): Card {
  return {
    id,
    suit: id[0] as Suit,
    rank: Number(id.slice(1, id.indexOf('#'))) as Rank,
  };
}

function exportInput(overrides: Partial<ExportStateInput> = {}): ExportStateInput {
  return {
    phase: GamePhase.Playing,
    levels: { [Team.NS]: Rank.Two, [Team.EW]: Rank.Three },
    laps: { [Team.NS]: 1, [Team.EW]: 2 },
    banker: PlayerPosition.South,
    trumpSuit: Suit.Spade,
    trumpDecided: true,
    defendingPoints: 35,
    bankerEscapePoints: 5,
    bottomCards: BOTTOM_IDS.map(card),
    hands: {
      [PlayerPosition.East]: [],
      [PlayerPosition.North]: [],
      [PlayerPosition.West]: [],
      [PlayerPosition.South]: [],
    },
    currentTrick: {
      leader: PlayerPosition.South,
      plays: [],
      turn: PlayerPosition.South,
    },
    cardIdMap: new Map(),
    ...overrides,
  };
}

it('exports an ASCII-only snapshot that can be imported again', () => {
  const text = JSON.stringify(buildStateSnapshot(exportInput()), null, 2);
  expectTrue(/^[\x20-\x7e\r\n\t]*$/.test(text), '导出的 JSON 只含 ASCII 字符');
  expectTrue(text.startsWith('{\n  "comment": "",'), 'comment 字段在最前（默认为空）');

  const parsed = parseGameState(text);
  expectEqual(parsed.banker, 'S');
  expectEqual(parsed.trumpSuit, 'S');
  expectEqual(parsed.levels, { NS: 2, EW: 3 });
  expectEqual(parsed.laps, { NS: 1, EW: 2 });
  expectEqual(parsed.bottomCards.length, 8);
  expectEqual(parsed.playState.turn, 'S');
});

it('exports none / undecided without Chinese characters', () => {
  const noTrump = JSON.stringify(buildStateSnapshot(exportInput({ trumpSuit: null })));
  expectTrue(noTrump.includes('"trumpSuit":"none"'), '无主导出为 none');
  expectTrue(/^[\x20-\x7e]*$/.test(noTrump), '无主快照只含 ASCII 字符');

  const undecided = buildStateSnapshot(exportInput({
    phase: GamePhase.BiddingTrump,
    trumpSuit: null,
    trumpDecided: false,
    banker: null,
    currentTrick: null,
  }));
  expectEqual(undecided.trumpSuit, 'undecided');
  expectEqual(undecided.banker, null);
  expectEqual(undecided.currentTrick, null);
});

it('imports the ASCII key format (team / position codes, none)', () => {
  const parsed = parseGameState(JSON.stringify({
    ...EMPTY_TRICK_STATE,
    levels: { NS: '2', EW: '3' },
    laps: { NS: 1, EW: 2 },
    banker: 'S',
    trumpSuit: 'none',
    remainingHands: { E: [], N: [], W: [], S: [] },
  }));
  expectEqual(parsed.banker, 'S');
  expectEqual(parsed.trumpSuit, null);
  expectEqual(parsed.levels, { NS: 2, EW: 3 });
  expectEqual(parsed.laps, { NS: 1, EW: 2 });
});

it('rejects undecided trump with a clear message', () => {
  expectThrows(
    () => parseGameState(JSON.stringify({
      ...EMPTY_TRICK_STATE,
      trumpSuit: 'undecided',
    })),
    '未定',
  );
});

it("keeps card-id arrays on a single line in the exported text", () => {
  const handIds = ["C3#0", "C4#0", "C5#0", "C6#0", "C7#0", "C8#0", "C9#0", "C10#0"];
  const snapshot = buildStateSnapshot(exportInput({
    hands: {
      [PlayerPosition.East]: [],
      [PlayerPosition.North]: [],
      [PlayerPosition.West]: [],
      [PlayerPosition.South]: handIds.map(card),
    },
  }));
  const bottomInline = `["S2#0", "S3#0", "S4#0", "S5#0", "H2#0", "H3#0", "C2#0", "D2#0"]`;
  const handInline = `["C3#0", "C4#0", "C5#0", "C6#0", "C7#0", "C8#0", "C9#0", "C10#0"]`;

  const json = serializeStateSnapshot(snapshot, "json");
  expectTrue(json.includes(`"S": ${handInline}`), "remainingHands 的牌在一行内");
  expectTrue(json.includes(`"bottomCards": ${bottomInline}`), "bottomCards 在一行内");
  expectEqual(parseGameState(json).hands[PlayerPosition.South].length, 8);

  const jsonc = serializeStateSnapshot(snapshot, "jsonc");
  expectTrue(jsonc.includes(`"S": ${handInline}`), "JSONC 的牌列表同样单行");
  expectTrue(jsonc.includes(`"bottomCards": ${bottomInline},\n`), "JSONC 补尾逗号");
  expectEqual(parseGameState(jsonc).hands[PlayerPosition.South].length, 8);
});

it("imports plays in display order (same-type cards stay together)", () => {
  const parsed = parseGameState(JSON.stringify({
    ...EMPTY_TRICK_STATE,
    trumpSuit: 'none',
    bottomCards: [
      'D5#0', 'D6#0', 'D7#0', 'D8#0', 'D9#0', 'D10#0', 'D11#0', 'D12#0',
    ],
    currentTrick: {
      leader: '东家',
      played: [
        // 无主：S2 与 C2 都是主牌门、同槽位；三张按原始顺序会穿插
        { player: '东家', cards: ['S2#0', 'C2#0', 'S2#1'] },
        { player: '北家', cards: ['H5#0', 'H6#0', 'H7#0'] },
      ],
      turn: '西家',
    },
  }));
  expectEqual(
    parsed.playState.trick.plays[0].cards.map(card => card.id),
    ['S2#0', 'S2#1', 'C2#0'],
  );
});

it("puts the comment field first and ignores it on import", () => {
  const comment = "AI 误用对小王毙 · \"quoted\" / 斜杠";
  const snapshot = buildStateSnapshot(exportInput({ comment }));
  expectEqual(Object.keys(snapshot)[0], "comment");
  expectEqual(snapshot.comment, comment);

  const json = serializeStateSnapshot(snapshot, "json");
  expectTrue(
    json.startsWith(`{\n  "comment": ${JSON.stringify(comment)},\n`),
    "JSON 里 comment 在最前",
  );
  expectEqual(parseGameState(json).banker, "S");

  const jsonc = serializeStateSnapshot(snapshot, "jsonc");
  expectTrue(
    jsonc.startsWith(`{\n  "comment": ${JSON.stringify(comment)},\n`),
    "JSONC 里 comment 也在最前",
  );
  expectEqual(parseGameState(jsonc).banker, "S");
});

it("exports with lf / crlf / cr line endings and all can be imported", () => {
  const snapshot = buildStateSnapshot(exportInput({ comment: "换行测试" }));
  const lf = serializeStateSnapshot(snapshot, "json");
  expectTrue(!lf.includes("\r"), "默认导出只用 LF");
  expectEqual(parseGameState(lf).banker, "S");

  const crlf = serializeStateSnapshot(snapshot, "json", "crlf");
  const crlfRest = crlf.split("\r\n").join("");
  expectTrue(!crlfRest.includes("\r") && !crlfRest.includes("\n"), "CRLF 成对出现");
  expectTrue(crlf.endsWith("\r\n"), "CRLF 文件以 CRLF 结尾");
  expectEqual(parseGameState(crlf).banker, "S");

  const cr = serializeStateSnapshot(snapshot, "jsonc", "cr");
  expectTrue(!cr.includes("\n"), "CR 导出不含 LF");
  expectTrue(cr.endsWith("\r"), "CR 文件以 CR 结尾");
  expectEqual(parseGameState(cr).banker, "S");

  // 混用换行也能解析（JSON 空白符包含 CR / LF）
  const mixed = lf.replace("\n  \"phase\"", "\r\n  \"phase\"").replace(
    "\n  \"banker\"",
    "\r  \"banker\"",
  );
  expectEqual(parseGameState(mixed).banker, "S");
});

it("keeps play history and bid history optional (old format still parses)", () => {
  const parsed = parseGameState(JSON.stringify(EMPTY_TRICK_STATE));
  expectEqual(parsed.playHistory, null);
  expectEqual(parsed.bidHistory, null);
  expectEqual(parsed.playState.tricks.length, 0);
});

it("ignores a non-string comment (JSON object) on import", () => {
  // 手写局面（如 .examples、fixtures）里的 comment 可能是对象，导入端完全不读它
  const document = {
    ...EMPTY_TRICK_STATE,
    comment: {
      phenomenon: "旧 AI 用对小王毙",
      reason: "盖毙成本计算",
    },
  };
  const parsed = parseGameState(JSON.stringify(document));
  expectEqual(parsed.banker, "S");
  // 字符串 / 数组 / 缺省 同样不影响
  expectEqual(parseGameState(JSON.stringify({ ...document, comment: ["a", "b"] })).banker, "S");
  expectEqual(parseGameState(JSON.stringify({ ...document, comment: null })).banker, "S");
});

it("round-trips play history / bid history and can replay for undo", () => {
  const snapshot = buildStateSnapshot(exportInput({
    banker: PlayerPosition.South,
    trumpSuit: Suit.Spade,
    defendingPoints: 5,
    bankerEscapePoints: 0,
    hands: {
      [PlayerPosition.East]: [card("D5#0")],
      [PlayerPosition.North]: [card("D6#0")],
      [PlayerPosition.West]: [],
      [PlayerPosition.South]: [],
    },
    currentTrick: {
      leader: PlayerPosition.West,
      plays: [
        { player: PlayerPosition.West, cards: [card("D3#0")] },
        { player: PlayerPosition.South, cards: [card("D4#0")] },
      ],
      turn: PlayerPosition.East,
    },
    playHistory: [{
      leadPlayer: PlayerPosition.South,
      winner: PlayerPosition.West,
      points: 5,
      scoreAfter: { defendingPoints: 5, bankerEscapePoints: 0 },
      plays: [
        { player: PlayerPosition.South, cards: ["C3#0"] },
        { player: PlayerPosition.East, cards: ["C4#0"] },
        { player: PlayerPosition.North, cards: ["C5#0"] },
        { player: PlayerPosition.West, cards: ["C6#0"] },
      ],
    }],
    bidHistory: [{
      player: PlayerPosition.South,
      suit: Suit.Heart,
      strength: 1,
      cards: ["S2#1"],
    }],
  }));

  const parsed = parseGameState(serializeStateSnapshot(snapshot, "json"));
  expectEqual(parsed.playHistory?.length, 1);
  expectEqual(parsed.playState.tricks.length, 1);
  expectEqual(parsed.playState.tricks[0].winner, "W");
  expectEqual(parsed.bidHistory?.length, 1);
  expectEqual(parsed.bidHistory?.[0].suit, Suit.Heart);
  expectEqual(parsed.bidHistory?.[0].strength, 1);

  const replay = replayPlayHistory({
    hands: parsed.hands,
    playState: parsed.playState,
    playHistory: parsed.playHistory ?? [],
    banker: parsed.banker,
    trumpSuit: parsed.trumpSuit,
    levelRank: parsed.levels[teamOf(parsed.banker)],
    bottomCards: parsed.bottomCards,
  });
  expectTrue(replay !== null, "记录一致时应能重放");
  expectEqual(replay?.length, 6);
  expectEqual(replay?.[0].completedTricks, 0);
  expectEqual(replay?.[0].playsInTrick, 0);
  expectEqual(replay?.[0].hands[PlayerPosition.South].length, 2);
  expectEqual(replay?.[4].completedTricks, 1);
  expectEqual(replay?.[4].playsInTrick, 0);
  expectEqual(replay?.[5].playsInTrick, 1);

  // 记录里的赢家与重放结果冲突 → 视为不可信，退化为「不能悔牌」
  const broken = JSON.parse(serializeStateSnapshot(snapshot, "json"));
  broken.playHistory[0].winner = "E";
  const brokenParsed = parseGameState(JSON.stringify(broken));
  const brokenReplay = replayPlayHistory({
    hands: brokenParsed.hands,
    playState: brokenParsed.playState,
    playHistory: brokenParsed.playHistory ?? [],
    banker: brokenParsed.banker,
    trumpSuit: brokenParsed.trumpSuit,
    levelRank: brokenParsed.levels[teamOf(brokenParsed.banker)],
    bottomCards: brokenParsed.bottomCards,
  });
  expectEqual(brokenReplay, null);
});
