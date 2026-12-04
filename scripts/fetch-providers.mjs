#!/usr/bin/env node
// fetch-providers.mjs — 构建/刷新 data/providers.json
// 数据源分级：公开 API（opengateway/crowllm）实时拉取；HTML（deeprelay/uncensoredlabs/experiential）容错解析；
// 手工段（official/bailian/siliconflow + 套餐规则 + perf override）来自 data/manual/seed.json。
// 铁律：任何解析失败都保留既有数据 + warning，绝不输出空数据。
// 用法：node scripts/fetch-providers.mjs [--offline-ok] [--offline] [--verbose]

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "data", "providers.json");
const META = path.join(ROOT, "data", "meta.json");
const SEED = JSON.parse(readFileSync(path.join(ROOT, "data", "manual", "seed.json"), "utf8"));

const args = new Set(process.argv.slice(2));
const OFFLINE_OK = args.has("--offline-ok");
const OFFLINE = args.has("--offline");
const VERBOSE = args.has("--verbose");
// --only=openkodo,opendesign：只刷新指定源，其余源沿用 data/providers.json 既有数据（不引入无关上游漂移）
const ONLY = (process.argv.slice(2).find((a) => a.startsWith("--only="))?.slice(7) ?? "").split(",").filter(Boolean);
const ALL_SOURCES = ["opengateway", "crowllm", "deeprelay", "uncensoredlabs", "experiential", "opencode", "openkodo", "opendesign"];
const want = (id) => ONLY.length === 0 || ONLY.includes(id);
// 本次实际抓取的源（offline 模式下一个都没有）——未抓取的源一律沿用 data/providers.json 既有数据
const FETCHED = new Set(OFFLINE ? [] : (ONLY.length ? ONLY : ALL_SOURCES));
const PLAN_SOURCE = { "crowllm-subscription": "crowllm", "opencode-go": "opencode", "openkodo-plans": "openkodo", "opendesign-go": "opendesign" };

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
      { name: "deepseek-ai/deepseek-v4.1-flash-1017", rowId: "crowllm-discount", variant: "折扣渠道", warn: null, unstable: true },
      { name: "deepseek-v4.1-flash-1017", rowId: "crowllm-near-official", variant: "近官方渠道", warn: null },
      { name: "deepseek-v4.1-flash-1017:free", rowId: "crowllm-free", variant: ":free 免费版", warn: "成功率 ~3.8%，基本不可用" },
    ];
    for (const w of wanted) {
      const r = (pricing?.data ?? []).find((x) => x.model_name === w.name);
      if (!r) { warn(`crowllm pricing 未找到 ${w.name}`); continue; }
      const price = quotaToUsdPerMillion(r.model_ratio, r.completion_ratio, r.cache_ratio);
      const pm = perfByModel[w.name];
      const rowWarnings = [];
      if (w.unstable) {
        // 2026-12-04 实时核价：completion_ratio 单日 4→60（输出价 $0.006→$0.09/M，15 倍跳变）
        const costLineMultiple = price.input > 0 ? Math.round(0.3 / price.input) : null;
        rowWarnings.push(
          `延迟高（avg latency ~${pm?.avg_latency_ms ? round6(pm.avg_latency_ms / 1000) : "?"}s、TTFT ~${pm?.avg_ttft_ms ? round6(pm.avg_ttft_ms / 1000) : "?"}s）成功率 ~${pm?.success_rate ?? "?"}%`,
          "⚠️ 价格结构不稳定：2026-12-04 上游 completion_ratio 单日 4→60（输出价 $0.006→$0.09/M，15 倍跳变）——价格随时可能重置；订阅/预算规划不要以此为基准",
          `价格远低于成本线：输入 $${price.input}/M = 官方 $0.30/M 的 1/${costLineMultiple ?? "?"}；权重真实性未经第三方核验`,
        );
      } else if (w.warn) {
        rowWarnings.push(w.warn);
      }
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
        warnings: rowWarnings,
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

// ---------- 7) OpenKodo: public JSON（/api/public/plans + /api/public/models） ----------
// 口径（DATA-SPEC §12）：API 的 offpeak_* = 标准时段价，input_price_micros_per_mtok 等 base 字段 = 高峰价（标准时段翻倍）。
// 峰时起止官方未公布 → 行价用高峰（保守），standardRates 存标准时段供明细给区间。
const microsToUsd = (v) => round6((Number(v) || 0) / 1e6);

function openkodoRates(m) {
  const base = {
    input: microsToUsd(m.input_price_micros_per_mtok),
    cachedInput: microsToUsd(m.cached_input_price_micros_per_mtok),
    output: microsToUsd(m.output_price_micros_per_mtok),
  };
  const off = {
    input: microsToUsd(m.offpeak_input_price_micros_per_mtok),
    cachedInput: microsToUsd(m.offpeak_cached_input_price_micros_per_mtok),
    output: microsToUsd(m.offpeak_output_price_micros_per_mtok),
  };
  const hasOff = off.input > 0 && off.output > 0;
  const standard = hasOff ? off : base;
  // 高峰：优先用 base（当 base 高于标准时段）；否则按“高峰三项翻倍”推导并标注
  const peak = base.input > standard.input
    ? base
    : { input: round6(standard.input * 2), cachedInput: round6((standard.cachedInput ?? standard.input) * 2), output: round6(standard.output * 2) };
  const peakDerived = !(base.input > standard.input);
  return { standard, peak, peakDerived };
}

// DATA-SPEC §12 快照（2026-12-04 核价）——仅用于与实时值对账告警，不覆盖实时值
const OPENKODO_SPEC = {
  "deepseek-v4.1-flash-1017": { standard: { input: 0.15, cachedInput: 0.003, output: 0.6 }, peak: { input: 0.3, cachedInput: 0.006, output: 1.2 } },
  "deepseek-v4.1-flash-economy": { standard: { input: 0.12, cachedInput: 0.0024, output: 0.48 }, peak: { input: 0.24, cachedInput: 0.0048, output: 0.96 } },
};

async function fetchOpenKodo() {
  const rows = [];
  let planLive = null;
  try {
    const [plansJson, modelsJson] = await Promise.all([
      fetchJson("https://openkodo.dev/api/public/plans"),
      fetchJson("https://openkodo.dev/api/public/models"),
    ]);
    const models = modelsJson?.models ?? modelsJson;
    if (!Array.isArray(models)) throw new Error("models 字段不是数组（接口结构可能变了）");
    const byCode = (c) => models.find((m) => m.code === c);
    const m1017 = byCode("deepseek-v4.1-flash-1017");
    const mEco = byCode("deepseek-v4.1-flash-economy");
    if (!m1017 || !mEco) throw new Error("deepseek v4.1 flash 变体未找到（接口结构可能变了）");
    const now = new Date().toISOString();

    for (const [m, rowId, variant, extraNotes] of [
      [m1017, "openkodo-payg-1017", "钱包 PAYG（高峰保守口径）", ["Go/Pro 套餐内可用；Pro 另增 Claude Opus 5.5 / Sonnet 5.5 与优先路由"]],
      [mEco, "openkodo-payg-eco", "Eco 钱包 PAYG（高峰保守口径）", ["与 1017 同权重、生成速度略慢", "⚠️ 钱包价低 20%，但套餐积分消耗约为 1017 的 1.92 倍（由官网估算器示例反推）"]],
    ]) {
      const { standard, peak, peakDerived } = openkodoRates(m);
      const spec = OPENKODO_SPEC[m.code];
      if (spec) {
        for (const k of ["input", "cachedInput", "output"]) {
          if (Math.abs(standard[k] - spec.standard[k]) > 1e-6) warn(`openkodo ${m.code} 标准时段 ${k} 实时值 $${standard[k]} 与 DATA-SPEC §12 快照 $${spec.standard[k]} 不一致（以实时值为准，请人工复核）`);
          if (Math.abs(peak[k] - spec.peak[k]) > 1e-6) warn(`openkodo ${m.code} 高峰 ${k} 实时值 $${peak[k]} 与 DATA-SPEC §12 快照 $${spec.peak[k]} 不一致（以实时值为准，请人工复核）`);
        }
      }
      rows.push({
        rowId,
        providerId: "openkodo",
        modelName: m.code,
        variant,
        currency: "USD",
        pricing: { kind: "constant", input: peak.input, cachedInput: peak.cachedInput, output: peak.output },
        standardRates: standard,
        pricingNote: `标准时段 $${standard.input}/$${standard.cachedInput}/$${standard.output}（未命中/缓存/输出）；高峰三项翻倍 $${peak.input}/$${peak.cachedInput}/$${peak.output}${peakDerived ? "（base 未高于标准时段，按翻倍推导）" : ""}。峰时起止时段官方未公布——本站按保守口径（全高峰）计费，明细给区间`,
        contextWindow: m.context_window,
        maxOutput: m.max_output,
        perf: null,
        perfNote: "未公开吞吐/TTFT",
        notes: [
          ...extraNotes,
          "月池耗尽后先扣剩余赠额，再按有效目录价 1:1 扣钱包；月余到期清零",
          "短窗（5h/7天）先触顶返回 429，可用余额全空返回 402",
        ],
        warnings: ["峰时起止时段官方未公布——按全高峰保守计费，实际可能更低", "未核实未缓存输入 TPM 保证；是否限制自动化批量用途未核实"],
        source: "api",
        sourceUrl: "https://openkodo.dev/api/public/models",
        fetchedAt: now,
      });
    }

    const plans = Array.isArray(plansJson?.plans) ? plansJson.plans : [];
    if (!plans.length) throw new Error("plans 字段为空（接口结构可能变了）");
    const tiers = plans.map((p) => ({
      id: p.code,
      name: p.name?.en ?? p.code,
      monthlyFee: round6(p.price_cents / 100),
      annualFee: round6(p.annual_price_cents / 100),
      creditsPerMonth: round6(p.included_credits_micros / 1e6),
      creditsPer7d: round6(p.credits_per_week_micros / 1e6),
      creditsPer5h: round6(p.credits_per_5h_micros / 1e6),
      rpm: p.requests_per_minute,
      concurrency: p.max_concurrency,
      apiKeys: p.max_api_keys,
      comingSoon: p.coming_soon === true,
      ...(p.coming_soon ? { note: "即将上线（未开售，不进排名）" } : {}),
    }));
    const req = plansJson?.model_requests?.go ?? {};
    const r1017 = req["deepseek-v4.1-flash-1017"]?.monthly;
    const rEco = req["deepseek-v4.1-flash-economy"]?.monthly;
    planLive = {
      tiers,
      ecoCreditMultiplier: r1017 && rEco ? round6(r1017 / rEco) : null,
      modelRequests: {
        go: { flash1017: req["deepseek-v4.1-flash-1017"] ?? null, eco: req["deepseek-v4.1-flash-economy"] ?? null },
      },
      fetchedAt: now,
    };
    if (planLive.ecoCreditMultiplier != null && Math.abs(planLive.ecoCreditMultiplier - 1.92) > 0.02) {
      warn(`openkodo Eco 套餐积分倍率实时值 ${planLive.ecoCreditMultiplier}× 与 DATA-SPEC §12 的 1.92× 不一致（以实时值为准）`);
    }
    log("openkodo rows:", rows.length, "tiers:", tiers.length, "ecoCreditMultiplier:", planLive.ecoCreditMultiplier);
  } catch (e) {
    warn(`openkodo API 拉取失败：${e.message}（保留既有数据）`);
  }
  return { rows, planLive };
}

// ---------- 8) OpenDesign: HTML 解析（定价页 + 两个模型页） ----------
// 定价页在活动期由 JS 把 <template id="bf-pricing-content"> 换进定价区；解析器同时兼容两种 DOM：
// 优先解析常规卡片（data-tier + data-regular-price + data-total-credits + concurrency-count），找不到时回退到 template 内卡片。
const OD_TIERS = ["go", "plus", "pro", "max"];
// DATA-SPEC §13（2026-12-04 更新为两套口径）：常规版四档统一 7 折；黑五活动期 Pro 6 折 / Max 5 折
const OD_YEARLY_SPEC_REGULAR = { go: 84, plus: 168, pro: 840, max: 1680 };
const OD_YEARLY_SPEC_CAMPAIGN = { go: 84, plus: 168, pro: 720, max: 1200 };

function parseDpuCells(chunk) {
  const vals = [...chunk.matchAll(/data-usage-value="([a-z]+)"[^>]*>\s*([^<]*)/g)].map((m) => [m[1], m[2].trim()]);
  const requests = {}, caps = {};
  for (const [tier, raw] of vals) {
    const n = Number(String(raw).replace(/[$,\s]/g, ""));
    if (!Number.isFinite(n)) continue;
    if (tier in requests) caps[tier] = n; else requests[tier] = n;
  }
  return { requests, caps };
}

function parseOpenDesignPricing(html) {
  const tplStart = html.indexOf('<template id="bf-pricing-content"');
  const tplEnd = tplStart >= 0 ? html.indexOf("</template>", tplStart) : -1;
  const hasTemplate = tplStart >= 0 && tplEnd > tplStart;
  const regular = hasTemplate ? html.slice(0, tplStart) : html;
  const template = hasTemplate ? html.slice(tplStart, tplEnd) : "";

  const parseCards = (src, isRegular) => {
    const out = {};
    for (const tier of OD_TIERS) {
      const m = src.match(new RegExp(`<article[^>]*data-tier="${tier}"[\\s\\S]*?</article>`));
      if (!m) continue;
      const card = m[0];
      const txt = stripHtml(card);
      const regularPrice = card.match(/data-regular-price="([\d.]+)"/)?.[1];
      const introPrice = card.match(/data-intro-price="([\d.]+)"/)?.[1];
      const totalCredits = card.match(/data-total-credits="([\d.]+)"/)?.[1];
      const concurrency = card.match(/class="concurrency-count"[^>]*>\s*([\d,]+)/)?.[1];
      const coding = txt.match(/Coding Plan[^$]{0,12}\$(\d[\d,]*)/)?.[1];
      const flagship = txt.match(/旗舰模型[^$]{0,6}\$(\d[\d,]*)/)?.[1];
      // 促销派生字段：首年总价（常规卡「按年计费 · $84/年」/ 黑五卡「首年 $84」）
      const yearlyFirst = txt.match(/(?:按年计费\s*[·•]\s*|首年\s*)\$(\d[\d,]*)/)?.[1];
      if (!regularPrice || !totalCredits) continue;
      out[tier] = {
        monthlyFee: Number(regularPrice),
        introMonthlyFee: introPrice ? Number(introPrice) : null,
        yearlyFirstYear: yearlyFirst ? Number(yearlyFirst.replace(/,/g, "")) : null,
        // 标准年价（常规 7 折口径）**只从常规版 DOM 取**——黑五 template 里的首年价是活动期 promo，绝不能进年价列
        yearlyStandard: isRegular && yearlyFirst ? Number(yearlyFirst.replace(/,/g, "")) : null,
        totalCreditsUsd: Number(totalCredits),
        codingCreditsUsd: coding ? Number(coding.replace(/,/g, "")) : null,
        flagshipCreditsUsd: flagship ? Number(flagship.replace(/,/g, "")) : null,
        concurrency: concurrency ? Number(concurrency.replace(/,/g, "")) : null,
      };
    }
    return out;
  };

  let variant = "regular";
  let cards = parseCards(regular, true);
  if (Object.keys(cards).length < OD_TIERS.length && template) {
    const tplCards = parseCards(template, false);
    if (Object.keys(tplCards).length > Object.keys(cards).length) { cards = tplCards; variant = "bf-template"; }
  }
  if (Object.keys(cards).length < OD_TIERS.length) {
    throw new Error(`定价卡片未解析全（只拿到 ${Object.keys(cards).join("/")}；页面结构可能变了）`);
  }

  // 每模型每月「使用额度」上限表（dpu 表，常规 DOM）
  const modelCaps = {};
  const rowSlice = (marker) => {
    const s = html.indexOf(marker);
    if (s < 0) return null;
    const next = html.indexOf('class="dpu-row', s + marker.length);
    return html.slice(s, next > 0 ? next : s + 8000);
  };
  const flashChunk = rowSlice('data-usage-model="deepseek-v4-1-flash:regular"');
  if (flashChunk) modelCaps.flash = parseDpuCells(flashChunk).caps;
  const ecoChunk = rowSlice("data-eco-usage-row");
  if (ecoChunk) modelCaps.eco = parseDpuCells(ecoChunk).caps;

  const campaign = {
    startAt: html.match(/data-campaign-start-at="([^"]+)"/)?.[1] ?? null,
    endAt: html.match(/data-campaign-end-at="([^"]+)"/)?.[1] ?? null,
    bfActive: /data-bf-active="1"/.test(html),
    hasTemplate,
  };
  return { cards, modelCaps, campaign, variant };
}

