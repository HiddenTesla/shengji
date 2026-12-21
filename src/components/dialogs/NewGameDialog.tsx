// ============================================================
// 「新的一局」确认框：起始等级 / 规则 / 种子 / 庄家（从 App.tsx 拆出）
// ============================================================

import { type Seed } from "../../core/deck.ts";
import {
  type LevelBoard,
  isNoTrumpLevel,
  levelRanks,
  requiresSpecifiedBanker,
} from "../../core/rank.ts";
import {
  ALL_POSITIONS,
  GAME_VARIANT_CHAODIPI,
  GAME_VARIANT_NAMES,
  GAME_VARIANT_STANDARD,
  POSITION_NAME_ZH,
  PlayerPosition,
  RANK_NAME,
  Rank,
  TEAM_NAME_ZH,
  Team,
  type GameVariant,
  type RuleOptions,
} from "../../core/types.ts";
import ConfirmDialog from "../ConfirmDialog.tsx";

export type SeedMode = "random" | "current" | "custom";
export type BankerMode = "bid" | PlayerPosition;

interface NewGameDialogProps {
  open: boolean;
  dealSeed: Seed | null;
  /** 南北 / 东西分别的初始等级 */
  startLevels: LevelBoard;
  rules: RuleOptions;
  seedMode: SeedMode;
  seedInput: string;
  bankerMode: BankerMode;
  /** 指定种子的格式是否合法（其他模式恒为 true，由 App 计算） */
  seedValid: boolean;
  onStartLevelChange: (team: Team, level: Rank) => void;
  onRulesChange: (rules: RuleOptions) => void;
  onSeedModeChange: (mode: SeedMode) => void;
  onSeedInputChange: (text: string) => void;
  onBankerModeChange: (mode: BankerMode) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 输入框只保留 0-9 / a-f / :，最多 39 字符（与 App 内联时一致） */
function normalizeSeedInput(text: string): string {
  return text.toLowerCase().replace(/[^0-9a-f:]/g, "").slice(0, 39);
}

export default function NewGameDialog({
  open,
  dealSeed,
  startLevels,
  rules,
  seedMode,
  seedInput,
  bankerMode,
  seedValid,
  onStartLevelChange,
  onRulesChange,
  onSeedModeChange,
  onSeedInputChange,
  onBankerModeChange,
  onConfirm,
  onCancel,
}: NewGameDialogProps) {
  const ranks = levelRanks(rules.includeNoTrumpLevel);
  const sameLevels = startLevels[Team.NS] === startLevels[Team.EW];
  const levelsDiffer = !sameLevels;
  const hasNoTrumpLevel = isNoTrumpLevel(startLevels[Team.NS])
    || isNoTrumpLevel(startLevels[Team.EW]);
  // 双方等级不同或含无主等级时，必须指定庄家（不能抢庄）
  const mustSpecifyBanker = requiresSpecifiedBanker(startLevels);
  const forceBankerReason = levelsDiffer
    ? (hasNoTrumpLevel ? "双方等级不同且含无主等级" : "双方初始等级不同")
    : hasNoTrumpLevel
      ? "无主等级"
      : null;
  const levelSummary = sameLevels
    ? `双方从打 ${RANK_NAME[startLevels[Team.NS]]} 重新开始。`
    : `南北从打 ${RANK_NAME[startLevels[Team.NS]]}、东西从打 ${RANK_NAME[startLevels[Team.EW]]} 重新开始。`;
  return (
    <ConfirmDialog
      open={open}
      title="开始新的一局？"
      description={`当前这局的进度将全部清空：手牌、分数、等级都会重置，\n${levelSummary}`}
      width={460}
      confirmLabel="开始新的一局"
      cancelLabel="取消"
      danger={true}
      confirmDisabled={!seedValid}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <div className="rules-dialog__caption">
        规则选项
      </div>
      <div className="rules-dialog__list rules-dialog__list--options">
        <label className="option-row">
          玩法
          <select
            className="option-select"
            value={rules.variant}
            onChange={event => onRulesChange({
              ...rules,
              variant: event.target.value as GameVariant,
            })}
          >
            {([GAME_VARIANT_STANDARD, GAME_VARIANT_CHAODIPI]).map(variant => (
              <option key={variant} value={variant} className="option-item">
                {GAME_VARIANT_NAMES[variant]}
              </option>
            ))}
          </select>
          <span className="option-hint">炒地皮：反主者拿底重埋、闲家 200 封顶</span>
        </label>

        <label className="option-row">
          南北初始等级
          <select
            className="option-select"
            value={startLevels[Team.NS]}
            onChange={event => onStartLevelChange(
              Team.NS,
              Number(event.target.value) as Rank,
            )}
          >
            {ranks.map(rank => (
              <option key={rank} value={rank} className="option-item">
                {RANK_NAME[rank]}
              </option>
            ))}
          </select>
          <span className="option-hint">默认 2</span>
        </label>

        <label className="option-row">
          东西初始等级
          <select
            className="option-select"
            value={startLevels[Team.EW]}
            onChange={event => onStartLevelChange(
              Team.EW,
              Number(event.target.value) as Rank,
            )}
          >
            {ranks.map(rank => (
              <option key={rank} value={rank} className="option-item">
                {RANK_NAME[rank]}
              </option>
            ))}
          </select>
          <span className="option-hint">与南北不同时须指定庄家</span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            className="option-checkbox"
            checked={rules.includeNoTrumpLevel}
            onChange={event => onRulesChange({
              ...rules,
              includeNoTrumpLevel: event.target.checked,
            })}
          />
          包含「无主」等级（A 之上）
          <span className="option-hint">
            开启后打完 A 还要打无主（无级牌，只有大小王为主牌）
          </span>
        </label>

        <label className="option-row">
          <input
            type="checkbox"
            className="option-checkbox"
            checked={rules.allowSelfOverride}
            onChange={event => onRulesChange({
              ...rules,
              allowSelfOverride: event.target.checked,
            })}
          />
          允许反自己亮的主
        </label>

        <label
          className={rules.variant === GAME_VARIANT_CHAODIPI
            ? "option-row"
            : "option-row option-row--disabled"}
          title={rules.variant === GAME_VARIANT_CHAODIPI
            ? "闲家埋底时，若末墩庄家方（含对家）大出，则按常规抠底倍数从闲家得分中扣分"
            : "仅炒地皮可用"}
        >
          <input
            type="checkbox"
            className="option-checkbox"
            checked={rules.chaodipiCounterBottom}
            disabled={rules.variant !== GAME_VARIANT_CHAODIPI}
            onChange={event => onRulesChange({
              ...rules,
              chaodipiCounterBottom: event.target.checked,
            })}
          />
          闲家埋底时庄家方可反抠底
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
            checked={seedMode === "random"}
            onChange={() => onSeedModeChange("random")}
          />
          <span className="option-radio__text">
            随机种子
          </span>
        </label>

        <label className={dealSeed === null
          ? "option-radio option-radio--disabled"
          : "option-radio"}
        >
          <input
            type="radio"
            name="new-game-seed-mode"
            className="option-radio__control"
            checked={seedMode === "current"}
            disabled={dealSeed === null}
            onChange={() => onSeedModeChange("current")}
          />
          <span className="option-radio__text">
            使用当前种子
            <span className="option-radio__value">
              {dealSeed === null ? "（导入局面，无种子）" : dealSeed}
            </span>
          </span>
        </label>

        <label className="option-radio">
          <input
            type="radio"
            name="new-game-seed-mode"
            className="option-radio__control"
            checked={seedMode === "custom"}
            onChange={() => onSeedModeChange("custom")}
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
          value={seedInput}
          placeholder="9f86:d0e4:6a2e:7b12:4c1f:88aa:0b3d:5e71"
          disabled={seedMode !== "custom"}
          onChange={event => onSeedInputChange(normalizeSeedInput(event.target.value))}
        />

        <div className="option-format">
          128 位 · IPv6 式 8 组十六进制（每组 1~4 位，可用 :: 压缩）
        </div>

        <div className={seedMode === "custom" && !seedValid
          ? "option-hint option-hint--bad option-hint--indent"
          : "option-hint option-hint--indent"}
        >
          {seedMode === "custom" && !seedValid
            ? "种子格式不正确：需 128 位（8 组十六进制，或 0 ~ 2^128-1 的十进制整数）"
            : "同一种子每次发到的牌完全相同；「指定种子」可复现某一局。"}
        </div>
      </div>

      <div className="rules-dialog__caption rules-dialog__caption--spaced">
        庄家
      </div>
      <div className="rules-dialog__list rules-dialog__list--options">
        <label className={mustSpecifyBanker
          ? "option-radio option-radio--disabled"
          : "option-radio"}
        >
          <input
            type="radio"
            name="new-game-banker"
            className="option-radio__control"
            checked={!mustSpecifyBanker && bankerMode === "bid"}
            disabled={mustSpecifyBanker}
            onChange={() => onBankerModeChange("bid")}
          />
          <span className="option-radio__text">
            抢庄（庄家由亮主者决定）
            {mustSpecifyBanker && (
              <span className="option-radio__value">
                （{forceBankerReason}，不能抢庄）
              </span>
            )}
          </span>
        </label>

        <label className="option-radio">
          <input
            type="radio"
            name="new-game-banker"
            className="option-radio__control"
            checked={mustSpecifyBanker || bankerMode !== "bid"}
            onChange={() => onBankerModeChange(
              bankerMode === "bid" ? PlayerPosition.East : bankerMode,
            )}
          />
          <span className="option-radio__text">
            指定庄家
          </span>
        </label>

        <label className="option-row option-row--indent">
          <select
            className="option-select"
            value={bankerMode === "bid" ? PlayerPosition.East : bankerMode}
            disabled={!mustSpecifyBanker && bankerMode === "bid"}
            onChange={event => onBankerModeChange(event.target.value as PlayerPosition)}
          >
            {ALL_POSITIONS.map(position => (
              <option key={position} value={position} className="option-item">
                {POSITION_NAME_ZH[position]}家
              </option>
            ))}
          </select>
          <span className="option-hint">
            {mustSpecifyBanker
              ? levelsDiffer
                ? "双方等级不同：必须指定庄家（本局打庄家队的级牌）"
                : "无主等级：必须指定庄家（庄家队为无主时跳过发牌 / 叫主）"
              : bankerMode === "bid"
                ? "默认：亮主者坐庄"
                : "叫主只定主花色，不改庄家"}
          </span>
        </label>
      </div>
    </ConfirmDialog>
  );
}
