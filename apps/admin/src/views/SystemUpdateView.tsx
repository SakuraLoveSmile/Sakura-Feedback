import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { publishAdminBadges } from "@/lib/admin-preferences";
import { ApiError, api, type SystemUpdateStatus } from "../api.ts";
import { InlineError, InlineOk, SectionIcon, SkeletonRows } from "../ui.tsx";

function fmt(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

export default function SystemUpdateView() {
  const [status, setStatus] = useState<SystemUpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const s = await api.get<SystemUpdateStatus>("/api/admin/system/update");
    setStatus(s);
    setError(null);
    publishAdminBadges({ updateAvailable: s.check.state === "ok" });
    return s;
  }, []);

  useEffect(() => {
    void loadStatus().catch((e) => setError(e instanceof ApiError ? e.message : "加载失败"));
  }, [loadStatus]);

  async function check() {
    setChecking(true);
    setCheckError(null);
    setNotice(null);
    try {
      const r = await api.post<{ check: SystemUpdateStatus["check"] }>("/api/admin/system/update/check");
      setStatus((prev) => (prev ? { ...prev, check: r.check } : prev));
      publishAdminBadges({ updateAvailable: r.check.state === "ok" });
      setNotice(
        r.check.state === "up_to_date"
          ? "当前已是最新稳定版"
          : r.check.state === "ok"
            ? "发现新版本，请到服务器上手动更新"
            : null,
      );
    } catch (err) {
      setCheckError(err instanceof ApiError ? err.message : "检查失败");
    } finally {
      setChecking(false);
    }
  }

  if (!status) {
    return (
      <div className="update-page space-y-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">系统更新</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">当前版本与最新稳定版检查。</p>
        </div>
        {error ? (
          <InlineError
            message={error}
            onRetry={() => void loadStatus().catch((e) => setError(e instanceof ApiError ? e.message : "加载失败"))}
          />
        ) : (
          <Card>
            <CardContent className="pt-4">
              <SkeletonRows rows={3} />
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  const checkInfo = status.check;
  const latest = checkInfo.state === "up_to_date" || checkInfo.state === "ok" ? checkInfo.latest : null;
  const stateTag =
    checkInfo.state === "never" ? (
      <Badge tone="neutral">尚未检查</Badge>
    ) : checkInfo.state === "failed" ? (
      <Badge tone="err">检查失败</Badge>
    ) : checkInfo.state === "up_to_date" ? (
      <Badge tone="ok">已是最新</Badge>
    ) : (
      <Badge tone="info">可更新</Badge>
    );
  const stateText =
    checkInfo.state === "never"
      ? "尚未检查过"
      : checkInfo.state === "failed"
        ? "检查失败，可重试"
        : checkInfo.state === "up_to_date"
          ? "已是最新稳定版"
          : "发现新版本，请在服务器上更新";
  const noteLines = (latest?.notes ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean);

  return (
    <div className="update-page space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">系统更新</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          只检查是否有新版本；安装更新请在服务器上手动执行，检查失败不影响正在运行的服务。
        </p>
      </div>

      {error && <InlineError message={error} onRetry={() => void loadStatus().catch(() => undefined)} />}
      {notice && <InlineOk message={notice} />}

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">当前运行版本</div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="tnum font-mono text-2xl font-semibold tracking-tight text-foreground">
                {status.current.version}
              </span>
              <span className="text-[13px] text-muted-foreground">{stateText}</span>
            </div>
            <div className="tnum flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>上次检查：{checkInfo.state === "never" ? "尚未检查" : fmt(checkInfo.checkedAt)}</span>
              <span>
                自动检查：
                {status.config.checkIntervalMs > 0
                  ? `每 ${Math.round(status.config.checkIntervalMs / 3600_000)} 小时`
                  : "已关闭"}
              </span>
              <span>来源：{status.config.manifestUrl ? "版本清单" : "已关闭"}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {stateTag}
            <Button
              size="sm"
              type="button"
              onClick={check}
              disabled={checking || !status.config.manifestUrl}
              title={
                checking
                  ? "正在检查…"
                  : !status.config.manifestUrl
                    ? "已关闭更新检查（FEEDBACK_UPDATE_MANIFEST_URL=off），无法手动检查"
                    : undefined
              }
              aria-busy={checking}
            >
              <RefreshCw className="size-3.5" />
              {checking ? "检查中…" : "检查更新"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {!status.config.manifestUrl && (
        <p className="text-xs text-muted-foreground">
          已关闭更新检查（FEEDBACK_UPDATE_MANIFEST_URL=off），无法手动检查。
        </p>
      )}
      {checkError && <InlineError message={checkError} onRetry={() => void check()} />}
      {checkInfo.state === "failed" && (
        <InlineError
          message={`检查失败：${checkInfo.failedMessage ?? "未知原因"}${checkInfo.failedCode ? `（${checkInfo.failedCode}）` : ""}`}
        />
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center">
              <SectionIcon name="apps" />
              版本信息
            </CardTitle>
            <Badge tone="neutral">版本清单</Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
              <dt className="text-muted-foreground">当前版本</dt>
              <dd className="tnum font-mono text-foreground">{status.current.version}</dd>
              <dt className="text-muted-foreground">最新稳定版</dt>
              <dd className="flex flex-wrap items-center gap-1.5">
                {latest ? (
                  <>
                    <code className="font-mono text-foreground">{latest.version}</code>
                    {stateTag}
                  </>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </dd>
              <dt className="text-muted-foreground">发布时间</dt>
              <dd className="tnum text-muted-foreground">{latest ? fmt(latest.publishedAt) : "—"}</dd>
              <dt className="text-muted-foreground">检查来源</dt>
              <dd className="min-w-0 break-all">
                {status.config.manifestUrl ? (
                  <code className="font-mono text-[11px]">{status.config.manifestUrl}</code>
                ) : (
                  <span className="text-muted-foreground">已关闭（FEEDBACK_UPDATE_MANIFEST_URL=off）</span>
                )}
                {checkInfo.source ? (
                  <span className="ml-1 text-muted-foreground">（本次来源：{checkInfo.source}）</span>
                ) : null}
              </dd>
              <dt className="text-muted-foreground">自动检查</dt>
              <dd className="text-muted-foreground">
                {status.config.checkIntervalMs > 0
                  ? `每 ${Math.round(status.config.checkIntervalMs / 3600_000)} 小时一次（只检查，绝不自动安装）`
                  : status.config.manifestUrl
                    ? "仅手动检查"
                    : "已关闭"}
              </dd>
              {latest?.image && (
                <>
                  <dt className="text-muted-foreground">镜像</dt>
                  <dd className="min-w-0 break-all font-mono text-[11px]">
                    {latest.image}
                    {latest.digest ? <span className="ml-1 text-muted-foreground">（{latest.digest}）</span> : null}
                  </dd>
                </>
              )}
            </dl>
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>检查来源与自动检查间隔由服务器环境变量控制；本页不提供在线安装。</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center">
              <SectionIcon name="file" />
              发布说明
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {latest ? (
              noteLines.length > 0 ? (
                <ul className="space-y-2 text-[13px] text-foreground">
                  {noteLines.map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">该版本清单未包含发布说明。</p>
              )
            ) : (
              <p className="text-xs text-muted-foreground">
                {status.config.manifestUrl
                  ? "检查更新后可查看最新稳定版的发布说明。"
                  : "更新检查已关闭，暂无发布说明。"}
              </p>
            )}
            {latest?.releaseUrl && (
              <Button size="sm" variant="outline" asChild>
                <a href={latest.releaseUrl} target="_blank" rel="noreferrer">
                  查看完整发布页
                  <ExternalLink className="size-3.5" />
                </a>
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center">
            <SectionIcon name="update" />
            如何在服务器上更新
          </CardTitle>
          <Button
            size="sm"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText("bash deploy/update.sh");
                setCopyMessage("已复制更新命令");
              } catch {
                setCopyMessage("请选中下方命令手动复制。");
              }
            }}
          >
            {copyMessage === "已复制更新命令" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            复制更新命令
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            进入部署目录执行下面的命令。脚本会先备份数据卷，再拉取镜像并重建服务；详见部署文档「升级」一节。
          </p>
          {copyMessage && (
            <p className="text-xs font-medium text-primary" role="status">
              {copyMessage}
            </p>
          )}
          <pre className="overflow-x-auto rounded-lg border border-border bg-muted/60 p-3.5 font-mono text-xs leading-6 text-foreground">
            <span className="text-muted-foreground">$</span> bash deploy/update.sh
            {"\n"}
            <span className="text-muted-foreground"># 或手动：</span>
            {"\n"}
            <span className="text-muted-foreground">$</span> docker compose pull &amp;&amp; docker compose up -d
          </pre>
        </CardContent>
      </Card>
    </div>
  );
}
