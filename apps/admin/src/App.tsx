import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
// 导入即自动注册 <feedback-widget> 自定义元素（副作用）。
import "@feedback/web";
import type { FeedbackWidget } from "@feedback/web";
import { ChevronRight, Command as CommandIcon, Eye, EyeOff, LogOut, Menu, PanelLeft, ShieldCheck } from "lucide-react";
import { CommandPalette } from "@/components/CommandPalette";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { publishAdminBadges, useAdminBadges } from "@/lib/admin-preferences";
import { cn } from "@/lib/utils";
import { ApiError, api, type FeedbackCounts, type SessionUser } from "./api.ts";
import { recordDiagnostic } from "./diagnostics.ts";
import { bindFeedbackDiagnostics, startFeedbackHostSession } from "./feedback-host.ts";
import { type EditState, PageEditsContext } from "./page-edits.ts";
import { ThemeSelect, useThemePreference } from "./theme.tsx";
import { ConfirmDialog, Field, Icon, InlineError, ToastProvider } from "./ui.tsx";
import { useHistoryEditGuard, useUrlState } from "./url.ts";
import AccountsView from "./views/AccountsView.tsx";
import AppsView from "./views/AppsView.tsx";
import ChangelogView from "./views/ChangelogView.tsx";
import ConnectionsView from "./views/ConnectionsView.tsx";
import FeedbacksView from "./views/FeedbacksView.tsx";
import SessionsView from "./views/SessionsView.tsx";
import SettingsView from "./views/SettingsView.tsx";
import SystemUpdateView from "./views/SystemUpdateView.tsx";

type Page = "feedbacks" | "changelog" | "apps" | "accounts" | "connections" | "sessions" | "settings" | "system-update";

const NAV_GROUPS: { label: string; items: { id: Page; label: string; icon: string }[] }[] = [
  {
    label: "工作台",
    items: [
      { id: "feedbacks", label: "反馈", icon: "feedback" },
      { id: "changelog", label: "更新日志", icon: "file" },
    ],
  },
  {
    label: "管理",
    items: [
      { id: "apps", label: "软件配置", icon: "apps" },
      { id: "accounts", label: "账号", icon: "users" },
    ],
  },
  {
    label: "系统",
    items: [
      { id: "connections", label: "连接配置", icon: "link" },
      { id: "sessions", label: "会话", icon: "clock" },
      { id: "settings", label: "管理员设置", icon: "key" },
      { id: "system-update", label: "系统更新", icon: "update" },
    ],
  },
];

const PAGE_IDS = new Set<string>(NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id)));
const SIDEBAR_STORAGE_KEY = "feedback.admin.sidebar.collapsed";

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function groupLabelOf(page: Page): string {
  return NAV_GROUPS.find((g) => g.items.some((i) => i.id === page))?.label ?? "";
}

function pageLabelOf(page: Page): string {
  for (const g of NAV_GROUPS) {
    const hit = g.items.find((i) => i.id === page);
    if (hit) return hit.label;
  }
  return "";
}

function pageOf(params: URLSearchParams): Page {
  const p = params.get("page") ?? "feedbacks";
  return (PAGE_IDS.has(p) ? p : "feedbacks") as Page;
}

function Brand({ caption = false, collapsed = false }: { caption?: boolean; collapsed?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5 min-w-0", collapsed && "justify-center")}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground shadow-2xs">
        <Icon name="brand" size={18} />
      </span>
      {!collapsed && (
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight text-foreground">Feedback</div>
          {caption && <div className="truncate text-[11px] text-muted-foreground">反馈管理工作台</div>}
        </div>
      )}
    </div>
  );
}

