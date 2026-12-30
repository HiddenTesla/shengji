// ============================================================
// AI 回归局面（src/core/__tests__/fixtures/ai/*.jsonc）
//
// 每个局面都是一份可以直接通过「导入局面」载入的 JSONC；这里断言 AI（完美信息）
// 在该局面下选出的着法。局面文件的 `comment` 字段记录现象与原因，导入时会被忽略。
//
// 文件以文本方式导入（esbuild 的 `text` loader，见 scripts/run-tests.mjs 与
// fixtures/jsonc.d.ts），所以测试既不需要 node 的 fs，也不受打包后工作目录影响。
// ============================================================

import fixture001 from "./fixtures/ai/001-overruff-joker-pair.jsonc";
import fixture002 from "./fixtures/ai/002-keep-level-cards.jsonc";
import fixture003 from "./fixtures/ai/003-top-pair-bait.jsonc";
import fixture004 from "./fixtures/ai/004-ace-pair-bait.jsonc";
import fixture005 from "./fixtures/ai/005-forced-follow-no-big-trump.jsonc";
import fixture006 from "./fixtures/ai/006-drag-partner-top-pair.jsonc";
import fixture007 from "./fixtures/ai/007-sure-win-feed-points.jsonc";
import { aiChoosePlay } from "../ai.ts";
import { parseGameState } from "../state.ts";
import { RANK_NAME, teamOf } from "../types.ts";
import { describe, expectEqual, it } from "./harness.ts";

interface FixtureCase {
  name: string;
  text: string;
  /** 期望着法（按「花色+点数」记，比较时忽略顺序） */
  expect: string[];
}

const CASES: FixtureCase[] = [
  { name: "001-overruff-joker-pair", text: fixture001, expect: ["C3", "D2", "D2"] },
  { name: "002-keep-level-cards", text: fixture002, expect: ["D9", "DJ", "D10", "DQ", "DA", "S4"] },
  { name: "003-top-pair-bait", text: fixture003, expect: ["D10", "D10"] },
  { name: "004-ace-pair-bait", text: fixture004, expect: ["H8", "H8"] },
  // 被迫跟主牌拖拉机且无法大出：不能为了绕开「大主抢 0 分墩」惩罚而贴出主级牌 + ♦K
  { name: "005-forced-follow-no-big-trump", text: fixture005, expect: ["D4", "D6", "S3", "S3"] },
  // 领小主对会逼对家打掉唯一的大主对（对大王）：本墩只多收 10 分，不如领单张保住对子
  { name: "006-drag-partner-top-pair", text: fixture006, expect: ["C9"] },
  // 对家必然拿下此墩（强制跟对小王，压得过对手所有合法跟牌）→ 送分最多的 D10 + DK
  { name: "007-sure-win-feed-points", text: fixture007, expect: ["D10", "DK"] },
];

describe("AI 回归局面（fixtures/ai）", () => {
  for (const testCase of CASES) {
    it(testCase.name, () => {
      const parsed = parseGameState(testCase.text);
      const levelRank = parsed.levels[teamOf(parsed.banker)];
      const chosen = aiChoosePlay(
        parsed.playState,
        parsed.hands,
        parsed.trumpSuit,
        levelRank,
      )
        .map(card => `${card.suit}${RANK_NAME[card.rank]}`)
        .sort();
      expectEqual(chosen, [...testCase.expect].sort(), testCase.name);
    });
  }
});
