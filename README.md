# 升级 · 拖拉机（80 分）

四人两副牌（108 张）的「升级 / 拖拉机」对战游戏。纯前端实现（React + TypeScript + Vite），
游戏规则引擎是独立于 UI 的纯函数模块，同一份代码可以跑成**网页**，也可以打包成**安卓 APK**。

## 功能

- **叫主**：亮主 / 反主 / 对王无主（大王对小王大）/ 无人亮主时翻底定主
- **打牌**：埋底、跟牌、对子、拖拉机、甩牌（被拦时自动出小）、毙牌（须带够对子 / 拖拉机）、抠底
- **计分升级**：闲家 80 分线、升级 / 换庄、A 之后进周目（从 2 重新累加）
- **AI**：四家席位任一手动 / 托管；托管会自动亮主、埋底、出牌
- **辅助**：提示（AI 代选）、撤销（回到上一个非托管玩家的操作之前）、记牌器、断门提示、显示上轮
- **可复现**：128 位洗牌种子（IPv6 式 8 组十六进制）
- **局面导入 / 导出**：JSON / JSONC（可带注释与出牌记录），用于复盘与测试

## 两种运行形态

| | Node 网页 | Android APK |
| --- | --- | --- |
| 载体 | 浏览器里的静态站点（Vite 构建产物） | Capacitor 壳 + 本地 WebView |
| 运行时 | 构建完**不需要** Node，任何静态服务器即可 | 无网络、无服务器，资源全部打进 APK |
| 适用 | 电脑 / 手机浏览器、局域网分享 | 装到手机上单机玩 |

---

## 一、部署成网页（Node）

### 环境

- Node.js **20+**（推荐 22 / 24）、npm

### 本地开发

```bash
npm install
npm run dev
```

终端会打印访问地址（默认 `http://localhost:5173`，被占用时自动 +1）。

### 构建与发布

```bash
npm run build      # eslint + tsc -b + vite build → dist/
npm run preview    # 本地预览 dist/（默认 4173）
```

`dist/` 就是完整的静态站点，**纯前端、没有后端、没有路由**，部署时把它原样丢到任意静态服务器即可：

```bash
npx serve dist              # 最简单的临时服务器
# 或 nginx / Caddy / GitHub Pages / 对象存储（OSS、COS）静态托管
```

`vite.config.ts` 里已配置 `base: "./"`，所以**放在子路径下也能正常工作**
（例如 `https://example.com/shengji/`），不需要额外改配置。

### 开发命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 开发服务器（热更新） |
| `npm run build` | 类型检查 + lint + 生产构建 → `dist/` |
| `npm run preview` | 预览 `dist/` |
| `npm test` | 运行规则引擎测试（自建极简 runner，见 `scripts/run-tests.mjs`） |
| `npm run lint` / `npm run fix` | 代码风格检查 / 自动修复 |
| `npm run apk` | 构建网页资源并打包 debug APK（bash 脚本，见下） |
| `npm run apk:release` | 同上，release 变体 |

---

## 二、制作 APK（Capacitor）

技术栈固定为：**Capacitor 8 + AGP 8.13 + Gradle 8.14.3 + compileSdk 36**。

### 1. 一次性环境准备

| 组件 | 要求 | 备注 |
| --- | --- | --- |
| Node.js | **22+** | Capacitor 8 的 CLI 要求；本仓库在 24 上验证 |
| JDK | **21**（必须） | 见下方说明，**不能用 Android Studio 自带的 JDK 25** |
| Android SDK | `platforms;android-36`、`build-tools`、`platform-tools` | AGP 8.13 最高支持到 API 36，只装 API 37 会构建失败 |
| Android Studio | ≥ 2025.2.1（Otter） | 只用 Gradle CLI 出包时可以不装 IDE |

**为什么必须 JDK 21**：Gradle 8.14.3 的 Groovy 编译器最高只认 Java 24 的字节码，
用 JDK 25 会直接失败：

```
BUG! exception in phase 'semantic analysis' in source unit '_BuildScript_'
Unsupported class file major version 69
```

安装方式任选：

- Android Studio：`Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK`
  → `Download JDK` 选 **21**（或 `Add JDK` 指向已解压目录）
- 纯命令行：下载 Temurin 21 的 zip 版解压，然后把 `JAVA_HOME` 指向它，例如

  ```bash
  # https://mirrors.tuna.tsinghua.edu.cn/Adoptium/21/jdk/x64/windows/
  export JAVA_HOME="C:\\jdks\\jdk-21.0.13.1+2"     # Git Bash
  ```

**SDK 路径**：`android/local.properties` 里写 `sdk.dir=...`（该文件不进 git）。
用 Android Studio 打开 `android/` 目录会自动生成；纯命令行则手动创建：

```properties
sdk.dir=C\:\\Users\\<你>\\AppData\\Local\\Android\\Sdk
```

### 2. 每次出包（bash 脚本）

```bash
npm install     # 首次 / 依赖变更后
npm run apk     # 等价于 bash scripts/build-apk.sh
```

脚本会依次执行三步，并自动挑选可用的 JDK（17~24，优先 21）、最后打印 APK 路径与大小：

```
npm run build          # 1) 生成 dist/
npx cap sync android   # 2) 把 dist/ 拷进 android/app/src/main/assets/public，并同步插件
./gradlew assembleDebug # 3) 在 android/ 里编译 APK
```

| 参数 | 作用 |
| --- | --- |
| （无） | 打 debug APK |
| `--release` | 打 release APK（需先配好 `signingConfigs`，否则是未签名包） |
| `--clean` | 先 `gradlew clean` 再构建 |
| `--skip-web` | 跳过网页构建与同步，只跑 Gradle |

