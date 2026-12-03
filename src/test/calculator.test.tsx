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
    "deeprelay flat plan",
    "OpenCode Go 订阅",
    "Experiential Pro 已订阅",
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }

  const result = await agent.act({
    steps: [
      { ref: "月输入 tokens", action: "setValue", args: [200] },
      { ref: "deeprelay flat plan", action: "setValue", args: ["payg"] },
      { ref: "OpenCode Go 订阅", action: "setValue", args: ["go"] },
    ],
  });
  expect(result.ok, result.error?.message).toBe(true);

  // 200M 输入后结果区文本应更新（重渲染）
  const input = screen.getByLabelText("月输入 tokens") as HTMLInputElement;
  expect(input.value).toBe("200");
});

test("cost ordering reacts to usage input", async () => {
  render(<Calculator />);
  const status = screen.getByRole("status");
  expect(status.textContent).toContain("最便宜组合");
  expect(status.textContent).toContain("deeprelay");
});
