// ============================================================
// 出牌记录弹窗
//
//   mode="plays"：「查看 → 出牌记录」，默认显示本局的出牌（不含发牌 / 底牌），
//                 也可切换到 JSON / JSONC 文本视图（可选中、可复制 / 导出）
//   mode="full" ：本局结算时显示完整日志，并可复制 / 导出 JSON / JSONC
// 样式：src/styles/components/_play-log-dialog.scss（BEM）
// ============================================================

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type PlayRecord,
  type RoundRecord,
  decodeCardId,
} from '../core/playlog.ts';
import { type Door, doorLabel, doorOf } from '../core/hand.ts';
import {
  HandType,
  isPointCard,
  type PlayerPosition,
  POSITION_NAME_ZH,
  Rank,
  RANK_NAME,
  Suit,
  type Team,
  teamOf,
} from '../core/types.ts';
import CardComponent from './CardComponent.tsx';

interface PlayLogDialogProps {
  open: boolean;
  mode: 'plays' | 'full';
  record: RoundRecord | null;
  /** 本局庄家（用于判断每墩得分属于庄家方还是闲家） */
  banker: PlayerPosition | null;
  /** 生成完整日志文本（默认 JSON） */
  serialize: (format: 'json' | 'jsonc') => string;
  onExport: (format: 'json' | 'jsonc') => void;
  onClose: () => void;
}

/** 每墩得分颜色的渐变区间（绝对值）：5 分 = 绿，80 分及以上 = 红 */
const TRICK_POINT_COLOR_MIN = 5;
const TRICK_POINT_COLOR_MAX = 80;

interface TrickPointsDisplay {
  /** 符号：闲家所得 = +，庄家方所得 = -，0 分 / 归属不明 = 无符号 */
  sign: '+' | '-' | '';
  text: string;
  color: string;
  title: string;
}

/**
 * 每墩得分显示：
 *   - **闲家**所得 → 「+」；**庄家方**所得 → 「-」
 *   - 颜色按**绝对值**在 5..80 之间从绿到红渐变（HSL 色相 120° → 0°）
 *   - 0 分用白色
 */
function trickPointsDisplay(
  points: number,
  winnerTeam: Team | undefined,
  bankerTeam: Team | null,
): TrickPointsDisplay {
  if (points === 0) {
    return { sign: '', text: '0', color: '#ffffff', title: '本墩 0 分' };
  }
  const abs = Math.abs(points);
  const t = Math.min(
    1,
    Math.max(0, (abs - TRICK_POINT_COLOR_MIN)
      / (TRICK_POINT_COLOR_MAX - TRICK_POINT_COLOR_MIN)),
  );
  const hue = Math.round(120 * (1 - t));
  const color = `hsl(${hue}, 72%, 58%)`;
  if (bankerTeam === null || winnerTeam === undefined) {
    return { sign: '', text: String(abs), color, title: `本墩 ${abs} 分` };
  }
  const bankerScored = winnerTeam === bankerTeam;
  return {
    sign: bankerScored ? '-' : '+',
    text: String(abs),
    color,
    title: bankerScored ? '庄家方得分' : '闲家得分',
  };
}

/** 小号切换按钮（倒序/正序、JSON/JSONC 等）的类名 */
function chipClass(active: boolean): string {
  return active ? 'log-panel__chip log-panel__chip--active' : 'log-panel__chip';
}

function shapeLabel(shape: PlayRecord['shape'], isLead: boolean): string {
  switch (shape.type) {
    case HandType.Single:
      return '单张';
    case HandType.Pair:
      return '对子';
    case HandType.Tractor:
      return '拖拉机';
    case HandType.Throw:
      if (!isLead) return shape.pairs ? `多张 · ${shape.pairs} 对` : '多张';
      return shape.pairs ? `甩牌 · ${shape.pairs} 对` : '甩牌';
    default:
      return String(shape.type);
  }
}

type RankComparison = 'gt' | 'gte' | 'eq' | 'lte' | 'lt';
type ScoreFilter = 'any' | 'with' | 'without';
type PlayerRecordFilter = PlayerPosition | 'all';
type FilterDisplayMode = 'none' | 'filter' | 'highlight';

const RANK_COMPARISONS: { value: RankComparison; label: string }[] = [
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'eq', label: '=' },
  { value: 'lte', label: '≤' },
  { value: 'lt', label: '<' },
];

