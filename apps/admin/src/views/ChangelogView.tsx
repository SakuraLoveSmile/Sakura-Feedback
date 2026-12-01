import { Copy, ExternalLink, Eye, FileText, Link2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  ApiError,
  api,
  type ChangelogEntry,
  type ChangelogEntryType,
  type ChangelogRelease,
  type FeedbackAppOption,
  type FeedbackListItem,
} from "../api.ts";
import { usePageEdits } from "../page-edits.ts";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  InlineError,
  Modal,
  OptionSelect,
  SectionIcon,
  SkeletonRows,
  useToast,
} from "../ui.tsx";

const GROUPS: { type: ChangelogEntryType; label: string }[] = [
  { type: "added", label: "新增" },
  { type: "improved", label: "改进" },
  { type: "fixed", label: "修复" },
];

type DraftEntry = ChangelogEntry & { key: string };
interface Draft {
  version: string;
  releaseDate: string;
  summary: string;
  upgradeNotes: string;
  entries: DraftEntry[];
}

let entrySequence = 0;
function entryKey(): string {
  return `changelog-entry-${++entrySequence}`;
}

function newEntry(): DraftEntry {
  return { key: entryKey(), type: "improved", title: "", description: "", feedbacks: [] };
}

function toDraft(release: ChangelogRelease | null): Draft {
  if (!release) {
    return {
      version: "",
      releaseDate: new Intl.DateTimeFormat("sv-SE").format(new Date()),
      summary: "",
      upgradeNotes: "",
      entries: [newEntry()],
    };
  }
  return {
    version: release.version,
    releaseDate: release.releaseDate,
    summary: release.summary,
    upgradeNotes: release.upgradeNotes,
    entries: release.entries.map((e) => ({ ...e, key: entryKey() })),
  };
}

function payload(draft: Draft) {
  return { ...draft, entries: draft.entries.map(({ key: _key, ...entry }) => entry) };
}

function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : "操作失败，请检查连接后重试";
}

