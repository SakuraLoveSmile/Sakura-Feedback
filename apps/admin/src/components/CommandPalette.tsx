import { FolderKanban, MessageSquare, Monitor, Moon, Rows3, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { setTableDensity, useTableDensity } from "@/lib/admin-preferences";
import { setThemePreference, useThemePreference } from "@/theme";
import { Icon } from "@/ui";
import { type AppItem, api, type FeedbackListItem, ISSUE_STATUS_LABELS } from "../api.ts";

export interface NavGroupItem {
  label: string;
  items: { id: string; label: string; icon: string }[];
}

export function CommandPalette({
  open,
  onOpenChange,
  groups,
  currentPage,
  onSelectPage,
  onSelectRoute,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: NavGroupItem[];
  currentPage: string;
  onSelectPage: (pageId: string) => void;
  onSelectRoute: (pageId: string, params: Record<string, string | null>) => void;
}) {
  const [themePref] = useThemePreference();
  const density = useTableDensity();
  const [query, setQuery] = useState("");
  const [apps, setApps] = useState<AppItem[]>([]);
  const [feedbackHits, setFeedbackHits] = useState<FeedbackListItem[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setFeedbackHits([]);
      setSearching(false);
      return;
    }
    let alive = true;
    void api
      .get<{ apps: AppItem[] }>("/api/admin/apps")
      .then((res) => {
        if (alive) setApps(res.apps ?? []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setFeedbackHits([]);
      setSearching(false);
      return;
    }
    let alive = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      const p = new URLSearchParams({ limit: "6", q: trimmed });
      void api
        .get<{ items: FeedbackListItem[] }>(`/api/admin/feedback?${p.toString()}`)
        .then((res) => {
          if (alive) setFeedbackHits(res.items ?? []);
        })
        .catch(() => {
          if (alive) setFeedbackHits([]);
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="快捷导航与设置">
      <CommandInput placeholder="跳转到页面或切换主题…" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{searching ? "正在搜索反馈与软件…" : "没有匹配的页面、反馈或操作"}</CommandEmpty>

        {feedbackHits.length > 0 && (
          <>
            <CommandGroup heading="直达反馈">
              {feedbackHits.map((it) => {
                const title = it.title ?? it.textPreview ?? "（无标题反馈）";
                const statusLabel = ISSUE_STATUS_LABELS[it.issueStatus ?? "open"] ?? it.issueStatus ?? "";
                return (
                  <CommandItem
                    key={it.id}
                    value={`${query} ${title} ${it.textPreview ?? ""} ${it.appName ?? ""} ${it.id}`}
                    onSelect={() => {
                      onOpenChange(false);
                      onSelectRoute("feedbacks", { page: "feedbacks", id: it.id });
                    }}
                  >
                    <MessageSquare className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{title}</span>
                    {it.appName && (
                      <span className="max-w-[110px] truncate text-[11px] text-muted-foreground">{it.appName}</span>
                    )}
                    {statusLabel && <span className="shrink-0 text-[11px] text-primary">{statusLabel}</span>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {apps.length > 0 && query.trim().length > 0 && (
          <>
            <CommandGroup heading="按软件查看反馈">
              {apps.map((app) => (
                <CommandItem
                  key={app.id}
                  value={`${query} ${app.name} ${app.appId} 筛选`}
                  onSelect={() => {
                    onOpenChange(false);
                    onSelectRoute("feedbacks", { page: "feedbacks", appId: app.appId, id: null });
                  }}
                >
                  <FolderKanban className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{app.name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{app.appId}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {groups.map((g) => (
          <CommandGroup key={g.label} heading={g.label}>
            {g.items.map((item) => (
              <CommandItem
                key={item.id}
                value={`${g.label} ${item.label} ${item.id}`}
                onSelect={() => {
                  onOpenChange(false);
                  onSelectPage(item.id);
                }}
              >
                <Icon name={item.icon} size={15} className="text-muted-foreground" />
                <span className="flex-1">{item.label}</span>
                {currentPage === item.id && <span className="text-[11px] text-primary">当前</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        <CommandSeparator />
        <CommandGroup heading="外观主题">
          <CommandItem
            value="浅色主题 light"
            onSelect={() => {
              setThemePreference("light");
              onOpenChange(false);
            }}
          >
            <Sun className="size-3.5 text-muted-foreground" />
            <span className="flex-1">切换为浅色主题</span>
            {themePref === "light" && <span className="text-[11px] text-primary">使用中</span>}
          </CommandItem>
          <CommandItem
            value="深色主题 dark"
            onSelect={() => {
              setThemePreference("dark");
              onOpenChange(false);
            }}
          >
            <Moon className="size-3.5 text-muted-foreground" />
            <span className="flex-1">切换为深色主题</span>
            {themePref === "dark" && <span className="text-[11px] text-primary">使用中</span>}
          </CommandItem>
          <CommandItem
            value="跟随系统主题 system"
            onSelect={() => {
              setThemePreference("system");
              onOpenChange(false);
            }}
          >
            <Monitor className="size-3.5 text-muted-foreground" />
            <span className="flex-1">外观跟随系统</span>
            {themePref === "system" && <span className="text-[11px] text-primary">使用中</span>}
          </CommandItem>
          <CommandItem
            value={`表格密度 紧凑 标准 compact comfortable ${density}`}
            onSelect={() => {
              setTableDensity(density === "compact" ? "comfortable" : "compact");
              onOpenChange(false);
            }}
          >
            <Rows3 className="size-3.5 text-muted-foreground" />
            <span className="flex-1">{density === "compact" ? "切换为标准表格行高" : "切换为紧凑表格行高"}</span>
            <span className="text-[11px] text-primary">{density === "compact" ? "当前紧凑" : "当前标准"}</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
