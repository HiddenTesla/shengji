#!/usr/bin/env bash
# ============================================================
# 一键打包 Android APK（bash 版）
#
#   bash scripts/build-apk.sh              # debug APK（默认可直接装机）
#   bash scripts/build-apk.sh --release    # release APK（需先在 android/app/build.gradle 配 signingConfigs）
#   bash scripts/build-apk.sh --clean      # 先 gradlew clean 再构建
#   bash scripts/build-apk.sh --skip-web   # 跳过 npm run build + cap sync，只跑 Gradle
#
# 流程：npm run build → npx cap sync android → ./gradlew assemble<Debug|Release>
# 平台：Windows 用 Git Bash（VS Code 默认终端即可）/ WSL；macOS、Linux 直接运行。
#
# 依赖：Node 22+、JDK 17~24（必须 21，Gradle 8.14 不支持 JDK 25）、Android SDK(API 36)
# ============================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"

VARIANT="Debug"
DO_CLEAN=0
SKIP_WEB=0

for arg in "$@"; do
  case "$arg" in
    --release) VARIANT="Release" ;;
    --debug) VARIANT="Debug" ;;
    --clean) DO_CLEAN=1 ;;
    --skip-web) SKIP_WEB=1 ;;
    -h | --help)
      # 打印文件头部的注释块（shebang 之后、set 之前的连续 # 行）
      awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      echo "未知参数：$arg（用 -h 查看用法）" >&2
      exit 2
      ;;
  esac
done

step() { echo ""; echo "==> $*"; }
fail() { echo "错误：$*" >&2; exit 1; }

# 版本号：1.0.yyyyMMddHHmm.<commitId 前 12 位 hex>
VERSION_TIMESTAMP="$(date +%Y%m%d%H%M)"
VERSION_COMMIT="$(git -C "$ROOT_DIR" rev-parse HEAD 2>/dev/null | cut -c1-12 || true)"
if [ -z "$VERSION_COMMIT" ]; then
  VERSION_COMMIT="000000000000"
fi
APP_VERSION_NAME="1.0.${VERSION_TIMESTAMP}.${VERSION_COMMIT}"
echo "    版本：$APP_VERSION_NAME"

# ---------- JDK：Gradle 8.14 只支持到 Java 24，JDK 25 会报 class file major version 69 ----------
java_major() {
  local home="$1"
  [ -x "$home/bin/java" ] || return 1
  local raw
  raw="$("$home/bin/java" -version 2>&1 | head -1 | sed -E 's/.*version "([0-9]+)(\.([0-9]+))?.*/\1/')"
  if [ "$raw" = "1" ]; then echo 8; else echo "$raw"; fi
}

is_supported_jdk() {
  local major
  major="$(java_major "$1")" || return 1
  [ -n "$major" ] && [ "$major" -ge 17 ] && [ "$major" -le 24 ]
}

resolve_java_home() {
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ]; then
    if is_supported_jdk "$JAVA_HOME"; then
      echo "$JAVA_HOME"
      return 0
    fi
    echo "提示：JAVA_HOME 指向的是 JDK $(java_major "$JAVA_HOME")，Gradle 8.14 需要 17~24，继续查找其它 JDK。" >&2
  fi

  local candidates=()
  local pattern
  for pattern in \
    /c/jdks/jdk-21* \
    /c/jdks/jdk-2[0-4]* \
    "$HOME"/.jdks/*21* \
    "$HOME"/.jdks/* \
    "/c/Program Files/Eclipse Adoptium/jdk-21"* \
    "/c/Program Files/Eclipse Adoptium/jdk-2"[0-4]* \
    "/c/Program Files/Microsoft/jdk-21"* \
    "/c/Program Files/Java/jdk-21"* \
    /opt/homebrew/opt/openjdk@21 \
    /usr/lib/jvm/*21* \
    /usr/lib/jvm/*; do
    # shellcheck disable=SC2206
    candidates+=($pattern)
  done
  local candidate
  for candidate in "${candidates[@]}"; do
    [ -d "$candidate" ] || continue
    if is_supported_jdk "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

step "检查环境"
command -v node >/dev/null || fail "找不到 node（需要 Node 22+）"
command -v npm >/dev/null || fail "找不到 npm"
echo "    Node: $(node -v)"

if ! JAVA_HOME_RESOLVED="$(resolve_java_home)"; then
  fail "找不到可用的 JDK 17~24。请安装 JDK 21 并设置 JAVA_HOME，例如：
       export JAVA_HOME=\"C:\\\\jdks\\\\jdk-21.0.13.1+2\"
     （Android Studio 自带的是 JDK 25，不能用于 Gradle 8.14）"
fi
export JAVA_HOME="$JAVA_HOME_RESOLVED"
export PATH="$JAVA_HOME/bin:$PATH"
echo "    JDK:  $JAVA_HOME ($(java_major "$JAVA_HOME"))"

if [ ! -f "$ANDROID_DIR/local.properties" ] && [ -z "${ANDROID_HOME:-}${ANDROID_SDK_ROOT:-}" ]; then
  fail "找不到 Android SDK：在 android/local.properties 里写一行
       sdk.dir=C\\:\\\\Users\\\\<用户名>\\\\AppData\\\\Local\\\\Android\\\\Sdk"
fi
if [ -f "$ANDROID_DIR/local.properties" ]; then
  echo "    SDK:  $(sed -n 's/^sdk\\.dir=//p' "$ANDROID_DIR/local.properties" | head -1)"
fi

cd "$ROOT_DIR"

if [ "$SKIP_WEB" -eq 0 ]; then
  step "构建网页资源（npm run build → dist/）"
  npm run build

  step "同步到 Android 工程（npx cap sync android）"
  npx cap sync android
else
  step "跳过网页构建（--skip-web）"
fi

cd "$ANDROID_DIR"
if [ "$DO_CLEAN" -eq 1 ]; then
  step "清理（./gradlew clean）"
  ./gradlew clean --console=plain
fi

step "编译 APK（./gradlew assemble$VARIANT）"
echo "    版本：$APP_VERSION_NAME"
echo "    首次构建要下载依赖，可能需要几分钟；之后是增量构建。"
./gradlew "assemble$VARIANT" --console=plain -PappVersionName="$APP_VERSION_NAME"

LOWER="$(echo "$VARIANT" | tr '[:upper:]' '[:lower:]')"
APK_DIR="$ANDROID_DIR/app/build/outputs/apk/$LOWER"
APK_PATH="$APK_DIR/app-$LOWER.apk"
if [ ! -f "$APK_PATH" ]; then
  # release 未配置签名时 Gradle 产出的是 *-unsigned.apk
  APK_PATH="$APK_DIR/app-$LOWER-unsigned.apk"
fi

echo ""
if [ -f "$APK_PATH" ]; then
  # 顺便在项目根目录放一份，便于直接拷贝到手机（Gradle 的产物目录太深）
  OUT_PATH="$ROOT_DIR/shengji-$APP_VERSION_NAME.apk"
  cp -f "$APK_PATH" "$OUT_PATH"

  echo "==> 完成：$OUT_PATH（$(du -h "$OUT_PATH" | cut -f1)）"
  echo "    原始产物：$APK_PATH"
  case "$APK_PATH" in
    *-unsigned.apk)
      echo "    注意：release 包未签名，不能直接分发；在 android/app/build.gradle 配好 signingConfigs 后重新打包。"
      ;;
  esac
else
  fail "构建成功但没找到 APK，请检查 $APK_DIR"
fi
