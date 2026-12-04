# DeepSeek V4.1-Flash 价格对比分析平台

同一个模型（DeepSeek-V4.1-Flash-1017，1M 上下文）在 **8 个平台/网关** 的价格、实测速度与套餐机制对比。
静态站点，托管于 GitHub Pages：**https://raiscui.github.io/token-price-compare/**

覆盖渠道：官方 DeepSeek API（人民币口径）、阿里云百炼（含 Token Plan）、硅基流动（参照）、OpenGateway（Eco/UltraFast）、OpenCode（PAYG 60% off + Go 订阅）、deeprelay（PAYG + flat plan）、UncensoredLabs（standard/fast + 30 天折扣包）、CrowLLM（多渠道 + 订阅）、Experiential Labs（限额免费 + 超额目录价）。

## 页面

| 页面 | 内容 |
|---|---|
| 总览 `/` | 平台×价格矩阵（峰谷分行）、实测速度（tok/s/TTFT/成功率）、来源与核实时间弹层、「非标」警告 |
| PAYG 与套餐 `/payg-plans/` | 5 家套餐机制说明卡与档位明细 |
| 成本计算器 `/calculator/` | 填月用量/缓存命中率/峰谷占比 → 各渠道月成本排序 + 最便宜组合 |
| 盈亏平衡 `/breakeven/` | 每个套餐的回本点、适合谁、不适合谁 |
| 数据与方法 `/methodology/` | 各平台最后刷新时间/方式、口径说明、DATA-SPEC 快照全文 |

## 本地开发

```bash
pnpm install
pnpm dev          # 开发服务器
pnpm build        # 静态构建（产物 out/）
pnpm data:fetch   # 实时刷新 data/providers.json
node scripts/verify-calc.mjs  # 计算器手算核对（15 项断言）
```

技术栈：Next.js 16（App Router, `output: 'export'`）+ React 19 + Tailwind v4 + [ui-sdk](https://ui-sdk.dev/)（无样式行为组件库，`@ui-sdk/react`）。

## 数据架构（构建时注入）

GitHub Pages 纯静态 + 浏览器跨域限制 → 数据在构建/刷新时注入，运行时零跨域：

```
scripts/fetch-providers.mjs
├── OpenGateway  apis.opengateway.ai/v1/models      公开 API · 直接拉取
├── CrowLLM      crowllm.com/api/{pricing,plans,status,perf-metrics/summary}  公开 API · 直接拉取
├── deeprelay    模型页 HTML                         容错解析（价格/TTFT/tps 锚点）
├── UncensoredLabs 模型页 HTML                       容错解析（schema.org JSON-LD + 文本锚点）
├── Experiential  模型页 HTML                        容错解析（瀑布路由价格/速度）
├── OpenCode     console/models + console/go HTML   容错解析（促销价 + Go 订阅限额）
└── 手工段        data/manual/seed.json              官方/百炼/硅基 + 套餐规则 + perf override + 非标警告
        ↓ merge（live 覆盖旧值；手工 override 最后应用；失败保留旧数据 + warning）
data/providers.json  ← 运行时唯一数据源（UI 全部从这里读）
```

铁律：**任何解析失败保留既有数据 + warning，绝不输出空数据**；首次全失败时用 DATA-SPEC 快照兜底并标记「快照兜底」。

## 如何加新平台

1. **有公开 API**：在 `scripts/fetch-providers.mjs` 加一个 fetcher，把数据映射成行（`rowId/providerId/pricing/perf/...`）。
2. **只有 HTML**：同上，写容错正则/JSON-LD 锚点解析；失败必须 throw（触发「保留旧数据」路径）。
3. **只能人工核实**：在 `data/manual/seed.json` 加 `rows` / `providers` / `plans` 条目。
4. 需要新套餐机制时：在 `seed.json` 的 `plans` 加条目（`mechanism` + `tiers` + `rules`），计算器在 `src/lib/calculator.ts` 加一个 lane 函数 + `scripts/verify-calc.mjs` 加手算断言。
5. 人工校核字段（实测速度、非标警告）放 `seed.json` 的 `perfOverrides` / `nonStandardWarnings`——**不会被自动抓取覆盖**。

数据 schema 见 `src/lib/types.ts`（`ProvidersData` / `Row` / `Plan`）。

## 更新与部署

- `.github/workflows/deploy.yml`：推 main 即构建部署到 GitHub Pages（Pages source = GitHub Actions）。
- `.github/workflows/update-data.yml`：每日 UTC 03:00 + 手动触发，跑 fetch 脚本，有 diff 自动 commit → 级联触发部署。
- 数据溯源快照在 `data/evidence/`（2026-12-03 实时抓取的原始 JSON/HTML）与 `docs/DATA-SPEC.md`（人工核实规格全文）。

### 定向刷新：`--only=<sources>`

```bash
node scripts/fetch-providers.mjs                        # 全量刷新（日报用这个）
node scripts/fetch-providers.mjs --only=openkodo,opendesign   # 只刷新指定源
node scripts/fetch-providers.mjs --offline --offline-ok      # 不抓取，只重生成（CI 校验用）
```

可用源 id：`opengateway` `crowllm` `deeprelay` `uncensoredlabs` `experiential` `opencode` `openkodo` `opendesign`。

**为什么需要它**：日报全量刷新会把所有上游的最新价格一起带进来。如果某次改动只针对个别平台，全量刷新会把**无关的上游漂移**混进同一个 commit——2026-12-04 就发生过：CrowLLM 折扣渠道 `completion_ratio` 单日 4→60（输出价 $0.006→$0.09/M，15 倍跳变），把只针对 OpenKodo/OpenDesign 的改动污染成「价格结构变更 + 断言失效」。`--only` 让某次改动只碰它该碰的源，其余源沿用 `data/providers.json` 既有数据（含套餐对象与历史告警），从而把 diff 隔离在本次需求范围内。

**约定**：日报（`update-data.yml`）**不带参数、全量刷新**；人工改动单平台时用 `--only` 隔离；部署流水线里的 `--offline` 校验步骤不抓取任何源，因此对既有数据幂等。

## 口径提醒

- 价格单位 **USD / 百万 tokens**；人民币渠道按 7.3 折算对比并展示人民币原价。
- 三套峰谷定义不可混用（官方/deeprelay UTC 工作日、百炼/硅基北京时间每天、OpenGateway KST 分时段）。
- 百炼 Token Plan 的 1cr=¥0.01 为推断值；CrowLLM 价格按社区通用口径（model_ratio × $2/M）换算，以 API 实时返回为准。
- 计算器是近似模型，所有假设在每条结果展开明细中以「≈ 假设」标明；精确报价以各平台账单为准。
