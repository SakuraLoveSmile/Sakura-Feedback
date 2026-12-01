import { BookmarkPlus, FileText, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_REPLY_TEMPLATES,
  loadCustomReplyTemplates,
  type ReplyTemplate,
  saveCustomReplyTemplates,
} from "@/lib/admin-preferences";

/** 快捷回复 / 处理说明常用模板选择器（本地持久化，支持一键插入和新增自定义短语）。 */
export function ReplyTemplatePopover({
  onInsert,
  disabled = false,
  buttonLabel = "常用模板",
}: {
  onInsert: (text: string) => void;
  disabled?: boolean;
  buttonLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState<ReplyTemplate[]>(loadCustomReplyTemplates);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState("");
  const [body, setBody] = useState("");

  const all = [...custom, ...DEFAULT_REPLY_TEMPLATES];

  function addTemplate() {
    const cleanText = body.trim();
    if (!cleanText) return;
    const next: ReplyTemplate = {
      id: `tpl-${Date.now()}`,
      label: (label.trim() || cleanText.slice(0, 14)).slice(0, 40),
      text: cleanText.slice(0, 2000),
    };
    const updated = [next, ...custom];
    setCustom(updated);
    saveCustomReplyTemplates(updated);
    setLabel("");
    setBody("");
    setCreating(false);
  }

  function removeTemplate(id: string) {
    const updated = custom.filter((t) => t.id !== id);
    setCustom(updated);
    saveCustomReplyTemplates(updated);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setCreating(false);
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled}>
          <FileText className="size-3.5" />
          {buttonLabel}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(360px,calc(100vw-2rem))] space-y-2.5 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-foreground">插入常用短语</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setCreating((v) => !v)}>
            <BookmarkPlus className="size-3.5" />
            {creating ? "取消新建" : "新建模板"}
          </Button>
        </div>

        {creating && (
          <div className="space-y-2 rounded-md border border-border bg-muted/30 p-2.5">
            <Input
              aria-label="模板名称"
              placeholder="短语标题（例如：请升级到新版）"
              maxLength={40}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <Textarea
              aria-label="模板正文"
              placeholder="输入需要复用的回复或处理说明内容…"
              rows={2}
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="flex justify-end gap-1.5">
              <Button size="sm" variant="outline" type="button" onClick={() => setCreating(false)}>
                取消
              </Button>
              <Button size="sm" variant="default" type="button" disabled={!body.trim()} onClick={addTemplate}>
                保存模板
              </Button>
            </div>
          </div>
        )}

        <div className="max-h-60 space-y-1 overflow-y-auto pr-0.5">
          {all.map((tpl) => (
            <div
              key={tpl.id}
              className="group flex items-start gap-1 rounded-md border border-transparent hover:border-border hover:bg-muted/50"
            >
              <button
                type="button"
                onClick={() => {
                  onInsert(tpl.text);
                  setOpen(false);
                }}
                className="min-w-0 flex-1 px-2 py-1.5 text-left"
              >
                <div className="text-xs font-medium text-foreground">{tpl.label}</div>
                <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground">{tpl.text}</div>
              </button>
              {!tpl.builtin && (
                <Button
                  type="button"
                  size="iconSm"
                  variant="ghost"
                  aria-label={`删除模板 ${tpl.label}`}
                  onClick={() => removeTemplate(tpl.id)}
                  className="mt-1 mr-1 opacity-70 hover:text-destructive hover:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
