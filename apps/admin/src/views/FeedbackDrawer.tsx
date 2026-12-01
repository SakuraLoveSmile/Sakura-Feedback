import {
  Archive,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Play,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, type Ref, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { ImageLightboxModal, type LightboxItem } from "@/components/ImageLightboxModal";
import { LogPreviewModal } from "@/components/LogPreviewModal";
import { ReplyTemplatePopover } from "@/components/ReplyTemplatePopover";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { readAutoAdvanceTriage, writeAutoAdvanceTriage } from "@/lib/admin-preferences";
import { cn } from "@/lib/utils";
import {
  ApiError,
  type AppItem,
  AUDIT_LABELS,
  api,
  type ClassifyOptions,
  type FeedbackDetail,
  type FeedbackDialogueResponse,
  type FeedbackImageMeta,
  ISSUE_STATUS_LABELS,
  type IssueStatus,
  type KaneoCancellationTask,
  type LifecycleAction,
  STATUS_LABELS,
  syncFeedbackKaneoStatus,
} from "../api.ts";
import { usePageEdits } from "../page-edits.ts";
import { ConfirmDialog, EmptyState, InlineError, Modal, OptionSelect, SkeletonRows, useToast } from "../ui.tsx";

const SECTION_LABELS: Record<string, string> = {
  experience: "使用体验",
  problems: "问题",
  suggestions: "建议",
  questions: "待确认",
};

const RECOVERY_LABELS: Record<string, string> = {
  retry: "重试处理",
  recheck: "重新核对",
  "force-create": "确认缺失后再次创建",
  retry_comment: "重试截图评论",
  replace_upload: "替换截图上传",
  retry_log: "重试日志上传",
};

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function issueTone(s?: IssueStatus): "warn" | "ok" | "info" | "neutral" {
  if (s === "waiting_admin") return "warn";
  if (s === "resolved") return "ok";
  if (s === "waiting_user") return "info";
  return "neutral";
}

const RESOLUTION_NOTE_MAX = 2000;

interface LightboxState {
  items: LightboxItem[];
  index: number;
}

function imageSourceLabel(source: FeedbackImageMeta["source"]): string | null {
  if (source === "capture" || source === "auto") return "自动截图";
  if (source === "manual") return "手动添加";
  if (source === "edited") return "已编辑";
  if (source === "screenshot") return "历史截图";
  return null;
}

function imageMarks(img: FeedbackImageMeta): string | null {
  return img.capture?.region ? "局部截图" : null;
}

const CANCEL_STATUS_LABELS: Record<KaneoCancellationTask["status"], string> = {
  pending: "待处理",
  processing: "处理中",
  confirmed: "已确认删除",
  uncertain: "等待重试（结果不确定）",
  failed: "撤销失败",
  cancelled: "已停止派发",
};

const CANCEL_ACTIONABLE = new Set<KaneoCancellationTask["status"]>(["uncertain", "failed"]);
const CANCEL_ALERT = new Set<KaneoCancellationTask["status"]>(["uncertain", "failed", "pending", "processing"]);

export interface FeedbackDrawerHandle {
  requestSwitch: (openNext: () => void) => void;
}

interface TriageNavProps {
  positionLabel?: string;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
}

function DrawerShell({
  inline,
  title,
  onClose,
  triageNav,
  autoAdvance,
  onToggleAutoAdvance,
  footer,
  children,
}: {
  inline: boolean;
  title: ReactNode;
  onClose: () => void;
  triageNav?: TriageNavProps;
  autoAdvance?: boolean;
  onToggleAutoAdvance?: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  const navControls = triageNav?.positionLabel ? (
    <div className="flex shrink-0 items-center gap-1">
      <span className="tnum hidden px-1 text-[11px] text-muted-foreground sm:inline">{triageNav.positionLabel}</span>
      <Button
        type="button"
        variant="ghost"
        size="iconSm"
        aria-label="上一条反馈"
        title="上一条反馈 (K)"
        disabled={!triageNav.hasPrev}
        onClick={triageNav.onPrev}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="iconSm"
        aria-label="下一条反馈"
        title="下一条反馈 (J)"
        disabled={!triageNav.hasNext}
        onClick={triageNav.onNext}
      >
        <ChevronRight className="size-4" />
      </Button>
      {onToggleAutoAdvance && (
        <Button
          type="button"
          size="sm"
          variant={autoAdvance ? "secondary" : "ghost"}
          aria-pressed={autoAdvance}
          title="发送回复或标记解决后自动切换到下一条反馈"
          onClick={onToggleAutoAdvance}
          className="hidden h-7 px-2 text-[11px] sm:inline-flex"
        >
          自动下一条
        </Button>
      )}
    </div>
  ) : null;

  useEffect(() => {
    if (!inline) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".overlay, .more-menu-pop, [data-radix-popper-content-wrapper]")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [inline, onClose]);

  if (inline) {
    return (
      <aside
        className="drawer inline flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card shadow-2xs"
        aria-labelledby={headingId}
      >
        <div className="drawer-head flex shrink-0 items-start justify-between gap-2 border-b border-border px-4 py-3">
          <h2 id={headingId} className="min-w-0 flex-1 text-sm font-semibold leading-5 text-foreground">
            {title}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            {navControls}
            <Button type="button" variant="ghost" size="iconSm" onClick={onClose} aria-label="关闭">
              <X className="size-4" />
            </Button>
          </div>
        </div>
        <div className="drawer-body flex-1 overflow-y-auto px-4 py-3.5">{children}</div>
        {footer && (
          <div className="drawer-foot flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-card px-4 py-2.5">
            {footer}
          </div>
        )}
      </aside>
    );
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="drawer flex w-full flex-col p-0 md:max-w-[600px]"
        onEscapeKeyDown={(e) => {
          if (document.querySelector(".overlay, .more-menu-pop")) e.preventDefault();
        }}
      >
        <SheetHeader className="drawer-head flex flex-row items-start justify-between gap-2 px-4 py-3 pr-4">
          <SheetTitle className="min-w-0 flex-1 text-sm font-semibold leading-5">{title}</SheetTitle>
          <div className="flex shrink-0 items-center gap-1">
            {navControls}
            <Button type="button" variant="ghost" size="iconSm" onClick={onClose} aria-label="关闭">
              <X className="size-4" />
            </Button>
          </div>
        </SheetHeader>
        <div className="drawer-body flex-1 overflow-y-auto px-4 py-3.5">{children}</div>
        {footer && (
          <div className="drawer-foot flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-card px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function FeedbackDrawer({
  ref,
  detail,
  onClose,
  onRetry,
  onAction,
  onTrash,
  onPurge,
  onChanged,
  triageNav,
  inline = false,
}: {
  ref: Ref<FeedbackDrawerHandle>;
  detail: FeedbackDetail | "loading" | "purged" | "error" | null;
  onClose: () => void;
  onRetry: () => void;
  onAction: (action: LifecycleAction, id: string) => Promise<boolean>;
  onTrash: (d: FeedbackDetail) => void;
  onPurge: (d: FeedbackDetail) => void;
  onChanged: () => void;
  triageNav?: TriageNavProps;
  inline?: boolean;
}) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<"main" | "classify">("main");
  const [autoAdvance, setAutoAdvance] = useState(readAutoAdvanceTriage);
  const [classifyDirty, setClassifyDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{ next: () => void; switching: boolean } | null>(null);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [logPreview, setLogPreview] = useState<{ id: string; name: string; text: string } | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const [dialogue, setDialogue] = useState<FeedbackDialogueResponse | null>(null);
  const [dialogueLoading, setDialogueLoading] = useState(false);
  const [dialogueError, setDialogueError] = useState<string | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement>(null);
  const [replyText, setReplyText] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [kaneoSyncBusy, setKaneoSyncBusy] = useState(false);
  const [retryingCancel, setRetryingCancel] = useState(false);
  const [resolveModal, setResolveModal] = useState<{ kind: "status" | "message" } | null>(null);
  const [resolveNote, setResolveNote] = useState("");
  const [resolveSubmitting, setResolveSubmitting] = useState(false);

  const dialogueKeyRef = useRef<{ id: string; version: number } | null>(null);
  const dialogueRequestRef = useRef(0);
  const dialogueIdRef = useRef<string | null>(null);
  const activeDetailId = detail && typeof detail === "object" ? detail.id : null;

  useEffect(() => {
    dialogueIdRef.current = activeDetailId;
    dialogueKeyRef.current = null;
    setDialogue(null);
    setDialogueError(null);
    setDialogueLoading(false);
    setActiveTab("main");
    setLightbox(null);
    setLogPreview(null);
    return () => {
      dialogueIdRef.current = null;
      dialogueRequestRef.current += 1;
    };
  }, [activeDetailId]);

  const loadDialogue = useCallback(async (fid: string) => {
    if (dialogueIdRef.current !== fid) return;
    const request = ++dialogueRequestRef.current;
    const isCurrent = () => request === dialogueRequestRef.current && dialogueIdRef.current === fid;
    setDialogueLoading(true);
    try {
      const data = await api.get<FeedbackDialogueResponse>(`/api/admin/feedback/${fid}/dialogue`);
      if (!isCurrent()) return;
      dialogueKeyRef.current = { id: fid, version: data.feedback.dialogueVersion ?? 0 };
      setDialogue(data);
      setDialogueError(null);
      const maxSeq = data.messages.length > 0 ? Math.max(...data.messages.map((m) => m.seq)) : 0;
      if (maxSeq > data.lastReadSeq) {
        api.post(`/api/admin/feedback/${fid}/read`, { lastReadSeq: maxSeq }).catch(() => undefined);
      }
    } catch (err) {
      if (!isCurrent()) return;
      dialogueKeyRef.current = null;
      setDialogueError(err instanceof ApiError ? `对话记录加载失败：${err.message}` : "对话记录加载失败，请重试。");
    } finally {
      if (isCurrent()) setDialogueLoading(false);
    }
  }, []);

  useEffect(() => {
    if (detail && typeof detail === "object") {
      const key = { id: detail.id, version: detail.dialogueVersion ?? 0 };
      const last = dialogueKeyRef.current;
      if (last && last.id === key.id && last.version === key.version) return;
      dialogueKeyRef.current = key;
      void loadDialogue(detail.id);
    }
  }, [detail, loadDialogue]);

  const toggleAutoAdvance = useCallback(() => {
    setAutoAdvance((prev) => {
      const next = !prev;
      writeAutoAdvanceTriage(next);
      return next;
    });
  }, []);

  const dialogueBusy = replySubmitting || statusUpdating || resolveSubmitting || kaneoSyncBusy;
  usePageEdits(Boolean(replyText.trim()) || classifyDirty, dialogueBusy);
  const requestLeave = useCallback(
    (next: () => void, switching: boolean) => {
      if (dialogueBusy) {
        toast("info", "正在提交，请等待操作完成。");
      } else if (classifyDirty || replyText.trim()) {
        setPendingLeave({ next, switching });
      } else {
        next();
      }
    },
    [classifyDirty, replyText, dialogueBusy, toast],
  );
  const requestClose = useCallback(() => requestLeave(onClose, false), [onClose, requestLeave]);
  useImperativeHandle(ref, () => ({ requestSwitch: (next) => requestLeave(next, true) }), [requestLeave]);

  const discardDialog = pendingLeave ? (
    <ConfirmDialog
      title="放弃未保存的内容？"
      body={
        <p>
          {classifyDirty && replyText.trim()
            ? "分类修改和未发送的回复都将丢失。"
            : classifyDirty
              ? "尚未保存的分类修改将丢失。"
              : "尚未发送的回复将丢失。"}
        </p>
      }
      confirmLabel={pendingLeave.switching ? "放弃并切换" : "放弃并关闭"}
      danger
      onConfirm={() => {
        setPendingLeave(null);
        pendingLeave.next();
      }}
      onClose={() => setPendingLeave(null)}
    />
  ) : null;

  const runOp = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      setActionErr(null);
      try {
        await fn();
        onChanged();
        return true;
      } catch (err) {
        setActionErr(err instanceof ApiError ? err.message : "操作失败");
        return false;
      }
    },
    [onChanged],
  );

  if (detail === "loading" || detail === null) {
    return (
      <DrawerShell inline={inline} title="反馈详情" onClose={requestClose} triageNav={triageNav}>
        <SkeletonRows rows={8} />
        {discardDialog}
      </DrawerShell>
    );
  }
  if (detail === "purged") {
    return (
      <DrawerShell inline={inline} title="反馈详情" onClose={requestClose} triageNav={triageNav}>
        <EmptyState title="该反馈已被彻底删除" hint="记录及其附件已清理，仅保留最小删除凭据。" />
        {discardDialog}
      </DrawerShell>
    );
  }
  if (detail === "error") {
    return (
      <DrawerShell inline={inline} title="反馈详情" onClose={requestClose} triageNav={triageNav}>
        <EmptyState
          title="详情加载失败"
          hint="网络或服务暂时不可用，可重试。"
          action={
            <Button variant="default" type="button" onClick={onRetry}>
              重试
            </Button>
          }
        />
        {discardDialog}
      </DrawerShell>
    );
  }

  const readOnly = detail.readOnly === true || detail.mgmtState === "trash";
  const available = new Set(detail.availableActions ?? []);
  const rev = detail.recovery?.revision;
  const fid = detail.id;
  const d: FeedbackDetail = detail;

  const imageMetas: FeedbackImageMeta[] = detail.images ?? dialogue?.feedback.images ?? [];
  const imageItems: LightboxItem[] =
    imageMetas.length > 0
      ? imageMetas.map((img, i) => ({
          url: `/api/admin/feedback/${fid}/images/${img.id}`,
          title: img.filename || `图片 ${i + 1}`,
          meta: [
            img.width && img.height ? `${img.width}×${img.height}` : null,
            img.mime ?? null,
            formatBytes(img.byteSize),
          ]
            .filter(Boolean)
            .join(" · "),
        }))
      : detail.screenshot
        ? [
            {
              url: `/api/admin/feedback/${fid}/screenshot`,
              title: "截图",
              meta: `${detail.screenshot.width}×${detail.screenshot.height} · ${formatBytes(detail.screenshot.byteSize)}`,
            },
          ]
        : [];

  const openImages = (index: number) => setLightbox({ items: imageItems, index });

  async function openLogPreview(logId: string, name: string) {
    try {
      const res = await fetch(`/api/admin/feedback/${fid}/logs/${logId}/preview`, {
        credentials: "same-origin",
      });
      if (!res.ok) throw new ApiError(`http_${res.status}`, "读取日志失败", res.status);
      setLogPreview({ id: logId, name, text: await res.text() });
    } catch (err) {
      toast("err", err instanceof Error ? err.message : "读取日志失败");
    }
  }

  function maybeAutoAdvance() {
    if (!autoAdvance || !triageNav?.hasNext || !triageNav.onNext || classifyDirty) return;
    window.requestAnimationFrame(() => triageNav.onNext?.());
  }

  async function submitResolve() {
    const modal = resolveModal;
    if (!modal) return;
    const note = resolveNote.trim();
    if (!note || note.length > RESOLUTION_NOTE_MAX) return;
    setResolveSubmitting(true);
    try {
      if (modal.kind === "message") {
        await api.post(`/api/admin/feedback/${d.id}/messages`, {
          text: replyText.trim(),
          issueStatusAction: "resolve",
          resolutionNote: note,
          expectedDialogueVersion: d.dialogueVersion,
        });
        setReplyText("");
      } else {
        await api.post(`/api/admin/feedback/${d.id}/issue-status`, {
          issueStatus: "resolved",
          resolutionNote: note,
          expectedDialogueVersion: d.dialogueVersion,
        });
      }
      setResolveModal(null);
      toast("ok", modal.kind === "message" ? "已回复并标记为「已解决」" : "已标记为「已解决」");
      onChanged();
      void loadDialogue(d.id);
      maybeAutoAdvance();
    } catch (err) {
      toast("err", err instanceof ApiError ? err.message : "操作失败");
    } finally {
      setResolveSubmitting(false);
    }
  }

  async function syncKaneo() {
    if (kaneoSyncBusy) return;
    setKaneoSyncBusy(true);
    try {
      const r = await syncFeedbackKaneoStatus(d.id);
      const result = r.result;
      const fallback: Record<string, string> = {
        resolved: "已同步为已解决，并已通知提交者",
        already_resolved: "该问题已是已解决状态",
        no_task: "该反馈没有关联的任务，无法同步",
        task_missing: "Kaneo 中找不到对应任务",
        no_final_column: "任务所属项目没有标记为完成（isFinal）的列",
        not_final: "任务尚未完成",
      };
      const message = result.message || fallback[result.kind] || "已读取 Kaneo 任务状态";
      if (result.kind === "resolved" || result.kind === "already_resolved") {
        toast("ok", message);
        onChanged();
        void loadDialogue(d.id);
      } else {
        toast("info", message);
      }
    } catch (err) {
      toast("err", err instanceof ApiError ? err.message : "同步看板状态失败");
    } finally {
      setKaneoSyncBusy(false);
    }
  }

  const hasDiagnosticAlert = Boolean(
    classifyDirty || detail.lastError || detail.collectionState === "waiting_manual_archive" || detail.autoBlockedKind,
  );
  const currentNote = detail.resolutionNote ?? dialogue?.feedback.resolutionNote;
  const logsCount = (detail.logs ?? []).length;

  return (
    <DrawerShell
      inline={inline}
      triageNav={triageNav}
      autoAdvance={autoAdvance}
      onToggleAutoAdvance={toggleAutoAdvance}
      title={
        <div className="space-y-1.5">
          <div className="break-words text-sm font-semibold leading-5 text-foreground">
            {detail.title || detail.text.slice(0, 48) || "（无标题）"}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={issueTone(detail.issueStatus)}>
              {ISSUE_STATUS_LABELS[detail.issueStatus ?? "open"] ?? detail.issueStatus ?? "新反馈"}
            </Badge>
            <Badge tone="neutral">{STATUS_LABELS[detail.status] ?? detail.status}</Badge>
            {readOnly && <Badge tone="warn">回收站 · 只读</Badge>}
          </div>
        </div>
      }
      onClose={requestClose}
      footer={
        <>
          {!readOnly && (
            <Button
              variant="default"
              size="sm"
              type="button"
              disabled={dialogueBusy}
              onClick={() => {
                if (activeTab === "main") {
                  replyInputRef.current?.focus();
                } else {
                  setActiveTab("main");
                  requestAnimationFrame(() => replyInputRef.current?.focus());
                }
              }}
            >
              <MessageSquare className="size-3.5" />
              写回复
            </Button>
          )}
          {available.has("archive") && (
            <Button size="sm" type="button" onClick={() => void onAction("archive", detail.id)}>
              <Archive className="size-3.5" />
              归档
            </Button>
          )}
          {available.has("unarchive") && (
            <Button size="sm" type="button" onClick={() => void onAction("unarchive", detail.id)}>
              <RotateCcw className="size-3.5" />
              恢复到收件箱
            </Button>
          )}
          {available.has("resume_processing") && (
            <Button size="sm" type="button" onClick={() => void onAction("resume_processing", detail.id)}>
              <Play className="size-3.5" />
              恢复处理
            </Button>
          )}
          {available.has("restore") && (
            <Button variant="default" size="sm" type="button" onClick={() => void onAction("restore", detail.id)}>
              <RotateCcw className="size-3.5" />
              恢复
            </Button>
          )}
          {available.has("trash") && (
            <Button size="sm" type="button" onClick={() => onTrash(detail)}>
              <Trash2 className="size-3.5" />
              移入回收站
            </Button>
          )}
          {available.has("purge") && (
            <Button variant="dangerOutline" size="sm" type="button" onClick={() => onPurge(detail)}>
              <Trash2 className="size-3.5" />
              彻底删除
            </Button>
          )}
          {detail.kaneoUrl && (
            <Button size="sm" variant="outline" asChild className="ml-auto">
              <a href={detail.kaneoUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="size-3.5" />在 Kaneo 中查看
              </a>
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {/* 顶部紧凑属性摘要与工单状态速控 */}
        <div className="rounded-lg border border-border bg-muted/35 p-3 space-y-2.5">
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">工单状态</span>
              <OptionSelect
                ariaLabel="工单状态"
                value={detail.issueStatus ?? "open"}
                disabled={dialogueBusy}
                className="h-7 w-auto min-w-[132px] text-xs"
                options={Object.entries(ISSUE_STATUS_LABELS).map(([val, label]) => ({ value: val, label }))}
                onValueChange={async (val) => {
                  const nextSt = val as IssueStatus;
                  if (nextSt === "resolved") {
                    setResolveNote("");
                    setResolveModal({ kind: "status" });
                    return;
                  }
                  setStatusUpdating(true);
                  try {
                    await api.post(`/api/admin/feedback/${detail.id}/issue-status`, {
                      issueStatus: nextSt,
                      expectedDialogueVersion: detail.dialogueVersion,
                    });
                    toast("ok", `工单状态已更新为「${ISSUE_STATUS_LABELS[nextSt]}」`);
                    onChanged();
                    void loadDialogue(detail.id);
                  } catch (err) {
                    toast("err", err instanceof ApiError ? err.message : "更新工单状态失败");
                  } finally {
                    setStatusUpdating(false);
                  }
                }}
              />
              <Button
                size="sm"
                type="button"
                variant="outline"
                title="读取 Kaneo 任务当前列，若已完成则标记已解决并通知提交者"
                aria-label="同步看板状态"
                aria-busy={kaneoSyncBusy}
                disabled={dialogueBusy}
                onClick={() => void syncKaneo()}
              >
                <Check className="size-3.5" />
                {kaneoSyncBusy ? "同步中…" : "同步看板状态"}
              </Button>
            </div>
          )}

          <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
            <div className="flex items-baseline gap-2 min-w-0">
              <dt className="shrink-0 text-muted-foreground">软件</dt>
              <dd className="min-w-0 truncate text-foreground font-medium" title={detail.appId}>
                {detail.app?.name ?? detail.appId}
                {detail.app?.deletedAt && (
                  <Badge tone="warn" className="ml-1.5">
                    软件已删除
                  </Badge>
                )}
              </dd>
            </div>
            <div className="flex items-baseline gap-2 min-w-0">
              <dt className="shrink-0 text-muted-foreground">提交账号</dt>
              <dd className="truncate text-foreground">{detail.username ?? "—"}</dd>
            </div>
            <div className="flex items-baseline gap-2 min-w-0">
              <dt className="shrink-0 text-muted-foreground">提交时间</dt>
              <dd className="tnum truncate text-foreground">{new Date(detail.createdAt).toLocaleString()}</dd>
            </div>
            <div className="flex items-baseline gap-2 min-w-0">
              <dt className="shrink-0 text-muted-foreground">反馈 ID</dt>
              <dd className="truncate font-mono text-[11px] text-muted-foreground" title={detail.id}>
                {detail.id}
              </dd>
            </div>
            {detail.context?.appVersion && (
              <div className="flex items-baseline gap-2 min-w-0">
                <dt className="shrink-0 text-muted-foreground">应用版本</dt>
                <dd className="tnum truncate text-foreground">{detail.context.appVersion}</dd>
              </div>
            )}
            {detail.context?.pageLabel && (
              <div className="flex items-baseline gap-2 min-w-0">
                <dt className="shrink-0 text-muted-foreground">页面</dt>
                <dd className="truncate text-foreground">{detail.context.pageLabel}</dd>
              </div>
            )}
          </dl>

          {currentNote && (
            <Alert tone="ok" className="py-2 text-xs">
              <div className="min-w-0 space-y-0.5">
                <div className="font-medium">处理说明</div>
                <div className="whitespace-pre-wrap break-words opacity-95">{currentNote}</div>
              </div>
            </Alert>
          )}
        </div>

        {/* 双 Tab 分区：正文与对话 vs 分类同步与诊断 */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "main" | "classify")}>
          <TabsList className="w-full grid grid-cols-2">
            <TabsTrigger value="main">
              正文与对话
              {(dialogue?.messages.length ?? 0) > 0 && (
                <span className="tnum rounded bg-muted px-1.5 py-0 text-[10px] text-muted-foreground">
                  {dialogue?.messages.length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="classify">
              <span>分类与诊断</span>
              {logsCount > 0 && (
                <span className="tnum rounded bg-muted px-1.5 py-0 text-[10px] text-muted-foreground">
                  {logsCount} 日志
                </span>
              )}
              {hasDiagnosticAlert && (
                <>
                  <span
                    aria-hidden="true"
                    title="有待关注或未保存项"
                    className={cn("size-1.5 rounded-full", classifyDirty ? "bg-primary" : "bg-amber-500")}
                  />
                  <span className="sr-only">（有待关注或未保存项）</span>
                </>
              )}
            </TabsTrigger>
          </TabsList>

          {/* Tab 1：保留挂载避免未发送草稿被切走丢失 */}
          <TabsContent value="main" forceMount className={cn("space-y-4 pt-1", activeTab !== "main" && "hidden")}>
            {/* 原始反馈正文与图片 */}
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                原始反馈（用户原话）
              </h3>
              <div className="rounded-lg border border-border bg-card p-3.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words text-foreground">
                {detail.text}
              </div>

              {imageMetas.length > 0 ? (
                <ul className="img-grid grid grid-cols-2 gap-2.5 sm:grid-cols-3" aria-label="反馈图片">
                  {imageMetas.map((img, i) => {
                    const sourceLabel = imageSourceLabel(img.source);
                    const regionMark = imageMarks(img);
                    const marks = [sourceLabel, regionMark].filter(Boolean).join(" · ");
                    return (
                      <li key={img.id}>
                        <button
                          type="button"
                          onClick={() => openImages(i)}
                          aria-label={`放大查看图片 ${i + 1}（${img.filename || img.mime}）`}
                          className="group flex w-full flex-col overflow-hidden rounded-lg border border-border bg-muted/30 text-left transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          <div className="aspect-video w-full overflow-hidden bg-muted">
                            <img
                              src={`/api/admin/feedback/${fid}/images/${img.id}`}
                              alt={`反馈图片 ${i + 1}`}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                            />
                          </div>
                          <div className="w-full space-y-0.5 px-2 py-1.5 text-[11px] text-muted-foreground">
                            {marks && <div className="truncate font-medium text-foreground">{marks}</div>}
                            <div className="tnum truncate">
                              {img.width && img.height ? `${img.width}×${img.height}` : img.mime} ·{" "}
                              {formatBytes(img.byteSize)}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                detail.screenshot && (
                  <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                    <ImageIcon className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        截图
                        {detail.screenshot.capture?.region && <Badge tone="info">局部截图</Badge>}
                      </div>
                      <div className="tnum text-[11px] text-muted-foreground">
                        {detail.screenshot.width}×{detail.screenshot.height} · {formatBytes(detail.screenshot.byteSize)}
                      </div>
                    </div>
                    <Button size="sm" type="button" onClick={() => openImages(0)}>
                      查看
                    </Button>
                  </div>
                )
              )}
            </section>

            {/* Issue 对话时间线与回复 */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Issue 对话记录</h3>
                {dialogueLoading && <span className="text-[11px] text-muted-foreground">同步中…</span>}
              </div>

              {dialogueError && (
                <InlineError
                  message={dialogueError}
                  onRetry={dialogueLoading ? undefined : () => void loadDialogue(fid)}
                />
              )}

              {(dialogue?.messages ?? []).length === 0 && !dialogueLoading && !dialogueError && (
                <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                  暂无后续对话记录，可在下方直接回复提交者。
                </div>
              )}

              <div className="space-y-2.5">
                {(dialogue?.messages ?? []).map((msg) => {
                  const senderLabel = { admin: "管理员", system: "系统", user: "用户" }[msg.senderType];
                  const accentClass =
                    msg.senderType === "admin"
                      ? "border-l-primary bg-primary/[0.04]"
                      : msg.senderType === "system"
                        ? "border-l-muted-foreground/40 bg-muted/50"
                        : "border-l-emerald-500 bg-emerald-500/[0.05]";
                  return (
                    <div
                      key={msg.id}
                      className={cn(
                        "rounded-lg border border-border border-l-[3px] px-3.5 py-2.5 text-[13px]",
                        accentClass,
                      )}
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-foreground">
                            {senderLabel}
                            {msg.senderName && `（${msg.senderName}）`}
                          </span>
                          <span className="tnum font-mono text-[11px] text-muted-foreground">#{msg.seq}</span>
                        </div>
                        <time className="tnum text-[11px] text-muted-foreground">
                          {new Date(msg.createdAt).toLocaleString()}
                        </time>
                      </div>
                      <div className="whitespace-pre-wrap break-words leading-relaxed text-foreground">{msg.text}</div>
                      {msg.resolutionNote && (
                        <div className="mt-2 border-t border-dashed border-border pt-1.5 text-xs text-muted-foreground">
                          处理说明：<span className="whitespace-pre-wrap">{msg.resolutionNote}</span>
                        </div>
                      )}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {msg.attachments.map((att) => {
                            const url = `/api/feedback/messages/attachments/${att.id}`;
                            const isImage = att.kind === "image" || att.kind === "screenshot";
                            if (isImage) {
                              return (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() =>
                                    setLightbox({
                                      items: [
                                        {
                                          url,
                                          title: att.filename,
                                          meta: [
                                            att.width && att.height ? `${att.width}×${att.height}` : null,
                                            att.mime ?? null,
                                            formatBytes(att.byteSize),
                                          ]
                                            .filter(Boolean)
                                            .join(" · "),
                                        },
                                      ],
                                      index: 0,
                                    })
                                  }
                                  aria-label={`放大查看图片附件 ${att.filename}`}
                                  className="group overflow-hidden rounded-md border border-border bg-card text-left transition-colors hover:border-ring"
                                >
                                  <img src={url} alt={att.filename} loading="lazy" className="h-20 w-28 object-cover" />
                                  <div className="tnum px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                    {formatBytes(att.byteSize)}
                                  </div>
                                </button>
                              );
                            }
                            return (
                              <Button size="sm" variant="outline" key={att.id} asChild>
                                <a href={url} target="_blank" rel="noreferrer">
                                  <FileText className="size-3.5" />
                                  {att.filename} ({formatBytes(att.byteSize)})
                                </a>
                              </Button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {!readOnly && (
                <Card className="bg-muted/20">
                  <CardContent className="space-y-2.5 pt-3.5">
                    <p className="text-[11px] leading-4 text-muted-foreground">
                      「回复」= 追加消息并保持当前工单状态；「回复并解决」=
                      发送同一消息并将工单置为「已解决」（需填写处理说明）。
                    </p>
                    <Textarea
                      ref={replyInputRef}
                      value={replyText}
                      placeholder="输入回复内容，向用户补充信息或告知排查结果…"
                      rows={3}
                      onChange={(e) => setReplyText(e.target.value)}
                      disabled={dialogueBusy}
                      aria-label="回复内容"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="default"
                        type="button"
                        disabled={dialogueBusy || !replyText.trim()}
                        onClick={async () => {
                          setReplySubmitting(true);
                          try {
                            await api.post(`/api/admin/feedback/${detail.id}/messages`, {
                              text: replyText.trim(),
                              expectedDialogueVersion: detail.dialogueVersion,
                            });
                            setReplyText("");
                            toast(
                              "ok",
                              `已发送回复（工单状态保持「${ISSUE_STATUS_LABELS[detail.issueStatus ?? "open"] ?? detail.issueStatus ?? "新反馈"}」）`,
                            );
                            onChanged();
                            void loadDialogue(detail.id);
                            maybeAutoAdvance();
                          } catch (err) {
                            toast("err", err instanceof ApiError ? err.message : "发送失败");
                          } finally {
                            setReplySubmitting(false);
                          }
                        }}
                      >
                        {replySubmitting ? "发送中…" : "回复"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={dialogueBusy || !replyText.trim()}
                        title="发送同一条回复，并将工单置为「已解决」（需填写处理说明）"
                        onClick={() => {
                          setResolveNote("");
                          setResolveModal({ kind: "message" });
                        }}
                      >
                        回复并解决
                      </Button>
                      <div className="ml-auto">
                        <ReplyTemplatePopover
                          disabled={dialogueBusy}
                          onInsert={(tpl) => {
                            setReplyText((prev) => (prev.trim() ? `${prev.trimEnd()}\n${tpl}` : tpl));
                            window.requestAnimationFrame(() => replyInputRef.current?.focus());
                          }}
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </section>

            {actionErr && <InlineError message={actionErr} />}

            {/* Kaneo 撤销任务审计 */}
            {dialogue?.cancellation && (
              <Alert tone={CANCEL_ALERT.has(dialogue.cancellation.status) ? "warn" : "neutral"}>
                <div className="flex w-full flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1 text-xs">
                    <div className="font-semibold">
                      Kaneo 撤销任务：
                      {CANCEL_STATUS_LABELS[dialogue.cancellation.status] ?? dialogue.cancellation.status}
                    </div>
                    <div className="text-[11px] opacity-90">
                      原任务 <code>{dialogue.cancellation.kaneo_task_id}</code> · 归档轮次{" "}
                      {dialogue.cancellation.archive_round} · 尝试 {dialogue.cancellation.attempts} 次
                      {dialogue.cancellation.confirmed_at &&
                        ` · 删除确认于 ${new Date(dialogue.cancellation.confirmed_at).toLocaleString()}`}
                      {dialogue.cancellation.last_error && ` · 错误：${dialogue.cancellation.last_error}`}
                    </div>
                    <div className="text-[11px] opacity-80">
                      v12 起回复不再删除 Kaneo 任务；此处仅为 v11 存量撤销任务的审计展示，保留供核对。
                    </div>
                  </div>
                  {!readOnly && CANCEL_ACTIONABLE.has(dialogue.cancellation.status) && (
                    <Button
                      size="sm"
                      type="button"
                      disabled={retryingCancel}
                      onClick={async () => {
                        setRetryingCancel(true);
                        try {
                          await api.post(`/api/admin/feedback/${detail.id}/cancellation/retry`);
                          toast("ok", "已重新安排 Kaneo 撤销任务");
                          void loadDialogue(detail.id);
                        } catch (err) {
                          toast("err", err instanceof ApiError ? err.message : "重试失败");
                        } finally {
                          setRetryingCancel(false);
                        }
                      }}
                    >
                      {retryingCancel ? "重试中…" : "立即重试撤销"}
                    </Button>
                  )}
                </div>
              </Alert>
            )}

            {/* 恢复动作 */}
            {!readOnly && detail.recovery && detail.recovery.allowedActions.length > 0 && (
              <section className="space-y-2 rounded-lg border border-border bg-card p-3.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">恢复动作</h3>
                <div className="flex flex-wrap gap-2">
                  {detail.recovery.allowedActions.map((action) => (
                    <Button
                      key={action}
                      type="button"
                      size="sm"
                      title={detail.recovery?.actionNotes[action] ?? detail.recovery?.actionTargets[action] ?? ""}
                      onClick={() =>
                        void runOp(() =>
                          action === "retry"
                            ? api.post(`/api/feedback/${detail.id}/retry`, { expectedRevision: rev })
                            : action === "recheck" || action === "force-create"
                              ? api.post(`/api/feedback/${detail.id}/resolve`, { action, expectedRevision: rev })
                              : action === "retry_log"
                                ? api.post(`/api/feedback/${detail.id}/recover`, {
                                    action,
                                    expectedRevision: rev,
                                    logId: detail.recovery?.pendingLogIds?.[0],
                                  })
                                : api.post(`/api/feedback/${detail.id}/recover`, { action, expectedRevision: rev }),
                        )
                      }
                    >
                      {RECOVERY_LABELS[action] ?? action}
                    </Button>
                  ))}
                </div>
                <p className="text-[11px] leading-4 text-muted-foreground">
                  悬停按钮可查看该动作的风险说明。retry_comment 会先查重再发送；replace_upload
                  替换会复用原任务并申请新上传地址。
                </p>
              </section>
            )}

            {readOnly && (
              <p className="text-xs text-muted-foreground">
                回收站中的记录为只读：不能分类、同步、重试或重传附件。可恢复回收件箱或彻底删除。
              </p>
            )}
          </TabsContent>

          {/* Tab 2：分类同步 + AI 整理 + 日志 + 技术细节，同样保持挂载 */}
          <TabsContent
            value="classify"
            forceMount
            className={cn("space-y-3 pt-1", activeTab !== "classify" && "hidden")}
          >
            <Card>
              <CardContent className="pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    分类与 Kaneo 同步目标
                  </h3>
                  {classifyDirty && <Badge tone="info">有未保存修改</Badge>}
                </div>
                <ClassifyPanel detail={detail} readOnly={readOnly} onDirtyChange={setClassifyDirty} onAction={runOp} />
              </CardContent>
            </Card>

            <Accordion type="multiple" defaultValue={detail.lastError ? ["tech"] : []} className="space-y-2">
              {detail.processed && (
                <AccordionItem value="ai">
                  <AccordionTrigger>AI 整理结果</AccordionTrigger>
                  <AccordionContent>
                    <div className="space-y-2.5 text-[13px]">
                      <div>
                        <div className="text-[11px] text-muted-foreground">归纳标题</div>
                        <div className="font-medium text-foreground">{detail.processed.title}</div>
                      </div>
                      {Object.entries(detail.processed.sections).map(([k, v]) =>
                        v ? (
                          <div key={k}>
                            <div className="text-[11px] text-muted-foreground">{SECTION_LABELS[k] ?? k}</div>
                            <div className="whitespace-pre-wrap break-words text-foreground">{v}</div>
                          </div>
                        ) : null,
                      )}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              )}

              {logsCount > 0 && (
                <AccordionItem value="logs">
                  <AccordionTrigger>
                    日志附件（{logsCount} 个 · 共{" "}
                    {formatBytes((detail.logs ?? []).reduce((sum, l) => sum + l.byteSize, 0))}）
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="space-y-2">
                      {(detail.logs ?? []).map((l) => (
                        <div
                          key={l.id}
                          className="flex items-center gap-2.5 rounded-md border border-border bg-muted/30 px-2.5 py-2"
                        >
                          <FileText className="size-4 shrink-0 text-muted-foreground" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-mono text-xs text-foreground">{l.filename}</div>
                            <div className="tnum text-[11px] text-muted-foreground">
                              {l.source === "auto" ? "自动" : "手动"} · {formatBytes(l.byteSize)}
                            </div>
                          </div>
                          <Button size="sm" type="button" onClick={() => void openLogPreview(l.id, l.filename)}>
                            预览
                          </Button>
                          <Button size="sm" variant="outline" asChild>
                            <a href={`/api/admin/feedback/${detail.id}/logs/${l.id}/download`} download>
                              <Download className="size-3.5" />
                              下载
                            </a>
                          </Button>
                        </div>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              )}

              {(detail.lastError || (detail.audit && detail.audit.length > 0)) && (
                <AccordionItem value="tech">
                  <AccordionTrigger>技术细节与操作记录</AccordionTrigger>
                  <AccordionContent>
                    <div className="space-y-3">
                      {detail.lastError && (
                        <pre className="max-h-40 overflow-auto rounded-md border border-[var(--tone-err-border)] bg-[var(--tone-err-bg)] p-2.5 font-mono text-[11px] whitespace-pre-wrap break-all text-[var(--tone-err-text)]">
                          {detail.lastError}
                        </pre>
                      )}
                      {detail.recovery && (
                        <dl className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <dt className="text-[11px] text-muted-foreground">恢复版本</dt>
                            <dd className="tnum font-mono">{detail.recovery.revision}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] text-muted-foreground">阶段</dt>
                            <dd>{detail.recovery.stage ?? "—"}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] text-muted-foreground">上传结果</dt>
                            <dd>{detail.recovery.uploadOutcome ?? "—"}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] text-muted-foreground">评论结果</dt>
                            <dd>{detail.recovery.commentOutcome ?? "—"}</dd>
                          </div>
                          <div>
                            <dt className="text-[11px] text-muted-foreground">尝试次数</dt>
                            <dd className="tnum">{detail.attemptCount}</dd>
                          </div>
                        </dl>
                      )}
                      {detail.audit && detail.audit.length > 0 && (
                        <ul className="space-y-1.5 border-t border-border pt-2.5 text-xs">
                          {detail.audit.map((a) => (
                            <li key={a.id} className="text-foreground">
                              <span className="tnum text-muted-foreground">{new Date(a.at).toLocaleString()}</span> ·{" "}
                              {a.actor || "系统"} ·{" "}
                              <span className="font-medium">{AUDIT_LABELS[a.action] ?? a.action}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              )}
            </Accordion>
          </TabsContent>
        </Tabs>
      </div>

      {/* 图片灯箱（缩放、键盘翻页、缩略图条） */}
      {lightbox && lightbox.items.length > 0 && (
        <ImageLightboxModal
          items={lightbox.items}
          index={lightbox.index}
          onIndexChange={(idx) => setLightbox((s) => (s ? { ...s, index: idx } : s))}
          onClose={() => setLightbox(null)}
        />
      )}

      {/* 标记已解决弹窗 */}
      {resolveModal && (
        <Modal
          title={resolveModal.kind === "message" ? "回复并解决" : "标记「已解决」"}
          onClose={() => {
            if (!resolveSubmitting) setResolveModal(null);
          }}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={resolveSubmitting}
                onClick={() => setResolveModal(null)}
              >
                取消
              </Button>
              <Button
                variant="default"
                type="button"
                disabled={
                  resolveSubmitting || resolveNote.trim().length === 0 || resolveNote.length > RESOLUTION_NOTE_MAX
                }
                onClick={() => void submitResolve()}
              >
                {resolveSubmitting ? "提交中…" : resolveModal.kind === "message" ? "发送回复并解决" : "确认标记已解决"}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-xs leading-5 text-muted-foreground">
              {resolveModal.kind === "message"
                ? "将发送输入框中的回复，并把工单置为「已解决」（与「回复」共用同一条消息）。"
                : "仅更新工单状态，不发送新消息。"}
              标记已解决必须填写处理说明（1–2000 字），随状态变更入库并对用户可见。
            </p>
            <Textarea
              value={resolveNote}
              rows={4}
              maxLength={RESOLUTION_NOTE_MAX}
              placeholder="说明处理结果，例如已修复的版本、规避方式或结论…"
              aria-label="处理说明（必填）"
              onChange={(e) => setResolveNote(e.target.value)}
              disabled={resolveSubmitting}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <ReplyTemplatePopover
                  disabled={resolveSubmitting}
                  buttonLabel="插入模板"
                  onInsert={(tpl) => setResolveNote((prev) => (prev.trim() ? `${prev.trimEnd()}\n${tpl}` : tpl))}
                />
                <span className="text-destructive">
                  {resolveNote.trim().length === 0 ? "请填写处理说明后再标记已解决。" : ""}
                </span>
              </div>
              <span className="tnum text-muted-foreground">
                {resolveNote.trim().length}/{RESOLUTION_NOTE_MAX}
              </span>
            </div>
          </div>
        </Modal>
      )}

      {/* 日志预览（关键字检索、异常过滤、高亮与复制） */}
      {logPreview && (
        <LogPreviewModal name={logPreview.name} text={logPreview.text} onClose={() => setLogPreview(null)} />
      )}

      {discardDialog}
    </DrawerShell>
  );
}

// ---------- 分类面板 ----------

interface ClassifyState {
  projectId: string;
  columnId: string;
  labelIds: string[];
  assigneeId: string;
}

function classifyStateOf(detail: FeedbackDetail, fallbackProject: string): ClassifyState {
  const c = detail.classification;
  return {
    projectId: c?.projectId ?? fallbackProject,
    columnId: c?.columnId ?? "",
    labelIds: c?.labelIds ?? [],
    assigneeId: c?.assigneeId ?? "",
  };
}

function newOperationId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return c && typeof c.randomUUID === "function"
    ? c.randomUUID()
    : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function ClassifyPanel({
  detail,
  readOnly,
  onDirtyChange,
  onAction,
}: {
  detail: FeedbackDetail;
  readOnly: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onAction: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const locked = Boolean(detail.classificationLocked) || readOnly;
  const [projects, setProjects] = useState<{ id: string; name: string; workspaceId: string }[]>([]);
  const [appDefault, setAppDefault] = useState<{ projectId: string; columnSlug: string } | null>(null);
  const [state, setState] = useState<ClassifyState>(() =>
    classifyStateOf(detail, detail.classification?.projectId ?? ""),
  );
  const [options, setOptions] = useState<ClassifyOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "err" | "ok"; text: string } | null>(null);
  const seqRef = useRef(0);
  const opIdRef = useRef<string | null>(null);
  const autoPrefillRef = useRef(true);
  const appliedVersionRef = useRef(detail.classification?.version ?? -1);
  const dirtyRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [projRes, appsRes] = await Promise.all([
          api.get<{ ok: boolean; projects?: { id: string; name: string; workspaceId: string }[] }>(
            "/api/admin/connection/kaneo/projects",
          ),
          api.get<{ apps: AppItem[] }>("/api/admin/apps"),
        ]);
        if (!alive) return;
        setProjects(projRes.projects ?? []);
        const app = (appsRes.apps ?? []).find((a) => a.appId === detail.appId);
        setAppDefault(app ? { projectId: app.kaneoProjectId, columnSlug: app.kaneoColumnSlug } : null);
      } catch {
        /* 连接未配置时保持空列表 */
      }
    })();
    return () => {
      alive = false;
    };
  }, [detail.appId]);

  useEffect(() => {
    if (!appDefault || !autoPrefillRef.current) return;
    setState((prev) => {
      if (prev.projectId) return prev;
      return { ...prev, projectId: appDefault.projectId };
    });
  }, [appDefault]);

  const loadOptions = useCallback(async (projectId: string) => {
    const seq = ++seqRef.current;
    setOptionsError(null);
    setOptions(null);
    if (!projectId) return;
    try {
      const res = await api.get<ClassifyOptions>(
        `/api/admin/feedback/options?projectId=${encodeURIComponent(projectId)}`,
      );
      if (seq !== seqRef.current) return;
      if (res.project.id !== projectId) return;
      setOptions(res);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setOptionsError(err instanceof ApiError ? err.message : "读取 Kaneo 选项失败");
    }
  }, []);

  useEffect(() => {
    void loadOptions(state.projectId);
  }, [state.projectId, loadOptions]);

  useEffect(() => {
    const v = detail.classification?.version ?? -1;
    if (v === appliedVersionRef.current) return;
    appliedVersionRef.current = v;
    dirtyRef.current = false;
    onDirtyChange(false);
    setState((prev) => {
      const next = classifyStateOf(detail, prev.projectId);
      return { ...prev, columnId: next.columnId, labelIds: next.labelIds, assigneeId: next.assigneeId };
    });
  }, [detail, onDirtyChange]);

  useEffect(() => {
    if (!options || !appDefault || !autoPrefillRef.current) return;
    autoPrefillRef.current = false;
    setState((prev) => {
      if (prev.columnId || detail.classification?.columnId) return prev;
      const hit = options.columns.find((c) => c.slug === appDefault.columnSlug);
      return hit ? { ...prev, columnId: hit.id } : prev;
    });
  }, [options, appDefault, detail.classification?.columnId]);

  const column = options?.columns.find((c) => c.id === state.columnId) ?? null;
  const complete = Boolean(state.projectId && column && state.labelIds.length > 0);

  function markDirty() {
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      onDirtyChange(true);
    }
  }

  function changeProject(projectId: string) {
    autoPrefillRef.current = false;
    markDirty();
    setState({ projectId, columnId: "", labelIds: [], assigneeId: "" });
  }

  function toggleLabel(id: string) {
    markDirty();
    setState((prev) => ({
      ...prev,
      labelIds: prev.labelIds.includes(id) ? prev.labelIds.filter((x) => x !== id) : [...prev.labelIds, id],
    }));
  }

  async function submit(mode: "save" | "archive") {
    if (mode === "archive" && !complete) {
      setNotice({ kind: "err", text: "同步前必须选择项目、目标列与至少一个工作区标签" });
      return;
    }
    setBusy(true);
    setNotice(null);
    if (opIdRef.current === null) opIdRef.current = newOperationId();
    const operationId = opIdRef.current;
    try {
      const succeeded = await onAction(() =>
        api.post<{ ok: boolean; classifyVersion: number }>(`/api/admin/feedback/${detail.id}/classify`, {
          action: mode,
          classifyVersion: detail.classification?.version ?? 0,
          operationId,
          projectId: state.projectId || null,
          columnId: state.columnId || null,
          columnSlug: column?.slug ?? null,
          labelIds: state.labelIds,
          assigneeId: state.assigneeId || null,
          assigneeName: (options?.members ?? []).find((m) => m.id === state.assigneeId)?.name ?? null,
        }),
      );
      if (!succeeded) return;
      opIdRef.current = null;
      setNotice({ kind: "ok", text: mode === "archive" ? "已固定同步目标并入队" : "已保存" });
    } finally {
      setBusy(false);
    }
  }

  if (readOnly) {
    const c = detail.classification;
    return (
      <dl className="grid grid-cols-2 gap-2.5 text-xs">
        <div>
          <dt className="text-[11px] text-muted-foreground">项目</dt>
          <dd>{projects.find((p) => p.id === c?.projectId)?.name ?? c?.projectId ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">目标列</dt>
          <dd>{c?.columnSlug ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">标签</dt>
          <dd>{c && c.labelIds.length > 0 ? c.labelIds.join("、") : "—"}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">负责人</dt>
          <dd>{c?.assigneeName ?? "—"}</dd>
        </div>
      </dl>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="cls-project">项目</Label>
          <OptionSelect
            id="cls-project"
            value={state.projectId}
            disabled={locked}
            onValueChange={changeProject}
            options={[{ value: "", label: "（未选择）" }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cls-column">目标列</Label>
          <OptionSelect
            id="cls-column"
            value={state.columnId}
            disabled={locked || !state.projectId || !options}
            onValueChange={(v) => {
              markDirty();
              setState((prev) => ({ ...prev, columnId: v }));
            }}
            options={[
              { value: "", label: "（未选择）" },
              ...(options?.columns ?? []).map((col) => ({ value: col.id, label: `${col.name}（${col.slug}）` })),
            ]}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="cls-assignee">负责人（可选）</Label>
          <OptionSelect
            id="cls-assignee"
            value={state.assigneeId}
            disabled={locked || !options}
            onValueChange={(v) => {
              markDirty();
              setState((prev) => ({ ...prev, assigneeId: v }));
            }}
            options={[
              { value: "", label: "（不指定负责人）" },
              ...(options?.members ?? []).map((m) => ({ value: m.id, label: m.name })),
            ]}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-xs text-muted-foreground">
          工作区标签（至少一个；仅工作区级标签可选，不会移动其他任务的标签）
        </div>
        {optionsError && <InlineError message={optionsError} onRetry={() => void loadOptions(state.projectId)} />}
        {options && options.labels.length === 0 && (
          <p className="text-xs text-muted-foreground">该工作区没有工作区级标签。</p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {(options?.labels ?? []).map((l) => {
            const checked = state.labelIds.includes(l.id);
            const checkboxId = `cls-label-${l.id}`;
            return (
              <label
                key={l.id}
                htmlFor={checkboxId}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
                  checked
                    ? "border-primary bg-primary/10 text-primary font-medium"
                    : "border-border bg-card text-foreground hover:bg-accent",
                  locked && "pointer-events-none opacity-60",
                )}
              >
                <Checkbox
                  id={checkboxId}
                  checked={checked}
                  disabled={locked}
                  onCheckedChange={() => toggleLabel(l.id)}
                />
                <span>{l.name}</span>
              </label>
            );
          })}
        </div>
      </div>

      {notice && (
        <p
          className={cn(
            "text-xs font-medium",
            notice.kind === "err" ? "text-destructive" : "text-[var(--tone-ok-text)]",
          )}
        >
          {notice.text}
        </p>
      )}

      {!locked ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="button" size="sm" disabled={busy} onClick={() => void submit("save")}>
            保存
          </Button>
          <Button
            variant="default"
            size="sm"
            type="button"
            disabled={busy || !complete}
            onClick={() => void submit("archive")}
          >
            保存并同步到 Kaneo
          </Button>
          {!complete && <span className="text-[11px] text-muted-foreground">同步前请补齐项目、目标列与标签</span>}
        </div>
      ) : (
        !readOnly && <p className="text-xs text-muted-foreground">该记录已进入同步流程或已同步，分类已锁定。</p>
      )}
    </div>
  );
}
