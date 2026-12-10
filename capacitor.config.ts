import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.example.shengji",
  appName: "升级",
  webDir: "dist",
  android: {
    // 游戏是纯本地资源，不需要混入 http 内容；保持默认的 https://localhost
    allowMixedContent: false,
    backgroundColor: "#0e2a17",
  },
};

export default config;

