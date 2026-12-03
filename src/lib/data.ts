import type { ProvidersData } from "./types";
import raw from "../../data/providers.json";

export const data = raw as unknown as ProvidersData;

export const providerById = new Map(data.providers.map((p) => [p.id, p]));

export function fmtUsd(v: number, digits = 4) {
  if (v === 0) return "$0";
  if (v < 0.001) return `$${v.toPrecision(2)}`;
  return `$${Number(v.toFixed(digits)).toString()}`;
}

export function fmtMoney(v: number, currency: "USD" | "CNY") {
  return currency === "CNY" ? `¥${Number(v.toFixed(2))}` : `$${Number(v.toFixed(2))}`;
}

export function fmtNum(v: number | null | undefined, digits = 1) {
  if (v == null) return "—";
  return Number(v.toFixed(digits)).toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function timeAgo(iso?: string) {
  if (!iso) return "未知";
  const t = new Date(iso).getTime();
  const diff = Date.now() - t;
  if (diff < 3600_000) return `${Math.max(1, Math.round(diff / 60000))} 分钟前`;
  if (diff < 86400_000) return `${Math.round(diff / 3600000)} 小时前`;
  return `${Math.round(diff / 86400000)} 天前`;
}

export function fmtDate(iso?: string) {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

export const refreshLabel: Record<string, string> = {
  "auto-api": "公开 API · 每日自动",
  "auto-html": "HTML 解析 · 每日自动（失败降级人工）",
  manual: "人工核实",
};
