// ============================================================
// 跟牌「队列式」选牌测试（src/utils/selection.ts）
// 选满张数后继续点新牌：挤掉最早选中的一张，必出牌不可挤。
// ============================================================

import { applyRangeSelection, enqueueSelection } from '../../utils/selection.ts';
import { describe, expectEqual, expectTrue, it } from './harness.ts';

const sorted = (set: ReadonlySet<number> | null): number[] | null =>
  set ? [...set].sort((a, b) => a - b) : null;

describe('enqueueSelection', () => {
  it('未选满时直接加入', () => {
    expectEqual(sorted(enqueueSelection(new Set([1]), 2, 3, new Set())), [1, 2]);
  });

  it('选满后加入新牌会挤掉最早选中的那张', () => {
    // 依次点了 1、2、3，再点 4
    expectEqual(sorted(enqueueSelection(new Set([1, 2, 3]), 4, 3, new Set())), [2, 3, 4]);
    // 再点 5 → 挤掉 2
    expectEqual(sorted(enqueueSelection(new Set([2, 3, 4]), 5, 3, new Set())), [3, 4, 5]);
  });

  it('必出牌不会被挤掉', () => {
    // {0} 为必出牌，{1,2} 为手动选的，再点 3 → 挤掉 1
    expectEqual(sorted(enqueueSelection(new Set([0, 1, 2]), 3, 3, new Set([0]))), [0, 2, 3]);
    // 必出牌在中间/末尾也一样：挤掉的是最早的非必出牌
    expectEqual(sorted(enqueueSelection(new Set([3, 0, 7]), 9, 3, new Set([3, 7]))), [3, 7, 9]);
  });

  it('全部是必出牌时无法再加入', () => {
    expectTrue(
      enqueueSelection(new Set([0, 1, 2]), 3, 3, new Set([0, 1, 2])) === null,
      '只剩必出牌 → null',
    );
  });

  it('不修改传入的集合', () => {
    const original = new Set([1, 2, 3]);
    enqueueSelection(original, 4, 3, new Set());
    expectEqual(sorted(original), [1, 2, 3]);
  });
});

describe('applyRangeSelection', () => {
  const free = { locked: new Set<number>(), limit: Infinity, queueOverflow: false };

  it('未限制张数时把整段都选上（含首出）', () => {
    expectEqual(sorted(applyRangeSelection(new Set(), 1, 4, true, free)), [1, 2, 3, 4]);
  });

  it('from > to 时按区间处理', () => {
    expectEqual(sorted(applyRangeSelection(new Set(), 4, 1, true, free)), [1, 2, 3, 4]);
  });

  it('取消选中只影响区间内、不动必出牌', () => {
    const res = applyRangeSelection(
      new Set([0, 1, 2, 3, 4]),
      1,
      3,
      false,
      { locked: new Set([2]), limit: Infinity, queueOverflow: false },
    );
    expectEqual(sorted(res), [0, 2, 4]);
  });

  it('超过上限时截断（埋底：不挤牌）', () => {
    // 埋底 8 张上限，已选 6 张，拖过 4 张 → 只补到 8 张
    const sel = new Set([10, 11, 12, 13, 14, 15]);
    const res = applyRangeSelection(sel, 0, 3, true, {
      locked: new Set<number>(),
      limit: 8,
      queueOverflow: false,
    });
    expectEqual(sorted(res), [0, 1, 10, 11, 12, 13, 14, 15]);
  });

  it('跟出选满后按队列滑动（划过 5 张、上限 3 张 → 取最后 3 张）', () => {
    const res = applyRangeSelection(new Set(), 0, 4, true, {
      locked: new Set<number>(),
      limit: 3,
      queueOverflow: true,
    });
    expectEqual(sorted(res), [2, 3, 4]);
  });

  it('必出牌始终保留', () => {
    const res = applyRangeSelection(new Set([0]), 1, 2, true, {
      locked: new Set([0]),
      limit: 3,
      queueOverflow: true,
    });
    expectEqual(sorted(res), [0, 1, 2]);
    // 已满 3 张（含必出牌 0），再拖过 3、4 → 挤掉 1、2
    const full = applyRangeSelection(res, 3, 4, true, {
      locked: new Set([0]),
      limit: 3,
      queueOverflow: true,
    });
    expectEqual(sorted(full), [0, 3, 4]);
  });

  it('不修改传入的集合', () => {
    const original = new Set([1]);
    applyRangeSelection(original, 2, 3, true, free);
    expectEqual(sorted(original), [1]);
  });
});
