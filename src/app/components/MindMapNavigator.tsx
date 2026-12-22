"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Search, X } from "lucide-react";
import type { OutlineBranchItem } from "@/app/utils/canvasMindMap";
import { cn } from "@/lib/utils";

export interface MindMapOutlinePanelProps {
  branches: OutlineBranchItem[];
  activeBranchId: string | null;
  focusSingleBranch: boolean;
  onToggleFocusSingleBranch: () => void;
  onSelectBranch: (branch: OutlineBranchItem) => void;
  onClose: () => void;
  floating?: boolean;
}

export function MindMapOutlinePanel({
  branches,
  activeBranchId,
  focusSingleBranch,
  onToggleFocusSingleBranch,
  onSelectBranch,
  onClose,
  floating = false,
}: MindMapOutlinePanelProps) {
  const [filterText, setFilterText] = useState("");
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  const visibleBranches = useMemo(() => {
    const kw = filterText.trim().toLowerCase();
    if (!kw) return branches;
    return branches.filter((item) => item.searchText.includes(kw));
  }, [branches, filterText]);

  useEffect(() => {
    if (!activeBranchId) return;
    activeItemRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeBranchId]);

  return (
    <aside
      aria-label="脑图大纲目录"
      onPointerDown={(event) => event.stopPropagation()}
      className={cn(
        "flex flex-col overflow-hidden bg-card/95 text-card-foreground backdrop-blur",
        floating
          ? "absolute bottom-14 left-2.5 top-2.5 z-20 w-[min(232px,calc(100%-20px))] rounded-lg border border-border shadow-xl"
          : "h-full w-[232px] shrink-0 border-r border-border"
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-border px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">大纲目录</span>
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
            {branches.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-pressed={focusSingleBranch}
            title={
              focusSingleBranch
                ? "已开启「仅展当前」：点击目录自动收起其他分支（再次点击恢复全部展开）"
                : "开启「仅展当前」：点选目录项时自动收起其他分支，专注浏览当前测试点"
            }
            onClick={onToggleFocusSingleBranch}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium transition-colors",
              focusSingleBranch
                ? "border-primary/40 bg-primary/15 text-primary"
                : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <Crosshair size={11} />
            仅展当前
          </button>
          <button
            type="button"
            title="收起目录"
            aria-label="收起大纲目录"
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="shrink-0 border-b border-border/70 px-2 py-1.5">
        <div className="relative">
          <Search
            size={12}
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={filterText}
            onChange={(event) => setFilterText(event.target.value)}
            placeholder="定位测试点或用例..."
            aria-label="筛选大纲目录"
            className="h-7 w-full rounded border border-border bg-background pl-6 pr-6 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
          />
          {filterText && (
            <button
              type="button"
              aria-label="清空目录筛选"
              onClick={() => setFilterText("")}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {visibleBranches.length === 0 ? (
          <div className="px-2 py-6 text-center text-[11px] text-muted-foreground">
            未找到匹配分支
          </div>
        ) : (
          <div className="space-y-0.5">
            {visibleBranches.map((branch) => {
              const active = branch.id === activeBranchId;
              return (
                <button
                  key={branch.id}
                  ref={active ? activeItemRef : null}
                  type="button"
                  title={branch.code ? `${branch.code} ${branch.title}` : branch.title}
                  onClick={() => onSelectBranch(branch)}
                  className={cn(
                    "group flex w-full items-start justify-between gap-1.5 rounded-md px-2 py-1.5 text-left text-[11px] transition-colors",
                    active
                      ? "bg-primary/12 font-medium text-primary ring-1 ring-inset ring-primary/25"
                      : "text-foreground/90 hover:bg-accent/80"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {branch.tagColor && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: branch.tagColor }}
                        />
                      )}
                      {branch.isQuestion && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                      )}
                      {branch.code && (
                        <span
                          className={cn(
                            "shrink-0 rounded px-1 py-[1px] font-mono text-[10px]",
                            active
                              ? "bg-primary/15 text-primary"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {branch.code}
                        </span>
                      )}
                      {!branch.code && (
                        <span className="truncate leading-4">{branch.title}</span>
                      )}
                    </div>
                    {branch.code && (
                      <p className="mt-0.5 line-clamp-2 break-words text-[11px] leading-4 text-foreground/85">
                        {branch.title}
                      </p>
                    )}
                  </div>
                  <span
                    className={cn(
                      "mt-0.5 shrink-0 rounded-full px-1.5 py-[1px] text-[10px] tabular-nums",
                      active
                        ? "bg-primary/20 text-primary"
                        : "bg-muted/80 text-muted-foreground group-hover:bg-background"
                    )}
                  >
                    {branch.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-border/70 bg-muted/30 px-2.5 py-1 text-[10px] text-muted-foreground">
        <span>
          {focusSingleBranch
            ? "聚焦模式：点击即单分支展开"
            : "点击目录快速居中定位"}
        </span>
      </div>
    </aside>
  );
}

export interface MindMapMinimapProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  width?: number;
  height?: number;
  rightOffset: number;
  onNavigate: (
    minimapX: number,
    minimapY: number,
    minimapW: number,
    minimapH: number
  ) => void;
  onClose: () => void;
}

export function MindMapMinimap({
  canvasRef,
  width = 168,
  height = 112,
  rightOffset,
  onNavigate,
  onClose,
}: MindMapMinimapProps) {
  const draggingRef = useRef(false);

  const emitPosition = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(width, event.clientX - rect.left));
    const y = Math.max(0, Math.min(height, event.clientY - rect.top));
    onNavigate(x, y, width, height);
  };

  return (
    <div
      style={{ right: rightOffset }}
      onPointerDown={(event) => event.stopPropagation()}
      onWheel={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="group absolute bottom-4 z-10 overflow-hidden rounded-lg border border-border bg-card/95 p-1 shadow-md backdrop-blur transition-[right] duration-150"
    >
      <div className="relative">
        <canvas
          ref={canvasRef}
          style={{ width, height }}
          aria-label="脑图缩略小地图（点击或拖动快速漫游）"
          className="block cursor-pointer rounded touch-none"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.stopPropagation();
            draggingRef.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            emitPosition(event);
          }}
          onPointerMove={(event) => {
            if (!draggingRef.current) return;
            emitPosition(event);
          }}
          onPointerUp={(event) => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onPointerCancel={(event) => {
            draggingRef.current = false;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
        />
        <span className="pointer-events-none absolute left-1.5 top-1 rounded bg-background/80 px-1 text-[9px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
          拖动定位
        </span>
        <button
          type="button"
          title="隐藏小地图"
          aria-label="隐藏缩略小地图"
          onClick={onClose}
          className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded bg-background/85 text-muted-foreground opacity-0 shadow-sm transition-opacity hover:text-foreground group-hover:opacity-100"
        >
          <X size={10} />
        </button>
      </div>
    </div>
  );
}

export interface MindMapScrollbarsProps {
  vTrackRef: React.RefObject<HTMLDivElement | null>;
  vThumbRef: React.RefObject<HTMLDivElement | null>;
  hTrackRef: React.RefObject<HTMLDivElement | null>;
  hThumbRef: React.RefObject<HTMLDivElement | null>;
  rightOffset: number;
  onBeginScrollDrag: (
    axis: "vertical" | "horizontal",
    clientCoord: number,
    isThumb: boolean
  ) => void;
  onMoveScrollDrag: (
    axis: "vertical" | "horizontal",
    clientCoord: number
  ) => void;
  onEndScrollDrag: (axis: "vertical" | "horizontal") => void;
}

export function MindMapScrollbars({
  vTrackRef,
  vThumbRef,
  hTrackRef,
  hThumbRef,
  rightOffset,
  onBeginScrollDrag,
  onMoveScrollDrag,
  onEndScrollDrag,
}: MindMapScrollbarsProps) {
  const vDraggingRef = useRef(false);
  const hDraggingRef = useRef(false);

  return (
    <>
      {/* 右侧纵向可拖拽滚动条 */}
      <div
        ref={vTrackRef}
        role="scrollbar"
        aria-label="脑图纵向滚动条"
        aria-orientation="vertical"
        aria-valuenow={0}
        style={{
          right: rightOffset,
          opacity: 0,
          pointerEvents: "none",
        }}
        className="group absolute bottom-4 top-2 z-10 w-2.5 cursor-pointer select-none rounded-full transition-opacity duration-150"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          vDraggingRef.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          onBeginScrollDrag(
            "vertical",
            event.clientY,
            event.target === vThumbRef.current
          );
        }}
        onPointerMove={(event) => {
          if (!vDraggingRef.current) return;
          onMoveScrollDrag("vertical", event.clientY);
        }}
        onPointerUp={(event) => {
          if (!vDraggingRef.current) return;
          vDraggingRef.current = false;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          onEndScrollDrag("vertical");
        }}
        onPointerCancel={(event) => {
          vDraggingRef.current = false;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          onEndScrollDrag("vertical");
        }}
      >
        <div
          ref={vThumbRef}
          className="mx-auto w-1.5 rounded-full bg-foreground/25 transition-[width,background-color] duration-100 group-hover:w-2 group-hover:bg-foreground/45"
        />
      </div>

      {/* 底部横向可拖拽滚动条 */}
      <div
        ref={hTrackRef}
        role="scrollbar"
        aria-label="脑图横向滚动条"
        aria-orientation="horizontal"
        aria-valuenow={0}
        style={{
          right: rightOffset + 12,
          opacity: 0,
          pointerEvents: "none",
        }}
        className="group absolute bottom-1 left-2 z-10 flex h-2.5 cursor-pointer select-none items-center rounded-full transition-opacity duration-150"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          hDraggingRef.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          onBeginScrollDrag(
            "horizontal",
            event.clientX,
            event.target === hThumbRef.current
          );
        }}
        onPointerMove={(event) => {
          if (!hDraggingRef.current) return;
          onMoveScrollDrag("horizontal", event.clientX);
        }}
        onPointerUp={(event) => {
          if (!hDraggingRef.current) return;
          hDraggingRef.current = false;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          onEndScrollDrag("horizontal");
        }}
        onPointerCancel={(event) => {
          hDraggingRef.current = false;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          onEndScrollDrag("horizontal");
        }}
      >
        <div
          ref={hThumbRef}
          className="h-1.5 rounded-full bg-foreground/25 transition-[height,background-color] duration-100 group-hover:h-2 group-hover:bg-foreground/45"
        />
      </div>
    </>
  );
}
