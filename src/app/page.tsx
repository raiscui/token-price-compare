import type { Metadata } from "next";
import Link from "next/link";
import { PriceMatrix } from "@/components/price-matrix";
import { data } from "@/lib/data";

export const metadata: Metadata = { title: "总览" };

export default function OverviewPage() {
  const rows = data.rows;
  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-xl font-bold sm:text-2xl">DeepSeek V4.1-Flash 渠道价格总览</h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          同一模型，{data.providers.length} 个平台/网关，价格差最高 12 倍、速度差最高 18 倍。价格单位：<b>USD / 百万 tokens</b>（人民币渠道按 {data.cnyPerUsd} 折算展示人民币原价）。
          点每行「来源」可看抓取时间与原始链接。
        </p>
      </section>

      {/* 非标警告 */}
      <section aria-labelledby="warnings-h" className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
        <h2 id="warnings-h" className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
          <span aria-hidden="true">⚠️</span> 必读：各渠道「非标」差异——价格不能直接比数字
        </h2>
        <ul className="mt-2 list-none space-y-1 text-sm text-amber-900/90 dark:text-amber-200/90">
          {data.nonStandardWarnings.map((w, i) => (
            <li key={i} className="flex gap-2"><span aria-hidden="true" className="text-amber-500">•</span>{w}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="matrix-h">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="matrix-h" className="text-base font-semibold">价格 × 速度矩阵</h2>
          <p className="text-xs text-stone-400 dark:text-stone-500">「峰/闲」格式为 峰值价/闲时价；时区定义各家不同，见来源详情</p>
        </div>
        <PriceMatrix rows={rows} data={data} />
      </section>

      <section aria-labelledby="quick-h" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <h2 id="quick-h" className="sr-only">关键结论</h2>
        {[
          { label: "最低输入价", value: "$0.010/M", sub: "UncensoredLabs fast · 权重未核验" },
          { label: "最快正常价", value: "260 tok/s", sub: "Experiential 瀑布路由主路" },
          { label: "最值套餐", value: "$0.99/月", sub: "deeprelay Base · 输出超 4M 即回本" },
          { label: "最快变体", value: "583 tok/s", sub: "deeprelay Fast · 但贵 5-10 倍" },
        ].map((s) => (
          <div key={s.label} className="rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
            <div className="text-xs text-stone-500 dark:text-stone-400">{s.label}</div>
            <div className="num mt-1 text-xl font-bold">{s.value}</div>
            <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{s.sub}</div>
          </div>
        ))}
      </section>

      <section className="rounded-lg border border-stone-200 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900">
        <h2 className="font-semibold">接下来看哪里</h2>
        <ul className="mt-2 space-y-1.5 text-stone-600 dark:text-stone-300">
          <li>→ <Link className="text-blue-600 underline dark:text-blue-400" href="/calculator/">成本计算器</Link>：填你的月用量，直接看各渠道月成本排序和最便宜组合</li>
          <li>→ <Link className="text-blue-600 underline dark:text-blue-400" href="/payg-plans/">PAYG 与套餐分区</Link>：9 家套餐机制逐个拆解</li>
          <li>→ <Link className="text-blue-600 underline dark:text-blue-400" href="/breakeven/">盈亏平衡</Link>：每个套餐的回本点、适合谁、不适合谁</li>
          <li>→ <Link className="text-blue-600 underline dark:text-blue-400" href="/methodology/">数据与方法</Link>：每个平台最后刷新时间与刷新方式</li>
        </ul>
      </section>
    </div>
  );
}
