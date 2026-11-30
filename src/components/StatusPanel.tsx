// ============================================================
// 右上角比分 / 断门面板（从 App.tsx 拆出）
// ============================================================

import { type PlayState } from "../core/play.ts";
import { ALL_POSITIONS, POSITION_NAME_ZH } from "../core/types.ts";
import { VOID_DOOR_COLOR, type VoidMap, voidDoorLabel } from "../core/voids.ts";
import { cssVars } from "../utils/cssVars.ts";
import { defendingScoreColor } from "../app/format.ts";

interface StatusPanelProps {
  playState: PlayState | null;
  voids: VoidMap | null;
}

export default function StatusPanel({ playState, voids }: StatusPanelProps) {
  if (!playState) return null;

  return (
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
                "--score-color": defendingScoreColor(playState.defendingPoints),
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
                      style={cssVars({ "--void-color": VOID_DOOR_COLOR[door] })}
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
  );
}
