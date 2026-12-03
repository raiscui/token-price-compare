import type { Metadata } from "next";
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
