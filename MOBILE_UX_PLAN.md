# 移动端（Android WebView）体验改进方案

> 状态：提案（未改代码）
> 目标：解决手机端「按钮太小 / 控件重叠 / 牌面花色过大且难区分」三类问题。

## 1. 症状

Android 端（Capacitor + WebView，`sensorLandscape`）实测反馈：

1. 按钮很小，不容易点到。
2. 因分辨率原因，部分控件互相重叠。
3. 部分机型上牌面花色图案太大，且红桃/方块、梅花/黑桃难以区分。

## 2. 现状诊断

### 2.1 缩放模型

- `src/hooks/useUiScale.ts`：设计基准 **1100 × 900**，`scale = clamp(0.4, min(vw/1100, vh/900), 1)`，
  `.app` 用 `transform: scale(var(--ui-scale))` 整体缩放，布局按 `vw/scale × vh/scale` 排版。
- 手机横屏 WebView 视口通常只有 **780×360 ~ 914×411 CSS px**（本项目 AVD：1080×2400 @ density 420，
  DPR 2.625 → 横屏 914×411），于是 `scale ≈ 0.4 ~ 0.46`。

实际尺寸（design px → 手机 CSS px）：

| 控件 | 设计值 | scale 0.4 | scale 0.457 |
| --- | --- | --- | --- |
| 报主花色按钮 `.bidding-bar__suit-button` | 44×44 | 17.6 | 20.1 |
| 出牌栏按钮「出牌/提示/清空」高 | ~34 | 13.6 | 15.5 |
| 菜单项高 | ~41.5 | 16.6 | 19.0 |
| 手牌单张可点宽度（`OVERLAP = 34`） | 34 | 13.6 | 15.5 |
| 牌面左上角点数 | 20~23 | 8.0~9.2 | 9.1~10.5 |
| 牌面中央花色 | 42 | 16.8 | 19.2 |
| 等级面板正文 | 16 | 6.4 | 7.3 |
| 弹窗正文 | 12~13 | 4.8~5.2 | 5.5~5.9 |

Android 触控目标建议 ≥ 48dp（≈44 CSS px），目前**所有可点元素只有推荐值的三到四成**。

### 2.2 其他根因

1. **缩放下限曾破坏「一屏装下」**：改动前 `MIN_SCALE = 0.4` 且不扣安全区，视口高度 < 360 CSS px
   （刘海 + 手势条等）时布局仍按 900 高排，`.app { overflow: hidden }` 会裁掉底部手牌。
   现已在 P0 中改为「按可用尺寸等比缩小、不设下限」（宁可整体更小，也不能裁切）。
2. **targetSdk 36 强制 edge-to-edge**：`index.html` 没有 `viewport-fit=cover`，CSS 没有
   `env(safe-area-inset-*)`，状态栏/手势条会压住菜单栏与手牌——很可能是「部分机型控件重叠」的主因。
3. **Android 字体缩放/字体增强**：`.app` 没有 `-webkit-text-size-adjust`，系统放大字体时只放大文字不放大容器，
   造成文字压字、压控件。
4. **绝对定位浮层多**：`.level-panel`（左上/右上）、`.stage__under`（北家报主/出牌栏）、
   `.phase-hint--floating`、甩牌横幅都是 `position: absolute`，缩放后容易互相压叠。
5. **触屏专属缺陷**：
   - 菜单「游戏速度 / 增强鼠标右键」是 `:hover` 才展开，触屏点不开；
   - 「增强鼠标右键」默认开启，长按会触发 `contextmenu` → 可能误出牌。

### 2.3 牌面花色

- `CardComponent.tsx::SuitSymbol` 用 `fontFamily="Arial, sans-serif"` 的 `<text>` 输出 `SUIT_SYMBOL`
  （`♠♥♣♦`）。Android 上会 fallback 到 Noto Symbols / Noto Color Emoji，**字号、字形、颜色都不受控**，
  这解释了「部分机型图案太大」。
