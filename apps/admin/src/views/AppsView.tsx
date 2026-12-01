import { Copy, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { publishAdminBadges } from "@/lib/admin-preferences";
import { cn } from "@/lib/utils";
import {
  ApiError,
  type AppDetail,
  type AppItem,
  type AppSourceItem,
  api,
  type ClassifyOptions,
  type KaneoTestResult,
} from "../api.ts";
import { usePageEdits } from "../page-edits.ts";
import {
  ConfirmDialog,
  EmptyState,
  Field,
  InlineError,
  ListSearch,
  OptionSelect,
  useMinWidth,
  useToast,
} from "../ui.tsx";

interface Draft {
  id?: string;
  appId: string;
  name: string;
  originsText: string;
  kaneoProjectId: string;
  kaneoColumnSlug: string;
}

interface RuleDraft {
  projectId: string;
  columnId: string;
  columnSlug: string;
  labelIds: string[];
  assigneeId: string;
}

const empty: Draft = { appId: "", name: "", originsText: "", kaneoProjectId: "", kaneoColumnSlug: "" };
const emptyRule: RuleDraft = { projectId: "", columnId: "", columnSlug: "", labelIds: [], assigneeId: "" };

interface FormSnapshot {
  draft: Draft;
  rule: RuleDraft;
}

const emptySnapshot: FormSnapshot = { draft: empty, rule: emptyRule };
type EditAction = { kind: "open"; appId: string } | { kind: "new" } | { kind: "reset" };

function sameForm(a: FormSnapshot, b: FormSnapshot): boolean {
  const labels = (ids: string[]) => [...ids].sort().join("\n");
  return (
    a.draft.id === b.draft.id &&
    a.draft.appId === b.draft.appId &&
    a.draft.name === b.draft.name &&
    a.draft.originsText === b.draft.originsText &&
    a.draft.kaneoProjectId === b.draft.kaneoProjectId &&
    a.draft.kaneoColumnSlug === b.draft.kaneoColumnSlug &&
    a.rule.projectId === b.rule.projectId &&
    a.rule.columnId === b.rule.columnId &&
    a.rule.columnSlug === b.rule.columnSlug &&
    a.rule.assigneeId === b.rule.assigneeId &&
    labels(a.rule.labelIds) === labels(b.rule.labelIds)
  );
}

function normalizeForm(f: FormSnapshot): FormSnapshot {
  return {
    draft: {
      ...f.draft,
      originsText: f.draft.originsText
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .join("\n"),
    },
    rule: { ...f.rule, labelIds: [...f.rule.labelIds] },
  };
}

function formFromApp(app: AppItem): FormSnapshot {
  return {
    draft: {
      id: app.id,
      appId: app.appId,
      name: app.name,
      originsText: app.allowedOrigins.join("\n"),
      kaneoProjectId: app.defaults.projectId,
      kaneoColumnSlug: app.defaults.columnSlug,
    },
    rule: {
      projectId: app.defaults.projectId,
      columnId: app.defaults.columnId,
      columnSlug: app.defaults.columnSlug,
      labelIds: [...app.defaults.labelIds],
      assigneeId: app.defaults.assigneeId ?? "",
    },
  };
}

function originsKey(text: string): string {
  return text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .sort()
    .join("\n");
}

function labelsKey(ids: string[]): string {
  return [...ids].sort().join("\n");
}

interface TargetValue {
  projectId: string;
  columnId: string;
  columnSlug: string;
  labelIds: string[];
  assigneeId: string;
}

function targetFrom(f: FormSnapshot): TargetValue {
  return {
    projectId: f.rule.projectId || f.draft.kaneoProjectId,
    columnId: f.rule.columnId,
    columnSlug: f.rule.columnSlug || f.draft.kaneoColumnSlug,
    labelIds: [...f.rule.labelIds],
    assigneeId: f.rule.assigneeId,
  };
}

function targetKey(t: TargetValue): string {
  return [t.projectId, t.columnId, t.columnSlug, labelsKey(t.labelIds), t.assigneeId].join(" ");
}

type GroupKey = "name" | "origins" | "target";
type ConflictSide = "mine" | "theirs";
type RowState = "auto-mine" | "auto-theirs" | "same" | "needsChoice";

interface ResolvedGroup {
  state: RowState;
  side: ConflictSide | null;
}

function resolveGroup(base: string, mine: string, theirs: string): ResolvedGroup {
  const mineChanged = mine !== base;
  const theirsChanged = theirs !== base;
  if (!mineChanged && !theirsChanged) return { state: "same", side: "mine" };
  if (!mineChanged) return { state: "auto-theirs", side: "theirs" };
  if (!theirsChanged) return { state: "auto-mine", side: "mine" };
  if (mine === theirs) return { state: "same", side: "mine" };
  return { state: "needsChoice", side: null };
}

interface CompareRow {
  key: GroupKey;
  title: string;
  state: RowState;
  mine: string[];
  theirs: string[];
}

function archiveModeText(a: AppItem): string {
  return a.archiveMode === "automatic" ? "自动同步" : "人工同步";
}

export default function AppsView() {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [appFilter, setAppFilter] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<"config" | "sources">("config");
  const [apps, setApps] = useState<AppItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const listSeq = useRef(0);

  const [form, setFormState] = useState<FormSnapshot>(emptySnapshot);
  const [editBase, setEditBase] = useState<{ ruleVersion: number; form: FormSnapshot } | null>(null);
  const [serverSnapshot, setServerSnapshot] = useState<FormSnapshot | null>(null);
  const [columns, setColumns] = useState<{ slug: string; name: string }[]>([]);
  const [projects, setProjects] = useState<{ id: string; workspaceId: string; name: string; slug: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<
    | { kind: "enable"; app: AppItem }
    | { kind: "disable"; app: AppItem }
    | { kind: "remove"; app: AppItem }
    | { kind: "discard"; action: EditAction; generation: number }
    | null
  >(null);
  const isMd = useMinWidth(768);
  const [copyRuleOpen, setCopyRuleOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const detailSeq = useRef(0);
  const detailLoadingCount = useRef(0);
  const formRef = useRef<FormSnapshot>(form);
  const editGen = useRef(0);

  const [selected, setSelected] = useState<AppItem | null>(null);
  const [sources, setSources] = useState<AppSourceItem[]>([]);
  const [options, setOptions] = useState<ClassifyOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [targetError, setTargetError] = useState<string | null>(null);
  const optionsSeq = useRef(0);
  const confirmOps = useRef<Map<string, string>>(new Map());

  const [saving, setSaving] = useState(false);
  const [savedInfo, setSavedInfo] = useState<{ at: string; ruleVersion: number } | null>(null);
  const [conflict, setConflict] = useState<{
    appId: string;
    message: string;
    ruleVersion: number | null;
    savedAt: string | null;
    fetchError: string | null;
  } | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareChoices, setCompareChoices] = useState<Partial<Record<GroupKey, ConflictSide>>>({});
  const [compareOptions, setCompareOptions] = useState<Record<string, ClassifyOptions>>({});
  const [compareOptionsError, setCompareOptionsError] = useState<string | null>(null);
  const [compareOptionsLoading, setCompareOptionsLoading] = useState(false);
  const compareOptionsSeq = useRef(0);
  const [conflictInfo, setConflictInfo] = useState<{
    message: string;
    ruleVersion: number | null;
    savedAt: string | null;
  } | null>(null);
  const [writeError, setWriteError] = useState<{ label: string; message: string } | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const clearSaveStatus = useCallback((): void => {
    setSavedInfo(null);
    setConflictInfo(null);
    setWriteError(null);
    setRefreshError(null);
  }, []);

  const setForm = useCallback((f: FormSnapshot) => {
    formRef.current = f;
    editGen.current += 1;
    setFormState(f);
  }, []);

  const patchDraft = useCallback((patch: Partial<Draft>) => {
    const next: FormSnapshot = { draft: { ...formRef.current.draft, ...patch }, rule: formRef.current.rule };
    formRef.current = next;
    editGen.current += 1;
    setFormState(next);
  }, []);

  const patchRule = useCallback((patch: Partial<RuleDraft>) => {
    const next: FormSnapshot = { draft: formRef.current.draft, rule: { ...formRef.current.rule, ...patch } };
    formRef.current = next;
    editGen.current += 1;
    setFormState(next);
  }, []);

  const { draft, rule } = form;

  function operationKey(scope: string): string {
    const existing = confirmOps.current.get(scope);
    if (existing) return existing;
    const key =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    confirmOps.current.set(scope, key);
    return key;
  }

  const load = useCallback(async () => {
    const seq = ++listSeq.current;
    setListLoading(true);
    setListError(null);
    try {
      const r = await api.get<{ apps: AppItem[] }>("/api/admin/apps");
      if (seq === listSeq.current) {
        setApps(r.apps);
        publishAdminBadges({
          pendingAppsCount: r.apps.filter((a) => a.configStatus === "pending").length,
          pendingSourcesCount: r.apps.reduce((sum, a) => sum + a.pendingSources, 0),
        });
      }
      return r.apps;
    } catch (err) {
      if (seq === listSeq.current) setListError(err instanceof ApiError ? err.message : "读取软件列表失败");
      throw err;
    } finally {
      if (seq === listSeq.current) setListLoading(false);
    }
  }, []);

  const fetchDetail = useCallback(async (appId: string, force = false): Promise<AppItem | null> => {
    const seq = ++detailSeq.current;
    const d = await api.get<AppDetail>(`/api/admin/apps/${appId}`);
    if (seq !== detailSeq.current) return null;
    setServerSnapshot(formFromApp(d.app));
    if (force || formRef.current.draft.id === appId) {
      setSelected(d.app);
      setSources(d.sources);
    }
    return d.app;
  }, []);

  const loadOptions = useCallback(async (projectId: string) => {
    const seq = ++optionsSeq.current;
    setOptionsError(null);
    if (!projectId) {
      setOptions(null);
      return;
    }
    try {
      const r = await api.get<ClassifyOptions>(
        `/api/admin/feedback/options?projectId=${encodeURIComponent(projectId)}`,
      );
      if (seq !== optionsSeq.current) return;
      setOptions(r);
    } catch (err) {
      if (seq !== optionsSeq.current) return;
      setOptions(null);
      setOptionsError(err instanceof ApiError ? err.message : "读取 Kaneo 选项失败");
    }
  }, []);

  const loadCompareOptions = useCallback(async (mine: FormSnapshot, theirs: FormSnapshot) => {
    const seq = ++compareOptionsSeq.current;
    const projectIds = [...new Set([targetFrom(mine).projectId, targetFrom(theirs).projectId].filter(Boolean))];
    setCompareOptionsError(null);
    setCompareOptionsLoading(projectIds.length > 0);
    if (projectIds.length === 0) {
      setCompareOptions({});
      setCompareOptionsLoading(false);
      return;
    }
    const results = await Promise.all(
      projectIds.map(async (projectId) => {
        try {
          return {
            projectId,
            options: await api.get<ClassifyOptions>(
              `/api/admin/feedback/options?projectId=${encodeURIComponent(projectId)}`,
            ),
          };
        } catch (err) {
          return { projectId, error: err instanceof ApiError ? err.message : "读取 Kaneo 选项失败" };
        }
      }),
    );
    if (seq !== compareOptionsSeq.current) return;
    const loaded: Record<string, ClassifyOptions> = {};
    const errors: string[] = [];
    for (const result of results) {
      if (result.options) loaded[result.projectId] = result.options;
      if (result.error) errors.push(`${result.projectId}：${result.error}`);
    }
    setCompareOptions(loaded);
    setCompareOptionsError(errors.length > 0 ? `冲突比较的 Kaneo 选项读取失败：${errors.join("；")}` : null);
    setCompareOptionsLoading(false);
  }, []);

  const openDetail = useCallback(
    async (appId: string): Promise<AppItem | null> => {
      const seq = ++detailSeq.current;
      const generation = editGen.current;
      setError(null);
      setTargetError(null);
      setColumns([]);
      detailLoadingCount.current += 1;
      setDetailLoading(true);
      try {
        const detail = await api.get<AppDetail>(`/api/admin/apps/${appId}`);
        if (seq !== detailSeq.current) return null;
        const fresh = detail.app;
        const nextForm = formFromApp(fresh);
        if (formRef.current.draft.id === fresh.id) {
          setServerSnapshot(nextForm);
          setSelected(fresh);
          setSources(detail.sources);
          return fresh;
        }
        if (generation !== editGen.current) return null;
        setForm(nextForm);
        setEditBase({ ruleVersion: fresh.ruleVersion, form: nextForm });
        setServerSnapshot(nextForm);
        setSelected(fresh);
        setSources(detail.sources);
        setSavedInfo(null);
        setConflict(null);
        setCompareOpen(false);
        setCompareChoices({});
        compareOptionsSeq.current += 1;
        setCompareOptions({});
        setCompareOptionsError(null);
        setCompareOptionsLoading(false);
        setConflictInfo(null);
        setWriteError(null);
        setRefreshError(null);
        await loadOptions(fresh.defaults.projectId);
        return fresh;
      } catch (err) {
        if (seq !== detailSeq.current) return null;
        setError(err instanceof ApiError ? err.message : "读取软件详情失败");
        return null;
      } finally {
        detailLoadingCount.current -= 1;
        if (detailLoadingCount.current === 0) setDetailLoading(false);
      }
    },
    [loadOptions, setForm],
  );

  const loadProjects = useCallback(
    async (manual = false) => {
      setBusy(true);
      setError(null);
      try {
        const r = await api.get<{
          ok: boolean;
          workspaces?: unknown[];
          projects?: { id: string; workspaceId: string; name: string; slug: string }[];
          reason?: string;
        }>("/api/admin/connection/kaneo/projects");
        if (!r.ok) {
          setError(`项目列表获取失败：${r.reason ?? "未知原因"}`);
          setProjects([]);
        } else {
          setProjects(r.projects ?? []);
          if (manual) toast("ok", `已加载 ${r.projects?.length ?? 0} 个项目`);
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "项目列表请求失败");
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void load().catch(() => {});
    void loadProjects();
  }, [load, loadProjects]);

  const resetEditing = useCallback(() => {
    detailSeq.current += 1;
    optionsSeq.current += 1;
    setForm(emptySnapshot);
    setEditBase(null);
    setServerSnapshot(null);
    setSelected(null);
    setSources([]);
    setOptions(null);
    setOptionsError(null);
    setColumns([]);
    setTargetError(null);
    setConflict(null);
    setCompareOpen(false);
    setCompareChoices({});
    compareOptionsSeq.current += 1;
    setCompareOptions({});
    setCompareOptionsError(null);
    setCompareOptionsLoading(false);
    clearSaveStatus();
  }, [setForm, clearSaveStatus]);

  function performEditAction(action: EditAction) {
    if (busy || saving || detailLoadingCount.current > 0 || deletingId !== null) return;
    if (action.kind === "open") {
      if (!apps.some((app) => app.id === action.appId)) {
        setError("该软件已不在当前列表中，请刷新列表后重新选择。");
        return;
      }
      setSheetTab("config");
      setEditorOpen(true);
      void openDetail(action.appId);
      return;
    }
    resetEditing();
    if (action.kind === "new") {
      setSheetTab("config");
      setEditorOpen(true);
      requestAnimationFrame(() => document.getElementById("an")?.focus());
    } else {
      setEditorOpen(false);
    }
  }

  function requestEditAction(action: EditAction) {
    if (busy || saving || detailLoadingCount.current > 0 || deletingId !== null || confirmState) return;
    const changesObject = action.kind !== "open" || action.appId !== formRef.current.draft.id;
    const dirty = !sameForm(editBase?.form ?? emptySnapshot, formRef.current);
    if (changesObject && dirty) {
      setConfirmState({ kind: "discard", action, generation: editGen.current });
      return;
    }
    performEditAction(action);
  }

  const enterConflict = useCallback(
    async (appId: string, message: string) => {
      let snapshotApp: AppItem | null = null;
      let fetchError: string | null = null;
      compareOptionsSeq.current += 1;
      setCompareOptions({});
      setCompareOptionsError(null);
      setCompareOptionsLoading(false);
      const seq = ++detailSeq.current;
      try {
        const detail = await api.get<AppDetail>(`/api/admin/apps/${appId}`);
        if (seq === detailSeq.current && formRef.current.draft.id === appId) {
          snapshotApp = detail.app;
          setServerSnapshot(formFromApp(detail.app));
          setSelected(detail.app);
          setSources(detail.sources);
        }
      } catch (err) {
        fetchError = err instanceof ApiError ? err.message : "读取最新配置失败";
      }
      if (formRef.current.draft.id !== appId) {
        try {
          await load();
        } catch {
          /* ignore */
        }
        return;
      }
      setSavedInfo(null);
      setWriteError(null);
      setConflict({
        appId,
        message,
        ruleVersion: snapshotApp?.ruleVersion ?? null,
        savedAt: snapshotApp?.updatedAt ?? null,
        fetchError,
      });
      setCompareChoices({});
      setCompareOpen(snapshotApp !== null);
      setCompareOptions({});
      setCompareOptionsError(null);
      if (snapshotApp) {
        await loadCompareOptions(formRef.current, formFromApp(snapshotApp));
      }
      try {
        await load();
      } catch {
        /* ignore */
      }
    },
    [load, loadCompareOptions],
  );

  async function reportWriteFailure(err: unknown, appId: string | undefined, fallback: string): Promise<void> {
    if (err instanceof ApiError && err.code === "version_conflict") {
      let latest: AppItem | null = null;
      try {
        const list = await load();
        latest = list.find((a) => a.id === appId) ?? null;
        if (appId) {
          const fresh = await fetchDetail(appId, true);
          if (fresh) latest = fresh;
        }
      } catch {
        /* ignore */
      }
      setSavedInfo(null);
      setWriteError(null);
      setConflictInfo({
        message: err.message,
        ruleVersion: latest?.ruleVersion ?? null,
        savedAt: latest?.updatedAt ?? null,
      });
      setError(`${err.message} 你的修改仍在表单中：对比最新保存版本后可再次保存。`);
      if (
        appId &&
        formRef.current.draft.id === appId &&
        editBase &&
        latest &&
        latest.ruleVersion > editBase.ruleVersion
      ) {
        setConflict(
          (prev) =>
            prev ?? {
              appId,
              message: err.message,
              ruleVersion: latest.ruleVersion,
              savedAt: latest.updatedAt ?? null,
              fetchError: null,
            },
        );
      }
      return;
    }
    const message = err instanceof ApiError ? err.message : fallback;
    setSavedInfo(null);
    setConflictInfo(null);
    setWriteError({ label: fallback, message });
    setError(message);
  }

  async function save() {
    if (busy || saving || detailLoadingCount.current > 0) return;
    if (conflict) {
      setError("存在未解决的保存冲突：请逐项比较并应用结果后再保存。");
      return;
    }
    setBusy(true);
    setSaving(true);
    setError(null);
    setConflictInfo(null);
    setWriteError(null);
    setRefreshError(null);
    const submitted = formRef.current;
    const gen = editGen.current;
    const objectId = submitted.draft.id;
    let savedApp: AppItem;
    let created = false;
    try {
      const body = {
        appId: submitted.draft.appId,
        name: submitted.draft.name,
        allowedOrigins: submitted.draft.originsText
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean),
        kaneoProjectId: submitted.rule.projectId || submitted.draft.kaneoProjectId,
        kaneoColumnId: submitted.rule.columnId,
        kaneoColumnSlug: submitted.rule.columnSlug || submitted.draft.kaneoColumnSlug,
        kaneoLabelIds: submitted.rule.labelIds,
        kaneoAssigneeId: submitted.rule.assigneeId || null,
        ...(submitted.rule.assigneeId
          ? { kaneoAssigneeName: options?.members.find((m) => m.id === submitted.rule.assigneeId)?.name ?? null }
          : {}),
      };
      if (objectId) {
        const expectedRuleVersion = editBase?.form.draft.id === objectId ? editBase.ruleVersion : undefined;
        if (expectedRuleVersion === undefined) {
          setError("缺少编辑基准的规则版本，请重新打开该软件的配置后重试");
          setSaving(false);
          setBusy(false);
          return;
        }
        savedApp = await api.put<AppItem>(`/api/admin/apps/${objectId}`, { ...body, expectedRuleVersion });
      } else {
        savedApp = await api.post<AppItem>("/api/admin/apps", body);
        created = true;
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "version_conflict" && objectId) {
        await enterConflict(objectId, err.message);
      } else {
        const message = err instanceof ApiError ? err.message : "保存失败";
        setSavedInfo(null);
        setWriteError({ label: "保存失败", message });
        setError(message);
      }
      setSaving(false);
      setBusy(false);
      return;
    }

    const savedAt = new Date().toLocaleString();
    const normalized = normalizeForm(formFromApp(savedApp));
    const stillCurrent = formRef.current.draft.id === objectId || formRef.current.draft.id === savedApp.id;
    if (stillCurrent && editGen.current === gen) {
      setForm(normalized);
      setEditBase({ ruleVersion: savedApp.ruleVersion, form: normalized });
      setSelected((prev) => (prev?.id === savedApp.id ? savedApp : prev));
    } else if (stillCurrent) {
      setEditBase({ ruleVersion: savedApp.ruleVersion, form: normalized });
      if (created) patchDraft({ id: savedApp.id });
      setSelected((prev) => (prev?.id === savedApp.id ? savedApp : prev));
    }
    setSavedInfo({ at: savedAt, ruleVersion: savedApp.ruleVersion });
    setConflictInfo(null);
    setWriteError(null);
    setRefreshError(null);

    let list: AppItem[];
    try {
      list = await load();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "列表刷新失败";
      setRefreshError(`已保存，但列表刷新失败：${message}`);
      setError(null);
      toast("info", "配置已保存，但列表刷新失败，可重试刷新");
      setSaving(false);
      setBusy(false);
      return;
    }
    try {
      if (created && formRef.current.draft.id === savedApp.id) {
        try {
          const check = await api.get<AppDetail>(`/api/admin/apps/${savedApp.id}`);
          resetEditing();
          setEditorOpen(false);
          setSavedInfo({ at: savedAt, ruleVersion: check.app.ruleVersion });
          toast("ok", `已保存（共 ${list.length} 个软件）；普通保存不会触发同步`);
        } catch {
          setRefreshError("已保存，但详情回读失败；草稿已保留为已创建对象，可重试刷新或再次保存");
          toast("info", "配置已创建，但详情回读失败；草稿已保留，重试保存将更新而不是重复创建");
        }
      } else if (!created && formRef.current.draft.id === savedApp.id) {
        const updated = list.find((a) => a.id === savedApp.id);
        try {
          await fetchDetail(savedApp.id, true);
        } catch {
          setRefreshError("已保存，但详情刷新失败，可重试刷新");
        }
        toast(
          "ok",
          updated?.ruleComplete
            ? "已保存（普通保存不会触发同步）。规则已完整，可点「启用自动同步并处理积压」。"
            : "已保存（普通保存不会触发同步）。规则尚不完整：需要项目、目标列与至少一个工作区标签。",
        );
      }
    } finally {
      setSaving(false);
      setBusy(false);
    }
  }

  async function retrySaveRefresh() {
    setBusy(true);
    try {
      const list = await load();
      const currentId = formRef.current.draft.id;
      if (currentId) {
        const updated = list.find((a) => a.id === currentId);
        if (!updated) throw new Error("保存的配置暂未出现在列表中");
        await fetchDetail(currentId, true);
      }
      setRefreshError(null);
      setError(null);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "列表刷新失败";
      setRefreshError(`已保存，但刷新仍失败：${message}`);
    } finally {
      setBusy(false);
    }
  }

  async function testProjectWith(projectId: string) {
    setTargetError(null);
    if (!projectId) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<KaneoTestResult>("/api/admin/connection/kaneo/test", { projectId });
      if (!r.ok) {
        setTargetError(`连接/项目校验失败：${r.reason ?? "未知原因"}`);
        setColumns([]);
      } else {
        setColumns(r.columns ?? []);
        toast("ok", `项目「${r.project?.name}」连通，共 ${r.columns?.length} 列`);
      }
    } catch (err) {
      setTargetError(err instanceof ApiError ? err.message : "测试失败");
    } finally {
      setBusy(false);
    }
  }

  async function enableAuto(app: AppItem) {
    if (!app.ruleComplete) {
      setError("自动同步规则不完整：请先选择项目、目标列与至少一个工作区标签（点“配置”并保存）");
      return;
    }
    setConfirmState({ kind: "enable", app });
  }

  async function doEnableAuto(app: AppItem) {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ ok: boolean; replayed: boolean }>(`/api/admin/apps/${app.id}/auto-archive/enable`, {
        expectedRuleVersion: app.ruleVersion,
        operationId: operationKey(`enable:${app.id}`),
      });
      confirmOps.current.delete(`enable:${app.id}`);
      await load();
      if (selected?.id === app.id) await fetchDetail(app.id, true);
      toast("ok", r.replayed ? "该操作已执行过（幂等返回），未重复处理积压" : "已启用自动同步，正在补处理积压");
    } catch (err) {
      await reportWriteFailure(err, app.id, "启用失败");
    } finally {
      setBusy(false);
    }
  }

  async function disableAuto(app: AppItem) {
    setConfirmState({ kind: "disable", app });
  }

  async function doDisableAuto(app: AppItem) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/admin/apps/${app.id}/auto-archive/disable`, {
        expectedRuleVersion: app.ruleVersion,
        operationId: operationKey(`disable:${app.id}`),
      });
      confirmOps.current.delete(`disable:${app.id}`);
      await load();
      if (selected?.id === app.id) await fetchDetail(app.id, true);
      toast("ok", "已关闭自动同步：已授权的任务继续执行");
    } catch (err) {
      await reportWriteFailure(err, app.id, "关闭失败");
    } finally {
      setBusy(false);
    }
  }

  async function confirmSource(app: AppItem, origin: string) {
    setBusy(true);
    setError(null);
    const scope = `confirm:${app.id}:${origin}`;
    try {
      const r = await api.post<{
        ok: boolean;
        replayed?: boolean;
        alreadyConfirmed?: boolean;
        autoArchiveEnabled?: boolean;
        backlogDispatched?: boolean;
      }>(`/api/admin/apps/${app.id}/sources/confirm`, {
        origin,
        operationId: operationKey(scope),
        expectedRuleVersion: app.ruleVersion,
      });
      confirmOps.current.delete(scope);
      await load();
      await fetchDetail(app.id, true);
      toast(
        "ok",
        r.alreadyConfirmed
          ? "该来源此前已确认"
          : r.replayed
            ? "该确认操作已执行过（幂等返回）"
            : r.backlogDispatched
              ? "已确认来源，正在自动补处理该来源的积压反馈"
              : "已确认来源。当前仍是人工同步模式：需要点「启用自动同步并处理积压」后才会自动处理",
      );
    } catch (err) {
      await reportWriteFailure(err, app.id, "确认来源失败");
    } finally {
      setBusy(false);
    }
  }

  async function remove(app: AppItem) {
    if (deletingId) return;
    setConfirmState({ kind: "remove", app });
  }

  async function doRemove(app: AppItem) {
    setDeletingId(app.id);
    setError(null);
    try {
      await api.del(`/api/admin/apps/${app.id}`);
    } catch (err) {
      setError(`删除失败：${err instanceof ApiError ? err.message : "请求失败"}（可重试）`);
      setDeletingId(null);
      return;
    }
    detailSeq.current++;
    if (selected?.id === app.id) {
      setSelected(null);
      setSources([]);
      setOptions(null);
      setEditorOpen(false);
    }
    if (formRef.current.draft.id === app.id) resetEditing();
    setApps((prev) => prev.filter((a) => a.id !== app.id));
    setDeletingId(null);
    try {
      await load();
      toast("ok", `已删除「${app.name}」：历史反馈与附件保留；该 appId 再次提交时会重新出现。`);
    } catch {
      toast("info", `已删除「${app.name}」，但列表刷新失败，请手动刷新页面确认。`);
    }
  }

  const pendingTotal = apps.filter((a) => a.configStatus === "pending").length;
  const pendingSourceTotal = apps.reduce((n, a) => n + a.pendingSources, 0);
  const waitingTotal = apps.reduce((n, a) => n + a.waitingFeedbacks, 0);

  const formDirty = editBase ? !sameForm(editBase.form, form) : !sameForm(emptySnapshot, form);
  usePageEdits(formDirty, saving);
  const effectiveProjectId = rule.projectId || draft.kaneoProjectId;
  const missingRule: string[] = [];
  if (!effectiveProjectId) missingRule.push("缺 Kaneo 项目");
  if (!rule.columnId) missingRule.push("缺目标列 ID");
  if (rule.labelIds.length === 0) missingRule.push("缺至少一个工作区标签");
  const pendingSourceCount = sources.filter((s) => s.status === "pending").length;

  const baseForm = editBase?.form ?? emptySnapshot;
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "";
  function compareProjectName(id: string): string {
    return compareOptions[id]?.project.name || projectName(id);
  }

  function compareTargetLines(t: TargetValue): string[] {
    const sel = t.projectId ? compareOptions[t.projectId] : undefined;
    const project = t.projectId ? `${compareProjectName(t.projectId) || "不可用"}（id:${t.projectId}）` : "（未选择）";
    const column =
      t.columnId || t.columnSlug
        ? (() => {
            const match = sel?.columns.find((c) => c.id === t.columnId || c.slug === t.columnSlug);
            if (!match) return `不可用（id:${t.columnId || "—"}，slug:${t.columnSlug || "—"}）`;
            return `${match.name}（slug:${match.slug}，id:${match.id}）`;
          })()
        : "（未选择）";
    const labels =
      t.labelIds.length > 0
        ? t.labelIds
            .map((id) => {
              const match = sel?.labels.find((label) => label.id === id);
              return match ? `${match.name}（id:${id}）` : `不可用（id:${id}）`;
            })
            .join("、")
        : "（无标签）";
    const assignee = t.assigneeId
      ? (() => {
          const match = sel?.members.find((member) => member.id === t.assigneeId);
          return match ? `${match.name}（id:${t.assigneeId}）` : `不可用（id:${t.assigneeId}）`;
        })()
      : "— 不指定 —";
    return [`项目：${project}`, `目标列：${column}`, `标签：${labels}`, `负责人：${assignee}`];
  }

  function originsLines(text: string): string[] {
    const lines = Array.from(
      new Set(
        text
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    return lines.length > 0 ? lines : ["（无来源）"];
  }

  function targetNeedsExplicitChoice(t: TargetValue): boolean {
    if (!t.projectId) return false;
    const sel = compareOptions[t.projectId];
    if (!sel || compareOptionsLoading || compareOptionsError) return true;
    if (t.columnId && !sel.columns.some((column) => column.id === t.columnId || column.slug === t.columnSlug)) {
      return true;
    }
    if (t.labelIds.some((id) => !sel.labels.some((label) => label.id === id))) return true;
    return Boolean(t.assigneeId && !sel.members.some((member) => member.id === t.assigneeId));
  }

  function buildCompareRows(): CompareRow[] {
    if (!conflict || !serverSnapshot) return [];
    const mineTarget = targetFrom(form);
    const theirsTarget = targetFrom(serverSnapshot);
    const targetState = resolveGroup(
      targetKey(targetFrom(baseForm)),
      targetKey(mineTarget),
      targetKey(theirsTarget),
    ).state;
    return [
      {
        key: "name",
        title: "软件名称",
        state: resolveGroup(baseForm.draft.name, form.draft.name, serverSnapshot.draft.name).state,
        mine: [form.draft.name || "（空）"],
        theirs: [serverSnapshot.draft.name || "（空）"],
      },
      {
        key: "origins",
        title: "允许来源",
        state: resolveGroup(
          originsKey(baseForm.draft.originsText),
          originsKey(form.draft.originsText),
          originsKey(serverSnapshot.draft.originsText),
        ).state,
        mine: originsLines(form.draft.originsText),
        theirs: originsLines(serverSnapshot.draft.originsText),
      },
      {
        key: "target",
        title: "默认同步目标",
        state:
          targetNeedsExplicitChoice(mineTarget) || targetNeedsExplicitChoice(theirsTarget)
            ? "needsChoice"
            : targetState,
        mine: compareTargetLines(mineTarget),
        theirs: compareTargetLines(theirsTarget),
      },
    ];
  }

  const compareRows = buildCompareRows();
  const allResolved =
    !compareOptionsLoading &&
    !compareOptionsError &&
    compareRows.every((r) => r.state !== "needsChoice" || compareChoices[r.key]);

  function applyCompare() {
    if (!conflict || !serverSnapshot || !editBase || !allResolved) return;
    const nameR = resolveGroup(baseForm.draft.name, form.draft.name, serverSnapshot.draft.name);
    const originsR = resolveGroup(
      originsKey(baseForm.draft.originsText),
      originsKey(form.draft.originsText),
      originsKey(serverSnapshot.draft.originsText),
    );
    const targetR = resolveGroup(
      targetKey(targetFrom(baseForm)),
      targetKey(targetFrom(form)),
      targetKey(targetFrom(serverSnapshot)),
    );
    const nameSide = nameR.state === "needsChoice" ? compareChoices.name : nameR.side;
    const originsSide = originsR.state === "needsChoice" ? compareChoices.origins : originsR.side;
    const targetRow = compareRows.find((row) => row.key === "target");
    const targetSide =
      targetRow?.state === "needsChoice" || targetR.state === "needsChoice" ? compareChoices.target : targetR.side;
    if (!nameSide || !originsSide || !targetSide) return;
    const nextDraft: Draft = {
      ...form.draft,
      name: nameSide === "theirs" ? serverSnapshot.draft.name : form.draft.name,
      originsText: originsSide === "theirs" ? serverSnapshot.draft.originsText : form.draft.originsText,
    };
    const pickedTarget: TargetValue = targetSide === "theirs" ? targetFrom(serverSnapshot) : targetFrom(form);
    const nextRule: RuleDraft = {
      projectId: pickedTarget.projectId,
      columnId: pickedTarget.columnId,
      columnSlug: pickedTarget.columnSlug,
      labelIds: [...pickedTarget.labelIds],
      assigneeId: pickedTarget.assigneeId,
    };
    nextDraft.kaneoProjectId = pickedTarget.projectId;
    nextDraft.kaneoColumnSlug = pickedTarget.columnSlug;
    setForm({ draft: nextDraft, rule: nextRule });
    setEditBase({ ruleVersion: conflict.ruleVersion ?? editBase.ruleVersion, form: serverSnapshot });
    setConflict(null);
    setCompareOpen(false);
    setCompareChoices({});
    setError(null);
  }

  function exitCompare() {
    setCompareOpen(false);
    setCompareChoices({});
  }

  const formFrozen = compareOpen || detailLoading;
  const formFrozenHint = detailLoading ? "正在读取软件详情，完成后可继续操作" : "冲突比较期间表单已冻结";
  const conflictPending = conflict !== null;
  const term = query.trim().toLocaleLowerCase();
  const shownApps = apps.filter(
    (app) =>
      (app.name.toLocaleLowerCase().includes(term) || app.appId.toLocaleLowerCase().includes(term)) &&
      (!appFilter || (appFilter === "pending" ? app.configStatus === "pending" : app.pendingSources > 0)),
  );
  const editActionBlocked = busy || saving || detailLoading || deletingId !== null;
  const editActionHint = saving
    ? "保存进行中，完成后可切换软件"
    : detailLoading
      ? "正在读取软件详情，完成后可继续操作"
      : busy || deletingId !== null
        ? "有操作进行中，稍候重试"
        : undefined;

  return (
    <div className="apps-page space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">软件配置</h1>
          <p className="tnum mt-1 text-[13px] text-muted-foreground">
            待配置软件 <b className="text-foreground">{pendingTotal}</b> 个 · 待确认来源{" "}
            <b className="text-foreground">{pendingSourceTotal}</b> 条 · 等待同步反馈{" "}
            <b className="text-foreground">{waitingTotal}</b> 条
          </p>
        </div>
        <Button
          variant="default"
          type="button"
          disabled={editActionBlocked}
          title={editActionHint}
          onClick={() => requestEditAction({ kind: "new" })}
        >
          <Plus className="size-3.5" />
          新增软件
        </Button>
      </div>

      {error && <InlineError message={error} />}
      {listError && <InlineError message={listError} onRetry={() => void load().catch(() => {})} />}

      {apps.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch label="搜索软件名称或 appId" value={query} onChange={setQuery} className="max-w-sm" />
          <OptionSelect
            ariaLabel="软件配置筛选"
            value={appFilter}
            onValueChange={setAppFilter}
            className="w-[160px]"
            options={[
              { value: "", label: "全部软件" },
              { value: "pending", label: "待配置" },
              { value: "sources", label: "有待确认来源" },
            ]}
          />
          <span className="tnum ml-auto text-xs text-muted-foreground" role="status">
            {query || appFilter ? `${shownApps.length} / ${apps.length} 个` : `共 ${apps.length} 个`}
          </span>
        </div>
      )}

      <Card className="overflow-hidden" aria-busy={listLoading}>
        {apps.length === 0 && listLoading ? (
          <div className="py-10 text-center text-xs text-muted-foreground" role="status">
            正在读取软件列表…
          </div>
        ) : apps.length === 0 && listError ? (
          <EmptyState title="软件列表未加载" hint="请重试读取列表，当前编辑内容仍会保留。" />
        ) : apps.length === 0 ? (
          <EmptyState
            title="还没有软件配置"
            hint="组件首次提交反馈后会自动出现在这里，也可以手动新增。"
            action={
              <Button
                size="sm"
                type="button"
                disabled={editActionBlocked}
                title={editActionHint}
                onClick={() => requestEditAction({ kind: "new" })}
              >
                手动新增软件
              </Button>
            }
          />
        ) : shownApps.length === 0 ? (
          <EmptyState
            title="没有匹配的软件"
            action={
              <Button
                type="button"
                onClick={() => {
                  setQuery("");
                  setAppFilter("");
                }}
              >
                清除筛选
              </Button>
            }
          />
        ) : isMd ? (
          <Table className="directory-table apps-directory">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>名称</TableHead>
                <TableHead className="col-appid">appId</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>同步方式</TableHead>
                <TableHead>来源（待确认/已确认）</TableHead>
                <TableHead>等待反馈</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shownApps.map((a) => (
                <TableRow key={a.id} className={cn(selected?.id === a.id && editorOpen && "bg-primary/[0.05]")}>
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "grid size-7 shrink-0 place-items-center rounded-md text-xs font-semibold",
                          a.configStatus === "pending"
                            ? "bg-[var(--tone-warn-bg)] text-[var(--tone-warn-text)]"
                            : "bg-primary/10 text-primary",
                        )}
                        aria-hidden="true"
                      >
                        {a.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="font-medium text-foreground">{a.name}</span>
                      <span
                        role="img"
                        className={cn(
                          "size-2 rounded-full",
                          a.configStatus === "pending"
                            ? "bg-amber-500"
                            : a.archiveMode === "automatic"
                              ? a.ruleComplete
                                ? "bg-emerald-500"
                                : "bg-destructive"
                              : "bg-muted-foreground/40",
                        )}
                        aria-label={
                          a.configStatus === "pending"
                            ? "状态：待配置"
                            : a.archiveMode === "automatic"
                              ? a.ruleComplete
                                ? "状态：自动同步已开启"
                                : "状态：规则不完整"
                              : "状态：人工同步"
                        }
                      />
                    </div>
                  </TableCell>
                  <TableCell className="col-appid">
                    <code className="font-mono text-xs text-muted-foreground">{a.appId}</code>
                  </TableCell>
                  <TableCell>
                    {a.configStatus === "pending" ? <Badge tone="warn">待配置</Badge> : <Badge tone="ok">已配置</Badge>}
                    {a.configStatus === "pending" && (
                      <div className="mt-1 text-[11px] text-muted-foreground">自动发现</div>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    <div>{archiveModeText(a)}</div>
                    {a.archiveMode === "automatic" && !a.ruleComplete && (
                      <div className="text-[11px] text-destructive">规则不完整</div>
                    )}
                    <div className="tnum text-[11px] text-muted-foreground">规则 v{a.ruleVersion}</div>
                  </TableCell>
                  <TableCell className="tnum text-xs">
                    <b>{a.pendingSources}</b> / {a.confirmedSources}
                  </TableCell>
                  <TableCell className="tnum text-xs">{a.waitingFeedbacks}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <Button
                        size="sm"
                        type="button"
                        onClick={() => requestEditAction({ kind: "open", appId: a.id })}
                        disabled={editActionBlocked}
                        title={editActionHint}
                      >
                        配置
                      </Button>
                      {a.archiveMode === "automatic" ? (
                        <Button size="sm" type="button" onClick={() => disableAuto(a)} disabled={busy}>
                          关闭自动同步
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          type="button"
                          onClick={() => enableAuto(a)}
                          disabled={busy}
                          title={!a.ruleComplete ? "需先配置项目、目标列与至少一个工作区标签" : undefined}
                        >
                          启用自动同步
                        </Button>
                      )}
                      <Button
                        variant="dangerOutline"
                        size="sm"
                        type="button"
                        onClick={() => void remove(a)}
                        disabled={busy || saving || deletingId !== null}
                      >
                        {deletingId === a.id ? "删除中…" : "删除"}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="divide-y divide-border">
            {shownApps.map((a) => (
              <div key={a.id} className="space-y-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">{a.name}</div>
                    <code className="break-all font-mono text-[11px] text-muted-foreground">{a.appId}</code>
                  </div>
                  {a.configStatus === "pending" ? <Badge tone="warn">待配置</Badge> : <Badge tone="ok">已配置</Badge>}
                </div>
                <div className="tnum grid grid-cols-2 gap-1.5 text-xs text-muted-foreground">
                  <div>
                    {archiveModeText(a)} · v{a.ruleVersion}
                  </div>
                  <div>等待反馈：{a.waitingFeedbacks}</div>
                  <div className="col-span-2">
                    来源 待确认 {a.pendingSources} / 已确认 {a.confirmedSources}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-border/70 pt-2.5">
                  <Button
                    size="sm"
                    type="button"
                    onClick={() => requestEditAction({ kind: "open", appId: a.id })}
                    disabled={editActionBlocked}
                  >
                    配置
                  </Button>
                  {a.archiveMode === "automatic" ? (
                    <Button size="sm" type="button" onClick={() => disableAuto(a)} disabled={busy}>
                      关闭自动同步
                    </Button>
                  ) : (
                    <Button size="sm" type="button" onClick={() => enableAuto(a)} disabled={busy}>
                      启用自动同步
                    </Button>
                  )}
                  <Button
                    variant="dangerOutline"
                    size="sm"
                    type="button"
                    onClick={() => void remove(a)}
                    disabled={busy || saving || deletingId !== null}
                  >
                    {deletingId === a.id ? "删除中…" : "删除"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 软件配置与来源确认 Sheet */}
      <Sheet
        open={editorOpen}
        onOpenChange={(open) => {
          if (!open) requestEditAction({ kind: "reset" });
        }}
      >
        <SheetContent side="right" className="flex w-full flex-col p-0 md:max-w-[720px]">
          <SheetHeader className="px-5 py-4 pr-12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <SheetTitle>
                  {draft.id ? (
                    <>
                      <span className="sr-only">配置：</span>
                      {draft.name}
                    </>
                  ) : (
                    "新增软件"
                  )}
                </SheetTitle>
                <SheetDescription className="tnum">
                  {draft.id
                    ? `${draft.appId || "—"} · 规则 v${selected?.ruleVersion ?? "—"}`
                    : "填写 appId 与基础信息后创建"}
                </SheetDescription>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!draft.id && <Badge tone="neutral">新建</Badge>}
                {selected && (
                  <Badge
                    tone={selected.archiveMode === "automatic" ? (selected.ruleComplete ? "ok" : "warn") : "neutral"}
                  >
                    {selected.archiveMode === "automatic"
                      ? selected.ruleComplete
                        ? "自动同步已开启"
                        : "规则不完整"
                      : "人工同步"}
                  </Badge>
                )}
                {selected?.archiveMode === "automatic" && (
                  <Button size="sm" type="button" onClick={() => disableAuto(selected)} disabled={busy}>
                    关闭自动同步
                  </Button>
                )}
              </div>
            </div>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* 规则保存状态提示 */}
            <div className="space-y-2" role="status" aria-live="polite">
              {saving && <Alert tone="info">保存中：正在写入配置…</Alert>}
              {conflict && (
                <Alert tone="err" role="alert" className="flex-col gap-2">
                  <div>
                    <b>保存冲突：</b>
                    {conflict.message}
                    {conflict.ruleVersion !== null &&
                      `（最新保存版本：规则 v${conflict.ruleVersion}${conflict.savedAt ? `，${conflict.savedAt}` : ""}）`}
                    {conflict.fetchError
                      ? `；读取最新配置失败：${conflict.fetchError}。`
                      : compareOpen
                        ? "；正在逐项比较，表单已冻结。"
                        : "；冲突未解决，保存已禁用。"}
                  </div>
                  <div>
                    {conflict.fetchError ? (
                      <Button
                        size="sm"
                        type="button"
                        disabled={busy}
                        onClick={() => void enterConflict(conflict.appId, conflict.message)}
                      >
                        重试读取最新配置
                      </Button>
                    ) : (
                      !compareOpen && (
                        <Button
                          size="sm"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setCompareChoices({});
                            setCompareOpen(true);
                          }}
                        >
                          进入比较
                        </Button>
                      )
                    )}
                  </div>
                </Alert>
              )}
              {conflictInfo && (
                <Alert tone="err">
                  <span>
                    <b>操作冲突：</b>
                    {conflictInfo.message}
                    {conflictInfo.ruleVersion !== null && `（最新保存版本：规则 v${conflictInfo.ruleVersion}）`}
                    ；你的修改仍在表单中，可比较后再次保存。
                  </span>
                </Alert>
              )}
              {writeError && (
                <Alert tone="err" role="alert">
                  <span>
                    <b>{writeError.label}：</b>
                    {writeError.message}；未写入，表单草稿已保留，可重试。
                  </span>
                </Alert>
              )}
              {refreshError && (
                <Alert tone="warn" className="items-center justify-between">
                  <span>{refreshError}</span>
                  <Button size="sm" type="button" disabled={busy} onClick={() => void retrySaveRefresh()}>
                    重试刷新
                  </Button>
                </Alert>
              )}
              {formDirty && !saving && <Alert tone="warn">有未保存的修改（与编辑基准不一致）。</Alert>}
              {!formDirty && !saving && savedInfo && (
                <Alert tone="ok">
                  已保存 · 规则 v{savedInfo.ruleVersion} · {savedInfo.at}
                </Alert>
              )}
              {missingRule.length > 0 && (
                <Alert tone="warn">规则缺项：{missingRule.join("；")}；补齐后才可启用自动同步。</Alert>
              )}
              {pendingSourceCount > 0 && (
                <Alert tone="warn">来源待确认：{pendingSourceCount} 条来源待确认，确认后才会自动同步。</Alert>
              )}
            </div>

            {conflict && !conflict.fetchError && compareOpen && (
              <section
                data-conflict-region=""
                aria-label="配置冲突比较"
                className="space-y-4 rounded-lg border border-border bg-muted/30 p-4"
              >
                <div>
                  <h3 className="text-sm font-semibold text-foreground">逐项比较：我的修改 vs 最新保存</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    仅一方修改或双方相同的项自动采用，双方都改且不同的项必须明确选择。应用结果后仍需点击「保存配置」。
                  </p>
                </div>
                {(compareOptionsLoading || compareOptionsError) && (
                  <Alert tone={compareOptionsError ? "err" : "info"} className="justify-between">
                    <span>{compareOptionsError ?? "正在读取两侧项目的列、标签和成员名称…"}</span>
                    {compareOptionsError && (
                      <Button
                        size="sm"
                        type="button"
                        disabled={busy || compareOptionsLoading}
                        onClick={() => {
                          if (serverSnapshot) void loadCompareOptions(form, serverSnapshot);
                        }}
                      >
                        重试读取选项
                      </Button>
                    )}
                  </Alert>
                )}
                {compareRows.map((row) => (
                  <fieldset
                    key={row.key}
                    data-conflict-group={row.key}
                    className="space-y-2 border-t border-border pt-3"
                  >
                    <legend className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <span>{row.title}</span>
                      {row.state === "auto-mine" && <Badge tone="ok">采用我的修改</Badge>}
                      {row.state === "auto-theirs" && <Badge tone="ok">采用最新保存</Badge>}
                      {row.state === "same" && <Badge tone="neutral">双方一致</Badge>}
                      {row.state === "needsChoice" && <Badge tone="warn">需选择</Badge>}
                    </legend>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <div className="text-[11px] text-muted-foreground">我的修改</div>
                        <div
                          className="rounded-md border border-border bg-card px-2.5 py-2 text-xs break-all"
                          data-conflict-side="mine"
                        >
                          {row.mine.map((line) => (
                            <div key={line}>{line}</div>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="text-[11px] text-muted-foreground">最新保存</div>
                        <div
                          className="rounded-md border border-border bg-card px-2.5 py-2 text-xs break-all"
                          data-conflict-side="theirs"
                        >
                          {row.theirs.map((line) => (
                            <div key={line}>{line}</div>
                          ))}
                        </div>
                      </div>
                    </div>
                    {row.state === "needsChoice" && (
                      <div className="flex flex-wrap gap-4 text-xs">
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={`conflict-${row.key}`}
                            value="mine"
                            disabled={busy}
                            checked={compareChoices[row.key] === "mine"}
                            onChange={() => setCompareChoices((prev) => ({ ...prev, [row.key]: "mine" }))}
                          />
                          我的修改
                        </label>
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={`conflict-${row.key}`}
                            value="theirs"
                            disabled={busy}
                            checked={compareChoices[row.key] === "theirs"}
                            onChange={() => setCompareChoices((prev) => ({ ...prev, [row.key]: "theirs" }))}
                          />
                          最新保存
                        </label>
                      </div>
                    )}
                  </fieldset>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button variant="default" type="button" disabled={!allResolved || busy} onClick={applyCompare}>
                    应用比较结果
                  </Button>
                  <Button type="button" disabled={busy} onClick={exitCompare}>
                    退出比较继续编辑
                  </Button>
                </div>
              </section>
            )}

            <Tabs value={selected ? sheetTab : "config"} onValueChange={(v) => setSheetTab(v as "config" | "sources")}>
              {selected && (
                <TabsList className="w-full grid grid-cols-2">
                  <TabsTrigger value="config">规则与基础配置</TabsTrigger>
                  <TabsTrigger value="sources">
                    <span>来源确认与危险区</span>
                    {pendingSourceCount > 0 && (
                      <span className="tnum rounded bg-amber-500/20 px-1.5 py-0 text-[10px] font-semibold text-[var(--tone-warn-text)]">
                        {pendingSourceCount} 待确认
                      </span>
                    )}
                  </TabsTrigger>
                </TabsList>
              )}

              <TabsContent
                value="config"
                forceMount
                className={cn("space-y-4 pt-2", selected && sheetTab !== "config" && "hidden")}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field id="an" label="名称" hint="在后台列表与反馈详情中展示的名称。">
                    {(ctl) => (
                      <Input
                        {...ctl}
                        value={draft.name}
                        disabled={formFrozen}
                        onChange={(e) => patchDraft({ name: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field id="ai2" label="appId" hint="组件提交时携带的标识；创建后不可改。">
                    {(ctl) => (
                      <Input
                        {...ctl}
                        value={draft.appId}
                        disabled={Boolean(draft.id) || formFrozen}
                        onChange={(e) => patchDraft({ appId: e.target.value })}
                      />
                    )}
                  </Field>
                </div>

                <Field
                  id="orig"
                  label="允许的 Web 来源"
                  hint="每行一个 origin（如 https://example.com）；此处登记的来源直接视为已确认。"
                >
                  {(ctl) => (
                    <Textarea
                      {...ctl}
                      rows={2}
                      value={draft.originsText}
                      disabled={formFrozen}
                      onChange={(e) => patchDraft({ originsText: e.target.value })}
                    />
                  )}
                </Field>

                <Separator />

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      默认同步目标（自动同步规则）
                    </h3>
                    {(() => {
                      const copyable = apps.filter((item) => item.id !== draft.id && Boolean(item.defaults.projectId));
                      if (copyable.length === 0) return null;
                      return (
                        <Popover open={copyRuleOpen} onOpenChange={setCopyRuleOpen}>
                          <PopoverTrigger asChild>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={detailLoading || formFrozen}
                              title="从已配置的其它软件一键复制项目、目标列与标签规则"
                            >
                              <Copy className="size-3.5" />
                              复用已有规则
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent align="end" className="w-[min(320px,calc(100vw-2rem))] space-y-1.5 p-2.5">
                            <div className="px-1.5 py-0.5 text-xs font-semibold text-foreground">
                              从其他软件复制同步规则
                            </div>
                            <div className="max-h-56 space-y-1 overflow-y-auto">
                              {copyable.map((src) => (
                                <button
                                  key={src.id}
                                  type="button"
                                  onClick={() => {
                                    patchDraft({
                                      kaneoProjectId: src.defaults.projectId,
                                      kaneoColumnSlug: src.defaults.columnSlug,
                                    });
                                    patchRule({
                                      projectId: src.defaults.projectId,
                                      columnId: src.defaults.columnId,
                                      columnSlug: src.defaults.columnSlug,
                                      labelIds: [...src.defaults.labelIds],
                                      assigneeId: src.defaults.assigneeId ?? "",
                                    });
                                    setOptions(null);
                                    void loadOptions(src.defaults.projectId);
                                    void testProjectWith(src.defaults.projectId);
                                    setCopyRuleOpen(false);
                                    toast("ok", `已复制「${src.name}」的同步规则（尚未保存）`);
                                  }}
                                  className="block w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted"
                                >
                                  <div className="truncate text-xs font-medium text-foreground">{src.name}</div>
                                  <div className="tnum truncate text-[11px] text-muted-foreground">
                                    项目 {src.defaults.projectId} · 列{" "}
                                    {src.defaults.columnSlug || src.defaults.columnId}
                                    {src.defaults.labelIds.length > 0 ? ` · ${src.defaults.labelIds.length} 标签` : ""}
                                  </div>
                                </button>
                              ))}
                            </div>
                          </PopoverContent>
                        </Popover>
                      );
                    })()}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Field
                        id="pid"
                        label="Kaneo 项目"
                        hint={
                          projects.length > 0
                            ? "选项从连接配置的 Kaneo 实例加载。"
                            : "实例选项未加载：直接填 Kaneo 项目 id。"
                        }
                      >
                        {(ctl) =>
                          projects.length > 0 ? (
                            <OptionSelect
                              id={ctl.id}
                              value={rule.projectId}
                              disabled={detailLoading || formFrozen}
                              onValueChange={(val) => {
                                patchRule({
                                  projectId: val,
                                  columnId: "",
                                  columnSlug: "",
                                  labelIds: [],
                                  assigneeId: "",
                                });
                                setOptions(null);
                                void loadOptions(val);
                                void testProjectWith(val);
                              }}
                              options={[
                                { value: "", label: "— 选择项目 —" },
                                ...projects.map((p) => ({ value: p.id, label: `${p.name}（${p.slug}）` })),
                              ]}
                            />
                          ) : (
                            <Input
                              {...ctl}
                              value={rule.projectId}
                              disabled={detailLoading || formFrozen}
                              onChange={(e) => patchRule({ projectId: e.target.value })}
                            />
                          )
                        }
                      </Field>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void loadProjects(true)}
                        disabled={busy || formFrozen}
                        title={formFrozen ? formFrozenHint : undefined}
                      >
                        <RefreshCw className="size-3.5" />
                        {busy ? "加载中…" : "刷新项目列表"}
                      </Button>
                    </div>

                    <div className="space-y-2">
                      <Field id="col" label="目标列" hint="加载选项后从项目列中选择；未加载时直接填目标列 slug。">
                        {(ctl) =>
                          options && options.columns.length > 0 ? (
                            <OptionSelect
                              id={ctl.id}
                              value={rule.columnId}
                              disabled={detailLoading || formFrozen}
                              onValueChange={(val) => {
                                const hit = options.columns.find((c) => c.id === val);
                                patchRule({ columnId: val, columnSlug: hit?.slug ?? "" });
                              }}
                              options={[
                                { value: "", label: "— 选择列 —" },
                                ...options.columns.map((c) => ({ value: c.id, label: `${c.name}（${c.slug}）` })),
                              ]}
                            />
                          ) : (
                            <Input
                              {...ctl}
                              value={rule.columnSlug}
                              disabled={detailLoading || formFrozen}
                              onChange={(e) => patchRule({ columnSlug: e.target.value })}
                            />
                          )
                        }
                      </Field>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void loadOptions(rule.projectId)}
                        disabled={busy || !rule.projectId || formFrozen}
                        title={!rule.projectId ? "先选择 Kaneo 项目" : formFrozen ? formFrozenHint : undefined}
                      >
                        加载列 / 标签 / 成员
                      </Button>
                    </div>
                  </div>

                  {targetError && (
                    <InlineError message={targetError} onRetry={() => void testProjectWith(effectiveProjectId)} />
                  )}
                  {optionsError && (
                    <InlineError message={optionsError} onRetry={() => void loadOptions(rule.projectId)} />
                  )}

                  {options && (
                    <div className="space-y-3 pt-1">
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-foreground">工作区标签（至少选一个）</div>
                        <div className="flex flex-wrap gap-1.5">
                          {options.labels.map((l) => {
                            const checked = rule.labelIds.includes(l.id);
                            const checkboxId = `app-label-${l.id}`;
                            return (
                              <label
                                key={l.id}
                                htmlFor={checkboxId}
                                className={cn(
                                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
                                  checked
                                    ? "border-primary bg-primary/10 text-primary font-medium"
                                    : "border-border bg-card hover:bg-accent",
                                  (detailLoading || formFrozen) && "pointer-events-none opacity-60",
                                )}
                              >
                                <Checkbox
                                  id={checkboxId}
                                  checked={checked}
                                  disabled={detailLoading || formFrozen}
                                  onCheckedChange={(ch) =>
                                    patchRule({
                                      labelIds: ch ? [...rule.labelIds, l.id] : rule.labelIds.filter((x) => x !== l.id),
                                    })
                                  }
                                />
                                <span>{l.name}</span>
                              </label>
                            );
                          })}
                          {options.labels.length === 0 && (
                            <span className="text-xs text-muted-foreground">该项目工作区没有可用标签</span>
                          )}
                        </div>
                      </div>

                      <div className="max-w-xs">
                        <Field id="as" label="负责人" hint="可留空：同步任务不指定负责人。">
                          {(ctl) => (
                            <OptionSelect
                              id={ctl.id}
                              value={rule.assigneeId}
                              disabled={formFrozen}
                              onValueChange={(v) => patchRule({ assigneeId: v })}
                              options={[
                                { value: "", label: "— 不指定 —" },
                                ...options.members.map((m) => ({ value: m.id, label: m.name })),
                              ]}
                            />
                          )}
                        </Field>
                      </div>
                    </div>
                  )}
                </div>

                <Separator />

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="default"
                      type="button"
                      onClick={save}
                      disabled={busy || detailLoading || conflictPending}
                      aria-busy={saving}
                    >
                      {draft.id ? "保存配置（不触发同步）" : "创建"}
                    </Button>
                    {selected && (
                      <Button
                        type="button"
                        onClick={() => enableAuto(selected)}
                        disabled={busy || formFrozen}
                        title={!selected.ruleComplete ? "需先配置项目、目标列与至少一个工作区标签" : undefined}
                      >
                        启用自动同步并处理积压
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={editActionBlocked}
                      onClick={() => requestEditAction({ kind: "reset" })}
                    >
                      取消编辑
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    普通保存不会触发同步，同步到 Kaneo 需另行启用自动同步。
                  </p>
                  {columns.length > 0 && (
                    <p className="tnum text-xs text-muted-foreground">项目共 {columns.length} 列（已通过连接测试）</p>
                  )}
                </div>
              </TabsContent>

              {selected && (
                <TabsContent
                  value="sources"
                  forceMount
                  className={cn("space-y-4 pt-2", sheetTab !== "sources" && "hidden")}
                >
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-foreground">来源确认</h3>
                    <p className="text-xs text-muted-foreground">
                      服务端按请求 Origin 逐条记录来源；无 Origin 的原生客户端记为 <code>native</code>
                      。待确认来源不会自动同步，确认后由扫描自动补处理。
                    </p>
                    <div className="overflow-hidden rounded-lg border border-border">
                      <Table>
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead>来源</TableHead>
                            <TableHead>类型</TableHead>
                            <TableHead>状态</TableHead>
                            <TableHead>最近出现</TableHead>
                            <TableHead className="text-right">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {sources.map((s) => (
                            <TableRow key={s.origin}>
                              <TableCell className="break-all font-mono text-xs">{s.origin}</TableCell>
                              <TableCell className="text-xs">{s.kind === "native" ? "原生客户端" : "浏览器"}</TableCell>
                              <TableCell>
                                {s.status === "confirmed" ? (
                                  <Badge tone="ok">已确认</Badge>
                                ) : (
                                  <Badge tone="warn">待确认</Badge>
                                )}
                              </TableCell>
                              <TableCell className="tnum text-xs text-muted-foreground">{s.lastSeenAt}</TableCell>
                              <TableCell className="text-right">
                                {s.status === "pending" ? (
                                  <Button
                                    size="sm"
                                    type="button"
                                    onClick={() => void confirmSource(selected, s.origin)}
                                    disabled={busy}
                                  >
                                    确认来源
                                  </Button>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                          {sources.length === 0 && (
                            <TableRow>
                              <TableCell colSpan={5}>
                                <EmptyState title="还没有观察到任何来源" hint="组件提交后自动登记。" />
                              </TableCell>
                            </TableRow>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[var(--tone-err-border)] bg-[var(--tone-err-bg)]/40 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[var(--tone-err-text)]">危险操作</h3>
                      <Badge tone="err">软删除，历史保留</Badge>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">
                      删除「{selected.name}」（<code className="break-all">{selected.appId}</code>
                      ）：历史反馈、截图与日志全部保留；该 <code>appId</code> 再次提交反馈时会以全新待配置记录重新出现。
                    </p>
                    <Button
                      variant="dangerOutline"
                      type="button"
                      onClick={() => void remove(selected)}
                      disabled={busy || saving || deletingId !== null}
                    >
                      {deletingId === selected.id ? "删除中…" : "删除该软件"}
                    </Button>
                  </div>
                </TabsContent>
              )}
            </Tabs>
          </div>
        </SheetContent>
      </Sheet>

      {confirmState?.kind === "discard" && (
        <ConfirmDialog
          title="放弃未保存的修改？"
          body={
            <p>
              当前配置还有未保存的修改。放弃后将
              {confirmState.action.kind === "open"
                ? "切换到所选软件"
                : confirmState.action.kind === "new"
                  ? "清空表单并新增软件"
                  : "取消本次编辑"}
              ；点「取消」可继续编辑，修改会原样保留。
            </p>
          }
          confirmLabel="放弃修改并继续"
          danger
          onClose={() => setConfirmState(null)}
          onConfirm={() => {
            const pending = confirmState;
            setConfirmState(null);
            if (pending.generation !== editGen.current) return;
            performEditAction(pending.action);
          }}
        />
      )}
      {confirmState?.kind === "enable" && (
        <ConfirmDialog
          title={`启用「${confirmState.app.name}」的自动同步？`}
          body={<p>启用后立即开始处理该软件的积压反馈，按当前规则同步到 Kaneo。</p>}
          confirmLabel="启用并处理积压"
          onClose={() => setConfirmState(null)}
          onConfirm={() => {
            const app = confirmState.app;
            setConfirmState(null);
            void doEnableAuto(app);
          }}
        />
      )}
      {confirmState?.kind === "disable" && (
        <ConfirmDialog
          title={`关闭「${confirmState.app.name}」的自动同步？`}
          body={<p>已授权的任务会继续执行，只阻止新的自动授权。</p>}
          confirmLabel="关闭自动同步"
          onClose={() => setConfirmState(null)}
          onConfirm={() => {
            const app = confirmState.app;
            setConfirmState(null);
            void doDisableAuto(app);
          }}
        />
      )}
      {confirmState?.kind === "remove" && (
        <ConfirmDialog
          title={`删除软件「${confirmState.app.name}」？`}
          body={
            <>
              <p>
                <code className="break-all">{confirmState.app.appId}</code>
              </p>
              <p>历史反馈、截图与日志全部保留；该 appId 再次提交反馈时会以全新的待配置记录重新出现。</p>
            </>
          }
          confirmLabel="删除软件"
          danger
          onClose={() => setConfirmState(null)}
          onConfirm={() => {
            const app = confirmState.app;
            setConfirmState(null);
            void doRemove(app);
          }}
        />
      )}
    </div>
  );
}
