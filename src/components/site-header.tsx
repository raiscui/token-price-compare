"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@ui-sdk/react/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { colorScheme } from "@/lib/preferences";

const nav = [
  { href: "/", label: "总览" },
  { href: "/payg-plans/", label: "PAYG 与套餐" },
  { href: "/calculator/", label: "成本计算器" },
  { href: "/breakeven/", label: "盈亏平衡" },
  { href: "/methodology/", label: "数据与方法" },
];

function SchemeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 1.5v13A6.5 6.5 0 0 1 8 1.5Z" fill="currentColor" />
    </svg>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const cycleScheme = () => {
    const cur = colorScheme.get().value;
    colorScheme.set(cur === "system" ? "light" : cur === "light" ? "dark" : "system");
  };
  return (
    <header className="sticky top-0 z-40 border-b border-stone-200 bg-stone-50/90 backdrop-blur dark:border-stone-800 dark:bg-stone-950/90">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
        <Link href="/" className="text-sm font-bold tracking-tight">
          DeepSeek V4.1-Flash <span className="text-stone-500 dark:text-stone-400">价格对比</span>
        </Link>
        <nav aria-label="主导航" className="order-3 flex w-full gap-1 overflow-x-auto text-sm sm:order-none sm:w-auto">
          {nav.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors ${
                  active
                    ? "bg-stone-900 font-medium text-stone-50 dark:bg-stone-100 dark:text-stone-900"
                    : "text-stone-600 hover:bg-stone-200/70 dark:text-stone-300 dark:hover:bg-stone-800"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="ms-auto">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="切换颜色方案（跟随系统 / 浅色 / 深色）"
                  onClick={cycleScheme}
                  className="rounded-md p-1.5 text-stone-500 hover:bg-stone-200/70 dark:text-stone-400 dark:hover:bg-stone-800"
                >
                  <SchemeIcon />
                </Button>
              }
            />
            <TooltipContent className="rounded-md bg-stone-900 px-2 py-1 text-xs text-stone-50 dark:bg-stone-100 dark:text-stone-900">
              切换颜色方案：跟随系统 / 浅色 / 深色
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
