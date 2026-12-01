import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  Clock,
  ExternalLink,
  FileText,
  Filter,
  Image as ImageIcon,
  Inbox,
  KeyRound,
  LayoutGrid,
  Link2,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { toast as sonnerToast } from "sonner";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// ---------- 统一图标（Lucide React） ----------

const ICONS = {
  brand: MessageSquare,
  logout: LogOut,
  inbox: Inbox,
  archive: Archive,
  trash: Trash2,
  restore: RotateCcw,
  filter: Filter,
  search: Search,
  refresh: RefreshCw,
  chevronDown: ChevronDown,
  close: X,
  external: ExternalLink,
  more: MoreHorizontal,
  image: ImageIcon,
  file: FileText,
  play: Play,
  alert: AlertTriangle,
  check: Check,
  feedback: MessageSquare,
  apps: LayoutGrid,
  users: Users,
  link: Link2,
  clock: Clock,
  settings: Settings,
  update: Upload,
  key: KeyRound,
} as const;

export function Icon({
  name,
  size = 16,
  className,
}: {
  name: keyof typeof ICONS | string;
  size?: number;
  className?: string;
}) {
  const Cmp = ICONS[name as keyof typeof ICONS];
  if (!Cmp) return null;
  return <Cmp size={size} strokeWidth={1.75} aria-hidden="true" className={cn("shrink-0", className)} />;
}

export function SectionIcon({ name }: { name: keyof typeof ICONS | string }) {
  return (
    <span
      className="mr-2 inline-grid size-6 place-items-center rounded-md bg-primary/10 text-primary align-middle"
      aria-hidden="true"
    >
      <Icon name={name} size={14} />
    </span>
  );
}

// ---------- 表单字段 ----------

