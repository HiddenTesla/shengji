# 全知优势值（Omniscient Advantage）

> 报主策略之一，实现在 `advantage.ts`，由 `index.ts` 注册分派。
> 菜单路径：**AI → 报主策略 → 全知优势值**。

## 1. 由来

本项目里四家互相知道全部手牌（不是"作弊"，而是既定设定）。既然信息是完全的，
就不必再用"只看自己一手牌"的启发式（`原始人`，默认策略），
而可以**先把每种候选主牌下的双方得分估算出来，再挑最优的那个**。

一句话：**用全知信息算牌力，用牌力算分，用分算优势。**

## 2. 记号

| 记号 | 含义 |
| --- | --- |
| $t$ | 候选主牌，$t\in\{\text{♠},\text{♥},\text{♣},\text{♦},\varnothing\}$ |
| $X$ | 队伍，$B$ 庄家队 / $D$ 闲家队（本策略只区分"我队 / 敌队"） |
| $g$ | 门：`trump`（王 + 全部级牌 + 主花色）与四个副花色 |
| $\text{slot}(c)$ | 门内次序，见 `hand.ts` 的 `slotOf`（越大越强） |
| $G_j$ | 门内第 $j$ 高的 slot 那一组牌（两副牌通常 2 张） |
| $P(g)$ | 该门内**双方**分牌合计（5 = 5 分，10/K = 10 分） |
| $n_p(g)$ | 玩家 $p$ 在门 $g$ 内的张数 |

## 3. 公式

### 3.1 单门控制力（核心项）

$$
K_p(g)=\sum_{j\ge 1}\lambda^{\,j-1}\cdot\frac{\left|\,G_j\cap \text{手牌}_p\,\right|}{\left|G_j\right|}
$$

- 第 $j$ 高的 slot 只值 $\lambda^{j-1}$（$\lambda=0.6$）；
- 两副牌下同一 slot 通常 2 张，**只占 1 张 = 半控制**；
- 用"占比"而不是"是否成对"归一，是为了兼容无主时四门级牌挤在同一个 slot 的情形。

### 3.2 结构力

$$
U_p(g)=\#\text{对子}+\;2\times\#\text{拖拉机}
$$

拖拉机 = 门内 slot 相邻的连续对子段（判断规则与 `hand.ts` 的 `maxPairRunLength` 一致）。

### 3.3 毙牌能力（仅副门）

$$
\mathrm{Ruff}_p(g)=K_p(\text{trump})\cdot \xi^{\,n_p(g)},\qquad \xi=0.55
$$

缺门（$n_p=0$）→ 指数为 0，可全额用主牌毙；该门越长越没机会毙。

### 3.4 门内牌力

$$
W_p(\text{trump})=\kappa_T K_p(\text{trump})+\nu U_p(\text{trump})
$$

$$
W_p(g)=\kappa_S K_p(g)+\eta\,\mathrm{Ruff}_p(g)+\nu U_p(g)
$$

队伍牌力 = 两名队员之和：$W_X(g)=W_{p_1}(g)+W_{p_2}(g)$。
必须是"先按人算、再相加"——对子和毙牌都是"一个人能不能打出来"的问题，
把两个人的牌混在一起算会凭空造出对子。

### 3.5 门内预计得分（赢家通吃）

$$
\hat P_X(g)=P(g)\cdot\frac{W_X(g)^{\theta}}{W_X(g)^{\theta}+W_{\bar X}(g)^{\theta}}
$$

$\theta=2$ 表示"牌力略占优 → 得分明显偏多"。恒有
$\hat P_X(g)+\hat P_{\bar X}(g)=P(g)$，总分不丢。

注意这里**不按"谁持有分牌"分配**：手里的 5/10/K 并不保险，
谁能赢墩才是谁的——这正是 `bury.ts` 里 `isBigSideCard` 的思路，推广到了队伍级。

### 3.6 基准与优势值

$$
\mathrm{BM}_X(t)=\sum_{g}\hat P_X(g)
$$

$$
\mathrm{ADV}_X(t)=\mathrm{BM}_X(t)-\mathrm{BM}_{\bar X}(t)=2\,\mathrm{BM}_X(t)-P
$$

因为双方得分之和 = 场上总分 $P$（常数），**最大化优势值 ⟺ 最大化本队得分**。

## 4. 决策规则

### 4.1 报主（无人报主时）

$$
t^{*}=\arg\max_{t\in\text{合法候选}}\mathrm{BM}_{\text{我队}}(t)
$$

$$
\text{报主}\iff \mathrm{ADV}_{\text{我队}}(t^{*})\ge \tau_{\text{declare}}
$$

