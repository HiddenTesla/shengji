// `.jsonc` 局面文件在测试里按「文本」导入（esbuild 用 `text` loader 打包，见 scripts/run-tests.mjs），
// 这样 `parseGameState` 能拿到带注释 / 尾逗号的原始内容，同时不用引入 node 运行时的 fs 类型。
declare module "*.jsonc" {
  const text: string;
  export default text;
}