function matchesRank(rank: Rank, comparison: RankComparison, target: Rank): boolean {
  switch (comparison) {
    case 'gt':
      return rank > target;
    case 'gte':
      return rank >= target;
    case 'eq':
      return rank === target;
    case 'lte':
      return rank <= target;
    case 'lt':
      return rank < target;
  }
}

export default function PlayLogDialog({
  open,
  mode,
  record,
  banker,
  serialize,
  onExport,
  onClose,
}: PlayLogDialogProps) {
  const [format, setFormat] = useState<'json' | 'jsonc'>('json');
  /** 墩的显示顺序：默认倒序（最新一墩在最上面） */
  const [order, setOrder] = useState<'desc' | 'asc'>('desc');
  /** plays 模式：是否切换到 JSON / JSONC 文本视图 */
  const [showJson, setShowJson] = useState(false);
  /** 复制成功提示（短暂显示「已复制」） */
  const [copied, setCopied] = useState(false);
  const [playerFilter, setPlayerFilter] = useState<PlayerRecordFilter>('all');
  /** 赢家筛选（多选；空集 = 不限） */
  const [winnerFilter, setWinnerFilter] = useState<Set<PlayerPosition>>(
    () => new Set(),
  );
  const [doorFilter, setDoorFilter] = useState<Door | 'all'>('all');
  const [scoreFilter, setScoreFilter] = useState<ScoreFilter>('any');
  const [rankFilter, setRankFilter] = useState<Rank | ''>('');
  const [rankComparison, setRankComparison] = useState<RankComparison | ''>('');
  const [filterDisplayMode, setFilterDisplayMode] = useState<FilterDisplayMode>('filter');
  /** 赢家多选下拉是否展开 */
  const [winnerMenuOpen, setWinnerMenuOpen] = useState(false);
  const winnerDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // 下拉展开时 Esc 只关下拉
      if (winnerMenuOpen) {
        setWinnerMenuOpen(false);
        return;
      }
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, winnerMenuOpen]);

  // 点击下拉外部 / 其它筛选控件时收起
  useEffect(() => {
    if (!winnerMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (winnerDropdownRef.current?.contains(event.target as Node)) return;
      setWinnerMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [winnerMenuOpen]);

  // 每次打开都回到默认视图：对局中 = 图形记录，结算 = JSON 文本
  useEffect(() => {
    if (!open) return;
    setShowJson(mode === 'full');
    setCopied(false);
    setPlayerFilter('all');
    setWinnerFilter(new Set());
    setWinnerMenuOpen(false);
    setDoorFilter('all');
    setScoreFilter('any');
    setRankFilter('');
    setRankComparison('');
    setFilterDisplayMode('filter');
  }, [open, mode]);

  useEffect(() => {
    setCopied(false);
  }, [format, showJson]);

  /** 是否显示 JSON / JSONC 文本视图（两种模式都可自由切换） */
  const showingJson = showJson;

  const fullText = useMemo(
    () => (showingJson && open ? serialize(format) : ''),
    // serialize 每次渲染都是新函数（依赖 logRef），保留 record 作为刷新信号
    [showingJson, open, format, serialize, record],
  );

  /** 复制当前文本到剪贴板（非安全上下文时回退 execCommand） */
  async function copyLog() {
    const text = fullText;
    if (!text) return;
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
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  if (!open) return null;

  const hasPlays = record !== null
    && record.tricks.some(trick => trick.plays.length > 0);
  const allTrickItems = (record?.tricks ?? [])
    .map((trick, index) => ({
      trick,
      index,
      plays: trick.plays.map(play => ({
        play,
        matchingCardIds: (() => {
          if (playerFilter !== 'all' && play.player !== playerFilter) return new Set<string>();
          const cards = play.cards.map(decodeCardId);
          const hasScore = cards.some(card => isPointCard(card.rank));
          if (scoreFilter === 'without' && hasScore) return new Set<string>();
          return new Set(cards
            .filter(card => (
              (
                doorFilter === 'all'
                || doorOf(card, record?.trump?.suit ?? null, record?.level ?? Rank.Two)
                  === doorFilter
              )
              && (
                scoreFilter !== 'with'
                || isPointCard(card.rank)
              )
              && (
                rankFilter === ''
                || rankComparison === ''
                || matchesRank(card.rank, rankComparison, rankFilter)
              )
            ))
            .map(card => card.id));
        })(),
      })),
    }))
    .filter(item => item.plays.length > 0);
  const filteredTrickItems = allTrickItems
    .map(item => ({
      ...item,
      plays: item.plays.filter(play => play.matchingCardIds.size > 0),
    }))
    .filter(item => item.plays.length > 0);

  // 赢家筛选是「墩」级别的：空集 = 不限；否则只看赢家属于所选方位的墩
  const winnerFilterActive = winnerFilter.size > 0;
  const winnerTrickItems = winnerFilterActive
    ? allTrickItems.filter(item => (
        item.trick.winner !== undefined && winnerFilter.has(item.trick.winner)
      ))
    : allTrickItems;
  const filteredWinnerTrickItems = winnerFilterActive
    ? filteredTrickItems.filter(item => (
        item.trick.winner !== undefined && winnerFilter.has(item.trick.winner)
      ))
    : filteredTrickItems;

  // 只反转「墩」的顺序；墩内仍按出牌顺序（领出 → 跟出）
  // 「筛选」= 只留匹配的墩与出牌；「高亮」= 保留墩（仍应用赢家筛选），牌面做高亮/淡化
  const trickItems = filterDisplayMode === 'filter'
    ? [...filteredWinnerTrickItems]
    : filterDisplayMode === 'highlight'
      ? [...winnerTrickItems]
      : [...allTrickItems];
  if (order === 'desc') trickItems.reverse();
  /** 庄家方（判断每墩得分归属） */
  const bankerTeam = banker ? teamOf(banker) : null;
  const filteredPlayCount = filteredWinnerTrickItems.reduce(
    (count, item) => count + item.plays.length,
    0,
  );
  const hasFilters = playerFilter !== 'all'
    || winnerFilterActive
    || doorFilter !== 'all'
    || scoreFilter !== 'any'
    || rankFilter !== ''
    || rankComparison !== '';

  /** 勾选 / 取消某个赢家方位 */
  const toggleWinner = (position: PlayerPosition) => {
    setWinnerFilter(prev => {
      const next = new Set(prev);
      if (next.has(position)) next.delete(position);
      else next.add(position);
      return next;
    });
  };

  /** 下拉按钮上的已选摘要（如「东家/南家」） */
  const winnerSummary = Object.entries(POSITION_NAME_ZH)
    .filter(([position]) => winnerFilter.has(position as PlayerPosition))
    .map(([, name]) => `${name}家`)
    .join('/');

  return (
    <div className="log-overlay" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'full' ? '本局完整日志' : '本局出牌记录'}
        onClick={event => event.stopPropagation()}
        className="log-panel"
      >
        <div className="log-panel__header">
          <div className="log-panel__title">
            {mode === 'full' ? '📄 本局完整日志' : '📜 本局出牌记录'}
          </div>
          {record && (
            <span className="log-panel__count">
              {hasFilters
                ? filterDisplayMode === 'highlight'
                  ? `共 ${trickItems.length} 墩 · 高亮 ${filteredPlayCount} 手`
                  : filterDisplayMode === 'filter'
                    ? `匹配 ${trickItems.length} 墩 · ${filteredPlayCount} 手`
                    : `共 ${allTrickItems.length} 墩 · 未应用筛选`
                : `共 ${record.tricks.length} 墩`}
            </span>
          )}
          <button className="log-panel__close" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        {!showingJson ? (
          <>
            <div className="log-filters" aria-label="出牌记录筛选">
              <label className="log-filters__control">
                <span>玩家</span>
                <select
                  value={playerFilter}
                  onChange={event => setPlayerFilter(event.target.value as PlayerRecordFilter)}
                >
                  <option value="all">全部</option>
                  {Object.entries(POSITION_NAME_ZH).map(([position, name]) => (
                    <option key={position} value={position}>{name}家</option>
                  ))}
                </select>
              </label>
              <div className="log-filters__control log-filters__winners">
                <span>赢家</span>
                <div className="log-filters__dropdown" ref={winnerDropdownRef}>
                  <button
                    type="button"
                    className={winnerMenuOpen
                      ? 'log-filters__dropdown-trigger log-filters__dropdown-trigger--open'
                      : 'log-filters__dropdown-trigger'}
                    aria-haspopup="true"
                    aria-expanded={winnerMenuOpen}
                    title={winnerFilterActive ? winnerSummary : '不限赢家'}
                    onClick={() => setWinnerMenuOpen(prev => !prev)}
                  >
                    <span className="log-filters__dropdown-value">
                      {winnerFilterActive ? winnerSummary : '全部'}
                    </span>
                    <span className="log-filters__dropdown-caret">▾</span>
                  </button>
                  {winnerMenuOpen && (
                    <div
                      className="log-filters__dropdown-menu"
                      role="group"
                      aria-label="赢家筛选"
                    >
                      {Object.entries(POSITION_NAME_ZH).map(([position, name]) => {
                        const pos = position as PlayerPosition;
                        return (
                          <label key={pos} className="log-filters__menu-item">
                            <input
                              type="checkbox"
                              checked={winnerFilter.has(pos)}
                              onChange={() => toggleWinner(pos)}
                            />
                            {name}家
                          </label>
                        );
                      })}
                      <button
                        type="button"
                        className="log-filters__menu-item log-filters__menu-item--clear"
                        disabled={!winnerFilterActive}
                        onClick={() => setWinnerFilter(new Set())}
                      >
                        清除选择
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <label className="log-filters__control">
                <span>门</span>
                <select
                  value={doorFilter}
                  onChange={event => setDoorFilter(event.target.value as Door | 'all')}
                >
                  <option value="all">全部</option>
                  {[Suit.Spade, Suit.Heart, Suit.Club, Suit.Diamond]
                    .filter(suit => record?.trump?.suit !== suit)
                    .map(suit => (
                      <option key={suit} value={suit}>
                        {doorLabel(suit)}
                      </option>
                    ))}
                  <option value="trump">主牌</option>
                </select>
              </label>
              <label className="log-filters__control">
                <span>分数</span>
                <select
                  value={scoreFilter}
                  onChange={event => setScoreFilter(event.target.value as ScoreFilter)}
                >
                  <option value="any">不限</option>
                  <option value="with">含分牌</option>
                  <option value="without">不含分牌</option>
                </select>
              </label>
              <label className="log-filters__control">
                <span>点数</span>
                <select
                  value={rankComparison}
                  onChange={event => setRankComparison(
                    event.target.value as RankComparison | '',
                  )}
                  aria-label="点数比较方式"
                >
                  <option value="">无选择</option>
                  {RANK_COMPARISONS.map(({ value, label }) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                <select
                  value={rankFilter}
                  onChange={event => setRankFilter(
                    event.target.value === '' ? '' : Number(event.target.value) as Rank,
                  )}
                  aria-label="比较点数"
                >
                  <option value="">不限</option>
                  {Object.values(Rank)
                    .filter((rank): rank is Rank => typeof rank === 'number')
                    .sort((a, b) => a - b)
                    .map(rank => (
                      <option key={rank} value={rank}>{RANK_NAME[rank]}</option>
                    ))}
                </select>
              </label>
              {hasFilters && (
                <button
                  className="log-panel__chip"
                  onClick={() => {
                    setPlayerFilter('all');
                    setWinnerFilter(new Set());
                    setDoorFilter('all');
                    setScoreFilter('any');
                    setRankFilter('');
                    setRankComparison('');
                  }}
                >
                  清除筛选
                </button>
              )}
              <div className="log-panel__chip-group log-filters__mode">
                <span>显示</span>
                <button
                  className={chipClass(filterDisplayMode === 'none')}
                  onClick={() => setFilterDisplayMode('none')}
                >
                  无
                </button>
                <button
                  className={chipClass(filterDisplayMode === 'filter')}
                  onClick={() => setFilterDisplayMode('filter')}
                >
                  筛选
                </button>
                <button
                  className={chipClass(filterDisplayMode === 'highlight')}
                  onClick={() => setFilterDisplayMode('highlight')}
                >
                  高亮
                </button>
              </div>
            </div>
            <div className="log-list">
              {!hasPlays && (
                <div className="log-list__empty">
                  本局还没有出牌记录
                </div>
              )}
              {hasPlays && filterDisplayMode === 'filter' && trickItems.length === 0 && (
                <div className="log-list__empty">
                  没有符合条件的出牌记录
                </div>
              )}

              {trickItems.map(({ trick, index, plays }) => {
                const trickPoints = trick.points !== undefined
                  ? trickPointsDisplay(trick.points, trick.winnerTeam, bankerTeam)
                  : null;
                return (
                  <div
                    key={index}
                    className="log-trick"
                  >
                    <div className="log-trick__header">
                      <b className="log-trick__no">第 {index + 1} 墩</b>
                      <span className="log-trick__meta">
                        领出 {POSITION_NAME_ZH[trick.leadPlayer]}家
                      </span>
                      {trick.winner && (
                        <span className="log-trick__meta">
                          · 赢家 {POSITION_NAME_ZH[trick.winner]}家
                        </span>
                      )}
                      {trickPoints && (
                        <span
                          className="log-trick__points"
                          style={{ color: trickPoints.color }}
                          title={trickPoints.title}
                        >
                          · {trickPoints.sign && (
                            <b className="log-trick__points-sign">
                              {trickPoints.sign}
                            </b>
                          )}{trickPoints.text} 分
                        </span>
                      )}
                      {trick.scoreAfter && (
                        <span className="log-trick__score">
                          闲 {trick.scoreAfter.defending} / 庄 {trick.scoreAfter.banker}
                        </span>
                      )}
                    </div>

                    {plays.map(({ play, matchingCardIds }) => (
                      <div
                        key={play.player}
                        className="log-play"
                      >
                        <span className="log-play__player">
                          {POSITION_NAME_ZH[play.player]}家
                        </span>
                        <div className="log-play__cards">
                          {play.cards.map(id => (
                            <span
                              key={id}
                              className={hasFilters
                                && filterDisplayMode === 'highlight'
                                ? matchingCardIds.has(id)
                                  ? 'log-play__card log-play__card--highlight'
                                  : 'log-play__card log-play__card--dimmed'
                                : 'log-play__card'}
                            >
                              <CardComponent
                                card={decodeCardId(id)}
                                faceUp={true}
                                small={true}
                                scale={0.52}
                              />
                            </span>
                          ))}
                        </div>
                        <span className="log-play__shape">
                          {shapeLabel(play.shape, play.player === trick.leadPlayer)}
                        </span>
                        {play.shape.points !== undefined && (
                          <span className="log-play__points">
                            +{play.shape.points}
                          </span>
                        )}
                        {play.throw && (
                          <span className="log-play__throw">
                            甩牌被拦 · 欲甩 {play.throw.attempted.length} 张
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <pre className="log-text">
            {fullText}
          </pre>
        )}

        <div className="log-panel__footer">
          {/* 记录视图：墩的排序 */}
          {!showingJson && (
            <div className="log-panel__chip-group">
              {([
                ['desc', '倒序'],
                ['asc', '正序'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setOrder(value)}
                  title={value === 'desc' ? '最新一墩在前' : '最早一墩在前'}
                  className={chipClass(order === value)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* 图形记录 / JSON / JSONC 视图切换（对局中与结算均可用） */}
          <div className="log-panel__chip-group">
            {([
              ['log', '📜 记录'],
              ['json', 'JSON'],
              ['jsonc', 'JSONC'],
            ] as const).map(([value, label]) => {
              const active = value === 'log'
                ? !showJson
                : showJson && format === value;
              return (
                <button
                  key={value}
                  onClick={() => {
                    if (value === 'log') {
                      setShowJson(false);
                    }
                    else {
                      setShowJson(true);
                      setFormat(value);
                    }
                  }}
                  title={value === 'log'
                    ? '图形化显示每墩出牌'
                    : `显示 ${value.toUpperCase()} 文本`}
                  className={chipClass(active)}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <span className="log-panel__spacer" />

          {showingJson && (
            <button
              onClick={copyLog}
              className="log-panel__button"
              title="复制当前文本到剪贴板"
            >
              {copied ? '✅ 已复制' : '📋 复制'}
            </button>
          )}
          {showingJson && (
            <button
              onClick={() => onExport(format)}
              className="log-panel__button log-panel__button--primary"
            >
              ⬇ 导出 {format.toUpperCase()}
            </button>
          )}
          <button onClick={onClose} className="log-panel__button">
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