也可以直接 `bash scripts/build-apk.sh --release --clean`，或 `npm run apk:release`。

产物：

```
shengji-debug.apk                                      # 项目根目录的副本（约 4.4 MB，直接拷到手机）
android/app/build/outputs/apk/debug/app-debug.apk     # Gradle 原始产物
```

首次构建约 5–7 分钟（要下载 AGP 依赖），之后增量约 40 秒。
也可以用 Android Studio 打开 `android/` 目录后直接点 ▶ Run。

> **改完代码一定要重跑脚本（或 `npx cap sync`）**，否则 APK 里还是旧的网页资源。

### 3. 关键配置在哪

| 想改什么 | 文件 |
| --- | --- |
| 包名、应用名、Web 资源目录 | `capacitor.config.ts`（`appId` / `appName` / `webDir`） |
| 锁横屏、Activity 配置 | `android/app/src/main/AndroidManifest.xml`（`android:screenOrientation="sensorLandscape"`） |
| 版本号 | `android/app/build.gradle`（`versionCode` 每次发布必须 +1、`versionName`） |
| compileSdk / targetSdk / minSdk | `android/variables.gradle`（当前 36 / 36 / 24） |
| 应用图标、启动图 | `android/app/src/main/res/mipmap-*`、`drawable-*/splash.png` |
| 显示名 | `android/app/src/main/res/values/strings.xml` |

### 4. 正式签名版（可选）

想分享给别人安装时需要签名（debug 包也能装，但带调试符号、不能长期覆盖升级）：

```bash
keytool -genkey -v -keystore shengji-release.keystore \
  -alias shengji -keyalg RSA -keysize 2048 -validity 10000
```

在 `android/app/build.gradle` 中配置 `signingConfigs.release` 并在 `buildTypes.release` 引用，
然后 `npm run apk:release`（或 `bash scripts/build-apk.sh --release`）
→ 根目录 `shengji-release.apk`（原始产物在 `android/app/build/outputs/apk/release/`）。
未配签名时 Gradle 只能产出 `app-release-unsigned.apk`，脚本也会照样复制到根目录，但**不能直接分发**。

> keystore 与密码务必备份：丢失后**无法再覆盖安装**同一个包名的应用。

---

## 三、平台差异（Web / APK 共用的适配层）

所有浏览器与原生壳的差异都收敛在 **`src/app/platform.ts`** 一个文件里，业务代码只调它：

| 函数 | 浏览器 | APK |
| --- | --- | --- |
| `copyText()` | `navigator.clipboard`，失败回退 `execCommand` | Capacitor Clipboard 插件 |
| `saveTextFile()` | Blob + `<a download>` 下载 | 写应用缓存目录 + 系统分享面板 |
| `onBackButton()` | 空实现 | 监听 Android 返回键 |
| `exitApp()` | 空实现 | 关闭应用 |

返回键行为：**先关最上层弹窗 → 对局中弹「退出游戏？」→ 开始界面直接退出**。
浏览器端仍保留 `beforeunload` 刷新确认。

---

## 四、常见问题

| 现象 | 原因与解决 |
| --- | --- |
| `Unsupported class file major version 69` | 用了 JDK 25，换成 **JDK 21**（`JAVA_HOME` 或 Studio 的 Gradle JDK） |
| `Failed to find target with hash string 'android-36'` | SDK Manager 里没装 **Android 16 (API 36)** |
| 构建卡在下载 `gradle-8.14.3-all.zip` | 官方源很慢，改用镜像（下载后解压到 wrapper 缓存目录并建 `.ok` 标记）<br>`https://mirrors.cloud.tencent.com/gradle/gradle-8.14.3-all.zip` |
| 手机里游戏画面没变 | 忘了重跑打包脚本（`npm run apk`），或没重新 `assembleDebug` |
| `npm run build` 报 `native-bridge.js ... Definition for rule '@typescript-eslint/no-unused-vars' was not found` | eslint 没有忽略 `android/`（Gradle 产物里带 js 文件）——`eslint.config.js` 的 `ignores` 里必须有 `'android/**'` |
| 打开是白屏 / 资源 404 | `vite.config.ts` 的 `base` 必须保持 `"./"` |
| 转屏后游戏重开 | 不要删 `AndroidManifest.xml` 里 `configChanges` 的 `density` |

网络受限时的可用镜像（本仓库实测）：

- Gradle：`https://mirrors.cloud.tencent.com/gradle/`
- JDK：`https://mirrors.tuna.tsinghua.edu.cn/Adoptium/`

---

## 五、目录结构（节选）

```
src/
  core/            规则引擎（纯函数，无 UI 依赖）—— 发牌 / 叫主 / 埋底 / 出牌 / 胜负 / 计分 / 升级
    ai/            AI 出牌与埋底（完美信息搜索 + 若干启发式加成）
    __tests__/     引擎测试（fixtures/ai 下是具体局面的回归用例）
  app/            平台适配层、常量、展示格式化
  components/     UI 组件（牌桌、手牌、出牌区、各类弹窗）
  styles/         SCSS（BEM，按组件拆分）
  utils/          选择逻辑、速度档位、CSS 变量工具
android/          Capacitor 生成的原生工程（入库；build/ 等由 android/.gitignore 排除）
capacitor.config.ts
vite.config.ts
scripts/build-apk.sh  bash 一键打包脚本（npm run apk）
```

## 六、测试

```bash
npm test
```

用 Vite 自带的 esbuild 把 `src/core/__tests__/run.ts` 打包成 ESM 后执行，
失败会打印用例名与原因并以退出码 1 结束。新增用例时在 `run.ts` 里加一行 `import`。
