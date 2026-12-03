# DeepSeek V4.1-Flash 各平台价格数据规格（唯一数据真相源）

> 核实时间 2026-12-03，全部来自实时抓取（原始证据在 `evidence-2026-12-03/`）。
> 价格单位统一为 **USD / 1M tokens**（人民币价按 7.3 换算并列展示）。
> "闲时/峰值"各行注明时区与钟点，**不同时区的峰谷定义不可混用**。

## 0. 目标模型

`DeepSeek-V4.1-Flash`（最新快照 `-1017`），1M 上下文，最大输出 384K（部分渠道 64K/262K），支持文本+图像输入、思考模式、工具调用。官方模型名 `deepseek-flash`（旧名 deepseek-v4-flash 已退役转路由）。

## 1. 官方 DeepSeek API（参照基准）

来源：api-docs.deepseek.com/zh-cn/quick_start/pricing/（中文页，人民币，2026-12-03 实时抓取；英文页为美元，数额等值）

**人民币价（中国用户优先用此行）**：

| 项目 | 峰值 | 闲时 |
|---|---|---|
| 输入 miss | ¥2 | ¥1 |
| 输入 hit（缓存） | ¥0.04 | ¥0.02 |
| 输出 | ¥8 | ¥4 |

**美元价（国际结算）**：输入 miss $0.30/$0.15，缓存 hit $0.006/$0.003，输出 $1.20/$0.60

- 峰值 = **北京时间**工作日 9:00-12:00 + 14:00-18:00（不含法定节假日）；周末+法定节假日全天闲时（英文页写成 UTC 01-04/06-10 是同一时段的 UTC 表达）
- 并发上限 2500；无套餐，纯按量 + 充值余额
- v4-pro：输入 ¥9/¥4.5、缓存 ¥0.3/¥0.15、输出 ¥27/¥13.5（峰/闲），并发 500
- ⚠️ 用户提供的"deepseek-chat 输入¥2/输出¥8/缓存命中¥0.5"是 **V3 时代旧价格**，已被 V4.1-Flash 现行价取代（缓存命中现价 ¥0.04/¥0.02，比旧价便宜 12.5-25 倍）；官方模型清单当前只有 deepseek-flash 与 deepseek-v4-pro 两个，无 deepseek-chat

## 2. 阿里云百炼（人民币，参照）+ Token Plan（套餐）

按量（百炼模型市场实时数据，2026-10-18 快照）：

| 项目 | 峰值 | 闲时（凌晨 2-8 点） |
|---|---|---|
| 输入 miss | ¥2 | ¥1 |
| 输入 hit | ¥0.04 | ¥0.02 |
| 输出 | ¥8 | ¥4 |

峰谷 = 每天 0:00-2:00 + 8:00-24:00 为峰值（北京时间），仅凌晨 2-8 点闲时。**注意与官方峰值定义完全不同**。v4.1-flash 由快手万擎等三方供应。

**Token Plan 个人版**（覆盖 deepseek-v4.1-flash/-1017）：

| 档 | 月价 | 月额度 | 每 Credit 成本 | 盈亏平衡利用率 |
|---|---|---|---|---|
| Lite | ¥39（新客 ¥19.5） | 20,000 cr | ¥0.00195 | 19.5% |
| Essential | ¥79（新客 ¥39.5） | 45,000 cr | ¥0.00176 | 17.6% |
| Standard | ¥139 | 80,000 cr | ¥0.00174 | 17.4% |
| Pro | ¥312 | 200,000 cr | ¥0.00156 | 15.6% |
| 用量包 | ¥100/个 | 20,000 cr/个 | ¥0.005 | 仅救急 |

- 1 Credit = ¥0.01 目录价面值（**已实锤**，2026-12-03：官方用量文档示例 qwen3.6-plus 输入 8349tok/缓存 40794/输出 573 → 1.67+0.82+0.69=3.18cr，与目录价精确吻合；DeepSeek V4.1-Flash 的 Credits 单价即百炼目录价 ÷100：输入 200cr/M、输出 800cr/M、缓存峰 40cr/M 闲 20cr/M）
- 个人版新用户半价已于 **2026-11-30 过期**
- **每晚 22:00-08:00 DeepSeek 全系 Credits 5 折**（比按量闲时窗口宽）
- 硬约束：仅限编程/智能体工具交互使用，禁止自动化批量调用；额度用尽即阻断不转按量；个人版不可退订/降配；数据用于训练（团队版不训练）；仅华北2北京

## 3. OpenGateway（韩国，prepaid PAYG，无订阅套餐）

来源：apis.opengateway.ai/v1/models（公开 API，实时）+ opengateway.ai/promo

