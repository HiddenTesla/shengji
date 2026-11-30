// ============================================================
// 「重新发牌」确认框：随机种子 / 使用当前种子 / 指定种子（从 App.tsx 拆出）
// ============================================================

import { type Seed } from "../../core/deck.ts";
import ConfirmDialog from "../ConfirmDialog.tsx";

export type RedealMode = "random" | "current" | "custom";

interface RedealDialogProps {
  open: boolean;
  dealSeed: Seed | null;
  mode: RedealMode;
  seedInput: string;
  /** 指定种子的格式是否合法 */
  seedValid: boolean;
  onModeChange: (mode: RedealMode) => void;
  onSeedInputChange: (text: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 输入框只保留 0-9 / a-f / :，最多 39 字符（与 App 内联时一致） */
function normalizeSeedInput(text: string): string {
  return text.toLowerCase().replace(/[^0-9a-f:]/g, "").slice(0, 39);
}

export default function RedealDialog({
  open,
  dealSeed,
  mode,
  seedInput,
  seedValid,
  onModeChange,
  onSeedInputChange,
  onConfirm,
  onCancel,
}: RedealDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      title="重新发牌？"
      description={"会清除报主记录并重新发牌；庄家与级牌都不变。\n（抢庄局仍为抢庄局：庄家由亮主者决定。）"}
      width={460}
      confirmLabel="重新发牌"
      cancelLabel="取消"
      danger={true}
      confirmDisabled={mode === "custom" && !seedValid}
      onConfirm={onConfirm}
      onCancel={onCancel}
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
            checked={mode === "random"}
            onChange={() => onModeChange("random")}
          />
          <span className="option-radio__text">
            随机种子
          </span>
        </label>

        <label className={dealSeed === null ? "option-radio option-radio--disabled" : "option-radio"}>
          <input
            type="radio"
            name="redeal-seed-mode"
            className="option-radio__control"
            checked={mode === "current"}
            disabled={dealSeed === null}
            onChange={() => onModeChange("current")}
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
            name="redeal-seed-mode"
            className="option-radio__control"
            checked={mode === "custom"}
            onChange={() => onModeChange("custom")}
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
          disabled={mode !== "custom"}
          onChange={event => onSeedInputChange(normalizeSeedInput(event.target.value))}
        />

        <div className="option-format">
          128 位 · IPv6 式 8 组十六进制（每组 1~4 位，可用 :: 压缩）
        </div>

        <div className={mode === "custom" && !seedValid
          ? "option-hint option-hint--bad option-hint--indent"
          : "option-hint option-hint--indent"}
        >
          {mode === "custom" && !seedValid
            ? "种子格式不正确：需 128 位（8 组十六进制，或 0 ~ 2^128-1 的十进制整数）"
            : "同一种子每次发到的牌完全相同；当前种子可在「查看 → 查看种子」里看到。"}
        </div>
      </div>
    </ConfirmDialog>
  );
}