async function fetchOpenDesign() {
  const rows = [];
  let planLive = null;
  const now = new Date().toISOString();
  try {
    const html = await curlText("https://open-design.ai/zh/pricing/", 60000);
    const { cards, modelCaps, campaign, variant } = parseOpenDesignPricing(html);
    planLive = { cards, modelCaps, campaign, variant, fetchedAt: now, sourceUrl: "https://open-design.ai/zh/pricing/" };
    if (variant === "bf-template") warn("opendesign 定价页常规卡片缺失，已回退解析黑五 template DOM（并发数等字段沿用人工核实值）");
    for (const tier of OD_TIERS) {
      const liveYearly = cards[tier]?.yearlyFirstYear;
      if (liveYearly == null) continue;
      const regular = OD_YEARLY_SPEC_REGULAR[tier];
      const campaign = OD_YEARLY_SPEC_CAMPAIGN[tier];
      if (liveYearly !== regular && liveYearly !== campaign) {
        warn(`opendesign ${tier} 年付首年价实时值 $${liveYearly}/年 与 DATA-SPEC §13 的常规口径 $${regular}/年（及黑五活动期口径 $${campaign}/年）均不一致——该字段仅作 promo 备注，不参与任何 lane、断言与套餐表年价列（以实时值为准，请人工复核）`);
      }
    }
    if (campaign.hasTemplate && campaign.bfActive) {
      log("opendesign 页面处于活动期（template + data-bf-active=1），已按常规价解析");
    }
  } catch (e) {
    warn(`opendesign 定价页 HTML 解析失败：${e.message}（保留既有数据）`);
  }
  // Flash 模型页：高峰价 + 闲时价
  try {
    const txt = stripHtml(await curlText("https://go.open-design.ai/zh/models/deepseek-v4-1-flash/", 60000));
    const mIO = txt.match(/输入\s*\/\s*输出单价\s*\$([\d.]+)\s*\/\s*\$([\d.]+)\s*\$([\d.]+)\s*\/\s*\$([\d.]+)/);
    const mCache = txt.match(/缓存读取\s*\$([\d.]+)\s*\$([\d.]+)/);
    const mOff = txt.match(/闲时美元单价再降\s*(\d+)%\s*[：:]\s*官方原价\s*\$([\d.]+)\s*\/\s*\$([\d.]+)\s*[（(]\s*折后\s*\$([\d.]+)\s*\/\s*\$([\d.]+)/);
    if (!mIO || !mCache) throw new Error("Flash 模型页价格锚点未命中（页面结构可能变了）");
    const peak = { input: Number(mIO[3]), cachedInput: Number(mCache[2]), output: Number(mIO[4]) };
    const off = mOff
      ? { input: Number(mOff[4]), cachedInput: round6(peak.cachedInput * (1 - Number(mOff[1]) / 100)), output: Number(mOff[5]), offpeakListed: true, offpeakPct: Number(mOff[1]) }
      : { input: round6(peak.input / 2), cachedInput: round6(peak.cachedInput / 2), output: round6(peak.output / 2), offpeakListed: false, offpeakPct: 50 };
    rows.push({
      rowId: "opendesign-flash-peak",
      providerId: "opendesign",
      modelName: "deepseek-v4.1-flash",
      variant: "钱包 PAYG · 高峰",
      currency: "USD",
      pricing: { kind: "constant", input: peak.input, cachedInput: peak.cachedInput, output: peak.output },
      standardRates: { input: off.input, cachedInput: off.cachedInput, output: off.output },
      pricingNote: `官方原价 $${mIO[1]}/$${mCache[1]}/$${mIO[2]} 的 78% off；闲时再降 ${off.offpeakPct}%（见「Flash 闲时」lane）。峰/闲时起止时段页面未公布`,
      perf: null,
      perfNote: "未公开吞吐/TTFT",
      notes: ["全上下文统一费率，无长上下文加价", "钱包余额永不过期", "多路由故障转移 + 锁定公开单价 + ZDR"],
      warnings: ["峰/闲时起止时段页面未公布——高峰/闲时拆成两条独立 lane，不做时间加权"],
      source: "html",
      sourceUrl: "https://go.open-design.ai/zh/models/deepseek-v4-1-flash/",
      fetchedAt: now,
    });
    rows.push({
      rowId: "opendesign-flash-offpeak",
      providerId: "opendesign",
      modelName: "deepseek-v4.1-flash",
      variant: "钱包 PAYG · 闲时",
      currency: "USD",
      pricing: { kind: "constant", input: off.input, cachedInput: off.cachedInput, output: off.output },
      pricingNote: `闲时 = 高峰价再降 ${off.offpeakPct}%；闲时起止时段页面未公布`,
      perf: null,
      perfNote: "未公开吞吐/TTFT",
      notes: ["钱包余额永不过期"],
      warnings: [
        off.offpeakListed
          ? `缓存闲时价页面未列——按高峰缓存价同比例降 ${off.offpeakPct}% 推断 $${off.cachedInput}（未确认）`
          : "闲时价未在页面列出——按高峰价减半推断（未确认）",
        "闲时起止时段页面未公布——实际能否全程落在闲时未知",
      ],
      source: "html",
      sourceUrl: "https://go.open-design.ai/zh/models/deepseek-v4-1-flash/",
      fetchedAt: now,
    });
    log("opendesign flash peak:", peak, "offpeak:", off);
  } catch (e) {
    warn(`opendesign Flash 模型页 HTML 解析失败：${e.message}（保留既有数据）`);
  }
  // Eco 模型页：官方原价零折扣
  try {
    const txt = stripHtml(await curlText("https://go.open-design.ai/zh/models/deepseek-v4-1-flash-eco/", 60000));
    const mIO = txt.match(/输入\s*\/\s*输出单价\s*\$([\d.]+)\s*\/\s*\$([\d.]+)/);
    const mCache = txt.match(/缓存读取\s*\$([\d.]+)/);
    if (!mIO || !mCache) throw new Error("Eco 模型页价格锚点未命中（页面结构可能变了）");
    const rates = { input: Number(mIO[1]), cachedInput: Number(mCache[1]), output: Number(mIO[2]) };
    const zeroDiscount = /官方原价/.test(txt);
    rows.push({
      rowId: "opendesign-eco-wallet",
      providerId: "opendesign",
      modelName: "deepseek-v4.1-flash-eco",
      variant: "Eco 钱包 PAYG（官方原价）",
      currency: "USD",
      pricing: { kind: "constant", input: rates.input, cachedInput: rates.cachedInput, output: rates.output },
      pricingNote: "Eco 钱包按官方原价计费，零折扣；全上下文统一费率",
      perf: null,
      perfNote: "未公开吞吐/TTFT",
      notes: ["钱包余额永不过期", "Eco 套餐倍率 0.27×——是唯一能吃满整池 Coding 额度的 DeepSeek 变体"],
      warnings: [
        "Eco 钱包零折扣（= 官方目录价 $0.30/$0.006/$1.20）——全场最贵的 DeepSeek 之一，Flash 钱包高峰价只有它的 22%",
        ...(zeroDiscount ? [] : ["页面未出现「官方原价」字样——请人工复核是否已开始打折"]),
      ],
      source: "html",
      sourceUrl: "https://go.open-design.ai/zh/models/deepseek-v4-1-flash-eco/",
      fetchedAt: now,
    });
    log("opendesign eco wallet:", rates);
  } catch (e) {
    warn(`opendesign Eco 模型页 HTML 解析失败：${e.message}（保留既有数据）`);
  }
  return { rows, planLive };
}

// ---------- merge ----------
// 促销派生字段（历史缺陷模式：过期促销价残留，见第三轮百炼 Token Plan 新客价）
// 抓取源未提供时必须**清空**，而不是保留 seed 旧值——否则活动结束后套餐表会一直挂着过期促销价。
export const OPENDESIGN_PROMO_FIELDS = ["introMonthlyFee", "yearlyFirstYear"];

export function applyOpenDesignLive(plan, live) {
  for (const tier of plan.tiers) {
    const c = live.cards?.[tier.id];
    // 促销字段：无条件覆盖（含 null）——源没给就是没有
    for (const f of OPENDESIGN_PROMO_FIELDS) tier[f] = c?.[f] ?? null;
    // 标准年价（常规 7 折）：只接受常规版解析值；源未提供时保留 seed 的常规口径（标准价、非 promo）
    if (c?.yearlyStandard != null) tier.yearlyStandard = c.yearlyStandard;
    if (!c) continue;
    tier.monthlyFee = c.monthlyFee;
    tier.totalCreditsUsd = c.totalCreditsUsd;
    if (c.codingCreditsUsd != null) tier.codingCreditsUsd = c.codingCreditsUsd;
    if (c.flagshipCreditsUsd != null) tier.flagshipCreditsUsd = c.flagshipCreditsUsd;
    if (c.concurrency != null) tier.concurrency = c.concurrency;
  }
  const caps = live.modelCaps ?? {};
  if (caps.flash && caps.eco) {
    plan.modelCapsUsd = { ...(plan.modelCapsUsd ?? {}), flash: caps.flash, eco: caps.eco };
  }
  // campaign 派生字段：页面不再声明活动期时必须删除（不能留旧的活动窗口）
  if (plan.rules && "campaignWindow" in plan.rules) delete plan.rules.campaignWindow;
  if (live.campaign?.startAt && live.campaign?.endAt) {
    plan.rules = {
      ...plan.rules,
      campaignWindow: `页面实时声明活动期：${live.campaign.startAt} 至 ${live.campaign.endAt}（data-campaign-start-at/end-at）；活动权益不建模为免费容量`,
    };
  }
  plan.tiersSource = live.variant === "bf-template" ? "html-live(bf-template)" : "html-live";
  if (live.fetchedAt) plan.fetchedAt = live.fetchedAt;
  return plan;
}

async function main() {
  const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : null;
  const seed = SEED.manual;

  let live = { rows: [], plansLive: null, promo: null, ocGo: null, okPlan: null, odPlan: null };
  if (!OFFLINE) {
    const [ogw, cl, dr, unc, exp, oc, ok, od] = await Promise.all([
      want("opengateway") ? fetchOpenGateway() : [],
      want("crowllm") ? fetchCrowllm() : { rows: [], plansLive: null, promo: null },
      want("deeprelay") ? fetchDeeprelay() : [],
      want("uncensoredlabs") ? fetchUncensored() : [],
      want("experiential") ? fetchExperiential() : [],
      want("opencode") ? fetchOpenCode() : { rows: [], goLive: null },
      want("openkodo") ? fetchOpenKodo() : { rows: [], planLive: null },
      want("opendesign") ? fetchOpenDesign() : { rows: [], planLive: null },
    ]);
    live.rows = [...ogw, ...cl.rows, ...dr, ...unc, ...exp, ...oc.rows, ...ok.rows, ...od.rows];
    live.plansLive = cl.plansLive;
    live.promo = cl.promo;
    live.ocGo = oc.goLive;
    live.okPlan = ok.planLive;
    live.odPlan = od.planLive;
    if (ONLY.length) log("scoped refresh:", ONLY.join(","));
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
  const mustHave = ["opengateway-eco", "opengateway-ultrafast", "crowllm-discount", "crowllm-near-official", "crowllm-free", "deeprelay", "uncensored-fast", "experiential", "opencode-payg", "openkodo-payg-1017", "openkodo-payg-eco", "opendesign-flash-peak", "opendesign-flash-offpeak", "opendesign-eco-wallet"];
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
      // 幂等：定向刷新沿用旧行时，人工校核备注可能已在 source 里，避免重复拼接
      const baseSource = row.perf.source ?? "";
      const source = ov.note && !baseSource.includes(ov.note) ? `${ov.note}；${baseSource}` : baseSource;
      row.perf = { ...row.perf, tps: ov.tps ?? row.perf.tps, ttftSec: ov.ttftSec ?? row.perf.ttftSec, successRate: ov.successRate ?? row.perf.successRate, source, measuredAt: ov.measuredAt };
    } else {
      row.perf = { tps: ov.tps, ttftSec: ov.ttftSec, successRate: ov.successRate ?? null, latencySec: null, source: ov.note ?? "人工核实", measuredAt: ov.measuredAt };
    }
  }

  // plans: crowllm live plans replace manual tiers when available
  const plans = JSON.parse(JSON.stringify(seed.plans));
  // 未抓到实时数据的源（--only 未包含 / --offline / **本次抓取失败**）：沿用既有 providers.json 里的套餐对象，
  // 保留 api-live/html-live 标记、实时档位与派生字段（如 OpenKodo 的 Eco 积分倍率、OpenDesign 的活动窗口）
  const hasLive = {
    "crowllm-subscription": () => !!live.plansLive?.length,
    "opencode-go": () => !!live.ocGo,
    "openkodo-plans": () => !!live.okPlan?.tiers?.length,
    "opendesign-go": () => !!live.odPlan?.cards,
  };
  for (const p of plans) {
    const src = PLAN_SOURCE[p.id];
    const liveOk = hasLive[p.id] ? hasLive[p.id]() : false;
    if (src && !(FETCHED.has(src) && liveOk)) {
      const prev = existing?.plans?.find((x) => x.id === p.id);
      if (prev) Object.assign(p, JSON.parse(JSON.stringify(prev)));
    }
  }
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
  // openkodo 套餐：公开 JSON 实时覆盖档位（积分/窗口/RPM/并发/是否开售）
  if (live.okPlan?.tiers?.length) {
    const okp = plans.find((p) => p.id === "openkodo-plans");
    if (okp) {
      okp.tiers = live.okPlan.tiers;
      okp.tiersSource = "api-live";
      okp.fetchedAt = live.okPlan.fetchedAt;
      if (live.okPlan.ecoCreditMultiplier != null) okp.ecoCreditMultiplier = live.okPlan.ecoCreditMultiplier;
      okp.rules = {
        ...okp.rules,
        liveModelRequests: `API 实时返回（Go 档官网估算器示例）：1017 ${live.okPlan.modelRequests.go.flash1017?.monthly ?? "?"} 请求/月、5h ${live.okPlan.modelRequests.go.flash1017?.five_hour ?? "?"}；Eco ${live.okPlan.modelRequests.go.eco?.monthly ?? "?"} 请求/月、5h ${live.okPlan.modelRequests.go.eco?.five_hour ?? "?"} → Eco 每请求积分消耗为 1017 的 ${live.okPlan.ecoCreditMultiplier ?? "?"} 倍`,
      };
    }
  }
  // opendesign 套餐：定价页 HTML 实时覆盖价格/额度/并发/每模型月度上限（7天窗、倍率等页面未列的字段沿用人工核实值）
  if (live.odPlan?.cards) {
    const odp = plans.find((p) => p.id === "opendesign-go");
    if (odp) {
      applyOpenDesignLive(odp, live.odPlan);
      const caps = live.odPlan.modelCaps ?? {};
      if (!(caps.flash && caps.eco)) {
        warn("opendesign 每模型月度使用额度表（dpu）未解析到 flash/eco——沿用人工核实值");
      }
    }
  }
  const promo = live.promo ?? (FETCHED.has("crowllm") ? null : existing?.crowllmPromo) ?? seed.crowllmPromo;

  const rows = [...merged.values()].sort((a, b) => {
    const order = ["deepseek-official", "bailian", "volcengine-ark", "siliconflow", "opengateway", "opencode", "openkodo", "opendesign", "deeprelay", "uncensoredlabs", "crowllm", "experiential"];
    return order.indexOf(a.providerId) - order.indexOf(b.providerId) || a.rowId.localeCompare(b.rowId);
  });

  // 未抓取的源：保留其历史告警（避免静默丢失）
  if (existing?.meta?.warnings?.length) {
    const kept = existing.meta.warnings.filter((w) => ALL_SOURCES.every((id) => !FETCHED.has(id) || !w.toLowerCase().includes(id)));
    for (const w of kept) if (!warnings.includes(w)) warnings.unshift(w);
  }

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
        openkodo: "auto-api", opendesign: "auto-html",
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
    "crowllm-discount": mk({ rowId: "crowllm-discount", providerId: "crowllm", modelName: "deepseek-ai/deepseek-v4.1-flash-1017", variant: "折扣渠道", currency: "USD", pricing: { kind: "constant", input: 0.0015, cachedInput: 0.0003, output: 0.09 }, perf: { tps: 71.66, ttftSec: 8.895, successRate: 97.49, latencySec: 16.1 }, notes: [], warnings: ["延迟高（avg latency ~16.1s、TTFT ~8.9s）成功率 ~97.49%", "⚠️ 价格结构不稳定：2026-12-04 上游 completion_ratio 单日 4→60（输出价 $0.006→$0.09/M，15 倍跳变）——价格随时可能重置；订阅/预算规划不要以此为基准", "价格远低于成本线：输入 $0.0015/M = 官方 $0.30/M 的 1/200；权重真实性未经第三方核验"], source: "manual-fallback", sourceUrl: "https://crowllm.com/api/pricing" }),
    "crowllm-near-official": mk({ rowId: "crowllm-near-official", providerId: "crowllm", modelName: "deepseek-v4.1-flash-1017", variant: "近官方渠道", currency: "USD", pricing: { kind: "constant", input: 0.075, cachedInput: 0.0015, output: 0.300 }, perf: { tps: 102.7, ttftSec: null, successRate: 96, latencySec: 11.5 }, notes: [], warnings: [], source: "manual-fallback", sourceUrl: "https://crowllm.com/api/pricing" }),
    "crowllm-free": mk({ rowId: "crowllm-free", providerId: "crowllm", modelName: "deepseek-v4.1-flash-1017:free", variant: ":free 免费版", currency: "USD", pricing: { kind: "constant", input: 0, cachedInput: 0, output: 0 }, perf: { tps: 31.6, ttftSec: null, successRate: 3.76, latencySec: 30.3 }, notes: [], warnings: ["成功率 3.8% 基本不可用"], source: "manual-fallback", sourceUrl: "https://crowllm.com/api/pricing" }),
    "deeprelay": mk({ rowId: "deeprelay", providerId: "deeprelay", modelName: "deeprelay/deepseek-v4.1-flash", variant: "PAYG 标准", currency: "USD", pricing: { kind: "time-window", note: "峰值 = UTC 01:00-04:00 + 06:00-10:00 工作日", buckets: { workdayDay: { input: 0.12, cachedInput: 0.0024, output: 0.48 }, workdayNight: { input: 0.06, cachedInput: 0.0012, output: 0.24 }, weekend: { input: 0.06, cachedInput: 0.0012, output: 0.24 } } }, perf: { tps: 226, ttftSec: 2.0, successRate: null, latencySec: null }, notes: ["唯一三源权重核验"], warnings: [], source: "manual-fallback", sourceUrl: "https://deeprelay.ai/models/deeprelay/deepseek-v4.1-flash" }),
    "uncensored-fast": mk({ rowId: "uncensored-fast", providerId: "uncensoredlabs", modelName: "deepseek-v4.1-flash-fast", variant: "fast", currency: "USD", pricing: { kind: "constant", input: 0.010, cachedInput: 0.002, output: 0.080 }, maxOutput: 262144, perf: { tps: 114.8, ttftSec: 1.1, successRate: 97.1, latencySec: null }, notes: [], warnings: ["价格低于成本线，权重未经第三方核验"], source: "manual-fallback", sourceUrl: "https://uncensoredlabs.dev/models/deepseek-v4.1-flash-fast" }),
    "opencode-payg": mk({ rowId: "opencode-payg", providerId: "opencode", modelName: "deepseek-v4.1-flash", variant: "PAYG（限时促销）", currency: "USD", pricing: { kind: "constant", input: 0.12, cachedInput: 0.0024, output: 0.48 }, pricingNote: "限时 60% off 促销：目录价 $0.30/$1.20 → 现价 $0.12/$0.48，缓存 $0.0024；不分峰谷；不限客户端", perf: null, perfNote: "官方网关无独立测速", notes: ["不限客户端"], warnings: ["限时 60% off 促销价——促销结束后成本 ×2.5"], source: "manual-fallback", sourceUrl: "https://console.opencode.ai/models" }),
    "experiential": mk({ rowId: "experiential", providerId: "experiential", modelName: "deepseek-v4.1-flash-1017", variant: "瀑布路由（目录价）", currency: "USD", pricing: { kind: "constant", input: 0.30, cachedInput: 0.006, output: 1.20 }, perf: { tps: 260, ttftSec: 0.627, successRate: 99.9, latencySec: null }, notes: ["每日额度内免费"], warnings: ["目录价含路由瀑布"], source: "manual-fallback", sourceUrl: "https://experientiallabs.ai/pricing" }),
    "openkodo-payg-1017": mk({ rowId: "openkodo-payg-1017", providerId: "openkodo", modelName: "deepseek-v4.1-flash-1017", variant: "钱包 PAYG（高峰保守口径）", currency: "USD", pricing: { kind: "constant", input: 0.30, cachedInput: 0.006, output: 1.20 }, standardRates: { input: 0.15, cachedInput: 0.003, output: 0.60 }, pricingNote: "标准时段 $0.15/$0.003/$0.60；高峰三项翻倍；峰时起止官方未公布——按全高峰保守计费", perf: null, perfNote: "未公开吞吐/TTFT", notes: ["月池耗尽后先扣赠额再按有效目录价 1:1 扣钱包"], warnings: ["峰时起止时段官方未公布"], source: "manual-fallback", sourceUrl: "https://openkodo.dev/api/public/models" }),
    "openkodo-payg-eco": mk({ rowId: "openkodo-payg-eco", providerId: "openkodo", modelName: "deepseek-v4.1-flash-economy", variant: "Eco 钱包 PAYG（高峰保守口径）", currency: "USD", pricing: { kind: "constant", input: 0.24, cachedInput: 0.0048, output: 0.96 }, standardRates: { input: 0.12, cachedInput: 0.0024, output: 0.48 }, pricingNote: "标准时段 $0.12/$0.0024/$0.48；高峰三项翻倍；峰时起止官方未公布", perf: null, perfNote: "未公开吞吐/TTFT", notes: ["⚠️ 钱包价低 20%，但套餐积分消耗约为 1017 的 1.92 倍（由官网估算器示例反推）"], warnings: ["峰时起止时段官方未公布"], source: "manual-fallback", sourceUrl: "https://openkodo.dev/api/public/models" }),
    "opendesign-flash-peak": mk({ rowId: "opendesign-flash-peak", providerId: "opendesign", modelName: "deepseek-v4.1-flash", variant: "钱包 PAYG · 高峰", currency: "USD", pricing: { kind: "constant", input: 0.066, cachedInput: 0.00132, output: 0.264 }, standardRates: { input: 0.033, cachedInput: 0.00066, output: 0.132 }, pricingNote: "官方原价 $0.30/$0.006/$1.20 的 78% off；闲时再降 50%", perf: null, perfNote: "未公开吞吐/TTFT", notes: ["钱包余额永不过期"], warnings: ["峰/闲时起止时段页面未公布"], source: "manual-fallback", sourceUrl: "https://go.open-design.ai/zh/models/deepseek-v4-1-flash/" }),
    "opendesign-flash-offpeak": mk({ rowId: "opendesign-flash-offpeak", providerId: "opendesign", modelName: "deepseek-v4.1-flash", variant: "钱包 PAYG · 闲时", currency: "USD", pricing: { kind: "constant", input: 0.033, cachedInput: 0.00066, output: 0.132 }, pricingNote: "闲时 = 高峰价再降 50%；闲时起止时段页面未公布", perf: null, perfNote: "未公开吞吐/TTFT", notes: ["钱包余额永不过期"], warnings: ["缓存闲时价页面未列——按高峰缓存价减半推断 $0.00066（未确认）", "闲时起止时段页面未公布"], source: "manual-fallback", sourceUrl: "https://go.open-design.ai/zh/models/deepseek-v4-1-flash/" }),
    "opendesign-eco-wallet": mk({ rowId: "opendesign-eco-wallet", providerId: "opendesign", modelName: "deepseek-v4.1-flash-eco", variant: "Eco 钱包 PAYG（官方原价）", currency: "USD", pricing: { kind: "constant", input: 0.30, cachedInput: 0.006, output: 1.20 }, pricingNote: "Eco 钱包按官方原价计费，零折扣", perf: null, perfNote: "未公开吞吐/TTFT", notes: ["钱包余额永不过期"], warnings: ["Eco 钱包零折扣——全场最贵的 DeepSeek 之一"], source: "manual-fallback", sourceUrl: "https://go.open-design.ai/zh/models/deepseek-v4-1-flash-eco/" }),
  };
}

// 仅在作为入口执行时跑 main（verify-calc 会 import 本模块的纯函数做促销字段断言）
const isEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntry) main().catch((e) => { console.error("[fatal]", e); process.exit(2); });