- 颜色区分度不足：`♥ #c62828` vs `♦ #e65100`、`♠ #111111` vs `♣ #1b5e20`，在 9~10 CSS px 下几乎同色，
  只能靠形状区分。
- 中央花色 `42`（牌宽 71 的 59%）过大，压过左上角的识别信息。

## 3. P0：低风险快速修复（约 0.5~1 天）

> **实现状态（2026-12-13）：已完成。** `npm test`（160）、`npm run build`、
> `scripts/build-apk.sh --skip-web`（APK 构建）均通过。
> 已落地：viewport 安全区、文字缩放、`pointerdown` 关闭、子菜单点击展开、
> 触屏默认关闭右键增强、缩放下限修正、`$tap-min` / `--tap-size` 与浮层按钮最小高度。
> **未覆盖**：牌桌内的按钮（出牌栏 / 报主栏 / 手牌热区）仍受整体缩放限制，留给 P1。

| 改动 | 位置 |
| --- | --- |
| `viewport-fit=cover` | `index.html` |
| `padding: env(safe-area-inset-*)`（或统一 inset 变量） | `src/styles/_base.scss`、`.app` |
| `-webkit-text-size-adjust: 100%; text-size-adjust: 100%` | `_base.scss` |
| `touch-action: manipulation`、`-webkit-tap-highlight-color: transparent` | `_base.scss` |
| 必要时 Android 侧 `settings.textZoom = 100` | `MainActivity`（WebView 设置） |
| 修正最小缩放导致的裁切（高度优先 fit / `visualViewport` 监听） | `src/hooks/useUiScale.ts` |
| 触屏模式（`isNativePlatform() \|\| matchMedia('(pointer: coarse)')`）下：右键增强默认关闭 | `App.tsx`、`MenuBar.tsx`、`platform.ts` |
| 子菜单改点击展开（保留桌面 hover）：父项加 onClick + `--open` 类 | `MenuBar.tsx`、`_menu-bar.scss` |
| 弹窗外部关闭用 `pointerdown` 取代 `mousedown` | `MenuBar.tsx`、`PlayLogDialog.tsx` |
| 统一触控最小尺寸 token `--tap-min: 44px` | `_tokens.scss` |

> 注意：P0 只能缓解，牌子/按钮的实际尺寸仍受整体缩放限制，根治需要 P1。

## 4. P1：手机布局模式（推荐主线，3~5 天）

### 4.1 模式切换（已完成 2026-12-13）

- 新增 `src/hooks/useLayoutMode.ts`：`touch = isTouchDevice() || isNativePlatform()`，
  `mode = touch && 视口短边 < 560 ? "mobile" : "desktop"`；监听 `resize` / `orientationchange` /
  `visualViewport.resize` / `(pointer: coarse)` 变化。
- App 根节点类名：`app` + `app--touch` + `app--mobile`（桌面只有 `app`）；
  `.app--mobile` 定义 `--mobile-layout: 1`，作为后续布局的开关标记。
- `_base.scss` 的 body / `#root` 尺寸兜底改为 `100dvh`（不支持时回退 `100vh`）。
- 原「暂停整块 transform」的暂缓项**已在 4.2 完成**：`useUiScale(mode)` 在 mobile 模式下返回
  `scale = 1`、宽高直接取视口（安全区已由 `#root` padding 扣掉）。
- 验证（Playwright 5173）：鼠标 921×450 → `app`；模拟 `pointer: coarse` 921×450 →
  `app app--touch app--mobile`；模拟触屏 1280×800 → `app app--touch`（桌面布局）；恢复后回到 `app`。

### 4.2 纵向三段式布局（已完成 2026-12-13）

1. **顶部状态条**：等级 / 主 / 庄家 / 比分压缩为一行或两行；断门改为弹层查看。
   替代现在两个 `position: absolute` 的 `.level-panel`。
2. **中部 `TrickArea`**：高度自适应，牌按容器尺寸计算 `scale`。
3. **底部手牌 + 固定大按钮条**：出牌 / 提示 / 清空 / 埋底，高 48~52 CSS px。

