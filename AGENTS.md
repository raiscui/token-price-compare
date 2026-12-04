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
- 原始证据快照在 `docs/DATA-SPEC.md`（2026-12-03）与 `data/evidence/`；新平台（OpenKodo §12 / OpenDesign §13，2026-12-04）的真相源是仓库上级目录的 `../DATA-SPEC.md`，**只读**，改代码前先读对应小节，禁止凭记忆或推断补数字。
- 价格数字必须来自数据文件，UI 禁止硬编码新数字；加新平台 = 加数据配置（seed + fetcher），不改架构。

### 刷新范围：全量 vs 定向（`--only=<sources>`）

- `node scripts/fetch-providers.mjs` = 全量刷新，**日报（`update-data.yml`）用这个**。
- `node scripts/fetch-providers.mjs --only=openkodo,opendesign` = 只刷新指定源，其余源沿用 `data/providers.json` 既有数据（含套餐对象、派生字段与历史告警）。
- 源 id：`opengateway` `crowllm` `deeprelay` `uncensoredlabs` `experiential` `opencode` `openkodo` `opendesign`。
- **为什么需要**：全量刷新会把无关上游漂移混进同一次改动。2026-12-04 实例：CrowLLM 折扣渠道 `completion_ratio` 单日 4→60（输出价 15 倍跳变），把只针对 OpenKodo/OpenDesign 的改动污染成「价格结构变更 + 断言失效」。**人工改动单平台时必须用 `--only` 隔离 diff**；日报保持全量。
- `--offline` 不抓取任何源，因此对既有数据幂等（CI 的数据校验步骤依赖这一点）。

## 常用命令

- `pnpm dev` 本地开发；`pnpm build` 静态构建（产物在 `out/`；注意 `prebuild` 会联网全量刷新，改数据时用 `pnpm exec next build` 避免意外重抓）
- `pnpm data:fetch` 实时全量刷新数据；`node scripts/verify-calc.mjs` 计算器手算核对（必须全绿才能交付/部署）
