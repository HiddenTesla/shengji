// ============================================================
// 「本局种子」只读弹窗（从 App.tsx 拆出）
// ============================================================

import { type Seed } from "../../core/deck.ts";
import ConfirmDialog from "../ConfirmDialog.tsx";

interface SeedDialogProps {
  open: boolean;
  dealSeed: Seed | null;
  /** 复制成功的短暂提示 */
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
}

export default function SeedDialog({
  open,
  dealSeed,
  copied,
  onCopy,
  onClose,
}: SeedDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      title="本局种子"
      description={dealSeed === null
        ? "当前局面是导入的，没有种子记录。"
        : "128 位洗牌种子（IPv6 式 8 组十六进制）。\n种子固定时，四家手牌与 8 张底牌完全相同。"}
      width={480}
      confirmLabel="知道了"
      hideCancel={true}
      onConfirm={onClose}
      onCancel={onClose}
    >
      {dealSeed !== null && (
        <div className="seed-dialog">
          <span className="seed-dialog__value">
            {dealSeed}
          </span>
          <button
            type="button"
            className="seed-dialog__copy"
            onClick={onCopy}
          >
            {copied ? "✅ 已复制" : "📋 复制"}
          </button>
        </div>
      )}
    </ConfirmDialog>
  );
}
