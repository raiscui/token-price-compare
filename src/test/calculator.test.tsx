import { render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { expect, test } from "vitest";
import { Calculator } from "@/components/calculator";

test("an agent can find and change every calculator control", async () => {
  const agent = createAgent();
  render(<Calculator />);

  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed");
  for (const entry of components) {
    expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
  }

  const labels = components.map((entry) => entry.label);
  for (const label of [
    "月输入 tokens",
    "月输出 tokens",
    "缓存命中率",
    "自动化批量用途",
    "CrowLLM 充值 +100% 加赠",
    "OpenGateway Eco 大输入翻倍",
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
  // 平铺竞争：lane checkbox 应出现在 snapshot（agent 可以勾选/取消）
  expect(labels.some((l) => l != null && l.includes("参与瀑布分配"))).toBe(true);
  // 旧选择器不得残留
  expect(labels).not.toContain("deeprelay flat plan");
  expect(labels).not.toContain("Experiential 订阅档");
  expect(labels).not.toContain("OpenCode Go 订阅");
  expect(labels).not.toContain("百炼 Token Plan");

  const result = await agent.act({
    steps: [
      { ref: "月输入 tokens", action: "setValue", args: [200] },
      { ref: "快速档位 100B", action: "press" },
    ],
  });
  expect(result.ok, result.error?.message).toBe(true);

  // 100B 快速档位覆盖了手动输入的 200（显示带千分位）
  const input = screen.getByLabelText("月输入 tokens") as HTMLInputElement;
  expect(input.value.replace(/,/g, "")).toBe("90909.1");
});

test("waterfall plans render and react to usage input", async () => {
  render(<Calculator />);
  // 瀑布 Top3 区域存在
  expect(screen.getByText(/组合方案 Top 3/)).toBeTruthy();
  // 基线对照存在
  expect(document.body.textContent).toContain("纯 PAYG 基线");
  // 平铺区存在火山方舟 lane
  expect(document.body.textContent).toContain("火山方舟 Agent Plan small");
  // 独奏最便宜区域
  const status = screen.getByRole("status");
  expect(status.textContent).toContain("独奏最便宜");
  // 瀑布卡片 UX 修正：固定费分解行 + 人话总结 + 合计分解
  expect(document.body.textContent).toContain("固定订阅费：");
  expect(document.body.textContent).toMatch(/独自承接全部|走 .+按量|头部 .+% 用量/);
  expect(document.body.textContent).toContain("合计 = 订阅门票");
});

test("OpenKodo and OpenDesign flat lanes render with their caveats", () => {
  render(<Calculator />);
  const text = document.body.textContent ?? "";
  // 16 条新 lane 全部出现在平铺列表（OpenDesign 套餐拆成 Eco / Flash 各 4 条）
  for (const label of [
    "OpenKodo 钱包 PAYG 1017",
    "OpenKodo 钱包 PAYG Eco",
    "OpenKodo Go $9.90/月",
    "OpenKodo Pro $19.90/月",
    "OpenKodo Max $99/月",
    "OpenDesign Flash 钱包 · 高峰",
    "OpenDesign Flash 钱包 · 闲时",
    "OpenDesign Eco 钱包",
    "OpenDesign Go $10/月 · Eco",
    "OpenDesign Go $10/月 · Flash",
    "OpenDesign Go Plus $20/月 · Eco",
    "OpenDesign Go Plus $20/月 · Flash",
    "OpenDesign Go Pro $100/月 · Eco",
    "OpenDesign Go Pro $100/月 · Flash",
    "OpenDesign Go Max $200/月 · Eco",
    "OpenDesign Go Max $200/月 · Flash",
  ]) {
    expect(text, `${label} 未出现在平铺列表`).toContain(label);
  }
  // 未开售标注
  expect(text).toContain("未开售·不进排名");
  // 关键风险提示（折叠面板展开后可见；引擎层断言见 scripts/verify-calc.mjs）
  expect(text).toContain("峰/闲时起止时段官方均未公布");
  // 不得新增任何订阅选择器
  expect(text).not.toContain("订阅档位选择");
  expect(text).not.toContain("选择套餐档");
});

test("batch purpose excludes interactive-only lanes", async () => {
  const agent = createAgent();
  render(<Calculator />);
  // 打开批量用途
  const result = await agent.act({ steps: [{ ref: "自动化批量用途", action: "setChecked", args: [true] }] });
  expect(result.ok, result.error?.message).toBe(true);
  // 批量出局区出现
  expect(document.body.textContent).toContain("批量用途出局");
  expect(document.body.textContent).toContain("仅限交互式编码");
});
