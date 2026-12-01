import {
  Archive,
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
  Inbox,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Rows3,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BUILTIN_FILTER_VIEWS,
  loadCustomSavedViews,
  publishAdminBadges,
  readOverviewCollapsed,
  type SavedFilterView,
  saveCustomSavedViews,
  setTableDensity,
  useAdminBadges,
  useTableDensity,
  writeOverviewCollapsed,
} from "@/lib/admin-preferences";
import { cn } from "@/lib/utils";
import {
  ApiError,
  api,
  type FeedbackAppOption,
  type FeedbackCounts,
  type FeedbackDetail,
  type FeedbackListItem,
  ISSUE_STATUS_LABELS,
  type LifecycleAction,
  type LifecycleBatchResponse,
  type LifecycleItemResult,
  type MgmtView,
  STATUS_LABELS,
  syncFeedbacksKaneoStatus,
  VIEW_LABELS,
} from "../api.ts";
import {
  ConfirmDialog,
  EmptyState,
  InlineError,
  InlineOk,
  ListSearch,
  MoreMenu,
  OptionSelect,
  SkeletonRows,
  useToast,
} from "../ui.tsx";
import { useUrlState } from "../url.ts";
import FeedbackDrawer, { type FeedbackDrawerHandle, issueTone } from "./FeedbackDrawer.tsx";

const STATUSES = Object.keys(STATUS_LABELS);
const VIEWS: MgmtView[] = ["inbox", "archived", "trash"];
const PAGE_SIZE = 50;
const POLL_MS = 5000;
const ACTIVE_STATUSES = new Set(["received", "processing", "archiving"]);

