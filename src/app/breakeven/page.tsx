import type { Metadata } from "next";
import Link from "next/link";
import { breakevenCards } from "@/lib/calculator";
import { data } from "@/lib/data";

export const metadata: Metadata = { title: "盈亏平衡" };

export default function BreakevenPage() {
  const cards = breakevenCards(data);
  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-xl font-bold sm:text-2xl">套餐盈亏平衡</h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          每个套餐的回本点、适合谁、不适合谁。判断依据来自 DATA-SPEC 核实数据与计算器同一套逻辑。
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {cards.map((c) => (
          <article key={c.planId} className="flex flex-col rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <header>
              <h2 className="text-base font-semibold">{c.planName}</h2>
              <p className="mt-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">{c.headline}</p>
            </header>
            <div className="mt-3 rounded-md bg-stone-50 p-3 text-xs text-stone-600 dark:bg-stone-800/60 dark:text-stone-300">
              <div><b className="font-medium">机制：</b>{c.mechanism}</div>
              <div className="mt-1"><b className="font-medium">回本点：</b>{c.breakeven}</div>
              {c.utilizationNote && <div className="mt-1"><b className="font-medium">利用率：</b>{c.utilizationNote}</div>}
            </div>
            <div className="mt-3 grid flex-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">✓ 适合</div>
                <ul className="mt-1 space-y-1 text-xs text-stone-600 dark:text-stone-300">
                  {c.fits.map((f, i) => <li key={i}>· {f}</li>)}
                </ul>
              </div>
              <div>
                <div className="text-xs font-medium text-red-500 dark:text-red-400">✗ 不适合</div>
                <ul className="mt-1 space-y-1 text-xs text-stone-600 dark:text-stone-300">
                  {c.notFits.map((f, i) => <li key={i}>· {f}</li>)}
                </ul>
              </div>
            </div>
          </article>
        ))}
      </div>

      <section aria-labelledby="premium-h" className="space-y-4">
        <div>
          <h2 id="premium-h" className="text-base font-semibold">高档套餐对比（≥¥500/月）</h2>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            中高档套餐独立成区，不与上面的低档套餐混排。回本点按 DeepSeek V4.1-Flash 用量换算；
            月费统一折算对比（汇率 7.3，推断/约定）。真正的大用量决策请配合<Link className="text-blue-600 underline dark:text-blue-400" href="/calculator/">成本计算器</Link>的快速档位（50B/100B/200B）实算。
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
                <th scope="col" className="px-3 py-2 font-medium">套餐</th>
                <th scope="col" className="px-3 py-2 font-medium">月费</th>
                <th scope="col" className="px-3 py-2 font-medium">额度/机制</th>
                <th scope="col" className="px-3 py-2 font-medium">回本点（DSV4.1F 用量）</th>
                <th scope="col" className="px-3 py-2 font-medium">适合场景</th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  name: "百炼团队 高级坐席", fee: "¥550", usd: 75,
                  quota: "100,000 cr/月（≈¥1,000 面值）· credits 月底清零 · 数据不用于训练",
                  breakeven: "月用量面值 ≥ ¥1,000×55% = ¥550（约输入 218M+输出 22M tokens/月，缓存 70% 加权）才回本；每 cr 成本 ¥0.0055 是个人 Pro 的 3.5 倍——买的是「不训练」合规，不是批发价",
                  fits: "企业合规要求（数据不训练）+ 人民币结算的团队",
                  note: "坐席制，需管理员分配",
                },
                {
                  name: "百炼团队 尊享坐席（Max）", fee: "¥1,298", usd: 178,
                  quota: "250,000 cr/月（≈¥2,500 面值）· 同上",
                  breakeven: "月用量面值 ≥ ¥1,298（约输入 514M+输出 51M tokens/月）；团队版顶配——注意「Max/尊享」是团队坐席概念，个人版没有 MAX 档",
                  fits: "大团队多坐席共享 + 合规要求；可叠加共享用量包 ¥5,000/625k cr",
                  note: "坐席制，需管理员分配",
                },
                {
                  name: "Experiential Max", fee: "$200", usd: 200,
                  quota: "每日免费池 7,000cr≈$70（UTC 重置）×30天 ≈ $2,100 面值/月 + 月费含 $200 credits；1,000 RPM/10M TPM/100M tok/天",
                  breakeven: "每日目录价用量稳定超过 ~$7（Pro 上限）且低于 ~$70 时，增量 $180 买 $1,890/月增量池——月用量目录价 $210~$2,100 区间最优；超过即跌回目录价",
                  fits: "团队级交互使用（每天 in ~197M+out ~20M tokens 内）；要 260 tok/s 速度+ZDR 的重度编程场景",
                  note: "每日清零，跨天不滚存",
                },
                {
                  name: "Experiential Ultra", fee: "$2,000", usd: 2000,
                  quota: "每日免费池 70,000cr≈$700 ×30 ≈ $21,000 面值/月 + $2,000 credits；10,000 RPM/100M TPM/1B tok/天",
                  breakeven: "月用量目录价 $2,100~$21,000 区间：50B/月（每天 in ~1,515M+out ~152M）恰好打满池内；100B/月会打穿（实测超额现金 ~$15,945）——上限明确",
                  fits: "平台级交互用量（≤50B/月且分布均匀）；需要 1B tokens/天速率上限的场景",
                  note: "每日清零；年付免 2 个月",
                },
                {
                  name: "CrowLLM Max", fee: "$50", usd: 50,
                  quota: "$300 credit（6× 批发）· credit 1:1 美元永不重置 · 解除 RPM 上限",
                  breakeven: "打算在 CrowLLM 月花超 $50 即纯赚（credit 永不重置，无清零风险）——高档套餐里唯一「买了不亏」的，但渠道本身高延迟低成功率（~117 tok/s · ~93%）",
                  fits: "已验证 CrowLLM 折扣渠道可用的离线批量；叠加充值 +100% 加赠（至 2026-12-31）双倍杠杆",
                  note: "延迟高，在线场景不适用",
                },
                {
                  name: "OpenCode Go Plus", fee: "$40 ≈¥292", usd: 40,
                  quota: "$200/月面额池 + 5h/周/月三层滚动窗 · Extra Usage 按 PAYG 价",
                  breakeven: "不足 ¥500 但为各家次高档（边界档）：相对 Go $10 增量 $30 买 $100 增量池；面额口径（目录价/6折价）未确认——决策前先向官方确认",
                  fits: "coding agent 交互消耗超过 Go $100 池的用户；月内分配不均（月度池优势）",
                  note: "边界档：¥292 < ¥500，列入因它是 OpenCode 次高档",
                },
              ].map((r) => (
                <tr key={r.name} className="border-b border-stone-100 align-top last:border-0 dark:border-stone-800/60">
                  <th scope="row" className="px-3 py-2.5 text-left font-medium">
                    {r.name}
                    <span className="mt-0.5 block text-[11px] font-normal text-stone-400 dark:text-stone-500">{r.note}</span>
                  </th>
                  <td className="num px-3 py-2.5 whitespace-nowrap">{r.fee}<span className="block text-[11px] text-stone-400">≈${r.usd}</span></td>
                  <td className="px-3 py-2.5 text-xs leading-5 text-stone-600 dark:text-stone-300">{r.quota}</td>
                  <td className="px-3 py-2.5 text-xs leading-5 text-stone-600 dark:text-stone-300">{r.breakeven}</td>
                  <td className="px-3 py-2.5 text-xs leading-5 text-stone-600 dark:text-stone-300">{r.fits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
          <b>高档区关键洞察：</b>在 100B-200B/月量级上，没有任何一家套餐能打过 PAYG 底价渠道（uncensored-fast $0.01/$0.08 或 ogw-eco $0.03/$0.12）——
          高档套餐的价值不在批发价，而在<b>速率上限</b>（Ultra 1B tok/天）、<b>合规</b>（百炼团队版不训练）、<b>准入与机制</b>（CrowLLM pro group）。
          纯算 token 成本请直接看总览矩阵的 PAYG 行。
        </div>
      </section>

      <section className="rounded-lg border border-stone-200 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900">
        <h2 className="font-semibold">一句话结论</h2>
        <p className="mt-2 text-stone-600 dark:text-stone-300">
          <b>deeprelay Base $0.99</b> 是全场回报比最高的套餐（输出超 4M tokens/月即回本）；
          <b>CrowLLM Pro</b> 对已在其生态内的用户是纯赚（credit 永不重置 + 批发价 + 准入门槛三合一）；
          <b>Experiential Pro</b> 适合交互式编程助手（你已订阅，注意重活分流）；
          <b>百炼 Token Plan</b> 看利用率（低于 ~16-19% 不如按量），且仅限编程 agent 交互使用；
          <b>UncensoredLabs 折扣包</b> 只对 30 天内确定的高额消费有意义；
          <b>OpenCode Go</b> 对 coding agent 交互消耗可能极值（$10 锁 $100 面额），但面额计值口径未确认——下单前先弄清按目录价还是 6 折价折算。
        </p>
      </section>
    </div>
  );
}
