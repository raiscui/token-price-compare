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
              <li>· 统一为 <b>USD / 百万 tokens</b>；人民币渠道（百炼/硅基）按 {data.cnyPerUsd} 折算对比，同时展示人民币原价。</li>
              <li>· 峰谷分行展示并注明时区：<b>三套定义不可混用</b>——官方/deeprelay = UTC 01-04+06-10 工作日；百炼/硅基 = 北京时间凌晨 2-8 每天；OpenGateway UltraFast = KST 分时段。</li>
              <li>· 百炼 Token Plan 的「1 Credit = ¥0.01 面值」为<b>推断值</b>（官方示例反推，文档未明说），界面中所有相关结论均已标注。</li>
              <li>· CrowLLM 价格由公开 API 的 model_ratio 按社区通用口径（ratio × $2/M tokens）换算；llms.txt/官网文案与 API 不一致处以 API 实时返回为准。</li>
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
              <li>· deeprelay 周上限未建模（按月额度直接抵扣）；Experiential 按 30 天均匀分布近似。</li>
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
