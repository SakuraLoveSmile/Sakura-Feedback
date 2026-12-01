import { ChevronLeft, ChevronRight, ExternalLink, Maximize2, Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Modal } from "../ui.tsx";

export interface LightboxItem {
  url: string;
  title?: string;
  meta?: string;
}

/** 增强图片灯箱：支持键盘左右翻页、缩放（适应窗口 / 50%–250% / 1:1）及多图缩略条。 */
export function ImageLightboxModal({
  items,
  index,
  onIndexChange,
  onClose,
}: {
  items: LightboxItem[];
  index: number;
  onIndexChange: (next: number) => void;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const current = items[index];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowLeft" && index > 0) {
        e.preventDefault();
        onIndexChange(index - 1);
      } else if (e.key === "ArrowRight" && index < items.length - 1) {
        e.preventDefault();
        onIndexChange(index + 1);
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        setZoom((prev) => Math.min(250, (prev === "fit" ? 100 : prev) + 50));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoom((prev) => Math.max(50, (prev === "fit" ? 100 : prev) - 50));
      } else if (e.key === "0") {
        e.preventDefault();
        setZoom("fit");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, items.length, onIndexChange]);

  if (!current) return null;

  return (
    <Modal
      title={items.length > 1 ? `图片预览（${index + 1}/${items.length}）` : (current.title ?? "图片预览")}
      onClose={onClose}
      wide
    >
      <div className="overlay space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="tnum text-muted-foreground">
            {current.title}
            {current.meta ? ` · ${current.meta}` : ""}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button
              size="iconSm"
              type="button"
              variant="outline"
              aria-label="缩小图片"
              disabled={zoom !== "fit" && zoom <= 50}
              onClick={() => setZoom((prev) => Math.max(50, (prev === "fit" ? 100 : prev) - 50))}
            >
              <Minus className="size-3.5" />
            </Button>
            <Button
              size="sm"
              type="button"
              variant={zoom === "fit" ? "secondary" : "outline"}
              onClick={() => setZoom((prev) => (prev === "fit" ? 100 : "fit"))}
              className="tnum min-w-[74px]"
            >
              {zoom === "fit" ? (
                <>
                  <Maximize2 className="size-3" />
                  适应窗口
                </>
              ) : (
                `${zoom}%`
              )}
            </Button>
            <Button
              size="iconSm"
              type="button"
              variant="outline"
              aria-label="放大图片"
              disabled={zoom !== "fit" && zoom >= 250}
              onClick={() => setZoom((prev) => Math.min(250, (prev === "fit" ? 100 : prev) + 50))}
            >
              <Plus className="size-3.5" />
            </Button>
            {zoom !== "fit" && (
              <Button size="iconSm" type="button" variant="ghost" aria-label="重置缩放" onClick={() => setZoom("fit")}>
                <RotateCcw className="size-3.5" />
              </Button>
            )}
            <Button size="sm" variant="ghost" asChild>
              <a href={current.url} target="_blank" rel="noreferrer">
                <ExternalLink className="size-3.5" />
                原图
              </a>
            </Button>
          </div>
        </div>

        <div className="flex max-h-[62dvh] min-h-[240px] items-center justify-center overflow-auto rounded-lg border border-border bg-black/85 p-2">
          <img
            src={current.url}
            alt={current.title ?? "图片预览"}
            style={zoom === "fit" ? undefined : { width: `${zoom}%`, maxWidth: "none" }}
            className={cn(
              "rounded transition-[width] duration-150",
              zoom === "fit" ? "max-h-[58dvh] max-w-full object-contain" : "h-auto",
            )}
          />
        </div>

        {items.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
              {items.map((item, i) => (
                <button
                  key={item.url}
                  type="button"
                  onClick={() => {
                    onIndexChange(i);
                    setZoom("fit");
                  }}
                  aria-label={`切换到第 ${i + 1} 张图片`}
                  className={cn(
                    "size-11 shrink-0 overflow-hidden rounded border transition-all",
                    i === index
                      ? "border-primary ring-2 ring-primary/40"
                      : "border-border opacity-70 hover:opacity-100",
                  )}
                >
                  <img src={item.url} alt={item.title ?? `缩略图 ${i + 1}`} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                type="button"
                variant="outline"
                disabled={index === 0}
                onClick={() => {
                  onIndexChange(Math.max(0, index - 1));
                  setZoom("fit");
                }}
              >
                <ChevronLeft className="size-3.5" />
                上一张
              </Button>
              <Button
                size="sm"
                type="button"
                variant="outline"
                disabled={index >= items.length - 1}
                onClick={() => {
                  onIndexChange(Math.min(items.length - 1, index + 1));
                  setZoom("fit");
                }}
              >
                下一张
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
