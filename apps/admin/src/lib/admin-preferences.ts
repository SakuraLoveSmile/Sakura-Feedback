import { useSyncExternalStore } from "react";
import type { MgmtView } from "../api.ts";

export interface SavedFilterView {
  id: string;
  name: string;
  view: MgmtView;
  q: string;
  status: string;
  issueStatus: string;
  appId: string;
  from: string;
  to: string;
  builtin?: boolean;
}

export interface ReplyTemplate {
  id: string;
  label: string;
  text: string;
  builtin?: boolean;
}

export interface AdminBadgeSnapshot {
  inboxCount?: number;
  pendingAppsCount?: number;
  pendingSourcesCount?: number;
  updateAvailable?: boolean;
}

const SAVED_VIEWS_KEY = "feedback.admin.savedViews.v1";
const TEMPLATES_KEY = "feedback.admin.replyTemplates.v1";
const AUTO_ADVANCE_KEY = "feedback.admin.triage.autoAdvance";
const MAX_CUSTOM_VIEWS = 12;
const MAX_CUSTOM_TEMPLATES = 20;

export const BUILTIN_FILTER_VIEWS: SavedFilterView[] = [
  {
    id: "builtin-needs-info",
    name: "待人工分类",
    view: "inbox",
    q: "",
    status: "needs_info",
    issueStatus: "",
    appId: "",
    from: "",
    to: "",
    builtin: true,
  },
  {
    id: "builtin-needs-review",
    name: "待核对",
    view: "inbox",
    q: "",
    status: "needs_review",
    issueStatus: "",
    appId: "",
    from: "",
    to: "",
    builtin: true,
  },
  {
    id: "builtin-failed",
    name: "同步失败",
    view: "inbox",
    q: "",
    status: "failed",
    issueStatus: "",
    appId: "",
    from: "",
    to: "",
    builtin: true,
  },
  {
    id: "builtin-ready-archive",
    name: "可归档（已同步）",
    view: "inbox",
    q: "",
    status: "archived",
    issueStatus: "",
    appId: "",
    from: "",
    to: "",
    builtin: true,
  },
];

export const DEFAULT_REPLY_TEMPLATES: ReplyTemplate[] = [
  {
    id: "tpl-need-info",
    label: "请补充复现步骤",
    text: "已收到你的反馈，方便补充一下具体的复现步骤和当时操作截图吗？我们好进一步定位。",
    builtin: true,
  },
  {
    id: "tpl-located",
    label: "已定位待下版修复",
    text: "感谢反馈！我们已定位到原因，将在下个版本修复；修复发布后会在更新日志同步说明。",
    builtin: true,
  },
  {
    id: "tpl-resolved-upgrade",
    label: "已修复请升级验证",
    text: "该问题已在最新版本修复，请升级后重试；如仍有异常请随时在这里继续补充。",
    builtin: true,
  },
  {
    id: "tpl-workaround",
    label: "临时规避方案",
    text: "已确认问题原因，当前可先按如下方式临时规避：[补充操作步骤]，后续版本将彻底修复。",
    builtin: true,
  },
];

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 存储受限时忽略 */
  }
}

export function loadCustomSavedViews(): SavedFilterView[] {
  const parsed = readJson<unknown>(SAVED_VIEWS_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is SavedFilterView => Boolean(item && typeof item === "object" && "name" in item))
    .slice(0, MAX_CUSTOM_VIEWS)
    .map((item) => ({
      id: String(item.id || `view-${Date.now()}`),
      name: String(item.name).slice(0, 40),
      view: item.view === "archived" || item.view === "trash" ? item.view : "inbox",
      q: String(item.q ?? ""),
      status: String(item.status ?? ""),
      issueStatus: String(item.issueStatus ?? ""),
      appId: String(item.appId ?? ""),
      from: String(item.from ?? ""),
      to: String(item.to ?? ""),
    }));
}

export function saveCustomSavedViews(views: SavedFilterView[]): void {
  writeJson(SAVED_VIEWS_KEY, views.filter((v) => !v.builtin).slice(0, MAX_CUSTOM_VIEWS));
}

export function loadCustomReplyTemplates(): ReplyTemplate[] {
  const parsed = readJson<unknown>(TEMPLATES_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is ReplyTemplate => Boolean(item && typeof item === "object" && "text" in item))
    .slice(0, MAX_CUSTOM_TEMPLATES)
    .map((item) => ({
      id: String(item.id || `tpl-${Date.now()}`),
      label: String(item.label || "自定义模板").slice(0, 40),
      text: String(item.text ?? "").slice(0, 2000),
    }));
}

export function saveCustomReplyTemplates(templates: ReplyTemplate[]): void {
  writeJson(TEMPLATES_KEY, templates.filter((t) => !t.builtin).slice(0, MAX_CUSTOM_TEMPLATES));
}

export function readAutoAdvanceTriage(): boolean {
  try {
    return window.localStorage.getItem(AUTO_ADVANCE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeAutoAdvanceTriage(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_ADVANCE_KEY, enabled ? "1" : "0");
  } catch {
    /* ignore */
  }
}

// ---------- 工作台摘要折叠 & 全局表格密度 ----------

export type TableDensity = "comfortable" | "compact";

const OVERVIEW_COLLAPSED_KEY = "feedback.admin.overview.collapsed";
const TABLE_DENSITY_KEY = "feedback.admin.table.density";

export function readOverviewCollapsed(): boolean {
  try {
    return window.localStorage.getItem(OVERVIEW_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeOverviewCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(OVERVIEW_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    /* ignore */
  }
}

function readDensityFromStorage(): TableDensity {
  try {
    return window.localStorage.getItem(TABLE_DENSITY_KEY) === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

let densityState: TableDensity = typeof window !== "undefined" ? readDensityFromStorage() : "comfortable";
const densityListeners = new Set<() => void>();

export function setTableDensity(next: TableDensity): void {
  densityState = next;
  try {
    window.localStorage.setItem(TABLE_DENSITY_KEY, next);
  } catch {
    /* ignore */
  }
  if (typeof document !== "undefined") {
    document.documentElement.dataset.density = next;
  }
  for (const listener of densityListeners) listener();
}

export function useTableDensity(): TableDensity {
  return useSyncExternalStore(
    (listener) => {
      densityListeners.add(listener);
      return () => densityListeners.delete(listener);
    },
    () => densityState,
  );
}

// ---------- 跨视图侧栏角标轻状态 ----------

let badgeState: AdminBadgeSnapshot = {};
const badgeListeners = new Set<() => void>();

export function publishAdminBadges(patch: AdminBadgeSnapshot): void {
  badgeState = { ...badgeState, ...patch };
  for (const listener of badgeListeners) listener();
}

export function useAdminBadges(): AdminBadgeSnapshot {
  return useSyncExternalStore(
    (listener) => {
      badgeListeners.add(listener);
      return () => badgeListeners.delete(listener);
    },
    () => badgeState,
  );
}
