// ============================================================
// 手牌选中的小工具（纯函数，供 App.tsx 使用）
// ============================================================

/**
 * 跟牌选满后的「队列式」替换：
 * 已选张数达到上限时再点一张新牌 → 挤掉**最早选中**的一张（`Set` 保持插入顺序），
 * 必出牌（`locked`）不会被挤掉。
 *
 * @param selected 当前选中（含必出牌）
 * @param index    新点的牌
 * @param limit    本墩允许的选牌张数（= 首出张数）
 * @param locked   必出牌：始终保留、不可取消
 * @returns 新的选中集合；`null` = 无法添加（剩下的选中全是必出牌）
 */
export function enqueueSelection(
  selected: ReadonlySet<number>,
  index: number,
  limit: number,
  locked: ReadonlySet<number>,
): Set<number> | null {
  const next = new Set(selected);
  if (next.size >= limit) {
    const oldest = [...next].find(candidate => !locked.has(candidate));
    if (oldest === undefined) return null;
    next.delete(oldest);
  }
  next.add(index);
  return next;
}

/** 拖选一段连续手牌时的约束 */
export interface RangeSelectOptions {
  /** 必出牌：始终保留、不可取消 */
  locked: ReadonlySet<number>;
  /** 允许的选牌张数：埋底 = 底牌张数，跟出 = 首出张数；Infinity = 不限制（首出） */
  limit: number;
  /** 选满后是否按「队列式」挤掉最早选中的（跟出阶段用） */
  queueOverflow: boolean;
}

/**
 * 拖选一段连续的牌：把 `[from, to]` 区间设为选中（`select = true`）或取消。
 * - 必出牌不可取消；
 * - 选中时受 `limit` 限制：已满且 `queueOverflow` 为真 → 挤掉最早选中的（同点击的队列语义），
 *   否则忽略超出的牌。
 */
export function applyRangeSelection(
  selected: ReadonlySet<number>,
  from: number,
  to: number,
  select: boolean,
  options: RangeSelectOptions,
): Set<number> {
  const { locked, limit, queueOverflow } = options;
  let next = new Set(selected);
  for (const i of locked) next.add(i);
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  if (!select) {
    for (let i = lo; i <= hi; i++) {
      if (!locked.has(i)) next.delete(i);
    }
    return next;
  }
  for (let i = lo; i <= hi; i++) {
    if (next.has(i)) continue;
    if (next.size < limit) {
      next.add(i);
      continue;
    }
    if (!queueOverflow) continue;
    const queued = enqueueSelection(next, i, limit, locked);
    if (queued) next = queued;
  }
  return next;
}
