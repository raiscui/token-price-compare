#!/usr/bin/env node
// fetch-providers.mjs — 构建/刷新 data/providers.json
// 数据源分级：公开 API（opengateway/crowllm）实时拉取；HTML（deeprelay/uncensoredlabs/experiential）容错解析；
// 手工段（official/bailian/siliconflow + 套餐规则 + perf override）来自 data/manual/seed.json。
// 铁律：任何解析失败都保留既有数据 + warning，绝不输出空数据。
// 用法：node scripts/fetch-providers.mjs [--offline-ok] [--offline] [--verbose]

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "data", "providers.json");
const META = path.join(ROOT, "data", "meta.json");
const SEED = JSON.parse(readFileSync(path.join(ROOT, "data", "manual", "seed.json"), "utf8"));

const args = new Set(process.argv.slice(2));
const OFFLINE_OK = args.has("--offline-ok");
const OFFLINE = args.has("--offline");
const VERBOSE = args.has("--verbose");

const warnings = [];
const log = (...a) => VERBOSE && console.log(...a);
const warn = (msg) => { warnings.push(msg); console.warn("[warn]", msg); };

async function fetchJson(url, timeoutMs = 20000) {
  if (OFFLINE) throw new Error("offline mode");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function fetchText(url, timeoutMs = 25000) {
  if (OFFLINE) throw new Error("offline mode");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally { clearTimeout(t); }
}


import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileP = promisify(execFile);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
// curl 子进程：部分站点按 TLS 指纹拦截 Node fetch，curl 能通过
async function curlText(url, timeoutMs = 25000) {
  if (OFFLINE) throw new Error("offline mode");
  const { stdout } = await execFileP("curl", ["-sL", "--compressed", "--max-time", String(Math.ceil(timeoutMs / 1000)), "-H", `user-agent: ${UA}`, url], { maxBuffer: 16 * 1024 * 1024 });
  if (!stdout || stdout.length < 500) throw new Error(`curl empty/short response (${stdout?.length ?? 0} bytes)`);
  return stdout;
}

const perTokenToMillion = (v) => Math.round(parseFloat(v) * 1e6 * 1e6) / 1e6; // keep 6 decimals max

// ---------- 1) OpenGateway: public API ----------
async function fetchOpenGateway() {
  const rows = [];
  try {
    const d = await fetchJson("https://apis.opengateway.ai/v1/models");
    const models = d.data ?? d;
    const eco = models.find((m) => m.id === "deepseek/deepseek-v4.1-flash-eco");
    const ultra = models.find((m) => m.id === "deepseek/deepseek-v4.1-flash-ultrafast");
    if (!eco || !ultra) throw new Error("deepseek v4.1-flash variants not found in catalog");

    rows.push({
      rowId: "opengateway-eco",
      providerId: "opengateway",
      modelName: eco.id,
      variant: "Eco",
      currency: "USD",
      pricing: {
        kind: "constant",
        input: perTokenToMillion(eco.pricing.prompt),
        cachedInput: perTokenToMillion(eco.pricing.input_cache_read),
        output: perTokenToMillion(eco.pricing.completion),
      },
      pricingNote: `−${eco.pricing.discount_percent ?? 90}% 常时促销（"可能随时结束"）；总输入 >256K tokens 价格翻倍（输入 $0.060 / 输出 $0.240 / 缓存 $0.0012）；团队折扣不可叠加`,
      ecoDoubled: {
        input: perTokenToMillion(parseFloat(eco.pricing.prompt) * 2),
        cachedInput: perTokenToMillion(parseFloat(eco.pricing.input_cache_read) * 2),
        output: perTokenToMillion(parseFloat(eco.pricing.completion) * 2),
      },
      contextWindow: eco.context_window,
      maxOutput: eco.max_output_tokens,
      perf: null,
      perfNote: "吞吐/TTFT 未公开（五家网关唯一）",
      notes: [],
      warnings: ["max_output 仅 64K（官方 384K）", "速度未公开"],
      source: "api",
      sourceUrl: "https://apis.opengateway.ai/v1/models",
      fetchedAt: new Date().toISOString(),
    });

    const p = ultra.pricing;
    const next = p.next;
    rows.push({
      rowId: "opengateway-ultrafast",
      providerId: "opengateway",
      modelName: ultra.id,
      variant: "UltraFast",
      currency: "USD",
      pricing: {
        kind: "time-window",
        note: "分时段（KST 韩国时间）：00:00-10:00 每天+周末全天 −70%（$0.09/$0.36）；工作日 10-13、15-19 点 −30%（$0.21/$0.84）；工作日 13-15、19-24 点 −50%（$0.15/$0.60）。API 实时返回当前生效价与下一时段价（pricing.next）",
        current: {
          input: perTokenToMillion(p.prompt),
          cachedInput: perTokenToMillion(p.input_cache_read),
          output: perTokenToMillion(p.completion),
          discountPercent: Number(p.discount_percent),
          until: p.until ?? null,
        },
        next: next ? {
          input: perTokenToMillion(next.prompt),
          cachedInput: perTokenToMillion(next.input_cache_read),
          output: perTokenToMillion(next.completion),
          discountPercent: Number(next.discount_percent),
          at: next.at,
          until: next.until ?? null,
        } : null,
        schedule: {
          off70: { input: 0.09, cachedInput: 0.0018, output: 0.36 },
          disc30: { input: 0.21, cachedInput: 0.0042, output: 0.84 },
          disc50: { input: 0.15, cachedInput: 0.003, output: 0.60 },
        },
      },
      pricingNote: "计算器近似：夜间/周末按 −70% 档，工作日白天按 −30%/−50% 时长加权",
      contextWindow: ultra.context_window,
      maxOutput: ultra.max_output_tokens,
      perf: null,
      perfNote: "吞吐/TTFT 未公开；有 per-key 并发限制，超限 429 concurrency_limit_exceeded",
      notes: [],
      warnings: ["max_output 仅 64K（官方 384K）", "速度未公开"],
      source: "api",
      sourceUrl: "https://apis.opengateway.ai/v1/models",
      fetchedAt: new Date().toISOString(),
    });
    log("opengateway ok:", eco.pricing, "|", ultra.pricing.prompt);
  } catch (e) {
    warn(`opengateway API 拉取失败：${e.message}（保留既有数据）`);
  }
  return rows;
}

// ---------- 2) CrowLLM: public API ----------
const quotaToUsdPerMillion = (modelRatio, completionRatio = 1, cacheRatio = null) => {
  // quota_per_unit: $1 = 500,000 quota; input cost per token = modelRatio * $2/1M tokens
  const input = modelRatio * 2;
  return {
    input: round6(input),
    output: round6(input * completionRatio),
    cachedInput: cacheRatio != null ? round6(input * cacheRatio) : null,
  };
};
const round6 = (v) => Math.round(v * 1e6) / 1e6;

async function fetchCrowllm() {
  const rows = [];
  let plansLive = null;
  let promo = null;
  try {
    const [pricing, perf, plans, status] = await Promise.all([
      fetchJson("https://crowllm.com/api/pricing"),
      fetchJson("https://crowllm.com/api/perf-metrics/summary"),
      fetchJson("https://crowllm.com/api/subscription/plans"),
      fetchJson("https://crowllm.com/api/status"),
    ]);

    promo = status?.data?.topup_bonus ? {
      topupBonusPercent: status.data.topup_bonus.percent,
      endsAt: status.data.topup_bonus.ends_at,
      endsAtHuman: new Date(status.data.topup_bonus.ends_at * 1000).toISOString().slice(0, 10) + "（UTC）",
      note: `充值 +${status.data.topup_bonus.percent}% 加赠：PAYG 实际成本再减半`,
    } : null;

    plansLive = (plans?.data ?? []).map((p) => {
      const pl = p.plan;
      const credits = pl.total_amount / 500000;
      return {
        id: pl.title.toLowerCase(),
        name: pl.title,
        monthlyFee: pl.price_amount,
        credits: round6(credits),
        multiplier: round6(credits / pl.price_amount),
      };
    }).sort((a, b) => a.monthlyFee - b.monthlyFee);

    const perfByModel = {};
    for (const m of perf?.data?.models ?? []) perfByModel[m.model_name] = m;

    const wanted = [
      { name: "deepseek-ai/deepseek-v4.1-flash-1017", rowId: "crowllm-discount", variant: "折扣渠道", warn: "延迟高（avg latency ~18.6s、TTFT ~10.5s）成功率 ~94%" },
      { name: "deepseek-v4.1-flash-1017", rowId: "crowllm-near-official", variant: "近官方渠道", warn: null },
      { name: "deepseek-v4.1-flash-1017:free", rowId: "crowllm-free", variant: ":free 免费版", warn: "成功率 ~3.8%，基本不可用" },
    ];
    for (const w of wanted) {
      const r = (pricing?.data ?? []).find((x) => x.model_name === w.name);
      if (!r) { warn(`crowllm pricing 未找到 ${w.name}`); continue; }
      const price = quotaToUsdPerMillion(r.model_ratio, r.completion_ratio, r.cache_ratio);
      const pm = perfByModel[w.name];
      rows.push({
        rowId: w.rowId,
        providerId: "crowllm",
        modelName: w.name,
        variant: w.variant,
        currency: "USD",
        pricing: { kind: "constant", input: price.input, cachedInput: price.cachedInput, output: price.output },
        pricingNote: "付费模型挂在 enable_groups:[\"pro\"]，需订阅进 pro group 才能调",
        enableGroups: r.enable_groups,
        perf: pm ? {
          tps: pm.avg_tps, ttftSec: pm.avg_ttft_ms ? round6(pm.avg_ttft_ms / 1000) : null,
          successRate: pm.success_rate, latencySec: pm.avg_latency_ms ? round6(pm.avg_latency_ms / 1000) : null,
          requestCount24h: r.request_count_24h ?? null,
          source: "crowllm /api/perf-metrics/summary（24h）",
          measuredAt: new Date().toISOString().slice(0, 10),
        } : null,
        notes: [],
        warnings: w.warn ? [w.warn] : [],
        source: "api",
        sourceUrl: "https://crowllm.com/api/pricing",
        fetchedAt: new Date().toISOString(),
      });
    }
    log("crowllm rows:", rows.length, "plans:", plansLive?.length);
  } catch (e) {
    warn(`crowllm API 拉取失败：${e.message}（保留既有数据）`);
  }
  return { rows, plansLive, promo };
}

// ---------- 3) HTML parsers (fault-tolerant) ----------
function stripHtml(html) {
  return html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
}

async function fetchDeeprelay() {
  const rows = [];
  try {
    const html = await curlText("https://deeprelay.ai/models/deeprelay/deepseek-v4.1-flash");
    const txt = stripHtml(html);
    const mIn = txt.match(/\$([\d.]+)\s*off-peak,\s*\$([\d.]+)\s*peak\s*\/\s*1M\s*\(input tokens\)/i);
    const mCache = txt.match(/\$([\d.]+)\s*off-peak,\s*\$([\d.]+)\s*peak\s*\/\s*1M\s*\(cached input tokens\)/i);
    const mOut = txt.match(/\$([\d.]+)\s*off-peak,\s*\$([\d.]+)\s*peak\s*\/\s*1M\s*\(output tokens\)/i);
    const mTtft = txt.match(/Time to first token \(p50\)\s*([\d.]+)\s*s/i);
    const mTps = txt.match(/Output speed \(p50\)\s*([\d.]+)\s*tokens\/s/i);
    if (!mIn || !mOut) throw new Error("价格锚点未命中（页面结构可能变了）");
    rows.push({
      rowId: "deeprelay",
      providerId: "deeprelay",
      modelName: "deeprelay/deepseek-v4.1-flash",
      variant: "PAYG 标准",
      currency: "USD",
      pricing: {
        kind: "time-window",
        note: "峰值 = UTC 01:00-04:00 + 06:00-10:00 工作日（与官方相同）",
        buckets: {
          workdayDay: { input: Number(mIn[2]), cachedInput: mCache ? Number(mCache[2]) : 0.0024, output: Number(mOut[2]) },
          workdayNight: { input: Number(mIn[1]), cachedInput: mCache ? Number(mCache[1]) : 0.0012, output: Number(mOut[1]) },
          weekend: { input: Number(mIn[1]), cachedInput: mCache ? Number(mCache[1]) : 0.0012, output: Number(mOut[1]) },
        },
      },
      perf: (mTps || mTtft) ? {
        tps: mTps ? Number(mTps[1]) : null,
        ttftSec: mTtft ? Number(mTtft[1]) : null,
        successRate: null, latencySec: null,
        source: "deeprelay 模型页 7 天 p50",
        measuredAt: new Date().toISOString().slice(0, 10),
      } : null,
      perfNote: "7 天 p50 实测",
      notes: ["唯一三源权重核验（matched 3 independent deployments）", "另可订 flat plan（见套餐页）"],
      warnings: [],
      source: "html",
      sourceUrl: "https://deeprelay.ai/models/deeprelay/deepseek-v4.1-flash",
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    warn(`deeprelay HTML 解析失败：${e.message}（保留既有数据）`);
  }
  return rows;
}

async function fetchUncensored() {
  const rows = [];
  try {
    const html = await curlText("https://uncensoredlabs.dev/models/deepseek-v4.1-flash-fast");
    const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    let priceIn = null, priceOut = null;
    if (ld) {
      try {
        const j = JSON.parse(ld);
        const specs = j["@graph"]?.find((n) => n["@type"] === "Product")?.offers?.priceSpecification ?? [];
        for (const s of specs) {
          if (/input/i.test(s.name)) priceIn = Number(s.price);
          if (/output/i.test(s.name)) priceOut = Number(s.price);
        }
      } catch { /* fall through to text parse */ }
    }
    const txt = stripHtml(html);
    const mCache = txt.match(/Cached\s*\/\s*1M\s*\$([\d.]+)/i);
    const mTps = txt.match(/tokens\/sec\s*≈\s*([\d.]+)/i) ?? txt.match(/Avg\.?\s*tokens\/sec\s*≈?\s*([\d.]+)/i);
    const mTtft = txt.match(/TTFT estimate\s*≈\s*([\d.]+)\s*s/i);
    const mSucc = txt.match(/Success rate\s*([\d.]+)%/i);
    const mMaxOut = txt.match(/Maximum output\s*([\d,]+)\s*tokens/i);
    if (priceIn == null || priceOut == null) throw new Error("JSON-LD 价格未命中（页面结构可能变了）");
    rows.push({
      rowId: "uncensored-fast",
      providerId: "uncensoredlabs",
      modelName: "deepseek-v4.1-flash-fast",
      variant: "fast",
      currency: "USD",
      pricing: { kind: "constant", input: priceIn, cachedInput: mCache ? Number(mCache[1]) : 0.002, output: priceOut },
      maxOutput: mMaxOut ? Number(mMaxOut[1].replace(/,/g, "")) : 262144,
      contextWindow: 1048576,
      perf: {
        tps: mTps ? Number(mTps[1]) : null,
        ttftSec: mTtft ? Number(mTtft[1]) : null,
        successRate: mSucc ? Number(mSucc[1]) : null,
        latencySec: null,
        source: "uncensoredlabs 模型页（24h）",
        measuredAt: new Date().toISOString().slice(0, 10),
      },
      notes: ["全场最低输出价", "prepaid credit 永不过期", "支付仅加密货币"],
      warnings: ["价格低于成本线（约官方 1/10），权重真实性未经第三方核验（标注 original weights）"],
      source: "html",
      sourceUrl: "https://uncensoredlabs.dev/models/deepseek-v4.1-flash-fast",
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    warn(`uncensoredlabs HTML 解析失败：${e.message}（保留既有数据）`);
  }
  return rows;
}

async function fetchExperiential() {
  const rows = [];
  try {
    const html = await curlText("https://platform.experientiallabs.ai/models/deepseek-v4.1-flash-1017").catch(() =>
      curlText("https://experientiallabs.ai/models/deepseek-v4.1-flash-1017"));
    const txt = stripHtml(html);
    // 瀑布路由文本形如: "Experiential Cloud $0.30 / $1.20 99.9% up 260 tok/s 627ms"
    const wf = [...txt.matchAll(/(Azure Foundry via Experiential Cloud|Experiential Cloud|reka via Experiential Cloud)\s*\$([\d.]+)\s*\/\s*\$([\d.]+)\s*([\d.]+)%\s*up\s*([\d.]+)\s*tok\/s\s*([\d.]+)\s*(ms|s)\b/g)];
    const legs = wf.map((m, i) => ({
      rank: i + 1, provider: m[1], input: Number(m[2]), output: Number(m[3]),
      uptime: Number(m[4]), tps: Number(m[5]),
      ttftMs: m[7] === "s" ? Number(m[6]) * 1000 : Number(m[6]),
    }));
    if (!legs.length) throw new Error("瀑布路由价格锚点未命中（页面结构可能变了）");
    const main = legs.find((l) => l.provider === "Experiential Cloud") ?? legs[0];
    rows.push({
      rowId: "experiential",
      providerId: "experiential",
      modelName: "deepseek-v4.1-flash-1017",
      variant: "瀑布路由（目录价）",
      currency: "USD",
      pricing: { kind: "constant", input: main.input, cachedInput: round6(main.input / 50), output: main.output },
      pricingNote: "目录价；Pro/Max/Ultra 套餐每日额度内免费，超额按此价扣 credit；低价 reka 路 $0.15/$0.60 但 76.9 tok/s 明显慢",
      waterfall: legs,
      perf: { tps: main.tps, ttftSec: round6((main.ttftMs ?? 627) / 1000), successRate: main.uptime, latencySec: null, source: "experiential 模型页瀑布路由", measuredAt: new Date().toISOString().slice(0, 10) },
      notes: ["每日额度内免费（Pro 700cr/天）", "ZDR 零数据保留可强制", "BYOK 免限流不计 credit"],
      warnings: ["目录价含路由瀑布：低价 reka 路 76.9 tok/s 明显慢于主路"],
      source: "html",
      sourceUrl: "https://platform.experientiallabs.ai/models/deepseek-v4.1-flash-1017",
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    warn(`experiential HTML 解析失败：${e.message}（保留既有数据）`);
  }
  return rows;
}

async function fetchOpenCode() {
  // console.opencode.ai 两页：/models（PAYG 价）+ /go（订阅限额）。容错解析，失败保旧数据。
  const rows = [];
  let goLive = null;
  try {
    const html = await curlText("https://console.opencode.ai/models", 60000);
    const txt = stripHtml(html);
    // 表格行形如: "DeepSeek V4.1 Flash 60% off List price $0.30 $0.12 List price $1.20 $0.48 List price $0.006 $0.0024 - Not listed"
    const m = txt.match(/DeepSeek\s*V4\.1\s*Flash\s*(\d+)%\s*off\s*List\s*price\s*\$([\d.]+)\s*\$([\d.]+)\s*List\s*price\s*\$([\d.]+)\s*\$([\d.]+)\s*List\s*price\s*\$([\d.]+)\s*\$([\d.]+)/i);
    if (!m) throw new Error("models 页价格锚点未命中（页面结构可能变了）");
    const [, discPct, listIn, saleIn, listOut, saleOut, listCache, saleCache] = m;
    rows.push({
      rowId: "opencode-payg",
      providerId: "opencode",
      modelName: "deepseek-v4.1-flash",
      variant: "PAYG（限时促销）",
      currency: "USD",
      pricing: { kind: "constant", input: Number(saleIn), cachedInput: Number(saleCache), output: Number(saleOut) },
      pricingNote: `限时 ${discPct}% off 促销：目录价 $${listIn}/$${listOut}（与官方目录一致）→ 现价 $${saleIn}/$${saleOut}，缓存 $${saleCache}（目录 $${listCache}）；不分峰谷；不限客户端（任何 SDK/agent）`,
      perf: null,
      perfNote: "官方网关无独立测速（转发上游）",
      notes: ["不限客户端，任何 SDK/agent 可用", "OpenCode 官方模型网关（号称月吞吐 600 万亿 tokens）"],
      warnings: [`限时 ${discPct}% off 促销价——促销结束后成本 ×${round6(Number(listIn) / Number(saleIn))}`, "促销结束时间未公布"],
      source: "html",
      sourceUrl: "https://console.opencode.ai/models",
      fetchedAt: new Date().toISOString(),
    });
  } catch (e) {
    warn(`opencode models HTML 解析失败：${e.message}（保留既有数据）`);
  }
  try {
    const html = await curlText("https://console.opencode.ai/go", 60000);
    const txt = stripHtml(html);
    // 表格行形如: "DeepSeek V4.1 Flash 1017 43,300 86,700 Go: 43,300; Go Plus: 86,700 $100 $200 Go: $100; Go Plus: $200"
    const m = txt.match(/DeepSeek\s*V4\.1\s*Flash\s*1017\s*([\d,]+)\s*([\d,]+)\s*Go:\s*[\d,]+;\s*Go\s*Plus:\s*[\d,]+\s*\$([\d,]+)\s*\$([\d,]+)/i);
    if (!m) throw new Error("go 页限额锚点未命中（页面结构可能变了）");
    goLive = {
      relGo: Number(m[1].replace(/,/g, "")),
      relGoPlus: Number(m[2].replace(/,/g, "")),
      limitGo: Number(m[3].replace(/,/g, "")),
      limitGoPlus: Number(m[4].replace(/,/g, "")),
    };
  } catch (e) {
    warn(`opencode go HTML 解析失败：${e.message}（套餐档位沿用 seed）`);
  }
  return { rows, goLive };
}

// ---------- merge ----------
async function main() {
  const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : null;
  const seed = SEED.manual;

  let live = { rows: [], plansLive: null, promo: null, ocGo: null };
  if (!OFFLINE) {
    const [ogw, cl, dr, unc, exp, oc] = await Promise.all([
      fetchOpenGateway(), fetchCrowllm(), fetchDeeprelay(), fetchUncensored(), fetchExperiential(), fetchOpenCode(),
    ]);
    live.rows = [...ogw, ...cl.rows, ...dr, ...unc, ...exp, ...oc.rows];
    live.plansLive = cl.plansLive;
    live.promo = cl.promo;
    live.ocGo = oc.goLive;
  } else {
    log("offline mode: skip all fetches");
  }

  // merge: live rows win over previous; manual seed rows always present
  const prevRows = existing?.rows ?? [];
  const merged = new Map();
  for (const r of prevRows) merged.set(r.rowId, r);
  for (const r of live.rows) merged.set(r.rowId, r);

  // rows present in previous output but neither in live nor seed (e.g. first run): fine.
  // first run: seed nothing for html/api rows unless fetch failed AND no previous => hard error, never empty.
  const mustHave = ["opengateway-eco", "opengateway-ultrafast", "crowllm-discount", "crowllm-near-official", "crowllm-free", "deeprelay", "uncensored-fast", "experiential", "opencode-payg"];
  const missing = mustHave.filter((id) => !merged.has(id));
  if (missing.length) {
    if (existing && !OFFLINE) {
      warn(`缺少行 ${missing.join(", ")} 且无历史数据——以手工兜底常量填充（请尽快人工核实）`);
      // last-resort constants from DATA-SPEC 2026-12-03 snapshot, marked stale-manual
      const fallback = fallbackRows();
      for (const id of missing) if (fallback[id]) merged.set(id, fallback[id]);
    } else if (!existing) {
      const fallback = fallbackRows();
      for (const id of missing) if (fallback[id]) merged.set(id, fallback[id]);
      if (missing.length) warn(`首次生成缺少实时数据行 ${missing.join(", ")}，用 DATA-SPEC 快照兜底`);
    }
  }

  // manual rows
  for (const r of seed.rows) {
    merged.set(r.rowId, { ...r, source: "manual", sourceUrl: seed.providers.find((p) => p.id === r.providerId)?.sourceUrl, fetchedAt: seed.fetchedAt });
  }

  // perf overrides (人工校核层，覆盖自动抓取)
  for (const ov of seed.perfOverrides) {
    const row = merged.get(ov.rowId);
    if (!row) continue;
    if (row.perf) {
      row.perf = { ...row.perf, tps: ov.tps ?? row.perf.tps, ttftSec: ov.ttftSec ?? row.perf.ttftSec, successRate: ov.successRate ?? row.perf.successRate, source: `${ov.note ? ov.note + "；" : ""}${row.perf.source}`, measuredAt: ov.measuredAt };
    } else {
      row.perf = { tps: ov.tps, ttftSec: ov.ttftSec, successRate: ov.successRate ?? null, latencySec: null, source: ov.note ?? "人工核实", measuredAt: ov.measuredAt };
    }
  }

  // plans: crowllm live plans replace manual tiers when available
  const plans = JSON.parse(JSON.stringify(seed.plans));
  if (live.plansLive?.length) {
    const cl = plans.find((p) => p.id === "crowllm-subscription");
    if (cl) {
      cl.tiers = live.plansLive.map((t) => ({ id: t.id, name: t.name, monthlyFee: t.monthlyFee, credits: t.credits, multiplier: t.multiplier }));
      cl.tiersSource = "api-live";
    }
  }
  if (live.ocGo) {
    const og = plans.find((p) => p.id === "opencode-go");
    if (og) {
      const goT = og.tiers.find((t) => t.id === "go");
      const gpT = og.tiers.find((t) => t.id === "go-plus");
      if (goT) { goT.monthlyLimitUsd = live.ocGo.limitGo; goT.per5h = live.ocGo.relGo; }
      if (gpT) { gpT.monthlyLimitUsd = live.ocGo.limitGoPlus; gpT.per5h = live.ocGo.relGoPlus; }
      og.tiersSource = "html-live";
    }
  }
  const promo = live.promo ?? seed.crowllmPromo;

  const rows = [...merged.values()].sort((a, b) => {
    const order = ["deepseek-official", "bailian", "volcengine-ark", "siliconflow", "opengateway", "opencode", "deeprelay", "uncensoredlabs", "crowllm", "experiential"];
    return order.indexOf(a.providerId) - order.indexOf(b.providerId) || a.rowId.localeCompare(b.rowId);
  });

  const providers = seed.providers;
  const now = new Date().toISOString();
  const out = {
    generatedAt: now,
    cnyPerUsd: SEED.cnyPerUsd,
    cnySourceNote: SEED.cnySourceNote,
    providers,
    rows,
    plans,
    crowllmPromo: promo,
    experientialWaterfall: seed.experientialWaterfall,
    nonStandardWarnings: seed.nonStandardWarnings,
    meta: {
      refreshCapability: {
        opengateway: "auto-api", crowllm: "auto-api", deeprelay: "auto-html",
        uncensoredlabs: "auto-html", experiential: "auto-html",
        "deepseek-official": "manual", bailian: "manual", siliconflow: "manual", opencode: "auto-html", "volcengine-ark": "manual",
      },
      warnings,
    },
  };

  // validation: never write empty data
  const empty = rows.filter((r) => r.pricing == null);
  if (!rows.length || empty.length) {
    console.error("[fatal] 数据为空或存在无价格行，拒绝写出。rows:", rows.length, "empty:", empty.map((r) => r.rowId));
    process.exit(2);
  }
  writeFileSync(OUT, JSON.stringify(out, null, 2));
  writeFileSync(META, JSON.stringify({ generatedAt: now, warnings, rowsCount: rows.length, liveRowsCount: live.rows.length }, null, 2));
  console.log(`[ok] providers.json written: ${rows.length} rows (${live.rows.length} live), ${warnings.length} warnings`);
  if (!OFFLINE && !OFFLINE_OK && warnings.length) process.exitCode = 0; // warnings are non-fatal by design
}

// DATA-SPEC 2026-12-03 snapshot fallback, only used when live+previous both unavailable
function fallbackRows() {
  const ts = "2026-12-03T01:00:00Z";
  const mk = (o) => ({ fetchedAt: ts, fallback: true, ...o });
  return {
    "opengateway-eco": mk({ rowId: "opengateway-eco", providerId: "opengateway", modelName: "deepseek/deepseek-v4.1-flash-eco", variant: "Eco", currency: "USD", pricing: { kind: "constant", input: 0.030, cachedInput: 0.0006, output: 0.120 }, ecoDoubled: { input: 0.060, cachedInput: 0.0012, output: 0.240 }, pricingNote: "−90% 常时促销；>256K 总输入翻倍", maxOutput: 65536, contextWindow: 1000000, perf: null, perfNote: "吞吐/TTFT 未公开", notes: [], warnings: ["max_output 仅 64K（官方 384K）"], source: "manual-fallback", sourceUrl: "https://apis.opengateway.ai/v1/models" }),
    "opengateway-ultrafast": mk({ rowId: "opengateway-ultrafast", providerId: "opengateway", modelName: "deepseek/deepseek-v4.1-flash-ultrafast", variant: "UltraFast", currency: "USD", pricing: { kind: "time-window", note: "KST 分时段", schedule: { off70: { input: 0.09, cachedInput: 0.0018, output: 0.36 }, disc30: { input: 0.21, cachedInput: 0.0042, output: 0.84 }, disc50: { input: 0.15, cachedInput: 0.003, output: 0.60 } } }, maxOutput: 65536, perf: null, perfNote: "吞吐/TTFT 未公开", notes: [], warnings: ["max_output 仅 64K（官方 384K）"], source: "manual-fallback", sourceUrl: "https://apis.opengateway.ai/v1/models" }),
    "crowllm-discount": mk({ rowId: "crowllm-discount", providerId: "crowllm", modelName: "deepseek-ai/deepseek-v4.1-flash-1017", variant: "折扣渠道", currency: "USD", pricing: { kind: "constant", input: 0.0225, cachedInput: 0.00045, output: 0.090 }, perf: { tps: 128.9, ttftSec: 10.4, successRate: 94.09, latencySec: 18.4 }, notes: [], warnings: ["延迟高成功率低"], source: "manual-fallback", sourceUrl: "https://crowllm.com/api/pricing" }),
    "crowllm-near-official": mk({ rowId: "crowllm-near-official", providerId: "crowllm", modelName: "deepseek-v4.1-flash-1017", variant: "近官方渠道", currency: "USD", pricing: { kind: "constant", input: 0.075, cachedInput: 0.0015, output: 0.300 }, perf: { tps: 102.7, ttftSec: null, successRate: 96, latencySec: 11.5 }, notes: [], warnings: [], source: "manual-fallback", sourceUrl: "https://crowllm.com/api/pricing" }),
    "crowllm-free": mk({ rowId: "crowllm-free", providerId: "crowllm", modelName: "deepseek-v4.1-flash-1017:free", variant: ":free 免费版", currency: "USD", pricing: { kind: "constant", input: 0, cachedInput: 0, output: 0 }, perf: { tps: 31.6, ttftSec: null, successRate: 3.76, latencySec: 30.3 }, notes: [], warnings: ["成功率 3.8% 基本不可用"], source: "manual-fallback", sourceUrl: "https://crowllm.com/api/pricing" }),
    "deeprelay": mk({ rowId: "deeprelay", providerId: "deeprelay", modelName: "deeprelay/deepseek-v4.1-flash", variant: "PAYG 标准", currency: "USD", pricing: { kind: "time-window", note: "峰值 = UTC 01:00-04:00 + 06:00-10:00 工作日", buckets: { workdayDay: { input: 0.12, cachedInput: 0.0024, output: 0.48 }, workdayNight: { input: 0.06, cachedInput: 0.0012, output: 0.24 }, weekend: { input: 0.06, cachedInput: 0.0012, output: 0.24 } } }, perf: { tps: 226, ttftSec: 2.0, successRate: null, latencySec: null }, notes: ["唯一三源权重核验"], warnings: [], source: "manual-fallback", sourceUrl: "https://deeprelay.ai/models/deeprelay/deepseek-v4.1-flash" }),
    "uncensored-fast": mk({ rowId: "uncensored-fast", providerId: "uncensoredlabs", modelName: "deepseek-v4.1-flash-fast", variant: "fast", currency: "USD", pricing: { kind: "constant", input: 0.010, cachedInput: 0.002, output: 0.080 }, maxOutput: 262144, perf: { tps: 114.8, ttftSec: 1.1, successRate: 97.1, latencySec: null }, notes: [], warnings: ["价格低于成本线，权重未经第三方核验"], source: "manual-fallback", sourceUrl: "https://uncensoredlabs.dev/models/deepseek-v4.1-flash-fast" }),
    "opencode-payg": mk({ rowId: "opencode-payg", providerId: "opencode", modelName: "deepseek-v4.1-flash", variant: "PAYG（限时促销）", currency: "USD", pricing: { kind: "constant", input: 0.12, cachedInput: 0.0024, output: 0.48 }, pricingNote: "限时 60% off 促销：目录价 $0.30/$1.20 → 现价 $0.12/$0.48，缓存 $0.0024；不分峰谷；不限客户端", perf: null, perfNote: "官方网关无独立测速", notes: ["不限客户端"], warnings: ["限时 60% off 促销价——促销结束后成本 ×2.5"], source: "manual-fallback", sourceUrl: "https://console.opencode.ai/models" }),
    "experiential": mk({ rowId: "experiential", providerId: "experiential", modelName: "deepseek-v4.1-flash-1017", variant: "瀑布路由（目录价）", currency: "USD", pricing: { kind: "constant", input: 0.30, cachedInput: 0.006, output: 1.20 }, perf: { tps: 260, ttftSec: 0.627, successRate: 99.9, latencySec: null }, notes: ["每日额度内免费"], warnings: ["目录价含路由瀑布"], source: "manual-fallback", sourceUrl: "https://experientiallabs.ai/pricing" }),
  };
}

main().catch((e) => { console.error("[fatal]", e); process.exit(2); });
