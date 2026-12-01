import { CheckCircle2, Clock, MessageSquare, Plus, Users } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { type AccountItem, ApiError, api } from "../api.ts";
import { usePageEdits } from "../page-edits.ts";
import {
  EmptyState,
  Field,
  InlineError,
  ListSearch,
  OptionSelect,
  PromptDialog,
  SkeletonRows,
  useMinWidth,
  useToast,
} from "../ui.tsx";

interface Draft {
  username: string;
  password: string;
  dailyLimit: string;
}

const empty: Draft = { username: "", password: "", dailyLimit: "" };

export default function AccountsView() {
  const toast = useToast();
  const isMd = useMinWidth(768);
  const [query, setQuery] = useState("");
  const [accountFilter, setAccountFilter] = useState("");
  const [accounts, setAccounts] = useState<AccountItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(empty);
  const [createOpen, setCreateOpen] = useState(false);
  const [limitEdits, setLimitEdits] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [limitErrors, setLimitErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [pwTarget, setPwTarget] = useState<AccountItem | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    setListError(null);
    try {
      const r = await api.get<{ users: AccountItem[] }>("/api/admin/users");
      setAccounts(r.users);
    } catch (e) {
      setListError(e instanceof ApiError ? e.message : "加载失败");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  function setLimitErr(id: string, m: string | null) {
    setLimitErrors((prev) => {
      const next = { ...prev };
      if (m === null) delete next[id];
      else next[id] = m;
      return next;
    });
  }

  async function run(fn: () => Promise<unknown>, okMsg: string, setErr?: (m: string | null) => void) {
    setBusy(true);
    setError(null);
    if (setErr) setErr(null);
    try {
      await fn();
      await reload();
      toast("ok", okMsg);
      return true;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "操作失败";
      if (setErr) setErr(msg);
      else setError(msg);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || !draft.username.trim() || !draft.password) return;
    const dailyLimit = draft.dailyLimit.trim();
    const ok = await run(
      async () => {
        await api.post("/api/admin/users", {
          username: draft.username.trim(),
          password: draft.password,
          ...(dailyLimit === "" ? {} : { dailyLimit: Number(dailyLimit) }),
        });
        setDraft(empty);
      },
      "账号已创建",
      setCreateError,
    );
    if (ok) setCreateOpen(false);
  }

  async function toggleEnabled(a: AccountItem) {
    setLimitEdits((m) => ({ ...m, [a.id]: m[a.id] ?? String(a.dailyLimit) }));
    await run(
      () => api.patch(`/api/admin/users/${a.id}`, { enabled: !a.enabled }),
      a.enabled ? "账号已禁用，其全部会话已撤销" : "账号已启用",
    );
  }

  async function saveLimit(a: AccountItem) {
    const raw = (limitEdits[a.id] ?? String(a.dailyLimit)).trim();
    const value = Number(raw);
    if (!raw || !Number.isSafeInteger(value) || value < 0) {
      setLimitErr(a.id, "每日上限必须是不小于 0 的整数（0 表示禁止新提交）");
      return;
    }
    await run(
      () => api.patch(`/api/admin/users/${a.id}`, { dailyLimit: value }),
      "每日上限已更新",
      (m) => setLimitErr(a.id, m),
    );
  }

  async function resetPassword(a: AccountItem, password: string) {
    if (password === "") {
      throw new Error("新密码不能为空");
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/admin/users/${a.id}/password`, { password });
      await reload();
      setBusy(false);
      setPwTarget(null);
      toast("ok", "密码已重置，该账号的旧会话已全部撤销");
    } finally {
      setBusy(false);
    }
  }

  usePageEdits(
    Boolean(
      draft.username ||
        draft.password ||
        draft.dailyLimit ||
        accounts?.some((a) => limitEdits[a.id] !== undefined && limitEdits[a.id] !== String(a.dailyLimit)),
    ),
    busy,
  );
  const busyTitle = busy ? "有操作进行中，稍候重试" : undefined;

  const shownAccounts = (accounts ?? []).filter(
    (a) =>
      a.username.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
      (!accountFilter || a.enabled === (accountFilter === "enabled")),
  );
  const accountTotal = accounts?.length ?? 0;
  const enabledTotal = accounts?.filter((a) => a.enabled).length ?? 0;
  const usedToday = accounts?.reduce((sum, a) => sum + a.used, 0) ?? 0;
  const remainingToday = accounts?.reduce((sum, a) => sum + a.remaining, 0) ?? 0;

  return (
    <div className="accounts-page space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">账号</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            管理普通账号的登录状态与每日提交额度。额度由同一账号的所有设备共享。
          </p>
        </div>
        <Button
          variant="default"
          type="button"
          onClick={() => {
            setCreateOpen(true);
            requestAnimationFrame(() => document.getElementById("un")?.focus());
          }}
        >
          <Plus className="size-3.5" />
          新建账号
        </Button>
      </div>

      {error && <InlineError message={error} onRetry={() => void reload()} />}
      {listError && <InlineError message={listError} onRetry={() => void reload()} />}

      {/* 指标卡片 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border-primary/25 bg-primary/[0.04]">
          <CardContent className="flex items-center justify-between p-3.5">
            <div>
              <div className="text-xs text-muted-foreground">账号总数</div>
              <div className="tnum mt-1 text-2xl font-semibold tracking-tight text-foreground">
                {accounts === null ? "—" : accountTotal}
                <span className="ml-1 text-xs font-normal text-muted-foreground">个</span>
              </div>
            </div>
            <span className="grid size-8 place-items-center rounded-md bg-primary/10 text-primary">
              <Users className="size-4" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-3.5">
            <div>
              <div className="text-xs text-muted-foreground">启用中</div>
              <div className="tnum mt-1 text-2xl font-semibold tracking-tight text-foreground">
                {accounts === null ? "—" : enabledTotal}
                <span className="ml-1 text-xs font-normal text-muted-foreground">个</span>
              </div>
            </div>
            <span className="grid size-8 place-items-center rounded-md bg-[var(--tone-ok-bg)] text-[var(--tone-ok-text)]">
              <CheckCircle2 className="size-4" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-3.5">
            <div>
              <div className="text-xs text-muted-foreground">今日提交</div>
              <div className="tnum mt-1 text-2xl font-semibold tracking-tight text-foreground">
                {accounts === null ? "—" : usedToday}
                <span className="ml-1 text-xs font-normal text-muted-foreground">次</span>
              </div>
            </div>
            <span className="grid size-8 place-items-center rounded-md bg-[var(--tone-info-bg)] text-[var(--tone-info-text)]">
              <MessageSquare className="size-4" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-3.5">
            <div>
              <div className="text-xs text-muted-foreground">剩余额度</div>
              <div className="tnum mt-1 text-2xl font-semibold tracking-tight text-foreground">
                {accounts === null ? "—" : remainingToday}
                <span className="ml-1 text-xs font-normal text-muted-foreground">次</span>
              </div>
            </div>
            <span className="grid size-8 place-items-center rounded-md bg-[var(--tone-warn-bg)] text-[var(--tone-warn-text)]">
              <Clock className="size-4" />
            </span>
          </CardContent>
        </Card>
      </div>

      {/* 筛选工具栏 */}
      {accounts && accounts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch label="搜索用户名" value={query} onChange={setQuery} className="max-w-sm" />
          <OptionSelect
            ariaLabel="账号状态筛选"
            value={accountFilter}
            onValueChange={setAccountFilter}
            className="w-[140px]"
            options={[
              { value: "", label: "全部状态" },
              { value: "enabled", label: "已启用" },
              { value: "disabled", label: "已禁用" },
            ]}
          />
        </div>
      )}

      {/* 账号表格 / 移动卡片 */}
      <Card className="overflow-hidden">
        {accounts === null && listError ? (
          <EmptyState title="账号列表未加载" hint="点击上方的重试按钮重新读取账号。" />
        ) : accounts === null ? (
          <div>
            <p className="px-4 pt-4 text-xs text-muted-foreground">加载中…</p>
            <SkeletonRows rows={3} />
          </div>
        ) : accounts.length === 0 ? (
          <EmptyState
            title="还没有普通账号"
            hint="点击右上角「新建账号」创建第一个账号。"
            action={
              <Button size="sm" type="button" onClick={() => setCreateOpen(true)}>
                新建账号
              </Button>
            }
          />
        ) : shownAccounts.length === 0 ? (
          <EmptyState
            title="没有匹配的账号"
            action={
              <Button
                type="button"
                onClick={() => {
                  setQuery("");
                  setAccountFilter("");
                }}
              >
                清除筛选
              </Button>
            }
          />
        ) : isMd ? (
          <Table className="directory-table accounts-directory">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>用户名</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>每日上限</TableHead>
                <TableHead>今日已用</TableHead>
                <TableHead>剩余次数</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shownAccounts.map((a) => {
                const pct = a.dailyLimit > 0 ? Math.min(100, (a.used / a.dailyLimit) * 100) : 0;
                const full = a.dailyLimit > 0 && a.used >= a.dailyLimit;
                return (
                  <TableRow key={a.id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span
                          className={cn(
                            "grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold",
                            a.enabled ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                          )}
                          aria-hidden="true"
                        >
                          {a.username.slice(0, 1).toUpperCase()}
                        </span>
                        <code className="font-mono text-xs font-medium text-foreground">{a.username}</code>
                      </div>
                    </TableCell>
                    <TableCell>{statusTag(a.enabled)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Input
                          aria-label={`${a.username} 每日上限`}
                          className="tnum h-7 w-20 text-xs"
                          value={limitEdits[a.id] ?? String(a.dailyLimit)}
                          onChange={(e) => {
                            setLimitEdits((m) => ({ ...m, [a.id]: e.target.value }));
                            setLimitErr(a.id, null);
                          }}
                        />
                        <Button size="sm" type="button" disabled={busy} title={busyTitle} onClick={() => saveLimit(a)}>
                          保存
                        </Button>
                      </div>
                      {limitErrors[a.id] && (
                        <div className="mt-1 text-xs text-destructive" role="alert">
                          {limitErrors[a.id]}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Progress
                          value={pct}
                          className="w-20"
                          indicatorClassName={full ? "bg-destructive" : undefined}
                        />
                        <span className="tnum text-xs text-muted-foreground">
                          {a.used} / {a.dailyLimit}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="tnum text-xs">
                      <b className={a.remaining === 0 ? "text-destructive" : "text-foreground"}>{a.remaining}</b>
                      <span className="ml-1.5 text-muted-foreground" title={`${resetLabel(a.resetAt)}刷新`}>
                        （{resetDate(a.resetAt)}刷新）
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          type="button"
                          disabled={busy}
                          title={busyTitle}
                          onClick={() => toggleEnabled(a)}
                        >
                          {a.enabled ? "禁用" : "启用"}
                        </Button>
                        <Button
                          variant="dangerOutline"
                          size="sm"
                          type="button"
                          disabled={busy}
                          title={busyTitle}
                          onClick={() => setPwTarget(a)}
                        >
                          重置密码
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <div className="divide-y divide-border">
            {shownAccounts.map((a) => (
              <div key={a.id} className="space-y-3 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold",
                        a.enabled ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                      )}
                      aria-hidden="true"
                    >
                      {a.username.slice(0, 1).toUpperCase()}
                    </span>
                    <code className="truncate font-mono text-sm font-medium">{a.username}</code>
                  </div>
                  {statusTag(a.enabled)}
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={`${a.username} 每日上限`}
                    className="tnum w-24"
                    value={limitEdits[a.id] ?? String(a.dailyLimit)}
                    onChange={(e) => {
                      setLimitEdits((m) => ({ ...m, [a.id]: e.target.value }));
                      setLimitErr(a.id, null);
                    }}
                  />
                  <Button size="sm" type="button" disabled={busy} onClick={() => saveLimit(a)}>
                    保存上限
                  </Button>
                </div>
                {limitErrors[a.id] && (
                  <div className="text-xs text-destructive" role="alert">
                    {limitErrors[a.id]}
                  </div>
                )}
                <div className="tnum flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>
                    已用 {a.used} / {a.dailyLimit}
                  </span>
                  <span>
                    剩余 <b className={a.remaining === 0 ? "text-destructive" : "text-foreground"}>{a.remaining}</b>（
                    {resetDate(a.resetAt)}刷新）
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-border/70 pt-2.5">
                  <Button size="sm" type="button" disabled={busy} onClick={() => toggleEnabled(a)}>
                    {a.enabled ? "禁用" : "启用"}
                  </Button>
                  <Button
                    variant="dangerOutline"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => setPwTarget(a)}
                  >
                    重置密码
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {accounts !== null && accounts.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground">
            <span>额度在北京时间 00:00 统一刷新</span>
            <span className="tnum" role="status">
              {query || accountFilter
                ? `显示 ${shownAccounts.length} / ${accounts.length} 个账号`
                : `共 ${accounts.length} 个账号`}
            </span>
          </div>
        )}
      </Card>

      {/* 新建账号侧滑 Sheet */}
      <Sheet open={createOpen} onOpenChange={setCreateOpen}>
        <SheetContent side="right" className="w-full md:max-w-[420px]">
          <SheetHeader>
            <SheetTitle>新建账号</SheetTitle>
            <SheetDescription>写入本服务器的账号列表；创建后立即可用于登录与提交反馈。</SheetDescription>
          </SheetHeader>
          <form id="create-account-form" onSubmit={create} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <Field id="un" label="用户名" hint="登录时使用的名称，由后台创建与分发。">
              {(ctl) => (
                <Input
                  {...ctl}
                  value={draft.username}
                  onChange={(e) => {
                    setDraft({ ...draft, username: e.target.value });
                    setCreateError(null);
                  }}
                />
              )}
            </Field>
            <Field id="up" label="密码" hint="分发给使用者；遗忘时可在列表中重置。">
              {(ctl) => (
                <Input
                  {...ctl}
                  type="password"
                  autoComplete="new-password"
                  value={draft.password}
                  onChange={(e) => {
                    setDraft({ ...draft, password: e.target.value });
                    setCreateError(null);
                  }}
                />
              )}
            </Field>
            <Field id="ul" label="每日上限" hint="留空使用服务端默认 3；0 表示禁止新提交。">
              {(ctl) => (
                <Input
                  {...ctl}
                  inputMode="numeric"
                  value={draft.dailyLimit}
                  onChange={(e) => {
                    setDraft({ ...draft, dailyLimit: e.target.value });
                    setCreateError(null);
                  }}
                />
              )}
            </Field>
            {createError && <InlineError message={createError} />}
          </form>
          <SheetFooter className="justify-end">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="default"
              type="submit"
              form="create-account-form"
              disabled={busy || !draft.username.trim() || !draft.password}
              title={
                busy ? busyTitle : !draft.username.trim() || !draft.password ? "填写用户名与密码后可创建" : undefined
              }
            >
              创建账号
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {pwTarget && (
        <PromptDialog
          title={`重置「${pwTarget.username}」的密码`}
          body={<p>新密码不会显示在列表中；重置后该账号的旧会话将全部撤销。</p>}
          label="新密码"
          inputType="password"
          autoComplete="new-password"
          confirmLabel="重置密码"
          danger
          onClose={() => setPwTarget(null)}
          onSubmit={(v) => resetPassword(pwTarget, v)}
        />
      )}
    </div>
  );
}

function statusTag(enabled: boolean): ReactNode {
  return enabled ? <Badge tone="ok">启用</Badge> : <Badge tone="err">已禁用</Badge>;
}

function resetLabel(resetAt: string): string {
  const d = new Date(resetAt);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleString()} `;
}

function resetDate(resetAt: string): string {
  const d = new Date(resetAt);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString();
}