实现：

- `useUiScale(mode)`：mobile → `scale = 1`，`--app-width/height` = 视口尺寸（安全区已扣）。
- `.app--mobile` 改为 CSS grid：`menu / status / north / table / bottom`
  （`src/styles/components/_mobile-layout.scss`）。
- 顶部新组件 `MobileStatusBar`：南北/东西等级、主、庄家、闲/庄得分 + 「断门」按钮
  （`ConfirmDialog` 弹层列出四家断门）。
- 中部：`TrickArea` 新增 `dense`（牌 0.62→0.40、槽位 168→124、中心 ≤44px），并按牌桌实际高度自动缩牌：
  `perRow = (表高 - 12) / 3`、`cardScale = clamp(0.28, 0.4, (perRow - 10) / 96)`、中心高度 `clamp(30, 44, perRow)`；
  北家 / 东西家手牌 `dense`（0.6 倍牌、步长 24 / 14 / 8，东西家最多 6 张牌背、每列 4 张），
  方位标签行改为浮层（不占高度）。
- 底部：手牌 `dense`（0.6 倍、步长按可用宽度收紧）；出牌栏固定在底部、**所有手动玩家共用**，
  按钮 `min-height: 44px`。**底部固定显示南家手牌**（与桌面一致）；北家/东西家在自己的回合
  直接点牌桌内自己的手牌（与南家底部手牌下标同源）。
- **手机下北家默认托管**（`playerModes.N = Auto`，桌面仍为手动）：托管时不渲染北家报主框
  （`.stage__under` 为空）与北家出牌框（`northPlayBar` 在 mobile 本就恒为 `null`），
  把顶部高度留给手牌与牌桌。点「北家·托管」可切回手动，报主框会重新出现。
- **控制栏统一在手牌下方**（`hand-row` order 3，埋底/报主/出牌 `center-row` order 4）：
  选中牌向上浮时不会压到面板；面板去掉图标、提示单行省略，尺寸约 340×50（不再显得笨重）。
- 撤销 / 查看底牌改为牌桌右上角浮层（紧凑文案，不占牌桌高度）；发牌/叫主阶段隐藏，
  避免与北家报主栏叠在一起。
- 验证（914×411，导入 `fixtures/ai/001`）：menu 36 / status 30 / stage 71 / table 153 / bottom 122，
  `.app` 与 `.table` 均无滚动；牌桌 4 个出牌位 + 中心信息完整可见；
  点南家 3 张牌 → 出牌成功；北家回合时上方北家手牌可点、底部仍为南家。

### 4.3 消除浮层压叠（已完成 2026-12-13）

- `.stage__under`（北家报主栏）：mobile 改 `position: static`，作为北家手牌下方的**占位行**
  （发牌/叫主阶段牌桌本来就是空的，牌桌被压到 ~30px 也不影响操作）。
- `.phase-hint--floating`（「托管已暂停」）：mobile 直接隐藏，改由动作栏里的「▶ 继续托管」按钮提示。
- 甩牌横幅 `.throw-blocked`：mobile 不再渲染，改为 `MobileStatusBar` 里的红色药丸提示
  （`throwBlocked` prop），始终在状态条占位，不浮在牌桌顶部。
- 阶段提示（发牌 / 叫主）在 mobile 压成一行（10px、ellipsis），装进变矮的牌桌。
- 实测（914×411，发牌阶段）：stage 64–226（含报主栏 89）、table 226–256（31）、bottom 256–411，
  三者无重叠，`.app` 无滚动；出牌阶段仍为 table 153 / app 411（`scrollHeight === clientHeight`）。

### 4.4 手牌触控（已完成 2026-12-13）

- 采用**单行 + 埋底时横向滑动**：手机手牌步长上限 **30px**，并按可用宽度自动收紧：
  `step = clamp(14, 30, (可用宽 - 门数×牌宽 - 门间距) / Σ(n-1))`；
  App 传 `layoutMode.width - 20`（914→30 / 780→27 / 700→23，25 张全部可见不裁切）。
  33 张埋底时 `.hand-row--bury` 仍可横向滚动并隐藏滚动条。