function LoginView({
  onSuccess,
  initialUsername = "",
  notice = null,
}: {
  onSuccess: () => void;
  initialUsername?: string;
  notice?: string | null;
}) {
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ user: SessionUser }>("/api/auth/login", { username, password });
      if (result.user.role !== "admin") {
        setError("这个账号可以提交反馈。请使用管理员账号登录工作台。");
        setPassword("");
        return;
      }
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "登录失败");
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-[400px] space-y-5">
        <div className="flex items-center justify-between">
          <Brand caption />
          <ThemeSelect compact />
        </div>
        <Card className="shadow-sm">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg font-semibold">管理登录</CardTitle>
            <CardDescription>使用管理员账号登录 Feedback 管理工作台。</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="login-form space-y-4" onSubmit={submit}>
              {notice && (
                <Alert tone="ok" role="status" className="login-notice">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                  <span>{notice}</span>
                </Alert>
              )}
              <Field id="u" label="用户名">
                {(ctl) => (
                  <Input
                    {...ctl}
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    placeholder="输入管理员用户名"
                    required
                  />
                )}
              </Field>
              <Field id="p" label="密码" error={error}>
                {(ctl) => (
                  <div className="relative">
                    <Input
                      {...ctl}
                      type={showPassword ? "text" : "password"}
                      data-feedback-capture-mask=""
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      placeholder="输入密码"
                      className="pr-9"
                      required
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label="显示密码"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </button>
                  </div>
                )}
              </Field>
              <Button
                variant="default"
                size="lg"
                className="login-submit w-full"
                type="submit"
                disabled={busy}
                aria-busy={busy}
                title={busy ? "正在登录…" : error ? "修正信息后可原地重试" : undefined}
              >
                {busy ? "登录中…" : error ? "重试登录" : "登录"}
              </Button>
            </form>
          </CardContent>
        </Card>
        <p className="text-center text-xs text-muted-foreground">
          服务地址 <span className="font-mono">{window.location.origin}</span>
        </p>
      </div>
    </div>
  );
}