$\tau_{\text{declare}}=10$ 分：手牌优势不明显就把庄家让给别人。

### 4.2 反主（已有人报主时）

$$
\Delta=\mathrm{ADV}_{\text{我队}}(t_{\text{新}})-\mathrm{ADV}_{\text{我队}}(t_{\text{现}})\ge \tau_{\text{rob}}=10
$$

才反主。即用户要求的：**反主之后优势值提升才反**。

- 两边都按"我队"计算，所以即使反主后角色从闲家变庄家，比较依然可比；
- 留 10 分余量，避免为微小收益暴露信息、或反完立刻被再反；
- 反主到**同一个主花色**（只换庄家）收益恒为 0，本策略不会这么做；
  这也意味着"抢庄家拿埋底权"这一收益没有计入（见 §6）。

### 4.3 自保（自己亮的主）

同花色、只把报品补强（单张 → 对子、小王对 → 大王对）：主花色不变，双方牌力不变，
但报品变强、更难被别人反。**这是纯赚的，无条件做**，不参与优势值比较。

### 4.4 规则约束仍然生效

本策略只决定"要不要报 / 要不要反"，`canOverride`（报品必须更大、
是否允许自反）与炒地皮的 `canDeclareWhileDealing`（只有庄家能反主）
依旧由调用方检查。

### 4.5 炒地皮无效

`rules.variant === "chaodipi"` 时直接退回默认的 `原始人` 策略，
炒地皮的反主（炒底）仍走原来的 `aiChooseRob`。

## 5. 参数表

| 参数 | 默认 | 作用 | 调大 | 调小 |
| --- | --- | --- | --- | --- |
| $\lambda$ | 0.6 | 槽位衰减 | 更看重顶张大牌 | 更看重整门长度 |
| $\kappa_T$ | 2.0 | 主门权重（有主） | 更敢抢主 | 更看副门 |
| $\kappa_T(\varnothing)$ | 1.6 | 主门权重（无主） | 同上 | 同上 |
| $\kappa_S$ | 1.0 | 副门权重 | 更看副门 | — |
| $\eta$ | 1.0 | 毙牌权重 | 更重缺门 + 主牌长 | — |
| $\xi$ | 0.55 | 毙牌衰减 | 长套也能毙 | 只有缺门才算毙 |
| $\nu$ | 0.15 | 结构力权重 | 更看对子/拖拉机 | — |
| $\theta$ | 2.0 | 赢家通吃 | 得分更集中 | 更平均（→1 为线性） |
| $\tau_{\text{declare}}$ | 10 | 报主门槛 | 更保守 | 更激进 |
| $\tau_{\text{rob}}$ | 10 | 反主门槛 | 更少反主 | 更多反主 |

参数集中在 `DEFAULT_BENCHMARK_PARAMS`，可用 `evaluateTrump(..., params)` 覆盖。

## 6. 已知偏差

| 偏差 | 影响 | 备注 |
| --- | --- | --- |
| 忽略首出权（庄家先出、可挑门） | 略低估庄家 | 可选加常量 `LEAD_BONUS` |
| 忽略埋底 8 张的分流与抠底倍数 | 略低估"抢庄"的价值 | 反到同一主花色收益为 0 即源于此 |
| 门内按牌力比例分配，而非逐墩真实胜负 | 双方主牌数量接近时误差最大 | 可用自对弈校准 $\lambda,\theta$ |
| 甩牌 / 拖拉机被拦的连锁效应 | 略低估强结构 | 提高 $\nu$ |

校准思路：用自对弈记录 $(t,\mathrm{ADV}(t),\text{实际分差})$，
对 $\lambda,\kappa_T,\kappa_S,\eta,\xi,\nu,\theta$ 做最小二乘 / 网格搜索。

## 7. 复杂度

一次评估 = 4 家 × 5 门 × 该门牌数，约 $O(\text{牌数})$；
报主一次最多比较 6 个候选（四门 + 无主两档），量级 $10^3$ 次操作，微秒级。

## 8. 文件结构

```
src/core/declare/
├── ADVANTAGE.md   ← 本文档
├── advantage.ts   ← benchmark 公式（纯函数、无随机、无 React）
└── index.ts       ← 策略注册表 + chooseDeclaration 分派
```

对外入口：

- `evaluateTrump(hands, levelRank, trumpSuit, params?)` → 分门明细 + 双方预计得分
- `evaluateAdvantage(hands, levelRank, trumpSuit, team, params?)` → 优势值
- `chooseDeclaration(ctx)` → 声明或 `null`（按 `ctx.strategy` 分派）