- 选中反馈：`.card--selected` 在手机上 `translateY(-12px) scale(1.08)`；**不抬高 z-index**，
  保持原有层叠顺序（抬高会盖住右侧相邻牌的露出条，埋底时下一张很难点中）。
- 埋底横向滚动容器 `.hand-row--bury` 用 `padding-top: 16px; margin-top: -16px` 给上浮的牌留出空间，
  否则 `overflow-y: hidden` 会裁掉选中牌的上沿（看起来像被牌桌的深色区域遮住）。
- 组标签在手机上隐藏（手牌已按门分组），高度让给牌桌。
- 保留「选满后队列式换牌」（`enqueueSelection` 未改）。
- 实测（914×411，导入 `fixtures/ai/001`）：`--hand-step: 30px`；点牌后 computed transform
  `matrix(1.08, 0, 0, 1.08, 0, -12)`、外层 z-index 300、选中计数 1，牌桌仍 153 无溢出。
- 北家手牌（牌桌上方，翻开可点时）选中改为**向下浮** `.opponent-hand__top-area .card--selected`
  （桌面 `translateY(8px)`；手机 `translateY(8px) scale(1.08)` + `transform-origin: top center`），
  向上浮会顶到状态条、贴出牌桌区上沿。实测 780×360：选中卡 top 30→38、计数 1；桌面 117→124。
- 状态条「闲家得分」与桌面 `StatusPanel` 共用 `defendingScoreColor`（0=绿 → 40 黄绿 → 65 橙黄 →
  80 橙红 → 越大越红）与 `transition: color 0.3s`。此前被 `.mobile-status__item b`（白色）压掉，
  改写成 `.mobile-status__item b.mobile-status__score` 后生效：60 分 → `rgb(245, 206, 43)`。

### 4.5 菜单与弹窗（已完成 2026-12-13）

- `MenuBar` 新增 `mobile` prop：手机渲染「☰」+ 右侧抽屉（宽 360px / 86vw、全高、滑入动画）。
  **☰ 与状态条同一行**：mobile grid 不再有独立菜单行，`.menu-bar` 与 `.mobile-status` 同在 `status` 区，
  菜单栏宽 44 / 高 30、透明背景，状态条 `padding-left: 48px`；标题隐藏。省下 36px 高度。
  条目 48px 高，分「游戏 / 查看 / 选项 / AI」四段；游戏速度与右键增强用 44×40 chip；
  选中项带 ✓；遮罩 / ✕ / Esc 关闭。**桌面下拉与子菜单完全不变**。
- 弹窗（`.app--mobile .dialog`）变全屏 sheet：宽 100%、无圆角、内容可滚动，
  footer `position: sticky` 始终可点；按钮 44px。
- 出牌记录 / 完整日志（`.log-panel`）与底牌弹窗（`.bottom-reveal`）同样整屏。
- 四家初始手牌：行内 `overflow-x: auto`（每行 1347px → 可视 779px 横向滑动）；
  记牌器：`.tracker__row { min-width: max-content }` + 容器横向滚动（932 → 871）。
- 底部手牌的标题 / 托管切换移到顶部状态条（`mobile-status__mode`，例「北 25张 · 手动」，点击切换），
  避免 25 张手牌变宽时被浮层压住。
- 验证（914×411）：抽屉 360×411、条目 48、chip 40；对话框 914×411、圆角 0、
  footer sticky（347–401）、按钮 44、内容 scrollHeight 707/411；日志面板 914×411。
  桌面 1280×800 点击「游戏」仍弹出普通下拉。

### 4.6 手牌拖选（已完成 2026-12-15）

