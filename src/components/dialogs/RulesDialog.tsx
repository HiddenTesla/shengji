// ============================================================
// 「自定义规则」只读说明弹窗（从 App.tsx 拆出）
// ============================================================

import {
  GAME_VARIANT_CHAODIPI,
  type Rank,
  RANK_NAME,
  type RuleOptions,
} from "../../core/types.ts";
import ConfirmDialog from "../ConfirmDialog.tsx";

interface RulesDialogProps {
  open: boolean;
  startLevel: Rank;
  rules: RuleOptions;
  onClose: () => void;
}

export default function RulesDialog({
  open,
  startLevel,
  rules,
  onClose,
}: RulesDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      title="自定义规则"
      description={"以下选项可在「游戏 → 新的一局」中设置，此处仅作说明（只读）。"}
      width={420}
      confirmLabel="知道了"
      hideCancel={true}
      onConfirm={onClose}
      onCancel={onClose}
    >
      <div className="rules-dialog__list">
        {[{
          name: "炒地皮",
          value: rules.variant === GAME_VARIANT_CHAODIPI ? "开启" : "关闭",
          desc: "关闭 = 常规升级：庄家埋底、反主只换主牌。"
            + "开启 = 炒地皮：发牌阶段亮主后只能自保；庄家埋底后其他玩家可轮流反主（炒底），"
            + "反主者拿走上一家埋的 8 张底牌重新埋底，庄家不变；闲家得分上限 200。",
        }, {
          name: "初始等级",
          value: `打 ${RANK_NAME[startLevel]}`,
          desc: "新开一局时南北与东西双方都从这个级牌开始打，可选 2 – A（开启无主等级时还可选无主），默认打 2。"
            + "只决定「新的一局」的起点，之后按升级结果继续。",
        }, {
          name: "包含无主等级",
          value: rules.includeNoTrumpLevel ? "开启" : "关闭",
          desc: "开启后等级顺序为 2 → A → 无主（无级牌，只有大小王为主牌；该等级局跳过发牌 / 叫主，直接进入埋底，且必须指定庄家）。"
            + "关闭时打完 A 直接进入下一周目。",
        }, {
          name: "闲家埋底时庄家反抠底",
          value: rules.variant === GAME_VARIANT_CHAODIPI
            ? rules.chaodipiCounterBottom ? "开启" : "关闭"
            : "仅炒地皮",
          desc: "炒地皮可选规则：若最终底牌由闲家埋，且末墩庄家方（庄家或其対家）大出，"
            + "则视为庄家方反抠底成功，按常规抠底倍数从闲家得分中扣除相应分值。"
            + "常规升级玩法下不可用。",
        }, {
          name: "允许反自己亮的主",
          value: rules.allowSelfOverride ? "开启" : "关闭",
          desc: "默认关闭：只能反别人亮的主。开启后可以用更强的报品压掉自己亮的主。"
            + "同一报品内的补强（单张 → 对子、对子 → 对王）始终允许，不受此开关影响。",
        }].map(item => (
          <div key={item.name}>
            <div className="rules-dialog__item-head">
              <span className="rules-dialog__name">{item.name}</span>
              <span className="rules-dialog__value">
                {item.value}
              </span>
            </div>
            <div className="rules-dialog__desc">
              {item.desc}
            </div>
          </div>
        ))}
      </div>
    </ConfirmDialog>
  );
}