**Eco 变体** `deepseek/deepseek-v4.1-flash-eco`：
- 输入 $0.030 / 输出 $0.120 / 缓存读 $0.0006（常时 −90%，促销"可能随时结束"）
- **>256K 总输入 tokens 价格翻倍**：输入 $0.060 / 输出 $0.240 / 缓存 $0.0012
- 团队折扣不可叠加
- **吞吐/TTFT 未公开**（五家中唯一不公布速度的）

**UltraFast 变体** `deepseek/deepseek-v4.1-flash-ultrafast`（分时段，KST 韩国时间）：

| 时段（KST） | 折扣 | 输入 | 输出 | 缓存 |
|---|---|---|---|---|
| 00:00-10:00 每天 + 周末全天 | −70% | $0.09 | $0.36 | $0.0018 |
| 工作日 10-13、15-19 点 | −30% | $0.21 | $0.84 | $0.0042 |
| 工作日 13-15、19-24 点 | −50% | $0.15 | $0.60 | $0.003 |

- 有 per-key 并发限制，超限 429 concurrency_limit_exceeded
- 上下文 1M，max_output 65,536（比官方 384K 小很多！）
- API 实时返回当前生效价和下一时段价（pricing.next），数据源可自动刷新

## 4. deeprelay（订阅+超量 PAYG 混合，重点分析对象）

来源：deeprelay.ai/pricing + /models/deeprelay/deepseek-v4.1-flash（实时抓取）

**PAYG** `deeprelay/deepseek-v4.1-flash`：
- 输入 $0.12 峰 / $0.06 闲；输出 $0.48 峰 / $0.24 闲；缓存 $0.0024/$0.0012
- 峰值 = UTC 01:00-04:00 + 06:00-10:00 工作日（与官方相同）
- **实测：226 tok/s，TTFT 2.0s**（7 天 p50）
- 唯一做三源权重核验（matched 3 independent deployments）
- Fast 变体 `…-fast`：$0.60/$2.40，583 tok/s TTFT 0.6s（速度+158%但贵 5-10 倍）

**套餐（flat plan）**：

| 档 | 月费 | 月额度 | 周上限 | 覆盖 |
|---|---|---|---|---|
| Base | $0.99 | 500M 输入 + 50M 输出 | 125M in + 12.5M out/周，按周重置 | 见下 |
| Plus | $4.99 | 2.5B in + 250M out | 625M in + 62.5M out/周 | 同上 |

- 覆盖模型与扣费倍率：V4.1-Flash-1017 **×1**、GLM 5.3 Flash ×1.75、GLM 5.3 ×12、GLM 5.4 ×12、Kimi K3.1 Pro ×30
- **套餐内缓存命中按全价输入扣额度**（不享受缓存折扣）；超量后按 PAYG 原价扣余额
- 回本点：月输出 > ~4M tokens（闲时）即值回 $0.99
- 另含 Claude Code/Codex 联网搜索 100 次/月（Plus 500 次）

## 5. UncensoredLabs（瑞士，加密货币支付，prepaid credit 永不过期）

来源：uncensoredlabs.dev/pricing + /models/deepseek-v4.1-flash-fast（实时抓取）

PAYG：
- **fast 变体** `deepseek-v4.1-flash-fast`：输入 $0.010 / 输出 $0.080 / 缓存 $0.002
  - 实测 114.8 tok/s，TTFT 1.1s，成功率 97.1%，max output 262K
  - **全场最低输出价**，但比官方成本低 1/10，量化/蒸馏存疑（标注 original weights）
- **standard 变体** `deepseek-v4.1-flash-1017`：$0.120/$0.450/$0.019（原版权重）
- abliterated 变体：$0.120/$0.450

套餐（30 天折扣包，额度本身 1:1 不过期）：

| 档 | 价格 | 内含 | 30 天 token 折扣 |
|---|---|---|---|
| Developer | $20 | $20 credits | −2.5% |
| Growth | $50 | $50 credits | −5% |
| Scale | $200 | $200 credits | −10% |

- 本质：充值送折扣窗口，折扣不叠加；小额直接 $3 起充即可
- 支付仅加密货币（BTC/ETH/USDT/XMR 等），合规风险自担

## 6. CrowLLM（订阅=批发 credit，公开数据最全）

来源：crowllm.com/api/{pricing,subscription/plans,status,perf-metrics}（全公开 JSON，实时）

**PAYG**（quota_per_unit = $1 = 500,000 quota；input cost = ratio×$2/M）：
- `deepseek-ai/deepseek-v4.1-flash-1017`（深度折扣渠道）：输入 **$0.0225** / 输出 **$0.090** / 缓存 $0.00045
  - 实测 128.9 tok/s，但 avg latency 18.4s、TTFT 10.4s、成功率 94.09%，144k 请求/24h
