"use client";

import { Preferences } from "@ui-sdk/react/preferences";
import { colorScheme } from "@/lib/preferences";

export function AppPreferences({ children }: { children: React.ReactNode }) {
  return <Preferences preferences={[colorScheme]}>{children}</Preferences>;
}
