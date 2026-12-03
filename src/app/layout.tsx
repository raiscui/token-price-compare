import type { Metadata } from "next";
import { AppPreferences } from "@/components/app-preferences";
import { SiteHeader } from "@/components/site-header";
import { data } from "@/lib/data";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "DeepSeek V4.1-Flash 价格对比",
    template: "%s · DeepSeek V4.1-Flash 价格对比",
  },
  description: "DeepSeek V4.1-Flash 在官方 API、阿里云百炼、OpenGateway、deeprelay、UncensoredLabs、CrowLLM、Experiential Labs 等渠道的价格、速度与套餐机制对比分析平台",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="min-h-screen bg-stone-50 text-stone-900 antialiased dark:bg-stone-950 dark:text-stone-100">
        <AppPreferences>
          <SiteHeader />
          <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6">{children}</main>
          <footer className="border-t border-stone-200 py-6 text-center text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
            数据生成于 {data.generatedAt.slice(0, 16).replace("T", " ")} UTC · 价格 USD/1M tokens（人民币渠道按 {data.cnyPerUsd} 折算）·
            全部数据可溯源 · 不构成投资建议
          </footer>
        </AppPreferences>
      </body>
    </html>
  );
}
