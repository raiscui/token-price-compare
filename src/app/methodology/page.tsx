import type { Metadata } from "next";
import { readFileSync } from "node:fs";
import path from "node:path";
import { data, fmtDate, refreshLabel } from "@/lib/data";

export const metadata: Metadata = { title: "数据与方法" };

const methodLabel: Record<string, string> = {
  "auto-api": "公开 API",
  "auto-html": "HTML 解析",
  manual: "人工核实",
};

export default function MethodologyPage() {
  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-xl font-bold sm:text-2xl">数据时效与方法论</h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          每条数据都可溯源：标注来源（公开 API / HTML 解析 / 人工核实）、抓取时间、原始链接。
          整站数据生成于 <b className="num">{data.generatedAt.slice(0, 16).replace("T", " ")} UTC</b>。
        </p>
      </section>

      <section aria-labelledby="fresh-h">
        <h2 id="fresh-h" className="mb-2 text-base font-semibold">各平台数据时效</h2>
        <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
                <th scope="col" className="px-3 py-2 font-medium">平台</th>
                <th scope="col" className="px-3 py-2 font-medium">刷新方式</th>
                <th scope="col" className="px-3 py-2 font-medium">最近核实</th>
                <th scope="col" className="px-3 py-2 font-medium">说明</th>
              </tr>
            </thead>
            <tbody>
              {data.providers.map((p) => (
                <tr key={p.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800/60">
                  <th scope="row" className="px-3 py-2 text-left font-medium">{p.name}</th>
                  <td className="px-3 py-2">
                    <span className={`rounded px-1.5 py-0.5 text-xs ${
                      p.refreshMethod === "auto-api"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
                        : p.refreshMethod === "auto-html"
                          ? "bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200"
                          : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"
                    }`}>
                      {refreshLabel[p.refreshMethod] ?? p.refreshMethod}
                    </span>
                  </td>
                  <td className="num px-3 py-2">{fmtDate(p.verifiedAt)}</td>
                  <td className="px-3 py-2 text-xs text-stone-500 dark:text-stone-400">{p.refreshNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-stone-400 dark:text-stone-500">
          自动刷新由 GitHub Actions 每日运行（UTC 03:00），有变化自动 commit 并触发重新部署；HTML 解析失败时保留旧数据并在构建日志告警，绝不输出空数据。
        </p>
      </section>

      {data.meta.warnings.length > 0 && (
        <section aria-labelledby="fetchwarn-h" className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
          <h2 id="fetchwarn-h" className="text-sm font-semibold text-amber-900 dark:text-amber-200">本次数据抓取的告警</h2>
          <ul className="mt-2 space-y-1 text-sm text-amber-900/90 dark:text-amber-200/90">
            {data.meta.warnings.map((w, i) => <li key={i}>· {w}</li>)}
          </ul>
        </section>
      )}

      <section aria-labelledby="method-h" className="space-y-3">
        <h2 id="method-h" className="text-base font-semibold">方法与口径</h2>
        <div className="space-y-3 text-sm text-stone-600 dark:text-stone-300">
          <div className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h3 className="font-medium">价格口径</h3>
            <ul className="mt-2 space-y-1 text-xs leading-5">
              <li>· 统一为 <b>USD / 百万 tokens</b>；人民币渠道（官方/百炼/硅基）按 {data.cnyPerUsd} 折算对比，同时展示人民币原价。</li>
              <li>· 官方 DeepSeek 以<b>中文官方页人民币价为权威口径</b>：输入 ¥2/¥1、缓存命中 <b>¥0.04/¥0.02</b>、输出 ¥8/¥4（峰/闲）；美元价 $0.30/$0.006/$1.20 为等值换算。此前按美元折算的缓存价 ¥0.044 有尾差，已废弃。</li>
              <li>· 峰值时段以<b>北京时间工作日 9:00-12:00 + 14:00-18:00</b>为准；英文页的 UTC 01-04/06-10 是同一时段的 UTC 表达，不是第二套窗口。</li>
              <li>· 峰谷分行展示并注明时区：<b>三套定义不可混用</b>——官方（北京时间工作日白天）/deeprelay（同时段的 UTC 表达）；百炼/硅基 = 北京时间凌晨 2-8 每天；OpenGateway UltraFast = KST 分时段。OpenCode/UncensoredLabs/CrowLLM/Experiential 不分峰谷。</li>
              <li>· ⚠️ 旧模型 <b>deepseek-chat（V3 时代）已下线下架</b>——旧资料里的「输入¥2/输出¥8/缓存命中¥0.5」全部作废；官方当前仅 deepseek-flash 与 deepseek-v4-pro 两个模型（缓存命中现价 ¥0.04/¥0.02，比旧价便宜 12.5-25 倍）。</li>
              <li>· OpenCode Go 的「$100/月面额」<b>计值口径未明确</b>（按目录价 $0.30/$1.20 还是 6 折价 $0.12/$0.48 折算，console/go 未写明）——本站点不替它选边，计算器按保守口径（6 折价）估算并全程标注「待确认」。</li>
              <li>· 百炼 Token Plan 的「1 Credit = ¥0.01 面值」<b>已经官方用量文档实锤</b>（2026-12-03：示例 qwen3.6-plus 输入 8349tok/缓存 40794/输出 573 → 1.67+0.82+0.69=3.18cr，与目录价精确吻合）。DeepSeek V4.1-Flash 的 Credits 单价：<b>输入 200cr/M、输出 800cr/M、缓存峰 40cr/M 闲 20cr/M</b>。</li>
              <li>· 火山方舟数据来自 arkcli 实时拉取（2026-12-03，账号级，需登录故不进 Actions 自动刷新）：PAYG 标准 ¥2/¥8/¥0.04（无峰谷）+ 独家 economy 经济档 ¥1.6/¥6.4/¥0.032（同权重）；Agent Plan 1 AFP ≈ ¥1 目录面值（用户实测反推，强证据待最终确认），容量按用户实测混合口径 ≈¥240/百万 tokens 折算（small 20,000 AFP ≈ 83.3M tokens/月）。medium/large/max 三档月 AFP 为历史基线待核实。</li>
              <li>· deeprelay「一价两面」缓存口径（2026-12-03 官网实锤修正）：PAYG 缓存命中按缓存价（$0.0012闲/$0.0024峰，98% off）；flat plan 额度内缓存按全价输入计扣 token 数，超额转 PAYG 后缓存回到缓存价。修正前引擎误将 flat 超额也按全价输入计，在 197B 缓存主导画像下虚高至 $14k/月（正确值约 $801）。同轮修复 `effectiveRates` 提前舍入：缓存低价渠道的中间值不再四舍五入（$0.00145 若进位至 $0.0015 会在该画像下放大 $9.6）。</li>
              <li>· 用量时间分布（2026-12-03 修正）：默认基准为 <b>24 小时均匀不间断</b>（agent 场景）——各渠道按自己的峰谷窗口自动加权：官方峰:闲 = 35h:133h（20.8% 峰值，有效输入价 ¥1.208/M）；百炼/硅基闲 25%:峰 75%（¥1.75/M）；Token Plan 夜间 22-08 五折窗占 41.7%；UltraFast 按 KST 时段积分加权（−70% 时段占 58.3%）。可选「仅工作时间/仅夜间」预设或自定义峰值占比。每条 lane 明细展示实际被套用的峰:闲权重供审计。</li>
              <li>· 计算器架构（2026-12-03 第五轮）：<b>全档位平铺竞争 + 瀑布分配</b>——取消套餐选择器，每个套餐档位独立 lane 进场；组合方案按边际成本从低到高把需求灌进各 lane 便宜段，固定月费只有分配到量才计入；物理速率上限才构成独奏硬出局，额度不足走瀑布分配；批量用途开关按服务条款硬排除限交互 lane。</li>
              <li>· 百炼个人版新用户半价（Lite ¥19.5/Essential ¥39.5）<b>已于 2026-11-30 过期</b>，本站已移除该价格；历史快照中的新客价不再适用。</li>
              <li>· 百炼团队版是坐席制（需管理员分配）：与个人版同享 credits 面值口径，但<b>数据不用于训练</b>（个人版用于训练），每 cr 成本约为个人 Pro 的 3.5 倍——买的是合规不是批发价。</li>
              <li>· CrowLLM 价格由公开 API 的 model_ratio 按社区通用口径（ratio × $2/M tokens）换算；llms.txt/官网文案与 API 不一致处以 API 实时返回为准。</li>
              <li>· ⚠️ <b>CrowLLM 折扣渠道价格结构不稳定</b>（2026-12-04 实时核价）：<code>completion_ratio</code> 单日 <b>4→60</b>（输出价 $0.006→$0.09/M，<b>15 倍跳变</b>），缓存同步 $0.00003→$0.0003/M；当前输入 $0.0015/M = 官方 $0.30/M 的 <b>1/200</b>（远低于任何算力成本，权重真实性未经第三方核验）。<b>该渠道定价不可作为长期规划基准</b>——订阅/预算规划不要以此为基准；相关断言已改为漂移容忍阈值（该阈值由 2026-12-04 漂移事件触发，不是放水）。</li>
            </ul>
          </div>
          <div className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h3 className="font-medium">OpenKodo（2026-12-04 核价，DATA-SPEC §12）</h3>
            <ul className="mt-2 space-y-1 text-xs leading-5">
              <li>· 数据源：公开 JSON <code>/api/public/plans</code> 与 <code>/api/public/models</code>（无需 key）→ <b>auto-api 每日自动刷新</b>。API 字段口径：<code>offpeak_*</code> = 标准时段价，<code>input_price_micros_per_mtok</code> 等 base 字段 = 高峰价（标准时段三项翻倍）。</li>
              <li>· 钱包 PAYG（每百万 tokens，未命中/缓存/输出）：1017 标准时段 <b>$0.15 / $0.003 / $0.60</b>、高峰翻倍 $0.30 / $0.006 / $1.20；Eco 标准时段 <b>$0.12 / $0.0024 / $0.48</b>、高峰 $0.24 / $0.0048 / $0.96。</li>
              <li>· <b>峰时起止时段官方未公布</b> → 24h 均匀场景按<b>保守口径（全高峰）</b>计费，lane 明细同时给出标准时段下界区间；不做任何时间加权（不猜窗口）。</li>
              <li>· 套餐：Go $9.90（100/50/25 积分 = 月/7天/5小时，RPM 150 / 并发 20）、Pro $19.90（250/100/50，300/40）、Max $99（1250/500/250，800/100，<b>即将上线未开售 → 不进排名</b>）。</li>
              <li>· 扣费口径：月池耗尽后<b>先扣剩余赠额，再按有效目录价 1:1 扣钱包</b>；月余到期清零；短窗先触顶 429、余额全空 402。</li>
              <li>· <b>关键坑</b>：同一笔请求 Eco 钱包价低 20%，但<b>套餐积分消耗约为 1017 的 1.92 倍</b>（由官网估算器示例反推：Go 月请求数 48,309 vs 25,163；API 实时反推 1.919843）。实扣可用非流式响应头 <code>X-OpenKodo-Credits-Used-Micros</code> 对账——本站未实测。</li>
              <li>· 积分折算：1017 积分按标准时段钱包价 1:1 扣减（估算器反推：100K 输入 90% 命中 + 500 输出 = $0.00207/请求 × 48,309 = $100 = Go 月池，完全吻合）。峰时是否同比例翻倍积分消耗<b>未核实</b>——保守口径按翻倍计（容量区间下界）。</li>
              <li>· 未核实项：任何档位的未缓存输入 TPM 保证；是否限制自动化批量用途（<b>只加备注，不做硬出局</b>）。</li>
            </ul>
          </div>
          <div className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h3 className="font-medium">OpenDesign Go（2026-12-04 实时核价，DATA-SPEC §13）</h3>
            <ul className="mt-2 space-y-1 text-xs leading-5">
              <li>· 数据源：<code>open-design.ai/zh/pricing/</code> 与 <code>go.open-design.ai/zh/models/deepseek-v4-1-flash{`{,-eco}`}/</code> HTML 解析 → <b>auto-html 每日自动</b>。活动期页面由 JS 把 <code>template#bf-pricing-content</code> 换进定价区，解析器<b>同时兼容黑五 template 与常规 DOM</b>（优先常规卡片，缺失时回退 template）；失败保留旧数据 + warning。</li>
              <li>· 钱包 PAYG：Flash 高峰 <b>$0.066 / $0.00132 / $0.264</b>（官方原价 $0.30/$0.006/$1.20 的 78% off）；闲时再降 50% → <b>$0.033 / $0.132</b>，<b>缓存闲时价页面未列 → 按同比例推断 $0.00066（未确认）</b>；<b>Flash Eco 钱包 = 官方原价 $0.30 / $0.006 / $1.20 零折扣</b>（全场最贵的 DeepSeek 之一）。峰/闲时起止时段页面未公布 → 高峰/闲时拆成两条独立 lane，不做时间加权。</li>
              <li>· 套餐：Go $10 / Go Plus $20 / Go Pro $100 / Go Max $200（月总额度 $220 / $310 / $780 / $1,410 = Coding $220 / $290 / $660 / $1,110 + 旗舰按量 $0 / $20 / $120 / $300；并发 10 / 20 / 30 / 50）。</li>
              <li>· 倍率：Eco <b>0.27×</b>、Flash <b>0.5×</b>、1× 档、4× 档。<b>已验证不变量：每模型每月使用额度 × 倍率 = 各档常数（$60/$80/$180/$300）→ 只有 Eco 能吃满整池 Coding 额度</b>；Flash 上限只有 Eco 的一半（$120/$160/$360/$600 vs $220/$290/$660/$1,110）。</li>
              <li>· <b>瀑布段套餐免费容量换算口径</b>：容量（tokens）= <b>该模型月度使用额度上限 ÷ 你用量结构下的官方目录价单位成本</b>（引擎按你的输入/输出/缓存比例把 $0.30/$0.006/$1.20 折算成 $/百万 tokens）。</li>
              <li>· <b>套餐 lane 拆成 Eco / Flash 各 4 条（共 8 条）</b>：两者是两条真实不同的成本曲线——Eco 免费容量大（0.27×）但<b>溢出按 Eco 钱包价 = 官方原价零折扣</b>；Flash 免费容量小（0.5×）但<b>溢出按 Flash 钱包高峰价（目录价的 22%）</b>。<b>同一套餐的 Eco lane 与 Flash lane 是同一份订阅</b>（共享月费与旗舰额度）→ 引擎按 <code>family = opendesign-go</code> 做 plan 维度互斥，任何瀑布方案都不会同时激活同套餐的 Eco 与 Flash 段。</li>
              <li>· 抵扣顺序：Coding → 旗舰额度（Go 无旗舰额度）→ 全用尽则停（除非开自动充值）。引擎的免费段 = 该模型上限 + 旗舰额度；<b>旗舰额度续扣是否受每模型月度上限约束未确认</b>，保守下界（仅 Coding 上限）在 lane 容量区间里给出。</li>
              <li>· DATA-SPEC §13 的「Go Pro 次月起约 $728」= <b>Eco 池吃满 $780（Coding $660 + 旗舰 $120）+ 溢出切 Flash 钱包高峰价</b>的混合策略；拆成两条 lane 后它不再是单一 lane，只作跨 lane 备注（不进排名）。</li>
              <li>· 窗口：Coding Plan 额度 7 天滚动（Go 另有 5h 窗），未用完不结转；钱包余额永不过期。黑五充值赠送档位（$200/$500/$1,000/$3,000 → 10/15/20/25%）仅作备注；model-credits 页另有「首充赠 50% 最高 $1,500」的口径冲突，<b>以结账页为准</b>。</li>
              <li>· <b>决定性条款（帮助中心原文）</b>：「套餐附带的免费用量和客户端限时活动<b>默认在 OpenDesign 客户端内生效</b>；如需用于 MCP、CLI 或 Cloud API，请先查看对应活动的适用范围说明。」→ 黑五「7×24 小时 DeepSeek 无限用」（Pro/Max）<b>不得建模为免费容量</b>，仅作 promo 备注 + 风险提示。</li>
              <li>· 促销价不建常态：黑五活动期 2026-11-21 18:00 至 2026-12-05 00:00（UTC+8）已结束或即将结束；首月 8 折与 7 天无限只作 promo 备注断言（Go Pro 含 7 天无限 ≈$521），<b>不进排名</b>。</li>
              <li>· 未核实项：闲时起止时段；是否限制自动化批量用途（<b>只加备注，不做硬出局</b>）。</li>
              <li>· <b>已知未建模促销</b>：定价页 dpu 表存在 <code>data-usage-model="deepseek-v4-1-flash:valley"</code> 行（「限时谷价」，页面默认 <code>hidden</code>，2026-12-04 发现）——spec 未收录、未核价，<b>不建模、不进断言</b>，待其变为可见并核价后再议。</li>
            </ul>
          </div>
          <div className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h3 className="font-medium">速度口径</h3>
            <ul className="mt-2 space-y-1 text-xs leading-5">
              <li>· 实测速度（tok/s、TTFT、成功率）来自各平台自公开的测量页/API：deeprelay 为 7 天 p50，CrowLLM 为 24h 滚动窗口，UncensoredLabs 为 24h。</li>
              <li>· OpenGateway Eco/UltraFast <b>未公开</b>任何吞吐数据——对比时标「未公开」，这本身是个信号。</li>
              <li>· 成功率低的渠道（CrowLLM 折扣渠道 ~94%、:free ~3.8%）实际可用吞吐需按重试折算。</li>
            </ul>
          </div>
          <div className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <h3 className="font-medium">计算器近似</h3>
            <ul className="mt-2 space-y-1 text-xs leading-5">
              <li>· 「峰值/夜间占比」是简化映射：你的输入直接按比例分配到工作日白天/夜间/周末三个桶，再按各家窗口定价。</li>
              <li>· deeprelay 周上限未建模（按月额度直接抵扣）；Experiential 按 30 天均匀分布近似；OpenCode Go 的 5h/周滚动窗未建模（均匀用量成立，集中爆发会撞窗），超额按 PAYG 价比例折算。</li>
              <li>· OpenKodo / OpenDesign 的 5h/7 天滚动窗同样未建模；OpenKodo 溢出按 1017 高峰钱包价计（保守），OpenDesign 溢出按 Flash 钱包高峰价计（= 目录价的 22%，比 Eco 钱包零折扣便宜得多）。</li>
              <li>· CrowLLM credit 视为等价现金（永不重置）；UncensoredLabs 折扣包费用=等额 credit 不计额外成本。</li>
              <li>· 计算器的每一项近似都在结果展开明细里以「≈ 假设」标明。误差可能大于价差，精确报价以账单为准。</li>
            </ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="spec-h" className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 id="spec-h" className="text-base font-semibold">原始数据规格快照（2026-12-03）</h2>
        <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
          以下为 DATA-SPEC.md 全文快照，是首次人工核实的原始依据；实时数据以总览矩阵为准（可能已被自动刷新更新）。
        </p>
        <SpecContent />
      </section>
    </div>
  );
}

function SpecContent() {
  let spec = "";
  try {
    spec = readFileSync(path.join(process.cwd(), "docs", "DATA-SPEC.md"), "utf8");
  } catch {
    spec = "（构建时未找到 docs/DATA-SPEC.md）";
  }
  return (
    <pre className="mt-3 max-h-[480px] overflow-auto whitespace-pre-wrap rounded-md bg-stone-50 p-3 text-[11px] leading-5 text-stone-600 dark:bg-stone-800/60 dark:text-stone-300">
      {spec}
    </pre>
  );
}