function NavItems({ page, collapsed = false, onNav }: { page: Page; collapsed?: boolean; onNav: (p: Page) => void }) {
  const badges = useAdminBadges();
  const pendingAppsTotal = (badges.pendingAppsCount ?? 0) + (badges.pendingSourcesCount ?? 0);

  return (
    <div className="space-y-4">
      {NAV_GROUPS.map((g) => (
        <div key={g.label} className="space-y-0.5">
          {!collapsed && (
            <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              {g.label}
            </div>
          )}
          {g.items.map((it) => {
            const active = page === it.id;
            const badgeCount =
              it.id === "feedbacks" ? (badges.inboxCount ?? 0) : it.id === "apps" ? pendingAppsTotal : 0;
            const badgeDot =
              (it.id === "apps" && pendingAppsTotal > 0) ||
              (it.id === "system-update" && Boolean(badges.updateAvailable));
            const button = (
              <button
                type="button"
                key={it.id}
                aria-label={it.label}
                aria-current={active ? "page" : undefined}
                onClick={() => onNav(it.id)}
                className={cn(
                  "nav-item relative flex w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  collapsed ? "h-9 justify-center px-0" : "h-8 max-md:min-h-10",
                  active
                    ? "active bg-primary/10 text-primary font-semibold"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                {active && !collapsed && (
                  <span aria-hidden="true" className="absolute top-1.5 bottom-1.5 left-0 w-0.5 rounded-r bg-primary" />
                )}
                <Icon name={it.icon} size={16} />
                {!collapsed && <span className="min-w-0 flex-1 truncate text-left">{it.label}</span>}
                {!collapsed && badgeCount > 0 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "tnum ml-auto rounded px-1.5 py-0 text-[10px] font-medium",
                      it.id === "apps"
                        ? "bg-[var(--tone-warn-bg)] text-[var(--tone-warn-text)]"
                        : active
                          ? "bg-primary/15 text-primary"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
                {!collapsed && it.id === "system-update" && badges.updateAvailable && (
                  <span aria-hidden="true" className="ml-auto size-2 rounded-full bg-primary" />
                )}
                {collapsed && (badgeCount > 0 || badgeDot) && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute top-1.5 right-1.5 size-1.5 rounded-full",
                      it.id === "apps" && pendingAppsTotal > 0 ? "bg-amber-500" : "bg-primary",
                    )}
                  />
                )}
              </button>
            );
            if (!collapsed) return button;
            return (
              <Tooltip key={it.id}>
                <TooltipTrigger asChild>{button}</TooltipTrigger>
                <TooltipContent side="right">
                  {it.label}
                  {badgeCount > 0
                    ? ` (${badgeCount})`
                    : badges.updateAvailable && it.id === "system-update"
                      ? " (有新版)"
                      : ""}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [params, setParams] = useUrlState();
  const page = pageOf(params);
  const [loginUsername, setLoginUsername] = useState("");
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  type PendingNav = Page | "logout" | { page: Page; params: Record<string, string | null> };
  const [edits] = useState(() => new Set<{ state: EditState }>());
  const [pendingDestination, setPendingDestination] = useState<PendingNav | null>(null);
  const [navError, setNavError] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  useHistoryEditGuard(edits, setNavError);

  useEffect(() => {
    document.title = `${authed ? pageLabelOf(page) : "管理登录"} · Feedback`;
    setMobileMenuOpen(false);
  }, [page, authed]);

  // ⌘K / Ctrl+K 打开全局命令面板
  useEffect(() => {
    if (!authed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authed]);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const [themePref] = useThemePreference();

  const check = useCallback(async () => {
    setSessionError(null);
    try {
      const s = await api.get<{ user: SessionUser }>("/api/auth/session");
      if (s.user.role !== "admin") {
        setSessionUser(null);
        setLoginNotice("当前登录的是普通账号，请使用管理员账号。");
        setAuthed(false);
        return;
      }
      setSessionUser(s.user);
      setAuthed(true);
      recordDiagnostic({ level: "info", event: "auth_session", code: "ok" });
    } catch (err) {
      setSessionUser(null);
      if (err instanceof ApiError && err.status === 401) setAuthed(false);
      else {
        setAuthed(null);
        setSessionError("暂时无法连接管理服务，请重试。");
      }
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  useEffect(() => {
    if (!authed) {
      publishAdminBadges({ inboxCount: undefined });
      return;
    }
    let alive = true;
    void api
      .get<FeedbackCounts>("/api/admin/feedback/counts")
      .then((counts) => {
        if (alive) publishAdminBadges({ inboxCount: counts.inbox });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [authed]);

  const widgetRef = useRef<FeedbackWidget | null>(null);
  const sessionUserId = sessionUser?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: sessionUserId 仅作重绑触发——身份变化时组件已 key 化重建，需对新实例重新绑定
  useEffect(() => {
    const el = widgetRef.current;
    if (!authed || !el) return;
    const unbindDiagnostics = bindFeedbackDiagnostics(el);
    const stopSession = startFeedbackHostSession(el);
    return () => {
      unbindDiagnostics();
      stopSession();
    };
  }, [authed, sessionUserId]);

  async function logout() {
    setLoggingOut(true);
    setNavError(null);
    try {
      await api.post("/api/auth/logout");
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) {
        setNavError("退出失败，当前页面已保留。请重试退出。");
        return;
      }
    } finally {
      setLoggingOut(false);
    }
    setSessionUser(null);
    setAuthed(false);
  }

  const nav = useCallback(
    (p: Page, extraParams?: Record<string, string | null>) => {
      setMobileMenuOpen(false);
      if (p === page && !extraParams) return;
      if (extraParams) {
        setParams({
          page: p,
          view: null,
          q: null,
          status: null,
          issueStatus: null,
          appId: null,
          from: null,
          to: null,
          id: null,
          ...extraParams,
        });
        return;
      }
      setParams(
        p === "feedbacks"
          ? { page: p }
          : {
              page: p,
              view: null,
              q: null,
              status: null,
              issueStatus: null,
              appId: null,
              from: null,
              to: null,
              id: null,
            },
      );
    },
    [page, setParams],
  );

  function navigate(destination: PendingNav) {
    if (loggingOut) return;
    setMobileMenuOpen(false);
    setNavError(null);
    if (destination === page) return;
    if ([...edits].some((edit) => edit.state === "saving")) {
      setNavError("操作正在提交，请稍后再离开。");
    } else if (edits.size > 0) {
      setPendingDestination(destination);
    } else if (destination === "logout") {
      void logout();
    } else if (typeof destination === "string") {
      nav(destination);
    } else {
      nav(destination.page, destination.params);
    }
  }

  function handleCredentialsUpdated(username: string) {
    setLoginUsername(username);
    setLoginNotice("凭据已更新，请重新登录");
    setSessionUser(null);
    setAuthed(false);
  }

  let content: ReactNode;
  if (authed === null) {
    content = (
      <div className="flex min-h-dvh items-center justify-center bg-background p-4">
        <Card className="boot-card w-full max-w-[400px]" role="status" aria-live="polite">
          <CardContent className="space-y-3 pt-5">
            {sessionError ? (
              <InlineError message={sessionError} onRetry={() => void check()} />
            ) : (
              <>
                <Skeleton className="h-6 w-1/2" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-9 w-full" />
                <p className="text-xs text-muted-foreground">正在检查登录状态…</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    );
  } else if (!authed) {
    content = (
      <LoginView
        onSuccess={() => {
          void check();
          setLoginNotice(null);
          setLoginUsername("");
        }}
        initialUsername={loginUsername}
        notice={loginNotice}
      />
    );
  } else {
    content = (
      <ToastProvider>
        <PageEditsContext.Provider value={edits}>
          <a
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-md focus:border focus:border-border focus:bg-card focus:px-3 focus:py-2 focus:text-xs focus:shadow-lg"
            href="#feedback-main"
          >
            跳到主要内容
          </a>

          <div className="flex min-h-dvh w-full bg-background text-foreground">
            {/* 桌面左侧可折叠导航栏（lg 及以上） */}
            <aside
              aria-label="管理导航"
              className={cn(
                "shell-nav sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-150 lg:flex",
                sidebarCollapsed ? "w-[60px]" : "w-[228px]",
              )}
            >
              <div
                className={cn(
                  "flex h-13 items-center border-b border-sidebar-border px-3",
                  sidebarCollapsed && "justify-center px-2",
                )}
              >
                <Brand caption={!sidebarCollapsed} collapsed={sidebarCollapsed} />
              </div>

              <div className="flex-1 overflow-y-auto px-2.5 py-3">
                <NavItems page={page} collapsed={sidebarCollapsed} onNav={navigate} />
              </div>

              <div className="border-t border-sidebar-border p-2.5 space-y-2.5">
                {!sidebarCollapsed ? (
                  <>
                    <div className="flex items-center gap-2 rounded-md border border-border bg-card/70 px-2.5 py-2">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                        <Icon name="users" size={14} />
                      </span>
                      <div className="session-identity min-w-0 flex-1">
                        <b className="block truncate text-xs font-medium text-foreground">
                          {sessionUser?.username ?? "管理员"}
                        </b>
                        <span className="block text-[11px] text-muted-foreground">管理员</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5">
                      <ThemeSelect />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        disabled={loggingOut}
                        onClick={() => navigate("logout")}
                        aria-label="退出登录"
                        title="退出登录"
                      >
                        <LogOut className="size-3.5" />
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          disabled={loggingOut}
                          onClick={() => navigate("logout")}
                          aria-label="退出登录"
                        >
                          <LogOut className="size-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="right">退出登录（{sessionUser?.username ?? "管理员"}）</TooltipContent>
                    </Tooltip>
                  </div>
                )}
              </div>
            </aside>

            {/* 右侧工作区：顶部条 + 主内容 */}
            <div className="flex min-w-0 flex-1 flex-col">
              <header className="shell-top sticky top-0 z-30 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/85 px-4 backdrop-blur-md lg:px-6">
                <div className="flex min-w-0 items-center gap-2">
                  {/* 移动端/平板侧滑菜单入口 */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="mobile-menu-toggle lg:hidden"
                    aria-label="打开管理菜单"
                    onClick={() => setMobileMenuOpen(true)}
                  >
                    <Menu className="size-4" />
                  </Button>
                  {/* 桌面侧栏收起/展开 */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="iconSm"
                    className="hidden lg:inline-flex text-muted-foreground"
                    aria-label={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
                    title={sidebarCollapsed ? "展开侧边栏" : "收起侧边栏"}
                    onClick={toggleSidebar}
                  >
                    <PanelLeft className="size-4" />
                  </Button>

                  <nav
                    className="crumbs flex items-center gap-1.5 text-xs text-muted-foreground min-w-0"
                    aria-label="面包屑"
                  >
                    <span className="hidden sm:inline">{groupLabelOf(page)}</span>
                    <ChevronRight className="hidden size-3.5 shrink-0 sm:inline" aria-hidden="true" />
                    <span aria-current="page" className="truncate font-medium text-foreground">
                      {pageLabelOf(page)}
                    </span>
                  </nav>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCommandOpen(true)}
                    className="gap-2 text-muted-foreground"
                    aria-label="打开快捷导航"
                  >
                    <CommandIcon className="size-3.5" />
                    <span className="hidden sm:inline text-xs">快捷跳转</span>
                    <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline">
                      ⌘K
                    </kbd>
                  </Button>
                  <div className="lg:hidden">
                    <ThemeSelect compact />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="lg:hidden"
                    disabled={loggingOut}
                    onClick={() => navigate("logout")}
                  >
                    退出
                  </Button>
                </div>
              </header>

              <main
                className="shell-body mx-auto w-full max-w-[1480px] flex-1 px-4 py-5 pb-20 lg:px-6 lg:py-6 lg:pb-8"
                id="feedback-main"
                tabIndex={-1}
              >
                {navError && (
                  <div className="mb-4">
                    <InlineError message={navError} />
                  </div>
                )}
                {renderPage(page, handleCredentialsUpdated, () => navigate("apps"))}
              </main>
            </div>
          </div>

          {/* 移动端与平板侧滑导航 Sheet */}
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetContent side="left" className="w-[272px] p-0">
              <SheetHeader className="px-4 py-3.5">
                <SheetTitle className="text-left">
                  <Brand caption />
                </SheetTitle>
              </SheetHeader>
              <nav className="mobile-nav flex-1 overflow-y-auto px-3 py-3" aria-label="管理导航">
                <NavItems page={page} onNav={navigate} />
              </nav>
              <div className="border-t border-border p-3 space-y-2.5">
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 py-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                    <Icon name="users" size={14} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <b className="block truncate text-xs font-medium">{sessionUser?.username ?? "管理员"}</b>
                    <span className="block text-[11px] text-muted-foreground">管理员</span>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-center"
                  disabled={loggingOut}
                  onClick={() => navigate("logout")}
                >
                  <LogOut className="size-3.5" />
                  退出登录
                </Button>
              </div>
            </SheetContent>
          </Sheet>

          {/* 全局 ⌘K 命令面板 */}
          <CommandPalette
            open={commandOpen}
            onOpenChange={setCommandOpen}
            groups={NAV_GROUPS}
            currentPage={page}
            onSelectPage={(id) => navigate(id as Page)}
            onSelectRoute={(p, extra) => navigate({ page: p as Page, params: extra })}
          />

          {pendingDestination && (
            <ConfirmDialog
              title="离开当前页面？"
              body={<p>当前页还有未保存的修改。取消可以继续编辑。</p>}
              confirmLabel="放弃修改并离开"
              danger
              onClose={() => setPendingDestination(null)}
              onConfirm={() => {
                const destination = pendingDestination;
                setPendingDestination(null);
                if (destination === "logout") void logout();
                else if (typeof destination === "string") nav(destination);
                else nav(destination.page, destination.params);
              }}
            />
          )}
        </PageEditsContext.Provider>
      </ToastProvider>
    );
  }

  return (
    <>
      {content}
      {createPortal(
        <feedback-widget
          key={sessionUser?.id ?? "anon"}
          ref={widgetRef}
          api-base={window.location.origin}
          app-id="com.feedback.admin"
          app-version={__ADMIN_VERSION__}
          page-label={authed ? `admin:${page}` : "admin:login"}
          side="right"
          theme={themePref}
          launcher-mode="orb"
          launcher-bottom="24px"
          capture-mode="viewport"
        />,
        document.body,
      )}
    </>
  );
}

function renderPage(page: Page, onCredentialsUpdated: (username: string) => void, onOpenApps: () => void): ReactNode {
  switch (page) {
    case "feedbacks":
      return <FeedbacksView onOpenApps={onOpenApps} />;
    case "changelog":
      return <ChangelogView />;
    case "apps":
      return <AppsView />;
    case "connections":
      return <ConnectionsView />;
    case "accounts":
      return <AccountsView />;
    case "sessions":
      return <SessionsView />;
    case "settings":
      return <SettingsView onCredentialsUpdated={onCredentialsUpdated} />;
    case "system-update":
      return <SystemUpdateView />;
  }
}
