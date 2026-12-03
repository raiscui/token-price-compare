# token-price-compare · project rules

DeepSeek V4.1-Flash 价格对比分析平台。静态站点（Next.js `output: 'export'`），部署到 GitHub Pages。

## ui-sdk 使用约定（必须遵守）

- 使用 ui-sdk 前，先遵循 `ui-sdk` skill（`.agents/skills/ui-sdk/SKILL.md`，若已安装），并读 `node_modules/@ui-sdk/react/docs/llms.txt`。
- 构建新组件时，还要按标题搜索 `node_modules/@ui-sdk/react/docs/core.md`，并读旁边的 `rendering.md`。
- 只用现有组件拼界面通常**不需要**读 core.md 全文（300KB+）。
- Import 一律用组件级 entry（如 `@ui-sdk/react/tabs`），不要从包根导入。

## 数据纪律

- `data/providers.json` 是唯一运行时数据源，由 `scripts/fetch-providers.mjs` 生成，**不要手改**。
- 手工事实（官方/百炼/硅基价格、套餐规则、perf override、非标警告）改 `data/manual/seed.json`。
- 原始证据快照在 `docs/DATA-SPEC.md`（2026-12-03）与 `data/evidence/`。
- 价格数字必须来自数据文件，UI 禁止硬编码新数字；加新平台 = 加数据配置（seed + fetcher），不改架构。

## 常用命令

- `pnpm dev` 本地开发；`pnpm build` 静态构建（产物在 `out/`）
- `pnpm data:fetch` 实时刷新数据；`node scripts/verify-calc.mjs` 计算器手算核对