function FeedbackPicker({
  appId,
  selected,
  onChoose,
  onClose,
}: {
  appId: string;
  selected: Set<string>;
  onChoose: (item: FeedbackListItem) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<FeedbackListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const epoch = useRef(0);

  const load = useCallback(
    async (nextCursor: string | null) => {
      const requestEpoch = ++epoch.current;
      setBusy(true);
      setError(null);
      const params = new URLSearchParams({ appId, view: "all", limit: "30", q: query });
      if (nextCursor) params.set("cursor", nextCursor);
      try {
        const result = await api.get<{ items: FeedbackListItem[]; nextCursor: string | null }>(
          `/api/admin/feedback?${params}`,
        );
        if (epoch.current !== requestEpoch) return;
        setItems((prev) => (nextCursor ? [...prev, ...result.items] : result.items));
        setCursor(result.nextCursor);
      } catch (e) {
        if (epoch.current === requestEpoch) setError(errorMessage(e));
      } finally {
        if (epoch.current === requestEpoch) setBusy(false);
      }
    },
    [appId, query],
  );

  useEffect(() => {
    setItems([]);
    setCursor(null);
    void load(null);
    return () => {
      epoch.current++;
    };
  }, [load]);

  return (
    <Modal title="关联这款软件的反馈" onClose={onClose} wide>
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          选择后带入提出者署名；空白条目也会带入反馈标题，请在发布前确认表述。
        </p>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <Input
            aria-label="搜索关联反馈"
            type="search"
            maxLength={200}
            placeholder="搜索标题或内容"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1"
          />
          <Button type="submit" disabled={busy}>
            搜索
          </Button>
        </form>
        {error && <InlineError message={error} onRetry={() => void load(cursor)} />}
        {busy && items.length === 0 ? (
          <SkeletonRows rows={3} />
        ) : (
          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {items.map((item) => (
              <div
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/25 px-3 py-2.5"
                key={item.id}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="truncate text-[13px] font-medium text-foreground">
                    {item.title || item.textPreview || "未命名反馈"}
                  </div>
                  <div className="tnum text-xs text-muted-foreground">
                    {item.username || "匿名用户"} · {item.issueStatus === "resolved" ? "已解决" : "跟进中"} ·{" "}
                    {item.createdAt.slice(0, 10)}
                  </div>
                </div>
                <Button size="sm" type="button" disabled={selected.has(item.id)} onClick={() => onChoose(item)}>
                  {selected.has(item.id) ? "已关联" : "选择"}
                </Button>
              </div>
            ))}
            {!busy && !items.length && !error && (
              <EmptyState title="没有匹配的反馈" hint="只显示当前软件收件箱和已归档区的反馈。" />
            )}
          </div>
        )}
        {cursor && (
          <div className="text-center">
            <Button type="button" size="sm" disabled={busy} onClick={() => void load(cursor)}>
              {busy ? "加载中…" : "加载更多反馈"}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ReleasePreview({ draft }: { draft: Draft }) {
  return (
    <article className="changelog-preview space-y-4 text-[13px] leading-relaxed" aria-label="更新日志预览">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-3">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">{draft.version || "版本号"}</h2>
        <time className="tnum text-xs text-muted-foreground" dateTime={draft.releaseDate}>
          {draft.releaseDate}
        </time>
      </div>
      {draft.summary && <p className="whitespace-pre-wrap text-muted-foreground">{draft.summary}</p>}
      {GROUPS.map((group) => {
        const entries = draft.entries.filter((entry) => entry.type === group.type);
        return (
          entries.length > 0 && (
            <section key={group.type} className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</h3>
              <ul className="space-y-2.5">
                {entries.map((entry) => {
                  const credits = [
                    ...new Set(entry.feedbacks.map((f) => (f.creditName === null ? "匿名用户" : f.creditName.trim()))),
                  ].filter(Boolean);
                  return (
                    <li key={entry.key} className="rounded-md border border-border bg-muted/25 px-3 py-2.5 space-y-1">
                      <strong className="block font-medium text-foreground">{entry.title || "条目标题"}</strong>
                      {entry.description && (
                        <p className="whitespace-pre-wrap text-xs text-muted-foreground">{entry.description}</p>
                      )}
                      {credits.length > 0 && (
                        <p className="text-[11px] text-primary">感谢 {credits.join("、")} 提出反馈。</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )
        );
      })}
      {draft.upgradeNotes && (
        <section className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
          <h3 className="text-xs font-semibold text-foreground">升级说明</h3>
          <p className="whitespace-pre-wrap text-xs text-muted-foreground">{draft.upgradeNotes}</p>
        </section>
      )}
    </article>
  );
}

export default function ChangelogView() {
  const toast = useToast();
  const [apps, setApps] = useState<FeedbackAppOption[] | null>(null);
  const [appId, setAppId] = useState("");
  const [items, setItems] = useState<ChangelogRelease[]>([]);
  const [saved, setSaved] = useState<ChangelogRelease | null>(null);
  const [draft, setDraft] = useState<Draft>(() => toDraft(null));
  const [baseline, setBaseline] = useState(() => JSON.stringify(payload(draft)));
  const [loading, setLoading] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [discard, setDiscard] = useState<{ run: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appError, setAppError] = useState<string | null>(null);
  const [pickerKey, setPickerKey] = useState<string | null>(null);
  const [feedbackLabels, setFeedbackLabels] = useState<Record<string, FeedbackListItem>>({});
  const epoch = useRef(0);
  const dirty = JSON.stringify(payload(draft)) !== baseline;
  usePageEdits(dirty, busy);
  const published = saved?.publishedAt != null;
  const selectedApp = apps?.find((app) => app.appId === appId);
  const pageUrl = `/changelog/${encodeURIComponent(appId)}`;

  const openRelease = useCallback((release: ChangelogRelease | null) => {
    const next = toDraft(release);
    setSaved(release);
    setDraft(next);
    setBaseline(JSON.stringify(payload(next)));
    setError(null);
    setPickerKey(null);
  }, []);

  const loadApps = useCallback(async () => {
    setAppError(null);
    try {
      const { items: result } = await api.get<{ items: FeedbackAppOption[] }>("/api/admin/changelog/apps");
      setApps(result);
      setAppId((current) => current || result[0]?.appId || "");
    } catch (e) {
      setAppError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  const loadReleases = useCallback(async () => {
    const requestEpoch = ++epoch.current;
    openRelease(null);
    setReleaseError(null);
    setItems([]);
    setFeedbackLabels({});
    if (!appId) return;
    setLoading(true);
    await api
      .get<{ items: ChangelogRelease[] }>(`/api/admin/changelog?${new URLSearchParams({ appId })}`)
      .then((result) => {
        if (epoch.current !== requestEpoch) return;
        setItems(result.items);
        openRelease(result.items[0] ?? null);
      })
      .catch((e: unknown) => {
        if (epoch.current === requestEpoch) setReleaseError(errorMessage(e));
      })
      .finally(() => {
        if (epoch.current === requestEpoch) setLoading(false);
      });
  }, [appId, openRelease]);

  useEffect(() => {
    void loadReleases();
    return () => {
      epoch.current++;
    };
  }, [loadReleases]);

  function changeDraft(run: () => void) {
    if (dirty) setDiscard({ run });
    else run();
  }

  function updateEntry(key: string, update: Partial<ChangelogEntry>) {
    setDraft((prev) => ({
      ...prev,
      entries: prev.entries.map((entry) => (entry.key === key ? { ...entry, ...update } : entry)),
    }));
  }

  function remember(release: ChangelogRelease) {
    setItems((prev) =>
      [release, ...prev.filter((item) => item.id !== release.id)].sort(
        (a, b) => b.releaseDate.localeCompare(a.releaseDate) || b.createdAt.localeCompare(a.createdAt),
      ),
    );
    openRelease(release);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = { appId, ...payload(draft) };
      const result = saved
        ? await api.put<ChangelogRelease>(`/api/admin/changelog/${saved.id}`, {
            ...body,
            expectedRevision: saved.revision,
          })
        : await api.post<ChangelogRelease>("/api/admin/changelog", body);
      remember(result);
      toast("ok", "草稿已保存，尚未对外发布");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function changePublication() {
    if (!saved) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<ChangelogRelease>(
        `/api/admin/changelog/${saved.id}/${published ? "unpublish" : "publish"}`,
        { expectedRevision: saved.revision },
      );
      remember(result);
      toast("ok", published ? "已取消发布，可继续编辑" : "已发布，软件展示页和接口已可读取");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function copyMarkdown() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/changelog/${encodeURIComponent(appId)}/markdown`, { credentials: "omit" });
      if (!response.ok) throw new Error("markdown_fetch_failed");
      await navigator.clipboard.writeText(await response.text());
      toast("ok", "已复制这款软件所有已发布版本的 Markdown");
    } catch {
      setError("复制失败，请打开 Markdown 文件后手动复制。");
    } finally {
      setBusy(false);
    }
  }

  const pickerEntry = draft.entries.find((entry) => entry.key === pickerKey);
  const locked = busy || published || loading || Boolean(releaseError);

  return (
    <div className="changelog-page space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">更新日志</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">按软件编写版本记录，关联反馈并预览发布内容。</p>
      </div>

      {appError && <InlineError message={appError} onRetry={() => void loadApps()} />}

      <Card>
        <CardContent className="flex flex-wrap items-end justify-between gap-4 pt-4">
          <div className="w-full max-w-md">
            <Field id="changelog-app" label="选择软件" hint={dirty ? "当前版本还有未保存的修改。" : undefined}>
              {(ctl) => (
                <OptionSelect
                  id={ctl.id}
                  ariaLabel="选择软件"
                  value={appId}
                  disabled={busy || !apps?.length}
                  onValueChange={(next) => changeDraft(() => setAppId(next))}
                  options={
                    apps?.length
                      ? apps.map((app) => ({
                          value: app.appId,
                          label: `${app.name}${app.deleted ? "（已删除）" : ""} · ${app.appId}`,
                        }))
                      : [
                          {
                            value: "",
                            label: appError ? "软件未加载" : apps === null ? "加载软件…" : "暂无软件",
                          },
                        ]
                  }
                />
              )}
            </Field>
          </div>
          {appId && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href={pageUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="size-3.5" />
                  软件展示页
                </a>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a href={`/api/changelog/${encodeURIComponent(appId)}/markdown`} target="_blank" rel="noreferrer">
                  <FileText className="size-3.5" />
                  Markdown 文件
                </a>
              </Button>
              <Button
                variant="outline"
                size="sm"
                type="button"
                disabled={busy || !items.some((item) => item.publishedAt)}
                onClick={() => void copyMarkdown()}
              >
                <Copy className="size-3.5" />
                复制已发布 Markdown
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {selectedApp?.deleted && (
        <Alert tone="warn" role="status">
          <span>这款软件已删除：日志记录保留，公开展示已停用。</span>
        </Alert>
      )}

      {!appId && apps !== null && (
        <EmptyState title="先添加一款软件" hint="在软件配置中登记软件，或等待用户首次提交反馈后自动发现。" />
      )}

      {appId && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_360px]">
          {/* 版本列表 */}
          <aside aria-label="更新日志版本">
            <Card className="overflow-hidden">
              <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-border py-3">
                <CardTitle className="flex items-center text-sm">
                  <SectionIcon name="archive" />
                  版本记录
                </CardTitle>
                <Button
                  size="sm"
                  type="button"
                  disabled={busy || loading || !!releaseError || selectedApp?.deleted}
                  onClick={() => changeDraft(() => openRelease(null))}
                >
                  <Plus className="size-3.5" />
                  新建
                </Button>
              </CardHeader>
              <CardContent className="p-2.5">
                {releaseError ? (
                  <InlineError message={releaseError} onRetry={() => void loadReleases()} />
                ) : loading ? (
                  <SkeletonRows rows={3} />
                ) : items.length ? (
                  <div className="space-y-1.5">
                    {items.map((item) => {
                      const active = saved?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={active}
                          disabled={busy}
                          onClick={() => {
                            if (item.id !== saved?.id) changeDraft(() => openRelease(item));
                          }}
                          className={cn(
                            "w-full rounded-md border px-3 py-2.5 text-left transition-colors",
                            active ? "border-primary bg-primary/[0.06]" : "border-border bg-card hover:bg-accent/50",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <strong className="tnum font-mono text-[13px] font-semibold text-foreground">
                              {item.version}
                            </strong>
                            <Badge tone={item.publishedAt ? "ok" : "neutral"}>
                              {item.publishedAt ? "已发布" : "草稿"}
                            </Badge>
                          </div>
                          <div className="tnum mt-1 text-[11px] text-muted-foreground">
                            {item.releaseDate} · {item.entries.length} 项更新
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="p-2 text-xs text-muted-foreground">还没有版本记录，可以编写第一份更新日志。</p>
                )}
              </CardContent>
            </Card>
          </aside>

          {/* 编辑器 */}
          {!releaseError && !loading && (
            <Card>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void save();
                }}
              >
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-border py-3.5">
                  <div className="flex items-center gap-2">
                    <CardTitle>{saved ? `${saved.version} · ${published ? "已发布" : "草稿"}` : "新建版本"}</CardTitle>
                    {dirty && <Badge tone="warn">未保存</Badge>}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    className="xl:hidden"
                    onClick={() => setPreviewOpen(true)}
                  >
                    <Eye className="size-3.5" />
                    预览当前版本
                  </Button>
                </CardHeader>

                <CardContent className="space-y-4 pt-4">
                  {published && (
                    <Alert tone="info" className="text-xs">
                      这个版本已对外展示。需要修改时，请先取消发布。
                    </Alert>
                  )}
                  {error && <InlineError message={error} />}

                  <fieldset className="space-y-4 border-0 p-0 m-0 min-w-0" disabled={locked || selectedApp?.deleted}>
                    <legend className="sr-only">版本信息与更新条目</legend>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field id="changelog-version-input" label="版本号">
                        {(ctl) => (
                          <Input
                            {...ctl}
                            required
                            maxLength={80}
                            placeholder="例如 1.2.0"
                            value={draft.version}
                            onChange={(e) => setDraft({ ...draft, version: e.target.value })}
                          />
                        )}
                      </Field>
                      <Field id="changelog-date" label="发布日期">
                        {(ctl) => (
                          <Input
                            {...ctl}
                            required
                            type="date"
                            value={draft.releaseDate}
                            onChange={(e) => setDraft({ ...draft, releaseDate: e.target.value })}
                          />
                        )}
                      </Field>
                    </div>

                    <Field id="changelog-summary" label="更新摘要" hint="用一两句话说明这次更新给用户带来的变化。">
                      {(ctl) => (
                        <Textarea
                          {...ctl}
                          rows={2}
                          maxLength={2000}
                          value={draft.summary}
                          onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                        />
                      )}
                    </Field>

                    <div className="flex items-center justify-between border-t border-border pt-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">更新条目</h3>
                      <span className="tnum text-xs text-muted-foreground">{draft.entries.length} / 100</span>
                    </div>

                    <div className="space-y-3">
                      {draft.entries.map((entry, index) => (
                        <section
                          className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5"
                          key={entry.key}
                          aria-label={`更新条目 ${index + 1}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <strong className="text-xs font-semibold text-foreground">条目 {index + 1}</strong>
                            <Button
                              size="sm"
                              variant="ghost"
                              type="button"
                              aria-label={`移除条目 ${index + 1}`}
                              disabled={draft.entries.length === 1}
                              onClick={() =>
                                setDraft({ ...draft, entries: draft.entries.filter((item) => item.key !== entry.key) })
                              }
                            >
                              <Trash2 className="size-3.5" />
                              移除条目
                            </Button>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_minmax(0,1fr)]">
                            <Field id={`entry-type-${entry.key}`} label="分类">
                              {(ctl) => (
                                <OptionSelect
                                  id={ctl.id}
                                  value={entry.type}
                                  onValueChange={(v) => updateEntry(entry.key, { type: v as ChangelogEntryType })}
                                  options={GROUPS.map((g) => ({ value: g.type, label: g.label }))}
                                />
                              )}
                            </Field>
                            <Field id={`entry-title-${entry.key}`} label="条目标题">
                              {(ctl) => (
                                <Input
                                  {...ctl}
                                  required
                                  maxLength={120}
                                  placeholder="例如：修复导出文件时偶发的闪退"
                                  value={entry.title}
                                  onChange={(e) => updateEntry(entry.key, { title: e.target.value })}
                                />
                              )}
                            </Field>
                          </div>

                          <Field id={`entry-description-${entry.key}`} label="变化说明">
                            {(ctl) => (
                              <Textarea
                                {...ctl}
                                rows={2}
                                maxLength={2000}
                                placeholder="描述用户现在可以做成什么，避免直接粘贴内部讨论。"
                                value={entry.description}
                                onChange={(e) => updateEntry(entry.key, { description: e.target.value })}
                              />
                            )}
                          </Field>

                          {entry.feedbacks.map((ref, refIndex) => (
                            <div
                              className="flex flex-wrap items-end gap-2.5 rounded-md border border-border bg-card p-2.5"
                              key={ref.feedbackId}
                            >
                              <div className="min-w-[180px] flex-1">
                                <Field
                                  id={`credit-${entry.key}-${refIndex}`}
                                  label={`公开署名 ${refIndex + 1}`}
                                  hint={`关联反馈：${feedbackLabels[ref.feedbackId]?.title || ref.feedbackId}`}
                                >
                                  {(ctl) => (
                                    <Input
                                      {...ctl}
                                      required={ref.creditName !== null}
                                      disabled={ref.creditName === null}
                                      maxLength={80}
                                      placeholder={ref.creditName === null ? "匿名用户" : "填写公开昵称"}
                                      value={ref.creditName ?? ""}
                                      onChange={(e) =>
                                        updateEntry(entry.key, {
                                          feedbacks: entry.feedbacks.map((f) =>
                                            f.feedbackId === ref.feedbackId ? { ...f, creditName: e.target.value } : f,
                                          ),
                                        })
                                      }
                                    />
                                  )}
                                </Field>
                              </div>
                              <label
                                htmlFor={`anon-${entry.key}-${refIndex}`}
                                className="inline-flex h-8 cursor-pointer items-center gap-1.5 text-xs"
                              >
                                <Checkbox
                                  id={`anon-${entry.key}-${refIndex}`}
                                  checked={ref.creditName === null}
                                  onCheckedChange={(checked) =>
                                    updateEntry(entry.key, {
                                      feedbacks: entry.feedbacks.map((f) =>
                                        f.feedbackId === ref.feedbackId
                                          ? {
                                              ...f,
                                              creditName: checked
                                                ? null
                                                : feedbackLabels[ref.feedbackId]?.username || "",
                                            }
                                          : f,
                                      ),
                                    })
                                  }
                                />
                                <span>匿名</span>
                              </label>
                              <Button
                                size="sm"
                                variant="ghost"
                                type="button"
                                aria-label={`移除署名 ${refIndex + 1}`}
                                onClick={() =>
                                  updateEntry(entry.key, {
                                    feedbacks: entry.feedbacks.filter((f) => f.feedbackId !== ref.feedbackId),
                                  })
                                }
                              >
                                移除关联
                              </Button>
                            </div>
                          ))}

                          <div className="space-y-1">
                            <Button
                              size="sm"
                              type="button"
                              disabled={entry.feedbacks.length >= 20}
                              onClick={() => setPickerKey(entry.key)}
                            >
                              <Link2 className="size-3.5" />
                              关联反馈
                            </Button>
                            <p className="text-[11px] text-muted-foreground">
                              默认使用提出者账号名称，可改为公开昵称或匿名；不关联反馈的条目也可以发布。
                            </p>
                          </div>
                        </section>
                      ))}
                    </div>

                    <Button
                      size="sm"
                      type="button"
                      disabled={draft.entries.length >= 100}
                      onClick={() => setDraft({ ...draft, entries: [...draft.entries, newEntry()] })}
                    >
                      <Plus className="size-3.5" />
                      添加更新条目
                    </Button>

                    <Field
                      id="changelog-upgrade"
                      label="升级说明（可选）"
                      hint="需要用户操作、兼容性变化或已知限制放在这里。"
                    >
                      {(ctl) => (
                        <Textarea
                          {...ctl}
                          rows={3}
                          maxLength={4000}
                          value={draft.upgradeNotes}
                          onChange={(e) => setDraft({ ...draft, upgradeNotes: e.target.value })}
                        />
                      )}
                    </Field>
                  </fieldset>

                  <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 rounded-b-lg border-t border-border bg-card px-4 py-3 sm:-mx-5 sm:px-5">
                    {!published && (
                      <Button
                        variant="default"
                        type="submit"
                        disabled={locked || selectedApp?.deleted || (!dirty && saved !== null)}
                      >
                        {busy ? "处理中…" : "保存草稿"}
                      </Button>
                    )}
                    {saved && (
                      <Button
                        variant={published ? "outline" : "default"}
                        type="button"
                        disabled={busy || dirty || (selectedApp?.deleted && !published)}
                        onClick={() => void changePublication()}
                      >
                        {published ? "取消发布" : "发布更新日志"}
                      </Button>
                    )}
                    {dirty && (
                      <Button type="button" disabled={busy} onClick={() => changeDraft(() => openRelease(saved))}>
                        撤销未保存的修改
                      </Button>
                    )}
                    {error && (
                      <Button type="button" disabled={busy} onClick={() => changeDraft(() => void loadReleases())}>
                        {dirty ? "舍弃修改并重新载入" : "重新载入版本"}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </form>
            </Card>
          )}

          {/* 宽屏实时渲染预览 */}
          {!releaseError && !loading && (
            <Card className="hidden xl:block sticky top-18">
              <CardHeader className="border-b border-border py-3">
                <CardTitle className="flex items-center gap-1.5 text-sm">
                  <Eye className="size-4 text-muted-foreground" />
                  实时渲染预览
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <ReleasePreview draft={draft} />
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {previewOpen && (
        <Modal
          title="展示预览"
          wide
          onClose={() => setPreviewOpen(false)}
          actions={
            <Button type="button" onClick={() => setPreviewOpen(false)}>
              返回编辑
            </Button>
          }
        >
          <ReleasePreview draft={draft} />
        </Modal>
      )}

      {discard && (
        <ConfirmDialog
          title="放弃本版本的修改？"
          body={<p>继续后会丢弃尚未保存的编辑。</p>}
          danger
          confirmLabel="放弃修改并继续"
          onClose={() => setDiscard(null)}
          onConfirm={() => {
            setDiscard(null);
            discard.run();
          }}
        />
      )}

      {pickerEntry && (
        <FeedbackPicker
          appId={appId}
          selected={new Set(pickerEntry.feedbacks.map((f) => f.feedbackId))}
          onClose={() => setPickerKey(null)}
          onChoose={(item) => {
            setFeedbackLabels((prev) => ({ ...prev, [item.id]: item }));
            updateEntry(pickerEntry.key, {
              title: pickerEntry.title || (item.title || item.textPreview || "").slice(0, 120),
              feedbacks: [...pickerEntry.feedbacks, { feedbackId: item.id, creditName: item.username || null }],
            });
            setPickerKey(null);
          }}
        />
      )}
    </div>
  );
}