- `deepseek-v4.1-flash-1017`（近官方渠道）：输入 $0.075 / 输出 $0.300 / 缓存 $0.0015
  - 102.7 tok/s，latency 11.5s，成功率 96%
- `:free` 免费版：31.6 tok/s，**成功率 3.76%（不可用）**
- 另有 abliterated / uncensored / thinking / expires-on-0910 等多个变体
- 当前 **充值 +100% 加赠**（至 2026-02-03），PAYG 实际成本再减半

**套餐**（whop 订阅，credit 1:1=美元余额，永不重置 quota_reset_period=never）：

| 档 | 月费 | 内含 credit | 溢价倍数 |
|---|---|---|---|
| Starter | $4.99 | $25 | 5.0× |
| Plus | $9.99 | $50 | 5.0× |
| Pro | $19.99 | $110 | **5.5×（最优）** |
| Max | $50 | $150 | 3.0× |

- 订阅另解除每分钟请求上限、零余额也能用免费模型
- **注意**：付费模型都挂在 `enable_groups:["pro"]`，即要买套餐（进 pro group）才能调，纯免费账号只能用 :free 系列——订阅不只是批发 credit，还是准入门槛
- 网站宣称价格与 llms.txt 文档不一致处（Starter $25/Plus $50/Pro $110），以 API 实时返回为准

## 7. Experiential Labs（YC，限额内免费+超额目录价，用户已订阅 Pro $20）

来源：experientiallabs.ai/pricing + platform.experientiallabs.ai/llms.txt + 模型页（实时抓取）

**机制（与其他家方向相反）**：
- 核心模型（GPT-6 Luna / DeepSeek V4.1 Flash / V4.1 Flash 1017 / Clef）**在每日额度内免费**
- 免费额度：Pro 700 credits/天、Max 7,000/天、Ultra 70,000/天（1 credit = $0.01，即 Pro 每天约 $7 面值）
- **超额后按目录原价 $0.30/$1.20 扣 credit**（比 Eco/uncensored/deeprelay 贵 5-10 倍）；也可选暂停
- Plan credits：Pro 2,000/月、Max 20,000/月、Ultra 200,000/月；credit=$0.01 面值 1:1 抵扣
- 速率限制（pricing 页）：Pro 100 RPM / 1M TPM / 10M tokens每天；Max 1000/10M/100M；Ultra 10000/100M/1B
- 实测 260 tok/s，TTFT 627ms，99.9% 可用，瀑布路由（主路 Azure Foundry $0.38/$1.50 → Experiential Cloud $0.30/$1.20 → reka $0.15/$0.60）
- ZDR 零数据保留可强制；BYOK 免限流不计 credit
- 免费账号：10 RPM/250K TPM/1M tokens每天 共享核心模型，需 $1 信用卡验证（退还）

## 8. 硅基流动（参照，人民币）

V4.1-Flash：与百炼完全同价（¥2/¥1 输入、¥8/¥4 输出、¥0.04/¥0.02 缓存，峰谷时段相同）

## 9. 各模型变体的"非标"提醒（必须在 UI 展示）

- OpenGateway max_output 仅 64K（官方 384K）
- CrowLLM 折扣渠道延迟高成功率低；`:free` 成功率 3.8%
- UncensoredLabs fast 价格低于成本线，权重真实性未经第三方核验
- deeprelay 是唯一三源权重核验
- Experiential 目录价含路由瀑布，低价 reka 路 76.9 tok/s 明显慢于主路 260 tok/s

## 9.5 百炼 Token Plan 团队版（2026-12-03 官方文档核实）

- 标准坐席 **¥150/月** = 25,000cr/月；高级坐席 **¥550/月** = 100,000cr/月；**尊享坐席（Max）¥1,298/月** = 250,000cr/月
- 共享用量包 ¥5,000/个 = 625,000 Credits（有效期 1 个月，跨坐席共享）
- 个人版用量包 ¥100/个 = 20,000cr，最多同时持 5 个
- "MAX"是团队版坐席档位，个人版没有 MAX 档

## 9.6 Experiential Labs 全部档位（2026-12-03 官网核实）

| 档 | 月费 | 每日免费/折扣额度 | 速率上限 | 每月含 credits |
|---|---|---|---|---|
| Free | $0 | 1M tokens/日核心模型共享池 | 10 RPM / 250K TPM | 无 |
| Pro | $20 | 700 credits/日（≈$7 面值） | 100 RPM / 1M TPM / 10M tok/日 | $20 |
| Max | $200 | 7,000 credits/日（≈$70） | 1,000 RPM / 10M TPM / 100M tok/日 | $200 |
| Ultra | $2,000 | 70,000 credits/日（≈$700） | 10,000 RPM / 100M TPM / 1B tok/日 | $2,000 |

