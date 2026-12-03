import type { Metadata } from "next";
import { Calculator } from "@/components/calculator";

export const metadata: Metadata = { title: "成本计算器" };

export default function CalculatorPage() {
  return (
    <div className="space-y-4">
      <section>
        <h1 className="text-xl font-bold sm:text-2xl">月成本计算器</h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          填你的月用量与分布，各渠道月成本实时排序。所有近似假设都标注在每条结果的展开明细里——
          <b>估算模型的误差可能大于价差本身，精确报价以各平台账单为准</b>。
        </p>
      </section>
      <Calculator />
    </div>
  );
}
