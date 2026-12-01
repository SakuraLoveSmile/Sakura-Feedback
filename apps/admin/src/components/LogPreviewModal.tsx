import { AlertTriangle, Check, Copy, Search, WrapText, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Modal, useToast } from "../ui.tsx";

type LogLevel = "err" | "warn" | "normal";

function detectLevel(line: string): LogLevel {
  if (/\b(ERROR|FATAL|PANIC|EXCEPTION|UNCAUGHT|TRACEBACK)\b/i.test(line)) return "err";
  if (/\bWARN(ING)?\b/i.test(line)) return "warn";
  return "normal";
}

function highlightMatch(line: string, keyword: string): ReactNode {
  if (!keyword) return line;
  const lower = line.toLocaleLowerCase();
  const q = keyword.toLocaleLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let idx = lower.indexOf(q, cursor);
  while (idx !== -1) {
    if (idx > cursor) parts.push(line.slice(cursor, idx));
    parts.push(
      <mark key={idx} className="rounded-xs bg-amber-300/60 px-0.5 text-foreground dark:bg-amber-500/40">
        {line.slice(idx, idx + keyword.length)}
      </mark>,
    );
    cursor = idx + keyword.length;
    idx = lower.indexOf(q, cursor);
  }
  if (cursor < line.length) parts.push(line.slice(cursor));
  return parts;
}

/** 增强日志预览弹窗：支持关键字搜索、仅看错误/警告过滤、行号与换行切换及复制当前视图。 */
export function LogPreviewModal({ name, text, onClose }: { name: string; text: string; onClose: () => void }) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [showLines, setShowLines] = useState(true);
  const [wrap, setWrap] = useState(true);
  const [copied, setCopied] = useState(false);

  const lines = useMemo(
    () => text.split(/\r?\n/).map((content, idx) => ({ lineNo: idx + 1, content, level: detectLevel(content) })),
    [text],
  );
  const issueCount = useMemo(() => lines.filter((l) => l.level !== "normal").length, [lines]);

  const trimmed = query.trim();
  const lowerQuery = trimmed.toLocaleLowerCase();
  const filtered = useMemo(
    () =>
      lines.filter((item) => {
        if (onlyIssues && item.level === "normal") return false;
        if (lowerQuery && !item.content.toLocaleLowerCase().includes(lowerQuery)) return false;
        return true;
      }),
    [lines, onlyIssues, lowerQuery],
  );

  async function copyVisible() {
    try {
      await navigator.clipboard.writeText(filtered.map((l) => l.content).join("\n"));
      setCopied(true);
      toast("ok", `已复制 ${filtered.length} 行日志`);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast("err", "无法写入剪贴板");
    }
  }

  return (
    <Modal title={name} onClose={onClose} wide>
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="过滤日志关键字"
              placeholder="搜索日志关键字…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8 pr-7"
            />
            {query && (
              <button
                type="button"
                aria-label="清除日志过滤"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-1.5 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          <Button
            size="sm"
            type="button"
            variant={onlyIssues ? "secondary" : "outline"}
            aria-pressed={onlyIssues}
            onClick={() => setOnlyIssues((v) => !v)}
          >
            <AlertTriangle className="size-3.5" />
            仅看异常（{issueCount}）
          </Button>
          <Button
            size="sm"
            type="button"
            variant={showLines ? "secondary" : "outline"}
            aria-pressed={showLines}
            onClick={() => setShowLines((v) => !v)}
          >
            行号
          </Button>
          <Button
            size="sm"
            type="button"
            variant={wrap ? "secondary" : "outline"}
            aria-pressed={wrap}
            onClick={() => setWrap((v) => !v)}
          >
            <WrapText className="size-3.5" />
            换行
          </Button>
          <Button size="sm" type="button" variant="outline" onClick={() => void copyVisible()}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "已复制" : "复制当前"}
          </Button>
        </div>

        <div className="tnum flex items-center justify-between text-[11px] text-muted-foreground">
          <span>
            匹配 {filtered.length} / {lines.length} 行
          </span>
          {issueCount > 0 && <span>含 {issueCount} 行 ERROR / WARN</span>}
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-border bg-muted/30 py-8 text-center text-xs text-muted-foreground">
            没有匹配的日志行
          </div>
        ) : (
          <div className="max-h-[58dvh] overflow-auto rounded-lg border border-border bg-muted/40 p-2 font-mono text-xs leading-5">
            {filtered.map((item) => (
              <div
                key={item.lineNo}
                className={cn(
                  "flex gap-2 rounded-xs px-1.5 py-0.5",
                  item.level === "err" && "bg-[var(--tone-err-bg)] text-[var(--tone-err-text)]",
                  item.level === "warn" && "bg-[var(--tone-warn-bg)] text-[var(--tone-warn-text)]",
                )}
              >
                {showLines && (
                  <span className="tnum w-10 shrink-0 select-none text-right text-[11px] opacity-60">
                    {item.lineNo}
                  </span>
                )}
                <span className={cn("min-w-0 flex-1", wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre")}>
                  {highlightMatch(item.content || " ", trimmed)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
