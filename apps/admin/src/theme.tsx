import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "feedback.admin.theme";

function isThemePreference(v: unknown): v is ThemePreference {
  return v === "system" || v === "light" || v === "dark";
}

function readPreference(): ThemePreference {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return isThemePreference(v) ? v : "system";
  } catch {
    return "system";
  }
}

function writePreference(p: ThemePreference): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, p);
  } catch {
    /* 隐私模式等场景下退化为不持久化 */
  }
}

let preference: ThemePreference = readPreference();
const listeners = new Set<() => void>();

export function getThemePreference(): ThemePreference {
  return preference;
}

export function setThemePreference(next: ThemePreference): void {
  if (next === preference) return;
  preference = next;
  writePreference(next);
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useThemePreference(): [ThemePreference, (p: ThemePreference) => void] {
  const pref = useSyncExternalStore(subscribe, getThemePreference);
  return [pref, setThemePreference];
}

function useSystemTheme(): ResolvedTheme {
  const [system, setSystem] = useState<ResolvedTheme>(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystem(mq.matches ? "dark" : "light");
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return system;
}

/** 同步 HTML data-theme、color-scheme 与 sonner 主题。 */
export function useThemeSync(): ResolvedTheme {
  const [pref] = useThemePreference();
  const system = useSystemTheme();
  const resolved = pref === "system" ? system : pref;
  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
  }, [resolved]);
  return resolved;
}

export function ThemeSelect({ compact = false }: { compact?: boolean }) {
  const [pref, setPref] = useThemePreference();
  const IconComp = pref === "dark" ? Moon : pref === "light" ? Sun : Monitor;
  return (
    <Select value={pref} onValueChange={(v) => setPref(v as ThemePreference)}>
      <SelectTrigger
        aria-label="主题"
        className={compact ? "h-8 w-auto min-w-[112px] gap-1.5 text-xs" : "h-8 w-full gap-1.5 text-xs"}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap">
          <IconComp className="size-3.5 shrink-0 text-muted-foreground" />
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="system">跟随系统</SelectItem>
        <SelectItem value="light">浅色</SelectItem>
        <SelectItem value="dark">深色</SelectItem>
      </SelectContent>
    </Select>
  );
}