export function Field({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: (control: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode;
}) {
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("field flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="field-hint text-xs leading-4 text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="field-error text-xs font-medium leading-4 text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

// ---------- 下拉选择（安全支持空字符串选项） ----------

const EMPTY_VALUE = "__empty__";

export function OptionSelect({
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel,
  id,
  disabled,
  className,
}: {
  value: string;
  onValueChange: (next: string) => void;
  options: { value: string; label: string; disabled?: boolean }[];
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}) {
  const encoded = value === "" ? EMPTY_VALUE : value;
  return (
    <Select
      value={encoded}
      disabled={disabled}
      onValueChange={(next) => onValueChange(next === EMPTY_VALUE ? "" : next)}
    >
      <SelectTrigger id={id} aria-label={ariaLabel} data-value={value} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem
            key={opt.value === "" ? EMPTY_VALUE : opt.value}
            value={opt.value === "" ? EMPTY_VALUE : opt.value}
            disabled={opt.disabled}
          >
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ---------- 响应式与弹窗焦点恢复 ----------

/** 监听最小视口宽度；目录页在桌面/移动端之间只挂载一套 DOM，避免重复控件或隐藏副本。 */
export function useMinWidth(minPx: number): boolean {
  const query = `(min-width: ${minPx}px)`;
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/**
 * 在条件渲染的弹窗/确认框卸载时，把焦点还给打开它的触发元素。
 * Radix Dialog 仅在 open 由 true→false 且组件仍挂载时自动归焦；若父组件直接卸载节点，需兜底恢复。
 */
function useDialogFocusRestore() {
  const openerRef = useRef<HTMLElement | null>(null);
  const capturedRef = useRef(false);
  if (!capturedRef.current && typeof document !== "undefined") {
    capturedRef.current = true;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement ? active : null;
  }
  useEffect(() => {
    const opener = openerRef.current;
    return () => {
      window.setTimeout(() => {
        const cur = document.activeElement;
        const lost = !cur || cur === document.body || cur === document.documentElement;
        if (lost && opener?.isConnected) {
          opener.focus({ preventScroll: true });
        }
      }, 0);
    };
  }, []);
}

// ---------- 弹窗 ----------

export function Modal({
  title,
  children,
  actions,
  onClose,
  wide = false,
}: {
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  useDialogFocusRestore();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={cn(wide ? "max-w-3xl" : "max-w-md")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="modal-body max-h-[75dvh] overflow-y-auto text-[13px] leading-relaxed">{children}</div>
        {actions && <DialogFooter>{actions}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

function SimpleAlertConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: ReactNode;
  body: ReactNode;
  confirmLabel: string;
  danger: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  useDialogFocusRestore();
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-[13px] leading-5 text-muted-foreground">{body}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button type="button" variant={danger ? "destructive" : "default"} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** 确认弹窗；requireText 非空时须输入指定文本（如「删除」）才可确认。 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel = "确认",
  danger = false,
  requireText,
  onConfirm,
  onClose,
}: {
  title: ReactNode;
  body: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  requireText?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const need = requireText ?? null;
  const ok = need === null || text === need;

  if (need !== null) {
    return (
      <Modal
        title={title}
        onClose={onClose}
        actions={
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              variant={danger ? "destructive" : "default"}
              disabled={!ok}
              title={ok ? undefined : `输入「${need}」后可确认`}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-muted-foreground">{body}</div>
        <div className="mt-4">
          <Field id="confirm-text" label={<>输入「{need}」以确认</>}>
            {(control) => (
              <Input
                {...control}
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                autoComplete="off"
              />
            )}
          </Field>
        </div>
      </Modal>
    );
  }

  return (
    <SimpleAlertConfirmDialog
      title={title}
      body={body}
      confirmLabel={confirmLabel}
      danger={danger}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}

/** 输入弹窗（替代 window.prompt）；异步提交失败保留输入并在字段下回显。 */
export function PromptDialog({
  title,
  body,
  label,
  placeholder,
  inputType = "text",
  autoComplete = "off",
  confirmLabel = "确定",
  danger = false,
  onSubmit,
  onClose,
}: {
  title: ReactNode;
  body?: ReactNode;
  label: string;
  placeholder?: string;
  inputType?: "text" | "password";
  autoComplete?: string;
  confirmLabel?: string;
  danger?: boolean;
  onSubmit: (value: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const inputId = useId();
  const empty = inputType === "password" ? value === "" : value.trim() === "";

  function close() {
    if (!submittingRef.current) onClose();
  }

  async function submit() {
    if (empty || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title={title}
      onClose={close}
      actions={
        <>
          <Button type="button" variant="outline" disabled={submitting} onClick={close}>
            取消
          </Button>
          <Button
            type="button"
            variant={danger ? "destructive" : "default"}
            disabled={empty || submitting}
            title={submitting ? "提交中，请稍候" : empty ? `填写${label}后可提交` : undefined}
            onClick={() => void submit()}
          >
            {submitting ? "提交中…" : confirmLabel}
          </Button>
        </>
      }
    >
      {body && <div className="mb-3 text-muted-foreground">{body}</div>}
      <Field id={inputId} label={label} error={error}>
        {(control) => (
          <Input
            {...control}
            type={inputType}
            value={value}
            readOnly={submitting}
            aria-busy={submitting}
            placeholder={placeholder}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            autoComplete={autoComplete}
          />
        )}
      </Field>
    </Modal>
  );
}

// ---------- 通知 ----------

export interface Toast {
  id: number;
  kind: "ok" | "err" | "info";
  text: string;
}

export function useToast() {
  return useCallback((kind: Toast["kind"], text: string) => {
    if (kind === "ok") sonnerToast.success(text);
    else if (kind === "err") sonnerToast.error(text);
    else sonnerToast.info(text);
  }, []);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

// ---------- 搜索 / 空状态 / 骨架 / 内联错误 ----------

export function ListSearch({
  label,
  value,
  onChange,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="pl-8 pr-7 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="清除搜索"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
      <div className="inline-flex size-10 items-center justify-center rounded-full border border-border bg-secondary text-muted-foreground">
        <Inbox className="size-4" />
      </div>
      <div className="text-sm font-medium text-foreground">{title}</div>
      {hint && <p className="max-w-md text-xs leading-5 text-muted-foreground">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="skeleton-rows space-y-2.5 p-4">
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 骨架行为静态占位，无顺序变化
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Alert tone="err" role="alert" className="inline-error items-center justify-between">
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-4 shrink-0" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button size="sm" type="button" variant="outline" onClick={onRetry}>
          重试
        </Button>
      )}
    </Alert>
  );
}

export function InlineOk({ message }: { message: string }) {
  return (
    <Alert tone="ok" role="status" className="inline-ok items-center">
      <Check className="size-4 shrink-0" />
      <span>{message}</span>
    </Alert>
  );
}

// ---------- 更多操作菜单 ----------

export function MoreMenu({
  items,
  label = "更多操作",
}: {
  items: { label: string; danger?: boolean; onClick: () => void }[];
  label?: string;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  if (items.length === 0) return null;
  return (
    <span className="more-menu inline-flex">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} type="button" variant="ghost" size="iconSm" aria-label={label}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {items.map((item) => (
            <DropdownMenuItem
              key={item.label}
              variant={item.danger ? "destructive" : "default"}
              onSelect={() => {
                window.setTimeout(() => {
                  triggerRef.current?.focus({ preventScroll: true });
                  item.onClick();
                }, 0);
              }}
            >
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