- `PlayerHand` 支持**滑动选择连续手牌**（南家底部手牌 + 北家翻开的手牌；东西家竖排未做）：
  - 鼠标 / 触控笔：`pointerdown` 后移动超过 5px 即进入拖选；
  - 触摸：**直接滑就是拖选**（`.player-hand { touch-action: none }`）；
    仅当 `.hand-row` 真的横向溢出（埋底 33 张放不下，`.hand-row--bury .player-hand { touch-action: pan-x }`）
    时长按 260ms 才接管（否则横向滑动还是滚动），进入后用非 passive 的 `touchmove` `preventDefault()` 阻止滚动；
  - 指针位置 → 下标：`document.elementFromPoint` + `closest('[data-hand-card-id]')`（与点击命中一致），
    滑出牌面则取最近一张的中心；
  - 起点未选中 → 拖过的牌设为选中；起点已选中 → 拖过的牌取消（`.player-hand` 加
    `-webkit-user-select / -webkit-touch-callout: none`，拖选期间 `contextmenu` 也 `preventDefault`）；
  - 拖选结束后那一次 `click` 被吞掉（`suppressClickRef`），普通点击仍走 `toggleCard`。
  > 首版把触摸写成「一律长按才拖选」，真机反馈「直接滑没反应」——因为多数场景手牌能放下、
  > 不需要滚动，现在改为按「是否真的溢出」区分。
- 选区规则抽成纯函数 `applyRangeSelection`（`src/utils/selection.ts`）：必出牌始终保留；
  选中受张数上限约束（埋底 8 张 / 跟出 = 首出张数）；选满时跟出阶段沿用「队列式」挤掉最早选中的，
  埋底阶段忽略超出的牌。
- 实测（780×360，南家跟出 1 张）：CDP 真实 touch 序列（touchStart→3×touchMove→touchEnd）
  直接滑即选中，未见 `pointercancel`；从已选牌往左拖 → 全部取消；单击 toggle 不受影响；
  桌面 1280×800 鼠标拖选同样生效；`touch-action` 计算值为 `none`、`.hand-row` 未溢出。
- 单测：`selection.test.ts` 新增 7 例（截断 / 队列滑动 / 必出牌 / 不修改入参等），共 167 例通过。

### 4.7 手机结算框（已完成 2026-12-15）

- 结算框占满牌桌高度，内容用两列紧凑排版（左：得分 / 底牌信息 / 小牌面 8 张（scale 0.4）/ 末墩赢家；
  右：升级判定），字号与间距收紧；牌桌在结算阶段加 `table--round-end` 类。
- 「🃏 初始手牌 / 📄 完整日志 / ▶ 下一局」按钮放在可滚动内容区之外，始终吸底可见，无需向下滑动；
  内容过高时只滚动内容区。实测 780×360 三个按钮全部可见、无滚动。

## 5. P2：牌面重做（1~2 天，可与 P1 并行）

1. **花色改用内联 SVG path**：4 个 `viewBox 0 0 100 100` 的路径替换 `SuitSymbol` 的 `<text>`，
   彻底摆脱 Android 字体 fallback；王牌已用 `clown.svg`，有现成先例。
   `SUIT_SYMBOL`（文字符号）保留给门标签、记牌器、`cardDisplayText` 等文本场景。
2. **四色牌方案**（直接解决两组难区分）：
   - ♠ 近黑 `#1b1b1b`
   - ♥ 正红 `#d32f2f`
   - ♣ 绿 `#1b7f3b`
   - ♦ 蓝 `#1565c0`
   - 若坚持传统三色，则必须靠形状 + 描边区分（♣ 加双线/描边、♦ 提高饱和度）。
3. **比例调整**：
   - 中央花色 `42 → 26~30`（约牌宽 40%），降低不透明度当水印；
   - 左上角花色放大（15/18 → 20+）作为主识别区；
   - 点数加白描边（`paint-order: stroke`），保证 9~10 CSS px 仍清晰。
4. **统一花色色板**：目前 `CardComponent.cardColor()`、`PlayerHand.SUIT_COLORS`、`TRUMP_TEXT_COLORS` 各写一份，
   容易不一致，收敛到一个模块。
5. 可选：级牌/主牌在角标加金框（复用已有 `mark` 机制），提供颜色之外的信息冗余。

## 6. 验收标准

