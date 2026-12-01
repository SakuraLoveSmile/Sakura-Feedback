import { Clock, KeyRound, Link2, RefreshCw } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ApiError, api, type SessionItem } from "../api.ts";
import {
  ConfirmDialog,
  EmptyState,
  InlineError,
  ListSearch,
  OptionSelect,
  SectionIcon,
  SkeletonRows,
  useMinWidth,
  useToast,
} from "../ui.tsx";

export default function SessionsView() {
  const toast = useToast();
  const isMd = useMinWidth(768);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [revoking, setRevoking] = useState(false);
  const [sessions, setSessions] = useState<SessionItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revokeAllAsk, setRevokeAllAsk] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.get<{ sessions: SessionItem[] }>("/api/auth/sessions");
      setSessions(r.sessions);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加载失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(id: string) {
    if (revoking) return;
    setRevoking(true);
    try {
      await api.del(`/api/auth/sessions/${id}`);
      toast("ok", "会话已撤销");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "撤销失败");
    } finally {
      setRevoking(false);
    }
  }

  async function revokeAll() {
    if (revoking) return;
    setRevoking(true);
    try {
      const r = await api.post<{ revoked: number }>("/api/auth/sessions/revoke-all");
      setError(null);
      toast("ok", `已撤销 ${r.revoked} 个会话`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "撤销失败");
    } finally {
      setRevoking(false);
    }
  }

  const current = sessions?.find((s) => s.current) ?? null;
  const shown = (sessions ?? []).filter(
    (s) =>
      (!kind || s.kind === kind) &&
      (s.clientLabel || kindLabel(s.kind)).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const otherCount = sessions?.filter((s) => !s.current).length ?? 0;
  const target = sessions?.find((s) => s.id === revokeTarget);

  return (
    <div className="sessions-page space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">会话</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            当前登录的浏览器会话与客户端令牌；撤销后对应客户端需重新登录，当前会话始终保留。
          </p>
        </div>
        <Button type="button" onClick={() => void load()}>
          <RefreshCw className="size-3.5" />
          刷新
        </Button>
      </div>

      {error && <InlineError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-3">
          {sessions && sessions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <ListSearch label="搜索设备或会话名称" value={query} onChange={setQuery} className="max-w-sm" />
              <OptionSelect
                ariaLabel="会话类型筛选"
                value={kind}
                onValueChange={setKind}
                className="w-[150px]"
                options={[
                  { value: "", label: "全部类型" },
                  ...Array.from(new Set(sessions.map((s) => s.kind))).map((k) => ({ value: k, label: kindLabel(k) })),
                ]}
              />
            </div>
          )}

          <Card className="overflow-hidden">
            {sessions === null && error ? (
              <EmptyState title="会话列表未加载" hint="点击上方的重试按钮重新读取会话。" />
            ) : sessions === null ? (
              <SkeletonRows rows={4} />
            ) : sessions.length === 0 ? (
              <EmptyState
                title="没有会话"
                hint="在其他浏览器或客户端登录后，会话会自动出现在这里。"
                action={
                  <Button size="sm" type="button" onClick={() => void load()}>
                    刷新
                  </Button>
                }
              />
            ) : shown.length === 0 ? (
              <EmptyState
                title="没有匹配的会话"
                action={
                  <Button
                    type="button"
                    onClick={() => {
                      setKind("");
                      setQuery("");
                    }}
                  >
                    清除筛选
                  </Button>
                }
              />
            ) : isMd ? (
              <Table className="session-table directory-table">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>设备 / 标签</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>最近使用</TableHead>
                    <TableHead>过期</TableHead>
                    <TableHead className="text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((s) => (
                    <TableRow key={s.id} className={cn(s.current && "current bg-primary/[0.04]")}>
                      <TableCell>
                        <span className="inline-flex items-center gap-2 font-medium text-foreground">
                          <span className="grid size-7 place-items-center rounded-md border border-border bg-muted/50 text-muted-foreground">
                            {kindIcon(s.kind)}
                          </span>
                          <span className="truncate">{s.clientLabel || kindLabel(s.kind)}</span>
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{kindLabel(s.kind)}</TableCell>
                      <TableCell className="tnum text-xs text-muted-foreground">
                        {s.lastUsedAt ? (
                          <time dateTime={s.lastUsedAt} title={new Date(s.lastUsedAt).toLocaleString()}>
                            {relTime(s.lastUsedAt)}
                          </time>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="tnum text-xs text-muted-foreground">
                        <time dateTime={s.expiresAt} title={new Date(s.expiresAt).toLocaleString()}>
                          {relTime(s.expiresAt)}
                        </time>
                      </TableCell>
                      <TableCell className="text-right">
                        {s.current ? (
                          <Badge tone="info">当前</Badge>
                        ) : (
                          <Button
                            variant="dangerOutline"
                            size="sm"
                            type="button"
                            title="撤销该会话后，对应客户端需要重新登录"
                            disabled={revoking}
                            onClick={() => setRevokeTarget(s.id)}
                          >
                            撤销
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="divide-y divide-border">
                {shown.map((s) => (
                  <div key={s.id} className={cn("space-y-2.5 p-3.5", s.current && "bg-primary/[0.04]")}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="grid size-7 shrink-0 place-items-center rounded-md border border-border bg-muted/50 text-muted-foreground">
                          {kindIcon(s.kind)}
                        </span>
                        <span className="truncate text-sm font-medium text-foreground">
                          {s.clientLabel || kindLabel(s.kind)}
                        </span>
                      </div>
                      {s.current ? (
                        <Badge tone="info">当前</Badge>
                      ) : (
                        <Button
                          variant="dangerOutline"
                          size="sm"
                          type="button"
                          disabled={revoking}
                          onClick={() => setRevokeTarget(s.id)}
                        >
                          撤销
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                      <div>类型：{kindLabel(s.kind)}</div>
                      <div className="tnum">最近：{s.lastUsedAt ? relTime(s.lastUsedAt) : "—"}</div>
                      <div className="tnum col-span-2">过期：{relTime(s.expiresAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          {current && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <SectionIcon name="clock" />
                  当前会话
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border bg-muted/50 text-muted-foreground">
                    {kindIcon(current.kind)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-foreground">
                      {current.clientLabel ?? kindLabel(current.kind)}
                    </div>
                    <div className="text-xs text-muted-foreground">这是你正在使用的会话</div>
                  </div>
                </div>
                <dl className="grid grid-cols-[72px_1fr] gap-y-1.5 text-xs">
                  <dt className="text-muted-foreground">创建时间</dt>
                  <dd className="tnum text-foreground">{new Date(current.createdAt).toLocaleString()}</dd>
                  <dt className="text-muted-foreground">最近使用</dt>
                  <dd className="tnum text-foreground">
                    {current.lastUsedAt ? new Date(current.lastUsedAt).toLocaleString() : "—"}
                  </dd>
                  <dt className="text-muted-foreground">过期时间</dt>
                  <dd className="tnum text-foreground">{new Date(current.expiresAt).toLocaleString()}</dd>
                </dl>
              </CardContent>
            </Card>
          )}

          <Card className="border-[var(--tone-err-border)] bg-[var(--tone-err-bg)]/40">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="text-[var(--tone-err-text)]">危险操作</CardTitle>
              <Badge tone="err">需二次确认</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs leading-5 text-muted-foreground">
                撤销除当前会话外的全部浏览器会话与客户端令牌：相关客户端需重新登录，且此操作不可撤销。当前会话不受影响。
              </p>
              <Button
                variant="dangerOutline"
                type="button"
                disabled={revoking || !otherCount}
                onClick={() => setRevokeAllAsk(true)}
              >
                撤销其它全部会话
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {revokeAllAsk && (
        <ConfirmDialog
          title="撤销其它全部会话？"
          body={<p>将撤销当前会话以外的 {otherCount} 个会话，相关客户端需重新登录。</p>}
          confirmLabel="全部撤销"
          danger
          onClose={() => setRevokeAllAsk(false)}
          onConfirm={() => {
            setRevokeAllAsk(false);
            void revokeAll();
          }}
        />
      )}
      {revokeTarget && (
        <ConfirmDialog
          title="撤销该会话？"
          body={
            <p>将撤销「{target?.clientLabel || kindLabel(target?.kind || "会话")}」的登录。对应客户端需要重新登录。</p>
          }
          confirmLabel="撤销"
          danger
          onClose={() => setRevokeTarget(null)}
          onConfirm={() => {
            const id = revokeTarget;
            setRevokeTarget(null);
            void revoke(id);
          }}
        />
      )}
    </div>
  );
}

function kindLabel(k: string): string {
  return { cookie: "浏览器会话", client: "客户端令牌", handshake: "Web 短期令牌" }[k] ?? k;
}

function kindIcon(k: string): ReactNode {
  if (k === "client") return <KeyRound className="size-3.5" />;
  if (k === "handshake") return <Clock className="size-3.5" />;
  return <Link2 className="size-3.5" />;
}

function relTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const diff = d.getTime() - Date.now();
  if (Math.abs(diff) < 60_000) return diff >= 0 ? "1 分钟内" : "刚刚";
  const mins = Math.floor(Math.abs(diff) / 60_000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  const text = days >= 1 ? `${days} 天` : hours >= 1 ? `${hours} 小时` : `${mins} 分钟`;
  return diff < 0 ? `${text}前` : `${text}后`;
}