- 每日额度 **UTC 00:00 重置**；每日额度同时覆盖核心模型免费用量和非核心模型折扣（同一池）
- 额度用完后折扣结束按目录价 $0.30/$1.20；月费所含 credits 用于此时扣减
- 年付免 2 个月；折扣体系：Max 档非核心模型额外折扣（Claude Haiku/Qwen3.8 27B 等），Ultra 再加 Kimi K3

## 9.7 用户百炼 Token Plan 实测量（2026-12-03 bl usage token-plan 实测）

- 当前订阅月已用 **5.4787%**，重置日 2026-12-20（订阅月按订阅日起算，非自然月）
- 估算满月消耗 ~12.6%：若 Lite(2万cr) 已满必须升级；若 Essential(4.5万) 月耗 5,670cr≈¥57面值 vs 费 ¥79 → **不回本**；若 Pro(20万) 月耗 25,200cr≈¥252 vs 费 ¥312 → 不回本
- 百炼控制台 usage stats **不包含** Token Plan（sk-sp-）流量——跨产品对账只能靠 token-plan 百分比反推

## 9.8 计算器需求补充（2026-12-03 用户拍板）

- **快速档位 Quick Setup**：月总量预设 **1B / 10B / 30B / 50B / 100B / 200B tokens** 六档，一键填充输入/输出/缓存比例（按编码场景默认比例，页面写明假设）
- **高档套餐分析区**：≥¥500/月的套餐单独成区对比——百炼团队高级坐席 ¥550、尊享 ¥1,298、Experiential Max $200/Ultra $2,000、CrowLLM Max $50、OpenCode Go Plus $40（边界档标注）；低档保留但不混入高档排序

## 10. 数据自动刷新能力分级

| 平台 | 公开机器可读接口 | 刷新方式 |
|---|---|---|
| OpenGateway | ✅ apis.opengateway.ai/v1/models 无需 key | Actions 每日自动 |
| CrowLLM | ✅ /api/pricing /api/perf-metrics 等全公开 | Actions 每日自动 |
| deeprelay | ❌ 仅 HTML（结构规整可解析） | Actions HTML 解析，失败降级人工 |
| UncensoredLabs | ❌ 仅 HTML（结构规整可解析） | 同上 |
| Experiential | 部分 llms.txt + 模型页 HTML | 同上 |
| 官方 DeepSeek | ❌ 仅文档页 | Agent 人工核实 |
| 百炼 Token Plan | ❌ 需登录控制台 | Agent 人工核实 |
| OpenCode Go/Console | ❌ 仅 HTML（结构规整） | Actions HTML 解析，失败降级人工 |

## 11. OpenCode（console.opencode.ai，2026-12-03 新增，实时抓取）

OpenCode Console 是 OpenCode 官方的模型网关（号称月吞吐 600 万亿 tokens）。

**PAYG**（console/models 页，`deepseek-v4.1-flash`）：
- 输入 $0.12（目录 $0.30，**限时 60% off**）、输出 $0.48（目录 $1.20）、缓存 $0.0024（目录 $0.006）
- 价格与官方目录一致基础上再 6 折促销；不分峰谷
- 可用任何 SDK/agent（不限 coding 场景）

**Go 订阅**（console/go，面向 coding agent 流量）

| 档 | 月费 | V4.1-Flash-1017 限额 | 相对请求额度/5h | 估算请求/5h |
|---|---|---|---|---|
| Go | $10 | **$100 面额/月** | 43,300 | 86,700 |
| Go Plus | $40 | $200 面额/月 | 86,700 | — |
| Go Teams | $20/ member（2人起） | 比 Go 每模型高 $5/月 | — | — |

- 限额按**五小时滚动 + 周 + 月**三层窗口计数；达到上限后可开 Extra Usage 用余额按 PAYG 价继续
- $100/月面额的计值口径**未明确**（目录价还是 6 折促销价——页面未写，标注为待确认）
- 硬约束：仅限 coding agent 流量，客户端必须带自有 user-agent + session ID（Claude Code/Codex/Hermes/Pi/OpenClaw 已验证）；无 session ID 的客户端只能走 PAYG
- 隐私：默认屏蔽会拿请求训练的付费端点；DeepSeek 系列需在 Regions 里选 Global 才可用（中国区）
- 免费模型有每日请求限制，Go 用户超限后可回落免费模型