### 6.1 设备矩阵

- 视口：800×360、914×411、960×432、1024×600、1280×800。
- DPR 2 / 3；系统字体 1.0 / 1.3；左右刘海各测一次。

### 6.2 可量化断言

- 所有可点元素命中区 ≥ 44×44 CSS px，相邻可点元素间距 ≥ 8px（脚本遍历 `getBoundingClientRect`）。
- 无纵向溢出：`.app` 内元素不被裁切，`scrollHeight === clientHeight`。
- 关键矩形两两不相交：状态条、`TrickArea`、出牌栏、北家栏、手牌区。
- 牌面在 40~50px 宽度下四种花色两两可区分（截图对比 + 最小字号检查）。

## 7. 本地模拟 Android WebView

### 7.1 Edge（等价于 Chrome 的设备工具栏）

- `F12` → Toggle device emulation，或 `Ctrl+Shift+M`。
- 自定义设备：914×411、DPR 2.625（Settings → Devices → Add custom device）。
- 支持 Rotate、Show rulers、Show media queries、Capture full size screenshot、CPU/网络节流。
- 远程调试 WebView：`edge://inspect/#devices`（与 `chrome://inspect` 等价，需 `adb devices` 有设备）。

### 7.2 Firefox（仅近似）

- `Ctrl+Shift+M` 打开 Responsive Design Mode；设备下拉 / 自定义尺寸 / 旋转 / DPR / Touch simulation。
- 限制：Gecko 内核，不是 WebView；字体 fallback、emoji、SVG 文本渲染都不同；无法调试 Android WebView。
- 只适合布局与断点的快速自查。

### 7.3 Android 模拟器（真 WebView，推荐验收）

本机已就绪：SDK `C:\Users\chen9\AppData\Local\Android\Sdk`，AVD `Medium_Phone_API_37.0`
（x86_64，1080×2400，density 420 → 横屏 914×411 CSS px），`adb` 37.0.3 可用。

```bash
"$HOME/AppData/Local/Android/Sdk/emulator/emulator.exe" -avd Medium_Phone_API_37.0

bash scripts/build-apk.sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.example.shengji/.MainActivity

adb exec-out screencap -p > shot.png
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1
```

- 远程调试：`chrome://inspect` / `edge://inspect`（debug 包默认开启 WebView 调试）。
- 快速换「机型」：`adb shell wm size 2340x1080 && adb shell wm density 420`（恢复：`wm size reset`、`wm density reset`）。
- 开发期可用 `capacitor.config.ts` 的 `server: { url: "http://10.0.2.2:5174", cleartext: true }` 直连 dev server，
  验证后移除。

### 7.4 真机

`adb devices` → 同上安装/启动 → `edge://inspect` 调试。牌面字形 / emoji 问题只有真机和模拟器能 100% 复现。

### 7.5 现场核对

在 WebView DevTools console 里：

```js
innerWidth, innerHeight,
getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')
```

应得到 `914 / 411 / 0.457` 量级，即可验证「按钮只有 17~20 CSS px」等结论。

## 8. 实施顺序与工作量

| 阶段 | 内容 | 预计 |
| --- | --- | --- |
| P0 | safe-area、字体缩放、触屏菜单/右键、min-scale 裁切 | 0.5~1 天 |
| P2 | 花色 vector 化 + 四色 + 中央花色缩小（独立于布局） | 1~2 天 |
| P1 | 移动布局模式：三段式、大按钮条、手牌两行、菜单抽屉、弹窗 sheet | 3~5 天 |

建议顺序：P0 → P2 → P1（P2 可并行）。P1 完成后方可删除 P0 中的尺寸补丁。

## 9. 待确认问题

1. 牌面采用「四色牌」（♠黑/♥红/♣绿/♦蓝）还是保持传统三色、仅靠形状区分？
2. 手牌倾向「两行」还是「单行 + 横向滑动」？
3. 移动端是否保留顶部菜单（改为 ☰ 抽屉），还是把常用操作放到牌桌上的按钮条？