function dayToIso(day: string, end: boolean): string | undefined {
  if (!day) return undefined;
  const d = new Date(`${day}T00:00:00`);
  if (Number.isNaN(d.getTime())) return undefined;
  if (end) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

interface PendingConfirm {
  kind: "trash" | "purge";
  items: { id: string; expectedVersion: number }[];
  remoteCount: number;
}

interface InboxOverviewStats {
  waitingAdmin: number;
  needsInfo: number;
  archivable: number;
  todayCount: number;
}

function localDayString(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function summarizeInboxItems(list: FeedbackListItem[]): InboxOverviewStats {
  const now = new Date();
  const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let waitingAdmin = 0;
  let needsInfo = 0;
  let archivable = 0;
  let todayCount = 0;
  for (const it of list) {
    if (it.issueStatus === "waiting_admin") waitingAdmin += 1;
    if (it.status === "needs_info") needsInfo += 1;
    if (it.status === "archived" || it.availableActions?.includes("archive")) archivable += 1;
    const createdMs = Date.parse(it.createdAt);
    if (!Number.isNaN(createdMs) && createdMs >= startOfTodayMs) todayCount += 1;
  }
  return { waitingAdmin, needsInfo, archivable, todayCount };
}

export default function FeedbacksView({ onOpenApps }: { onOpenApps?: () => void } = {}) {
  const toast = useToast();
  const [params, setParams] = useUrlState();
  const density = useTableDensity();
  const badges = useAdminBadges();
  const [overviewCollapsed, setOverviewCollapsed] = useState(readOverviewCollapsed);
  const lastCheckedIdRef = useRef<string | null>(null);
  const pendingShiftRef = useRef(false);

  const view = (VIEWS.includes(params.get("view") as MgmtView) ? params.get("view") : "inbox") as MgmtView;
  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "";
  const issueStatus = params.get("issueStatus") ?? "";
  const appId = params.get("appId") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const detailId = params.get("id");
  const hasDateFilter = Boolean(from || to);
  const secondaryFilterCount = [status, issueStatus, appId].filter(Boolean).length + (hasDateFilter ? 1 : 0);
  const activeFilterCount = secondaryFilterCount + Number(Boolean(q));

  const [items, setItems] = useState<FeedbackListItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [counts, setCounts] = useState<FeedbackCounts | null>(null);
  const [appOptions, setAppOptions] = useState<FeedbackAppOption[]>([]);
  const [loading, setLoading] = useState<"initial" | "more" | "poll" | null>("initial");
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hasNew, setHasNew] = useState(false);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [batchResult, setBatchResult] = useState<{
    action: string;
    failures: { id: string; message: string }[];
  } | null>(null);
  const [kaneoSyncing, setKaneoSyncing] = useState(false);
  const [kaneoSyncSummary, setKaneoSyncSummary] = useState<{
    tone: "ok" | "neutral" | "err";
    text: string;
  } | null>(null);
  const [detail, setDetail] = useState<FeedbackDetail | "loading" | "purged" | "error" | null>(null);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("");
  const [customViews, setCustomViews] = useState<SavedFilterView[]>(loadCustomSavedViews);
  const [unfilteredStats, setUnfilteredStats] = useState<InboxOverviewStats | null>(null);
  const [isWide, setIsWide] = useState(() => window.matchMedia("(min-width: 1280px)").matches);

  const drawerRef = useRef<FeedbackDrawerHandle>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const detailTriggerIdRef = useRef<string | null>(null);
  const prevDetailIdRef = useRef<string | null>(detailId);
  const [detailRetry, setDetailRetry] = useState(0);
  const listSeq = useRef(0);
  const countsSeq = useRef(0);
  const detailIdentityRef = useRef<string | null>(detailId);
  const detailRequestSeq = useRef(0);
  if (detailIdentityRef.current !== detailId) {
    detailIdentityRef.current = detailId;
    detailRequestSeq.current += 1;
  }

  useEffect(() => {
    if (view === "inbox" && activeFilterCount === 0 && loading === null) {
      setUnfilteredStats(summarizeInboxItems(items));
    }
  }, [view, activeFilterCount, loading, items]);

  const [qDraft, setQDraft] = useState(q);
  useEffect(() => setQDraft(q), [q]);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(debounceRef.current), []);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const onChange = () => setIsWide(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const prev = prevDetailIdRef.current;
    prevDetailIdRef.current = detailId;
    if (!prev || detailId) return;
    const trigger = detailTriggerRef.current;
    const triggerId = detailTriggerIdRef.current;
    detailTriggerRef.current = null;
    detailTriggerIdRef.current = null;
    const restore = () => {
      if (trigger && document.contains(trigger)) {
        trigger.focus({ preventScroll: true });
        return true;
      }
      if (triggerId) {
        const candidates = Array.from(
          document.querySelectorAll<HTMLElement>(
            `#queue-results [data-feedback-id="${triggerId}"] .cell-open, #queue-results [data-feedback-id="${triggerId}"] .fb-card-open`,
          ),
        );
        const visible = candidates.find((el) => el.getClientRects().length > 0);
        if (visible) {
          visible.focus({ preventScroll: true });
          return true;
        }
      }
      return false;
    };
    restore();
    const timer = window.setTimeout(() => {
      const cur = document.activeElement;
      if (!cur || cur === document.body || cur === document.documentElement) {
        restore();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [detailId]);

  const onSearch = useCallback(
    (v: string) => {
      const clipped = v.slice(0, 200);
      setQDraft(clipped);
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => setParams({ q: clipped }, true), 300);
    },
    [setParams],
  );

  function clearFilters() {
    clearTimeout(debounceRef.current);
    setQDraft("");
    setParams({ q: null, status: null, issueStatus: null, appId: null, from: null, to: null }, true);
  }

  const appliedFilters = [
    ...(q ? [{ key: "q", label: `搜索：${q}` }] : []),
    ...(appId ? [{ key: "appId", label: `软件：${appOptions.find((o) => o.appId === appId)?.name ?? appId}` }] : []),
    ...(status ? [{ key: "status", label: `处理：${STATUS_LABELS[status] ?? status}` }] : []),
    ...(issueStatus
      ? [
          {
            key: "issueStatus",
            label: `工单：${Object.entries(ISSUE_STATUS_LABELS).find(([key]) => key === issueStatus)?.[1] ?? issueStatus}`,
          },
        ]
      : []),
    ...(hasDateFilter ? [{ key: "date", label: `日期：${from || "不限"} 至 ${to || "不限"}` }] : []),
  ];

  const filterQuery = useCallback(
    (extra?: Record<string, string>) => {
      const p = new URLSearchParams();
      if (status) p.set("status", status);
      if (issueStatus) p.set("issueStatus", issueStatus);
      if (appId) p.set("appId", appId);
      if (q) p.set("q", q);
      const f = dayToIso(from, false);
      const t = dayToIso(to, true);
      if (f) p.set("from", f);
      if (t) p.set("to", t);
      for (const [k, v] of Object.entries(extra ?? {})) p.set(k, v);
      return p.toString();
    },
    [status, issueStatus, appId, q, from, to],
  );

  const loadList = useCallback(
    async (mode: "reset" | "more" | "poll") => {
      const limit = mode === "poll" ? Math.min(Math.max(items.length, PAGE_SIZE), 100) : PAGE_SIZE;
      const p = new URLSearchParams(filterQuery({ view, limit: String(limit) }));
      if (mode === "more" && nextCursor) p.set("cursor", nextCursor);
      const seq = ++listSeq.current;
      setLoading(mode === "poll" ? "poll" : mode === "reset" ? "initial" : "more");
      try {
        const r = await api.get<{ items: FeedbackListItem[]; nextCursor: string | null }>(
          `/api/admin/feedback?${p.toString()}`,
        );
        if (seq !== listSeq.current) return;
        if (mode === "more") {
          setItems((prev) => [...prev, ...r.items.filter((i) => !prev.some((x) => x.id === i.id))]);
          setNextCursor(r.nextCursor);
        } else if (mode === "poll") {
          setItems((prev) => {
            const fresh = new Map(r.items.map((i) => [i.id, i]));
            const windowTail = r.items.at(-1);
            const next: FeedbackListItem[] = [];
            for (const it of prev) {
              const f = fresh.get(it.id);
              if (f) next.push(f);
              else if (
                r.nextCursor &&
                windowTail &&
                (it.createdAt < windowTail.createdAt ||
                  (it.createdAt === windowTail.createdAt && it.id < windowTail.id))
              ) {
                next.push(it);
              }
            }
            if (r.items.some((i) => !prev.some((x) => x.id === i.id))) setHasNew(true);
            setSelected((sel) => new Set([...sel].filter((id) => next.some((i) => i.id === id))));
            return next;
          });
        } else {
          setItems(r.items);
          setNextCursor(r.nextCursor);
          setHasNew(false);
        }
        setListError(null);
      } catch (err) {
        if (seq === listSeq.current && mode !== "poll") {
          setListError(err instanceof ApiError ? err.message : "加载失败");
        }
      } finally {
        if (seq === listSeq.current) setLoading(null);
      }
    },
    [filterQuery, view, nextCursor, items.length],
  );

  const loadCounts = useCallback(async () => {
    const seq = ++countsSeq.current;
    try {
      const r = await api.get<FeedbackCounts>(`/api/admin/feedback/counts?${filterQuery()}`);
      if (seq === countsSeq.current) {
        setCounts(r);
        if (activeFilterCount === 0) {
          publishAdminBadges({ inboxCount: r.inbox });
        }
      }
    } catch {
      /* 计数失败不打断列表 */
    }
  }, [filterQuery, activeFilterCount]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 仅在筛选参数变化时重置；loadList/loadCounts 引用最新闭包
  useEffect(() => {
    setSelected(new Set());
    setNextCursor(null);
    setItems([]);
    setLoading("initial");
    void loadList("reset");
    void loadCounts();
  }, [view, q, status, issueStatus, appId, from, to]);

  useEffect(() => {
    api.get<{ items: FeedbackAppOption[] }>("/api/admin/feedback/app-options").then(
      (r) => setAppOptions(r.items),
      () => undefined,
    );
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 仅随 URL id 重新拉取详情；toast 为稳定引用
  useEffect(() => {
    if (!detailId) {
      setDetail(null);
      return;
    }
    const requestedId = detailId;
    const requestSeq = ++detailRequestSeq.current;
    let alive = true;
    setDetail("loading");
    api
      .get<FeedbackDetail>(`/api/admin/feedback/${requestedId}`)
      .then(
        (d) =>
          alive && requestSeq === detailRequestSeq.current && detailIdentityRef.current === requestedId && setDetail(d),
      )
      .catch((err) => {
        if (!alive || requestSeq !== detailRequestSeq.current || detailIdentityRef.current !== requestedId) return;
        if (err instanceof ApiError && err.status === 410) setDetail("purged");
        else {
          setDetail("error");
          toast("err", err instanceof ApiError ? err.message : "加载详情失败");
        }
      });
    return () => {
      alive = false;
    };
  }, [detailId, detailRetry]);

  const hasActive =
    items.some((i) => ACTIVE_STATUSES.has(i.status)) ||
    (detail !== null && typeof detail === "object" && ACTIVE_STATUSES.has(detail.status));
  const pollRef = useRef({ loadList, loadCounts, detail });
  pollRef.current = { loadList, loadCounts, detail };
  useEffect(() => {
    if (!hasActive) return;
    let stopped = false;
    const tick = () => {
      if (document.visibilityState === "visible") {
        const { loadList: refresh, loadCounts: refreshCounts, detail: d } = pollRef.current;
        void refresh("poll");
        void refreshCounts();
        if (detailId && d !== "loading" && d !== "purged") {
          const requestedId = detailId;
          const requestSeq = ++detailRequestSeq.current;
          api
            .get<FeedbackDetail>(`/api/admin/feedback/${requestedId}`)
            .then((x) => {
              if (requestSeq === detailRequestSeq.current && detailIdentityRef.current === requestedId) setDetail(x);
            })
            .catch(() => undefined);
        }
      }
    };
    const timer = setInterval(tick, POLL_MS);
    const onVis = () => !stopped && tick();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [hasActive, detailId]);

  const refreshAfterAction = useCallback(async () => {
    const requestedId = detailId;
    const requestSeq = detailId ? ++detailRequestSeq.current : detailRequestSeq.current;
    await Promise.all([loadList("reset"), loadCounts()]);
    if (requestedId && requestSeq === detailRequestSeq.current && detailIdentityRef.current === requestedId) {
      try {
        const next = await api.get<FeedbackDetail>(`/api/admin/feedback/${requestedId}`);
        if (requestSeq === detailRequestSeq.current && detailIdentityRef.current === requestedId) setDetail(next);
      } catch (err) {
        if (requestSeq !== detailRequestSeq.current || detailIdentityRef.current !== requestedId) return;
        if (err instanceof ApiError && err.status === 410) setDetail("purged");
        else setDetail("error");
      }
    }
  }, [loadList, loadCounts, detailId]);

  const syncKaneoBatch = useCallback(async () => {
    if (kaneoSyncing) return;
    setKaneoSyncing(true);
    setKaneoSyncSummary(null);
    try {
      const r = await syncFeedbacksKaneoStatus();
      setKaneoSyncSummary({
        tone: r.failed > 0 ? "neutral" : r.resolved > 0 ? "ok" : "neutral",
        text: `已检查 ${r.checked} 条：标记已解决 ${r.resolved} 条，跳过 ${r.skipped} 条，失败 ${r.failed} 条`,
      });
      await refreshAfterAction();
    } catch (err) {
      setKaneoSyncSummary({ tone: "err", text: err instanceof ApiError ? err.message : "同步失败，请稍后重试" });
    } finally {
      setKaneoSyncing(false);
    }
  }, [kaneoSyncing, refreshAfterAction]);

  const runLifecycle = useCallback(
    async (action: LifecycleAction, targets: { id: string; expectedVersion: number }[]): Promise<boolean> => {
      try {
        const results: LifecycleItemResult[] = [];
        for (let i = 0; i < targets.length; i += 100) {
          const r = await api.post<LifecycleBatchResponse>("/api/admin/feedback/lifecycle", {
            action,
            items: targets.slice(i, i + 100),
          });
          results.push(...r.results);
        }
        const failures = results.filter((x) => !x.ok);
        const okIds = new Set(results.filter((x) => x.ok).map((x) => x.id));
        setSelected((sel) => new Set([...sel].filter((id) => !okIds.has(id))));
        if (failures.length === 0) {
          toast("ok", `已完成「${actionLabel(action)}」${results.length} 条`);
        } else {
          setBatchResult({
            action: actionLabel(action),
            failures: failures.map((f) => ({ id: f.id, message: f.message ?? f.code ?? "失败" })),
          });
        }
        await refreshAfterAction();
        return failures.length === 0;
      } catch (err) {
        toast("err", err instanceof ApiError ? err.message : "操作失败");
        await refreshAfterAction();
        return false;
      }
    },
    [toast, refreshAfterAction],
  );

  const singleAction = useCallback(
    async (action: LifecycleAction, id: string) => {
      const item = items.find((i) => i.id === id);
      const detailItem = typeof detail === "object" && detail?.id === id ? detail : null;
      const expectedVersion = detailItem?.lifecycleVersion ?? item?.lifecycleVersion ?? 0;
      return runLifecycle(action, [{ id, expectedVersion }]);
    },
    [items, detail, runLifecycle],
  );

  function askTrash(targets: FeedbackListItem[]) {
    const remoteCount = targets.filter((i) => i.status === "needs_review" || i.kaneoUrl).length;
    setConfirm({
      kind: "trash",
      items: targets.map((i) => ({ id: i.id, expectedVersion: i.lifecycleVersion })),
      remoteCount,
    });
  }
  function askPurge(targets: FeedbackListItem[]) {
    const remoteCount = targets.filter((i) => i.status === "needs_review" || i.kaneoUrl).length;
    setConfirm({
      kind: "purge",
      items: targets.map((i) => ({ id: i.id, expectedVersion: i.lifecycleVersion })),
      remoteCount,
    });
  }

  const selectedItems = items.filter((i) => selected.has(i.id));
  const allChecked = items.length > 0 && items.every((i) => selected.has(i.id));

  function toggleAll() {
    lastCheckedIdRef.current = null;
    setSelected(allChecked ? new Set() : new Set(items.map((i) => i.id)));
  }
  function toggleOne(id: string) {
    const useRange = pendingShiftRef.current;
    pendingShiftRef.current = false;
    const anchor = lastCheckedIdRef.current;
    lastCheckedIdRef.current = id;
    setSelected((prev) => {
      const next = new Set(prev);
      const willSelect = !prev.has(id);
      if (useRange && anchor && anchor !== id) {
        const idxA = items.findIndex((x) => x.id === anchor);
        const idxB = items.findIndex((x) => x.id === id);
        if (idxA >= 0 && idxB >= 0) {
          const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          for (let i = start; i <= end; i += 1) {
            const row = items[i];
            if (!row) continue;
            if (willSelect) next.add(row.id);
            else next.delete(row.id);
          }
          return next;
        }
      }
      if (willSelect) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  const openDetail = useCallback(
    (id: string, trigger?: HTMLElement | null) => {
      if (id === detailId) return;
      const show = () => {
        detailTriggerRef.current = trigger ?? null;
        detailTriggerIdRef.current = trigger ? id : null;
        setParams({ id }, false);
      };
      if (drawerRef.current) drawerRef.current.requestSwitch(show);
      else show();
    },
    [detailId, setParams],
  );
  const closeDetail = useCallback(() => setParams({ id: null }, false), [setParams]);

  // J / K 快捷键快速切条（非输入区且无弹窗时生效）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== "j" && key !== "k") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"], .more-menu-pop')) return;
      if (items.length === 0) return;
      e.preventDefault();
      const idx = detailId ? items.findIndex((x) => x.id === detailId) : -1;
      const nextIdx = key === "j" ? (idx < 0 ? 0 : Math.min(items.length - 1, idx + 1)) : idx <= 0 ? 0 : idx - 1;
      const targetItem = items[nextIdx];
      if (targetItem) openDetail(targetItem.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [items, detailId, openDetail]);

  const splitActive = isWide && Boolean(detailId);

  const listPaneContent = (
    <div className="feedback-list-pane flex h-full min-w-0 flex-col">
      {hasNew && (
        <Alert tone="info" role="status" className="mb-3 items-center justify-between">
          <span>有新的反馈到达</span>
          <Button
            size="sm"
            type="button"
            onClick={() => {
              setHasNew(false);
              void loadList("reset");
              void loadCounts();
            }}
          >
            刷新列表
          </Button>
        </Alert>
      )}

      {selected.size > 0 && (
        <div
          className="batch-bar mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 max-md:fixed max-md:right-3 max-md:bottom-3 max-md:left-3 max-md:z-40 max-md:mb-0 max-md:bg-card max-md:shadow-lg"
          role="toolbar"
          aria-label="批量操作"
        >
          <span className="tnum text-xs font-medium text-foreground">已选 {selected.size} 条</span>
          {view === "inbox" && (
            <>
              <Button
                variant="default"
                size="sm"
                type="button"
                disabled={!selectedItems.every((i) => i.status === "archived")}
                title={
                  selectedItems.every((i) => i.status === "archived")
                    ? "将选中项移入已归档"
                    : "仅完整同步（已同步）的反馈可归档"
                }
                onClick={() =>
                  void runLifecycle(
                    "archive",
                    selectedItems.map((i) => ({ id: i.id, expectedVersion: i.lifecycleVersion })),
                  )
                }
              >
                <Archive className="size-3.5" />
                归档
              </Button>
              <Button size="sm" type="button" onClick={() => askTrash(selectedItems)}>
                <Trash2 className="size-3.5" />
                移入回收站
              </Button>
            </>
          )}
          {view === "archived" && (
            <>
              <Button
                size="sm"
                type="button"
                onClick={() =>
                  void runLifecycle(
                    "unarchive",
                    selectedItems.map((i) => ({ id: i.id, expectedVersion: i.lifecycleVersion })),
                  )
                }
              >
                <RotateCcw className="size-3.5" />
                恢复到收件箱
              </Button>
              <Button size="sm" type="button" onClick={() => askTrash(selectedItems)}>
                <Trash2 className="size-3.5" />
                移入回收站
              </Button>
            </>
          )}
          {view === "trash" && (
            <>
              <Button
                size="sm"
                type="button"
                onClick={() =>
                  void runLifecycle(
                    "restore",
                    selectedItems.map((i) => ({ id: i.id, expectedVersion: i.lifecycleVersion })),
                  )
                }
              >
                <RotateCcw className="size-3.5" />
                恢复
              </Button>
              <Button variant="dangerOutline" size="sm" type="button" onClick={() => askPurge(selectedItems)}>
                <Trash2 className="size-3.5" />
                彻底删除
              </Button>
            </>
          )}
          <Button variant="ghost" size="sm" type="button" className="ml-auto" onClick={() => setSelected(new Set())}>
            清除选择
          </Button>
        </div>
      )}

      {listError && (
        <div className="mb-3">
          <InlineError message={listError} onRetry={() => void loadList("reset")} />
        </div>
      )}

      <div className="rounded-lg border border-border bg-card shadow-2xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/25 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">{VIEW_LABELS[view]}</h2>
            <span className="tnum text-xs text-muted-foreground" role="status">
              {loading === "initial"
                ? "正在加载反馈…"
                : counts
                  ? counts[view] === items.length
                    ? `共 ${items.length} 条`
                    : `已加载 ${items.length} / ${counts[view]} 条`
                  : `已加载 ${items.length} 条`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {splitActive && (
              <span className="hidden text-[11px] text-muted-foreground xl:inline">J / K 切换下一条</span>
            )}
            <Button
              type="button"
              size="sm"
              variant={density === "compact" ? "secondary" : "outline"}
              aria-pressed={density === "compact"}
              title="切换表格行高密度（标准 / 紧凑）"
              onClick={() => setTableDensity(density === "compact" ? "comfortable" : "compact")}
              className="hidden md:inline-flex"
            >
              <Rows3 className="size-3.5" />
              {density === "compact" ? "紧凑" : "标准"}
            </Button>
            {view === "inbox" && (
              <Button
                type="button"
                size="sm"
                variant={issueStatus === "waiting_admin" ? "default" : "outline"}
                aria-pressed={issueStatus === "waiting_admin"}
                onClick={() =>
                  setParams({ issueStatus: issueStatus === "waiting_admin" ? null : "waiting_admin" }, true)
                }
              >
                <MessageSquare className="size-3.5" />
                待管理处理
              </Button>
            )}
          </div>
        </div>

        {listError && items.length === 0 ? (
          <EmptyState title="反馈暂时无法加载" hint="请使用上方的重试入口重新加载。" />
        ) : loading === "initial" && items.length === 0 ? (
          <SkeletonRows rows={6} />
        ) : items.length === 0 ? (
          <EmptyState
            title={
              activeFilterCount > 0
                ? "没有符合筛选条件的反馈"
                : view === "trash"
                  ? "回收站为空"
                  : view === "archived"
                    ? "还没有已归档的反馈"
                    : "收件箱为空"
            }
            hint={
              activeFilterCount > 0
                ? "尝试减少筛选条件，或清除全部筛选查看此区域的反馈。"
                : view === "inbox"
                  ? "新提交的反馈会先出现在这里；同步完成后可手动归档整理。"
                  : view === "archived"
                    ? "只有完整同步到 Kaneo 的反馈可以归档。"
                    : "移入回收站的反馈会保留全部内容，可恢复或手动彻底删除。"
            }
            action={
              activeFilterCount > 0 ? (
                <Button type="button" onClick={clearFilters}>
                  清除全部筛选
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* 桌面表格（>= 768px） */}
            <div className="fb-table hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-9">
                      <Checkbox
                        aria-label="全选当前已加载记录"
                        checked={allChecked ? true : selectedItems.length > 0 ? "indeterminate" : false}
                        onCheckedChange={toggleAll}
                      />
                    </TableHead>
                    <TableHead>标题 / 摘要</TableHead>
                    {!splitActive && <TableHead className="col-app">软件</TableHead>}
                    {!splitActive && <TableHead className="col-user">提交账号</TableHead>}
                    <TableHead className={splitActive ? "w-[148px]" : undefined}>状态</TableHead>
                    {!splitActive && <TableHead className="col-attach">附件</TableHead>}
                    <TableHead>提交时间</TableHead>
                    <TableHead className="w-20 text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((it) => {
                    const isCurrent = detailId === it.id;
                    const isSelected = selected.has(it.id);
                    return (
                      <TableRow
                        key={it.id}
                        data-feedback-id={it.id}
                        data-current={isCurrent || undefined}
                        data-state={isSelected ? "selected" : undefined}
                        className={cn(
                          "clickable cursor-pointer",
                          isCurrent && "bg-primary/[0.06] shadow-[inset_3px_0_0_var(--primary)]",
                        )}
                        onClick={(e) =>
                          openDetail(it.id, e.currentTarget.querySelector<HTMLButtonElement>(".cell-open"))
                        }
                      >
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            aria-label={`选择反馈 ${it.title ?? it.id}`}
                            checked={isSelected}
                            onClick={(e) => {
                              e.stopPropagation();
                              pendingShiftRef.current = e.shiftKey;
                            }}
                            onCheckedChange={() => toggleOne(it.id)}
                          />
                        </TableCell>
                        <TableCell className="min-w-[200px]">
                          <button
                            type="button"
                            className="cell-open block w-full text-left focus-visible:outline-none focus-visible:underline"
                            aria-current={isCurrent ? "true" : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetail(it.id, e.currentTarget);
                            }}
                          >
                            <span
                              className={cn(
                                "feedback-title line-clamp-2 font-medium text-foreground",
                                isCurrent && "text-primary",
                              )}
                            >
                              {it.title ?? it.textPreview ?? "（无标题）"}
                            </span>
                            {it.title && it.textPreview && it.title !== it.textPreview && (
                              <span className="feedback-summary mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                                {it.textPreview}
                              </span>
                            )}
                            {splitActive && (
                              <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                <span>{it.appName && it.appName !== it.appId ? it.appName : it.appId}</span>
                                {it.username && <span>· {it.username}</span>}
                                {it.appDeleted && <span className="text-[var(--tone-warn-text)]">· 软件已删除</span>}
                              </span>
                            )}
                          </button>
                        </TableCell>
                        {!splitActive && (
                          <TableCell className="col-app max-w-[160px]">
                            {it.appName && it.appName !== it.appId ? (
                              <>
                                <div className="truncate font-medium text-foreground">{it.appName}</div>
                                <div className="truncate font-mono text-[11px] text-muted-foreground">{it.appId}</div>
                              </>
                            ) : (
                              <div className="truncate font-mono text-xs">{it.appId}</div>
                            )}
                            {it.appDeleted && (
                              <Badge tone="warn" className="mt-1">
                                软件已删除
                              </Badge>
                            )}
                          </TableCell>
                        )}
                        {!splitActive && (
                          <TableCell className="col-user max-w-[120px] truncate text-xs text-foreground">
                            {it.username === null || it.username === undefined ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <span className="feedback-username feedback-username--table" title={it.username}>
                                {it.username}
                              </span>
                            )}
                          </TableCell>
                        )}
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge tone={issueTone(it.issueStatus)}>
                              {ISSUE_STATUS_LABELS[it.issueStatus ?? "open"] ?? it.issueStatus ?? "新反馈"}
                            </Badge>
                            <Badge tone="neutral">{STATUS_LABELS[it.status] ?? it.status}</Badge>
                            {it.unread && (
                              <Badge tone="err" className="font-semibold">
                                未读
                              </Badge>
                            )}
                          </div>
                          {it.resumePaused && <div className="mt-1 text-[11px] text-muted-foreground">已暂停</div>}
                          {it.resolutionNote && (
                            <div
                              className="mt-1 line-clamp-1 text-[11px] text-muted-foreground"
                              title={it.resolutionNote}
                            >
                              处理说明：{it.resolutionNote}
                            </div>
                          )}
                          {waitingText(it) && (
                            <div className="mt-1 line-clamp-1 text-[11px] text-muted-foreground">{waitingText(it)}</div>
                          )}
                        </TableCell>
                        {!splitActive && (
                          <TableCell className="col-attach tnum whitespace-nowrap text-xs text-muted-foreground">
                            {attachText(it)}
                          </TableCell>
                        )}
                        <TableCell className="tnum whitespace-nowrap text-xs text-muted-foreground">
                          <time dateTime={it.createdAt} title={new Date(it.createdAt).toLocaleString()}>
                            {listTime(it.createdAt)}
                          </time>
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center justify-end gap-1">
                            {it.kaneoUrl && (
                              <Button variant="ghost" size="iconSm" asChild>
                                <a
                                  href={it.kaneoUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label="在 Kaneo 中打开"
                                  title="在 Kaneo 中打开"
                                >
                                  <ExternalLink className="size-3.5" />
                                </a>
                              </Button>
                            )}
                            <MoreMenu
                              items={rowMenuItems(it, {
                                onArchive: () =>
                                  void runLifecycle("archive", [{ id: it.id, expectedVersion: it.lifecycleVersion }]),
                                onUnarchive: () =>
                                  void runLifecycle("unarchive", [{ id: it.id, expectedVersion: it.lifecycleVersion }]),
                                onResume: () =>
                                  void runLifecycle("resume_processing", [
                                    { id: it.id, expectedVersion: it.lifecycleVersion },
                                  ]),
                                onTrash: () => askTrash([it]),
                                onRestore: () =>
                                  void runLifecycle("restore", [{ id: it.id, expectedVersion: it.lifecycleVersion }]),
                                onPurge: () => askPurge([it]),
                              })}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* 移动卡片（< 768px） */}
            <div className="fb-cards divide-y divide-border md:hidden">
              {items.map((it) => (
                <div
                  key={it.id}
                  data-feedback-id={it.id}
                  className={cn("fb-card space-y-2.5 p-3.5", detailId === it.id && "bg-primary/[0.05]")}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="pt-0.5">
                      <Checkbox
                        aria-label={`选择反馈 ${it.title ?? it.id}`}
                        checked={selected.has(it.id)}
                        onClick={(e) => {
                          pendingShiftRef.current = e.shiftKey;
                        }}
                        onCheckedChange={() => toggleOne(it.id)}
                      />
                    </div>
                    <button
                      type="button"
                      className="fb-card-open min-w-0 flex-1 text-left"
                      onClick={(e) => openDetail(it.id, e.currentTarget)}
                    >
                      <span className="feedback-title block break-words text-sm font-medium text-foreground">
                        {it.title ?? it.textPreview ?? "（无标题）"}
                      </span>
                      {it.title && it.textPreview && it.title !== it.textPreview && (
                        <span className="feedback-summary mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                          {it.textPreview}
                        </span>
                      )}
                    </button>
                    <MoreMenu
                      items={rowMenuItems(it, {
                        onArchive: () =>
                          void runLifecycle("archive", [{ id: it.id, expectedVersion: it.lifecycleVersion }]),
                        onUnarchive: () =>
                          void runLifecycle("unarchive", [{ id: it.id, expectedVersion: it.lifecycleVersion }]),
                        onResume: () =>
                          void runLifecycle("resume_processing", [{ id: it.id, expectedVersion: it.lifecycleVersion }]),
                        onTrash: () => askTrash([it]),
                        onRestore: () =>
                          void runLifecycle("restore", [{ id: it.id, expectedVersion: it.lifecycleVersion }]),
                        onPurge: () => askPurge([it]),
                      })}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={issueTone(it.issueStatus)}>
                      {ISSUE_STATUS_LABELS[it.issueStatus ?? "open"] ?? it.issueStatus ?? "新反馈"}
                    </Badge>
                    <Badge tone="neutral">{STATUS_LABELS[it.status] ?? it.status}</Badge>
                    {it.unread && (
                      <Badge tone="err" className="font-semibold">
                        未读
                      </Badge>
                    )}
                    {it.appDeleted && <Badge tone="warn">软件已删除</Badge>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                    <span className="break-all" title={it.appId}>
                      {it.appName || it.appId}
                    </span>
                    {it.username && <span className="feedback-username feedback-username--mobile">{it.username}</span>}
                    {it.imageCount || it.hasScreenshot || it.logCount ? (
                      <span className="tnum">{attachText(it)}</span>
                    ) : null}
                    <time
                      className="tnum ml-auto"
                      dateTime={it.createdAt}
                      title={new Date(it.createdAt).toLocaleString()}
                    >
                      {listTime(it.createdAt)}
                    </time>
                  </div>
                  {(it.resumePaused || it.resolutionNote || waitingText(it)) && (
                    <div className="space-y-0.5 text-[11px] text-muted-foreground">
                      {it.resumePaused && <div>已暂停</div>}
                      {it.resolutionNote && <div className="line-clamp-2">处理说明：{it.resolutionNote}</div>}
                      {waitingText(it) && <div className="line-clamp-2">{waitingText(it)}</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {nextCursor && (
              <div className="border-t border-border p-3 text-center">
                <Button type="button" disabled={loading === "more"} onClick={() => void loadList("more")}>
                  {loading === "more" ? "加载中…" : "加载更多"}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="feedback-page space-y-4" data-split={splitActive ? "true" : undefined}>
      {/* 页头 + 主队列切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">反馈</h1>
          <Tabs
            className="max-w-full"
            value={view}
            onValueChange={(next) => {
              if (next && next !== view) setParams({ view: next === "inbox" ? null : next }, false);
            }}
          >
            <TabsList aria-label="反馈区域" className="max-w-full overflow-x-auto">
              {VIEWS.map((v) => {
                const TabIcon = v === "inbox" ? Inbox : v === "archived" ? Archive : Trash2;
                return (
                  <TabsTrigger
                    key={v}
                    value={v}
                    id={`queue-tab-${v}`}
                    aria-controls="queue-results"
                    className="gap-1.5 max-[380px]:gap-1 max-[380px]:px-2 max-[380px]:text-xs"
                  >
                    <TabIcon className="size-3.5 shrink-0 max-[380px]:size-3" />
                    <span>{VIEW_LABELS[v]}</span>
                    <span className="tnum rounded bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground max-[380px]:px-1">
                      {counts ? counts[v] : "…"}
                    </span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={loading === "initial"}
            onClick={() => {
              setHasNew(false);
              void loadList("reset");
              void loadCounts();
            }}
          >
            <RefreshCw className="size-3.5" />
            刷新
          </Button>
          <Button
            type="button"
            aria-label="同步完成状态"
            aria-busy={kaneoSyncing}
            disabled={kaneoSyncing}
            title="读取 Kaneo 关联任务的当前列，把已完成的问题标记为已解决并通知提交者（单次最多 50 条）"
            onClick={() => void syncKaneoBatch()}
          >
            <Check className="size-3.5" />
            {kaneoSyncing ? "同步中…" : "同步完成状态"}
          </Button>
        </div>
      </div>

      {kaneoSyncSummary &&
        (kaneoSyncSummary.tone === "err" ? (
          <InlineError message={kaneoSyncSummary.text} />
        ) : kaneoSyncSummary.tone === "ok" ? (
          <InlineOk message={kaneoSyncSummary.text} />
        ) : (
          <Alert tone="info" role="status">
            <span>{kaneoSyncSummary.text}</span>
          </Alert>
        ))}

      {(() => {
        const showOverview = view === "inbox" && (items.length > 0 || activeFilterCount > 0);
        if (!showOverview) return null;
        const overviewStats =
          activeFilterCount === 0 ? summarizeInboxItems(items) : (unfilteredStats ?? summarizeInboxItems(items));
        const pendingAppTotal = (badges.pendingAppsCount ?? 0) + (badges.pendingSourcesCount ?? 0);
        const todayDay = localDayString();
        const isTodayFiltered = from === todayDay && to === todayDay;
        const cards = [
          {
            key: "waiting-admin",
            title: "待管理回复",
            count: overviewStats.waitingAdmin,
            hint: "等待我方响应",
            active: issueStatus === "waiting_admin",
            ariaLabel: "筛选：待管理回复",
            countClass: "text-amber-700 dark:text-amber-400",
            onClick: () => setParams({ issueStatus: issueStatus === "waiting_admin" ? null : "waiting_admin" }, true),
          },
          {
            key: "needs-info",
            title: "需人工分类",
            count: overviewStats.needsInfo,
            hint: "待指定软件或归属",
            active: status === "needs_info",
            ariaLabel: "筛选：需人工分类",
            countClass: "text-amber-700 dark:text-amber-400",
            onClick: () => setParams({ status: status === "needs_info" ? null : "needs_info" }, true),
          },
          {
            key: "archivable",
            title: "可本地归档",
            count: overviewStats.archivable,
            hint: "已同步可直接归档",
            active: status === "archived",
            ariaLabel: "筛选：可本地归档",
            countClass: "text-emerald-700 dark:text-emerald-400",
            onClick: () => setParams({ status: status === "archived" ? null : "archived" }, true),
          },
          pendingAppTotal > 0 && onOpenApps
            ? {
                key: "pending-apps",
                title: "待确认应用",
                count: pendingAppTotal,
                hint: "前往配置规则或来源",
                active: false,
                ariaLabel: "前往软件与规则处理待确认应用",
                countClass: "text-primary",
                onClick: onOpenApps,
              }
            : {
                key: "today-new",
                title: "今日新反馈",
                count: overviewStats.todayCount,
                hint: "按今日提交筛选",
                active: isTodayFiltered,
                ariaLabel: "筛选：今日新反馈",
                countClass: "text-primary",
                onClick: () =>
                  setParams(isTodayFiltered ? { from: null, to: null } : { from: todayDay, to: todayDay }, true),
              },
        ];

        return (
          <section aria-label="工作台状态摘要" className="rounded-lg border border-border bg-card/70 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">工作台摘要</span>
                {overviewCollapsed && (
                  <span className="tnum truncate">
                    待管理回复 {overviewStats.waitingAdmin} · 需人工分类 {overviewStats.needsInfo} · 可本地归档{" "}
                    {overviewStats.archivable} ·{" "}
                    {pendingAppTotal > 0 && onOpenApps
                      ? `待确认应用 ${pendingAppTotal}`
                      : `今日新反馈 ${overviewStats.todayCount}`}
                  </span>
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs text-muted-foreground"
                aria-expanded={!overviewCollapsed}
                onClick={() =>
                  setOverviewCollapsed((prev) => {
                    const next = !prev;
                    writeOverviewCollapsed(next);
                    return next;
                  })
                }
              >
                {overviewCollapsed ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />}
                <span>{overviewCollapsed ? "展开摘要" : "收起"}</span>
              </Button>
            </div>

            {!overviewCollapsed && (
              <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
                {cards.map((card) => (
                  <button
                    key={card.key}
                    type="button"
                    aria-label={card.ariaLabel}
                    aria-pressed={card.key === "pending-apps" ? undefined : card.active}
                    onClick={card.onClick}
                    className={cn(
                      "flex min-w-0 flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      card.active
                        ? "border-primary bg-primary/8 text-foreground"
                        : "border-border/80 bg-background/80 hover:bg-accent/60",
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-1.5">
                      <span className="truncate text-xs font-medium text-muted-foreground">{card.title}</span>
                      <span
                        className={cn(
                          "tnum shrink-0 text-base font-semibold leading-tight",
                          card.count > 0 ? card.countClass : "text-muted-foreground",
                        )}
                      >
                        {card.count}
                      </span>
                    </div>
                    <span className="truncate text-[11px] text-muted-foreground">{card.hint}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* 精简工具栏：搜索 + Popover 多维筛选 + 已选 Chip */}
      <div id="fb-filter-area" className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch
            label="搜索标题、原文或反馈 ID"
            value={qDraft}
            onChange={onSearch}
            className="max-w-md min-w-[180px]"
          />

          <Popover open={filterPopoverOpen} onOpenChange={setFilterPopoverOpen}>
            <PopoverTrigger asChild>
              <Button id="fb-filter-toggle" type="button" variant={secondaryFilterCount > 0 ? "secondary" : "outline"}>
                <Filter className="size-3.5" />
                <span>筛选</span>
                {secondaryFilterCount > 0 && (
                  <span className="tnum rounded bg-primary px-1.5 py-0 text-[10px] font-semibold text-primary-foreground">
                    {secondaryFilterCount}
                  </span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[min(360px,calc(100vw-2rem))] space-y-3 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">条件筛选</span>
                {activeFilterCount > 0 && (
                  <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                    清除全部
                  </Button>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fb-filter-app">软件</Label>
                <OptionSelect
                  id="fb-filter-app"
                  ariaLabel="软件筛选"
                  value={appId}
                  onValueChange={(v) => setParams({ appId: v }, true)}
                  options={[
                    { value: "", label: "全部软件" },
                    ...appOptions.map((o) => ({
                      value: o.appId,
                      label: `${o.name}${o.deleted ? "（已删除）" : ""}`,
                    })),
                  ]}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <Label htmlFor="fb-filter-status">处理状态</Label>
                  <OptionSelect
                    id="fb-filter-status"
                    ariaLabel="处理状态筛选"
                    value={status}
                    onValueChange={(v) => setParams({ status: v }, true)}
                    options={[
                      { value: "", label: "全部处理状态" },
                      ...STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] ?? s })),
                    ]}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fb-filter-issue">工单状态</Label>
                  <OptionSelect
                    id="fb-filter-issue"
                    ariaLabel="工单沟通状态筛选"
                    value={issueStatus}
                    onValueChange={(v) => setParams({ issueStatus: v }, true)}
                    options={[
                      { value: "", label: "全部工单状态" },
                      ...Object.entries(ISSUE_STATUS_LABELS).map(([k, label]) => ({ value: k, label })),
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>日期范围</Label>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
                  <Input
                    type="date"
                    aria-label="开始日期"
                    value={from}
                    onChange={(e) => setParams({ from: e.target.value }, true)}
                    className="px-2 text-xs"
                  />
                  <span className="text-xs text-muted-foreground">至</span>
                  <Input
                    type="date"
                    aria-label="结束日期"
                    value={to}
                    onChange={(e) => setParams({ to: e.target.value }, true)}
                    className="px-2 text-xs"
                  />
                </div>
              </div>
            </PopoverContent>
          </Popover>

          {(activeFilterCount > 0 || view !== "inbox") && (
            <Popover
              open={saveViewOpen}
              onOpenChange={(open) => {
                setSaveViewOpen(open);
                if (!open) setSaveViewName("");
              }}
            >
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm">
                  <BookmarkPlus className="size-3.5" />
                  保存视图
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[min(280px,calc(100vw-2rem))] space-y-2.5 p-3">
                <div className="text-xs font-semibold text-foreground">保存当前筛选视图</div>
                <Input
                  aria-label="视图名称"
                  placeholder="例如：本周待核对"
                  maxLength={40}
                  value={saveViewName}
                  onChange={(e) => setSaveViewName(e.target.value)}
                />
                <div className="flex justify-end gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => setSaveViewOpen(false)}>
                    取消
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    disabled={!saveViewName.trim()}
                    onClick={() => {
                      const saved: SavedFilterView = {
                        id: `view-${Date.now()}`,
                        name: saveViewName.trim().slice(0, 40),
                        view,
                        q,
                        status,
                        issueStatus,
                        appId,
                        from,
                        to,
                      };
                      const updated = [saved, ...customViews];
                      setCustomViews(updated);
                      saveCustomSavedViews(updated);
                      setSaveViewName("");
                      setSaveViewOpen(false);
                      toast("ok", `已保存视图「${saved.name}」`);
                    }}
                  >
                    保存
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>

        {/* 快捷筛选视图（内置 + 本地保存） */}
        <section className="flex flex-wrap items-center gap-1.5" aria-label="快捷视图">
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Bookmark className="size-3" />
            视图：
          </span>
          {[...BUILTIN_FILTER_VIEWS, ...customViews].map((sv) => {
            const matched =
              sv.view === view &&
              sv.q === q &&
              sv.status === status &&
              sv.issueStatus === issueStatus &&
              sv.appId === appId &&
              sv.from === from &&
              sv.to === to;
            return (
              <div key={sv.id} className="inline-flex items-center">
                <button
                  type="button"
                  aria-pressed={matched}
                  onClick={() => {
                    if (matched) {
                      clearFilters();
                      setParams({ view: null }, false);
                      return;
                    }
                    clearTimeout(debounceRef.current);
                    setQDraft(sv.q);
                    setParams(
                      {
                        view: sv.view === "inbox" ? null : sv.view,
                        q: sv.q || null,
                        status: sv.status || null,
                        issueStatus: sv.issueStatus || null,
                        appId: sv.appId || null,
                        from: sv.from || null,
                        to: sv.to || null,
                      },
                      true,
                    );
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors",
                    !sv.builtin && "rounded-r-none border-r-0",
                    matched
                      ? "border-primary/50 bg-primary/10 font-medium text-primary"
                      : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {sv.name}
                </button>
                {!sv.builtin && (
                  <button
                    type="button"
                    aria-label={`删除视图 ${sv.name}`}
                    onClick={() => {
                      const updated = customViews.filter((item) => item.id !== sv.id);
                      setCustomViews(updated);
                      saveCustomSavedViews(updated);
                    }}
                    className={cn(
                      "inline-flex h-[22px] items-center rounded-r-md border border-l-0 px-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive",
                      matched ? "border-primary/50 bg-primary/10" : "border-border bg-card",
                    )}
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            );
          })}
        </section>

        {appliedFilters.length > 0 && (
          <section className="applied-filters flex flex-wrap items-center gap-1.5" aria-label="已生效筛选">
            <span className="text-[11px] text-muted-foreground">已筛选：</span>
            {appliedFilters.map((filter) => (
              <button
                type="button"
                key={filter.key}
                title={`移除${filter.label}`}
                aria-label={`移除${filter.label}`}
                onClick={() => {
                  if (filter.key === "q") {
                    clearTimeout(debounceRef.current);
                    setQDraft("");
                  }
                  setParams(filter.key === "date" ? { from: null, to: null } : { [filter.key]: null }, true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-xs text-foreground transition-colors hover:bg-accent"
              >
                <span>{filter.label}</span>
                <X className="size-3 text-muted-foreground" />
              </button>
            ))}
            <Button variant="ghost" size="sm" type="button" onClick={clearFilters}>
              清除全部筛选
            </Button>
          </section>
        )}
      </div>

      {/* 主列表与详情分栏 */}
      <div id="queue-results" role="tabpanel" aria-labelledby={`queue-tab-${view}`}>
        {(() => {
          const currentIdx = detailId ? items.findIndex((it) => it.id === detailId) : -1;
          const triageNav =
            items.length > 0 && currentIdx >= 0
              ? {
                  positionLabel: `${currentIdx + 1} / ${items.length}`,
                  hasPrev: currentIdx > 0,
                  hasNext: currentIdx < items.length - 1,
                  onPrev: () => {
                    const prevItem = items[currentIdx - 1];
                    if (prevItem) openDetail(prevItem.id);
                  },
                  onNext: () => {
                    const nextItem = items[currentIdx + 1];
                    if (nextItem) openDetail(nextItem.id);
                  },
                }
              : undefined;
          return splitActive && detailId ? (
            <div
              className={cn(
                "min-h-[480px]",
                overviewCollapsed || view !== "inbox" || (items.length === 0 && activeFilterCount === 0)
                  ? "h-[calc(100dvh-13rem)]"
                  : "h-[calc(100dvh-16.5rem)]",
              )}
            >
              <ResizablePanelGroup orientation="horizontal" className="gap-1">
                <ResizablePanel defaultSize="52%" minSize="34%" className="overflow-y-auto pr-1">
                  {listPaneContent}
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel defaultSize="48%" minSize="32%" className="feedback-detail-pane pl-1">
                  <FeedbackDrawer
                    key={detailId}
                    ref={drawerRef}
                    detail={detail && typeof detail === "object" && detail.id !== detailId ? "loading" : detail}
                    inline
                    triageNav={triageNav}
                    onClose={closeDetail}
                    onRetry={() => setDetailRetry((n) => n + 1)}
                    onAction={singleAction}
                    onTrash={(d) => askTrash([detailToListItem(d)])}
                    onPurge={(d) => askPurge([detailToListItem(d)])}
                    onChanged={() => void refreshAfterAction()}
                  />
                </ResizablePanel>
              </ResizablePanelGroup>
            </div>
          ) : (
            <>
              {listPaneContent}
              {detailId && (
                <FeedbackDrawer
                  key={detailId}
                  ref={drawerRef}
                  detail={detail && typeof detail === "object" && detail.id !== detailId ? "loading" : detail}
                  inline={false}
                  triageNav={triageNav}
                  onClose={closeDetail}
                  onRetry={() => setDetailRetry((n) => n + 1)}
                  onAction={singleAction}
                  onTrash={(d) => askTrash([detailToListItem(d)])}
                  onPurge={(d) => askPurge([detailToListItem(d)])}
                  onChanged={() => void refreshAfterAction()}
                />
              )}
            </>
          );
        })()}
      </div>

      {/* 确认弹窗 */}
      {confirm?.kind === "trash" && (
        <ConfirmDialog
          title={`移入回收站（${confirm.items.length} 条）`}
          confirmLabel="移入回收站"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            void runLifecycle("trash", c.items);
          }}
          body={
            <>
              <p>正文、截图、日志、分类与同步证据全部保留；已有 Kaneo 任务与附件会保留，不做远端删除。</p>
              <p>移入后停止自动处理；可在回收站恢复，或手动彻底删除。</p>
              {confirm.remoteCount > 0 && (
                <p className="text-destructive">
                  其中 {confirm.remoteCount} 条已有远端关联或结果待核对，远端内容可能已经存在。
                </p>
              )}
            </>
          }
        />
      )}
      {confirm?.kind === "purge" && (
        <ConfirmDialog
          title={`彻底删除（${confirm.items.length} 条）`}
          confirmLabel="彻底删除"
          danger
          requireText="删除"
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            const c = confirm;
            setConfirm(null);
            void runLifecycle("purge", c.items);
          }}
          body={
            <>
              <p>将永久删除本地反馈及截图、日志与操作记录，不可恢复；不会删除 Kaneo 中已存在的内容。</p>
              {confirm.remoteCount > 0 && (
                <p className="text-destructive">
                  其中 {confirm.remoteCount} 条已有远端关联或结果待核对，远端内容可能已经存在。
                </p>
              )}
            </>
          }
        />
      )}
      {batchResult && (
        <ConfirmDialog
          title={`「${batchResult.action}」部分项目未完成`}
          confirmLabel="知道了"
          onClose={() => setBatchResult(null)}
          onConfirm={() => setBatchResult(null)}
          body={
            <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">
              {batchResult.failures.map((f) => (
                <li key={f.id}>
                  <code className="font-mono">{f.id.slice(0, 8)}</code>：{f.message}
                </li>
              ))}
            </ul>
          }
        />
      )}
    </div>
  );
}

function actionLabel(a: LifecycleAction): string {
  return {
    archive: "归档",
    unarchive: "恢复到收件箱",
    trash: "移入回收站",
    restore: "恢复",
    resume_processing: "恢复处理",
    purge: "彻底删除",
  }[a];
}

function rowMenuItems(
  it: FeedbackListItem,
  h: {
    onArchive: () => void;
    onUnarchive: () => void;
    onResume: () => void;
    onTrash: () => void;
    onRestore: () => void;
    onPurge: () => void;
  },
) {
  const av = new Set(it.availableActions ?? []);
  const items: { label: string; danger?: boolean; onClick: () => void }[] = [];
  if (av.has("archive")) items.push({ label: "归档", onClick: h.onArchive });
  if (av.has("unarchive")) items.push({ label: "恢复到收件箱", onClick: h.onUnarchive });
  if (av.has("resume_processing")) items.push({ label: "恢复处理", onClick: h.onResume });
  if (av.has("restore")) items.push({ label: "恢复", onClick: h.onRestore });
  if (av.has("purge")) items.push({ label: "彻底删除", danger: true, onClick: h.onPurge });
  if (av.has("trash")) items.push({ label: "移入回收站", danger: true, onClick: h.onTrash });
  return items;
}

function detailToListItem(d: FeedbackDetail): FeedbackListItem {
  return { ...d, lifecycleVersion: d.lifecycleVersion };
}

function listTime(iso: string): string {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  if (Number.isNaN(d.getTime())) return "—";
  if (diff >= 0 && diff < 60_000) return "刚刚";
  if (diff >= 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff >= 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff >= 0 && diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return d.toLocaleDateString();
}

function attachText(it: FeedbackListItem): string {
  const imgs = it.imageCount !== undefined ? it.imageCount : it.hasScreenshot ? 1 : 0;
  const parts: string[] = [];
  if (imgs > 0) parts.push(`${imgs} 图`);
  if (it.logCount) parts.push(`${it.logCount} 日志`);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function autoBlockedText(it: FeedbackListItem): string | null {
  if (!it.autoBlockedKind) return null;
  const prefix = it.autoBlockedKind === "retryable" ? "可恢复故障" : "配置问题";
  return `${prefix}：${it.autoBlockedReason ?? ""}`.slice(0, 120);
}

const COLLECTION_LABELS: Record<string, string> = {
  waiting_configuration: "等待配置",
  waiting_source_confirmation: "等待来源确认",
  waiting_manual_archive: "待人工分类",
  queued: "处理中",
};

function waitingText(it: FeedbackListItem): string | null {
  const blocked = autoBlockedText(it);
  if (blocked) return blocked;
  if (!it.collectionState) return null;
  if (it.status === "archived" || it.status === "needs_review" || it.status === "failed") return null;
  if (it.collectionState === "queued" && !ACTIVE_STATUSES.has(it.status)) return null;
  const label = COLLECTION_LABELS[it.collectionState] ?? null;
  return label === STATUS_LABELS[it.status] ? null : label;
}
