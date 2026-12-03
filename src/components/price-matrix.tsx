"use client";

import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import type { ProvidersData, Row } from "@/lib/types";
import { fmtNum, providerById, timeAgo } from "@/lib/data";

function priceText(row: Row, data: ProvidersData): { input: string; output: string; cache: string } {
  const p = row.pricing;
  const cur = row.currency === "CNY" ? "¥" : "$";
  if (p.kind === "constant") {
    return {
      input: `${cur}${fmtNum(p.input, 4)}`,
      output: `${cur}${fmtNum(p.output, 4)}`,
      cache: p.cachedInput != null ? `${cur}${fmtNum(p.cachedInput, 4)}` : "—",
    };
  }
  if (p.buckets) {
    const d = p.buckets.workdayDay, n = p.buckets.workdayNight;
    const same = JSON.stringify(d) === JSON.stringify(n) && JSON.stringify(d) === JSON.stringify(p.buckets.weekend);
    if (same) {
      return {
        input: `${cur}${fmtNum(d.input, 4)}`,
        output: `${cur}${fmtNum(d.output, 4)}`,
        cache: d.cachedInput != null ? `${cur}${fmtNum(d.cachedInput, 4)}` : "—",
      };
    }
    return {
      input: `${cur}${fmtNum(d.input, 2)}/${fmtNum(n.input, 2)}`,
      output: `${cur}${fmtNum(d.output, 2)}/${fmtNum(n.output, 2)}`,
      cache: d.cachedInput != null ? `${cur}${fmtNum(d.cachedInput, 4)}/${fmtNum(n.cachedInput ?? 0, 4)}` : "—",
    };
  }
  if (p.schedule) {
    return { input: "$0.09~0.21", output: "$0.36~0.84", cache: "$0.0018~0.0042" };
  }
  return { input: "—", output: "—", cache: "—" };
}

function PerfCell({ row }: { row: Row }) {
  const perf = row.perf;
  if (!perf || perf.tps == null) {
    return <span className="text-stone-400 dark:text-stone-500">未公开</span>;
  }
  return (
    <span className="num whitespace-nowrap">
      {fmtNum(perf.tps)} tok/s
      {perf.ttftSec != null && <span className="text-stone-400 dark:text-stone-500"> · TTFT {perf.ttftSec}s</span>}
      {perf.successRate != null && (
        <span className={perf.successRate < 95 ? "text-amber-600 dark:text-amber-400" : "text-stone-400 dark:text-stone-500"}>
          {" "}· {fmtNum(perf.successRate)}%
        </span>
      )}
    </span>
  );
}

export function PriceMatrix({ rows, data }: { rows: Row[]; data: ProvidersData }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
      <table className="w-full min-w-[760px] border-collapse text-sm">
        <caption className="sr-only">DeepSeek V4.1-Flash 各渠道价格矩阵：输入/输出/缓存价格（峰谷分行）、实测速度、数据来源</caption>
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
            <th scope="col" className="px-3 py-2 font-medium">渠道 · 变体</th>
            <th scope="col" className="px-3 py-2 font-medium">输入<span className="block font-normal">峰/闲</span></th>
            <th scope="col" className="px-3 py-2 font-medium">输出<span className="block font-normal">峰/闲</span></th>
            <th scope="col" className="px-3 py-2 font-medium">缓存读</th>
            <th scope="col" className="px-3 py-2 font-medium">实测速度</th>
            <th scope="col" className="px-3 py-2 font-medium">来源</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const price = priceText(row, data);
            const provider = providerById.get(row.providerId);
            const hasWarnings = row.warnings.length > 0;
            return (
              <tr key={row.rowId} className="border-b border-stone-100 align-top last:border-0 hover:bg-stone-50 dark:border-stone-800/60 dark:hover:bg-stone-800/40">
                <th scope="row" className="px-3 py-2.5 text-left font-medium">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span>{provider?.name}</span>
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-normal text-stone-600 dark:bg-stone-800 dark:text-stone-300">{row.variant}</span>
                    {row.fallback && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-normal text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">快照兜底</span>}
                  </div>
                  <div className="mt-0.5 max-w-[220px] truncate text-[11px] font-normal text-stone-400 dark:text-stone-500" title={row.modelName}>{row.modelName}</div>
                </th>
                <td className="num px-3 py-2.5 whitespace-nowrap">{price.input}</td>
                <td className="num px-3 py-2.5 whitespace-nowrap">{price.output}</td>
                <td className="num px-3 py-2.5 whitespace-nowrap">{price.cache}</td>
                <td className="px-3 py-2.5"><PerfCell row={row} /></td>
                <td className="px-3 py-2.5">
                  <Popover>
                    <PopoverTrigger
                      aria-label={`${provider?.name} ${row.variant} 数据来源与核实时间`}
                      className="cursor-pointer rounded px-1.5 py-0.5 text-xs text-stone-500 underline decoration-dotted underline-offset-2 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800"
                    >
                      {row.source === "api" ? "API" : row.source === "html" ? "HTML" : row.source === "manual" ? "人工" : "快照"}
                      {hasWarnings && <span className="text-amber-500"> ⚠</span>}
                    </PopoverTrigger>
                    <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-stone-200 bg-white p-3 text-xs shadow-lg dark:border-stone-700 dark:bg-stone-900">
                      <PopoverTitle className="mb-1 text-sm font-semibold">{provider?.name} · {row.variant}</PopoverTitle>
                      <PopoverDescription className="space-y-1.5 text-stone-600 dark:text-stone-300">
                        <span className="block">来源：{row.source === "api" ? "公开 API 实时拉取" : row.source === "html" ? "HTML 页面解析" : row.source === "manual" ? "人工核实" : "DATA-SPEC 快照兜底"}</span>
                        {row.fetchedAt && <span className="block">抓取时间：{fmtDateTime(row.fetchedAt)}（{timeAgo(row.fetchedAt)}）</span>}
                        {provider?.verifiedAt && <span className="block">人工核实：{provider.verifiedAt}</span>}
                        {row.sourceUrl && (
                          <a className="block truncate text-blue-600 underline dark:text-blue-400" href={row.sourceUrl} target="_blank" rel="noreferrer">
                            {row.sourceUrl}
                          </a>
                        )}
                        {row.pricingNote && <span className="block text-stone-500 dark:text-stone-400">{row.pricingNote}</span>}
                        {row.notes.map((n, i) => <span key={i} className="block">· {n}</span>)}
                        {row.warnings.map((w, i) => <span key={i} className="block text-amber-600 dark:text-amber-400">⚠ {w}</span>)}
                        {row.maxOutput != null && <span className="block">max_output: {row.maxOutput.toLocaleString()}</span>}
                      </PopoverDescription>
                    </PopoverContent>
                  </Popover>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function fmtDateTime(iso: string) {
  return iso.slice(0, 16).replace("T", " ");
}
