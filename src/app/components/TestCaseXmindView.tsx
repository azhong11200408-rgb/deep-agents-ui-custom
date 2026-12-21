"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Download,
  Focus,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CaseCategory,
  GeneratedTestCase,
  GeneratedTestPoint,
  Priority,
  TestStep,
  TestSuite,
} from "@/app/types/types";
import {
  buildXmindTree,
  CATEGORY_LABELS,
  type XmindExpandLevel,
  type XmindGroupBy,
  type XmindNodeMeta,
  type XmindTreeNode,
} from "@/app/utils/xmindTransform";
import {
  computeFitTransform,
  computeFocusNodeTransform,
  exportMindMapPng,
  getMindMapTheme,
  hitTestMindMap,
  layoutMindMapTree,
  renderMindMapCanvas,
  worldRectToScreenRect,
  type Rect,
  type ViewportTransform,
} from "@/app/utils/canvasMindMap";
import {
  addCaseStep,
  addOpenQuestion,
  addTestCase,
  addTestPoint,
  applyInlineNodeEdit,
  deleteCaseStep,
  deleteOpenQuestion,
  deleteTestCase,
  deleteTestPoint,
  duplicateTestCase,
  getEditableNodeText,
  isInlineEditableNode,
  updateTestCase,
  updateTestPoint,
} from "@/app/utils/suiteEditor";
import { TestCaseDetailDrawer } from "@/app/components/TestCaseDetailDrawer";
import { cn } from "@/lib/utils";

export type SuiteSaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];
const CATEGORIES = Object.keys(CATEGORY_LABELS) as CaseCategory[];
const MIN_SCALE = 0.12;
const MAX_SCALE = 3;

interface SelectedNodeState {
  id: string;
  meta: XmindNodeMeta;
}

interface InlineEditState {
  nodeId: string;
  meta: XmindNodeMeta;
  initialText: string;
  screenRect: Rect;
}

interface FocusRequest {
  nodeId: string;
  token: number;
  startInlineEdit?: boolean;
}

function detectDarkMode(): boolean {
  if (typeof window === "undefined") return false;
  return (
    document.documentElement.classList.contains("dark") ||
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

interface QuickActionSpec {
  id: string;
  label: string;
  title?: string;
  icon: "plus" | "copy" | "edit" | "delete";
  danger?: boolean;
  onClick: () => void;
}

function QuickActionIcon({ icon }: { icon: QuickActionSpec["icon"] }) {
  switch (icon) {
    case "plus":
      return <Plus size={12} />;
    case "copy":
      return <Copy size={12} />;
    case "edit":
      return <Pencil size={12} />;
    case "delete":
      return <Trash2 size={12} />;
  }
}

function XmindCanvas({
  tree,
  title,
  highlightKeyword,
  fitTriggerKey,
  expandOverrides,
  onToggleExpand,
  selectedNode,
  onNodeSelect,
  detailOpen,
  focusRequest,
  onStartInlineEdit,
  inlineEdit,
  onCommitInlineEdit,
  onCancelInlineEdit,
  quickActions,
  deleteConfirmHint,
  onConfirmDelete,
  onCancelDelete,
}: {
  tree: XmindTreeNode;
  title: string;
  highlightKeyword: string;
  fitTriggerKey: string;
  expandOverrides: ReadonlyMap<string, boolean>;
  onToggleExpand: (nodeId: string, nextExpanded: boolean) => void;
  selectedNode: SelectedNodeState | null;
  onNodeSelect: (nodeId: string | null, meta: XmindNodeMeta | null) => void;
  detailOpen: boolean;
  focusRequest: FocusRequest | null;
  onStartInlineEdit: (
    nodeId: string,
    meta: XmindNodeMeta,
    screenRect: Rect
  ) => void;
  inlineEdit: InlineEditState | null;
  onCommitInlineEdit: (value: string) => void;
  onCancelInlineEdit: () => void;
  quickActions: QuickActionSpec[];
  deleteConfirmHint: string | null;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const floatingBarRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLTextAreaElement>(null);
  const inlineCancelledRef = useRef(false);
  const [inlineDraft, setInlineDraft] = useState("");
  const [dark, setDark] = useState(detectDarkMode);
  const [exporting, setExporting] = useState(false);

  const theme = useMemo(() => getMindMapTheme(dark), [dark]);
  const layout = useMemo(
    () => layoutMindMapTree(tree, expandOverrides),
    [tree, expandOverrides]
  );

  // 持久视图状态（存 ref 以实现 60fps 零 React 重渲染拖拽缩放）
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const transformRef = useRef<ViewportTransform>({ x: 0, y: 0, scale: 1 });
  const hasFittedRef = useRef(false);
  const userInteractedRef = useRef(false);
  const prevFitKeyRef = useRef<string>("");
  const handledFocusTokenRef = useRef<number>(0);
  const anchorRef = useRef<{
    nodeId: string;
    screenX: number;
    screenY: number;
  } | null>(null);

  // 悬停与拖拽状态
  const hoverStateRef = useRef<{
    nodeId: string | null;
    expandNodeId: string | null;
  }>({ nodeId: null, expandNodeId: null });
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  // 最新值快照供 RAF / 事件回调读取
  const layoutRef = useRef(layout);
  const themeRef = useRef(theme);
  const selectedIdRef = useRef(selectedNode?.id ?? null);
  const highlightRef = useRef(highlightKeyword);
  const detailOpenRef = useRef(detailOpen);
  const inlineEditRef = useRef(inlineEdit);
  const onNodeSelectRef = useRef(onNodeSelect);
  const onToggleExpandRef = useRef(onToggleExpand);
  const onStartInlineEditRef = useRef(onStartInlineEdit);
  const onCancelInlineEditRef = useRef(onCancelInlineEdit);

  layoutRef.current = layout;
  themeRef.current = theme;
  selectedIdRef.current = selectedNode?.id ?? null;
  highlightRef.current = highlightKeyword;
  detailOpenRef.current = detailOpen;
  inlineEditRef.current = inlineEdit;
  onNodeSelectRef.current = onNodeSelect;
  onToggleExpandRef.current = onToggleExpand;
  onStartInlineEditRef.current = onStartInlineEdit;
  onCancelInlineEditRef.current = onCancelInlineEdit;

  const rafIdRef = useRef<number>(0);

  // 直接通过 DOM transform 同步选中节点的悬浮操作条，拖拽缩放零 React 重渲染
  const syncFloatingBarPosition = useCallback(() => {
    const bar = floatingBarRef.current;
    if (!bar) return;
    const selId = selectedIdRef.current;
    if (!selId || inlineEditRef.current) {
      bar.style.opacity = "0";
      bar.style.pointerEvents = "none";
      return;
    }
    const node = layoutRef.current.nodeById.get(selId);
    const { w: cw, h: ch } = sizeRef.current;
    if (!node || cw <= 0 || ch <= 0) {
      bar.style.opacity = "0";
      bar.style.pointerEvents = "none";
      return;
    }
    const rect = worldRectToScreenRect(
      { x: node.x, y: node.y, w: node.w, h: node.h },
      transformRef.current
    );
    // 节点完全滚出画布可视区时隐藏
    if (
      rect.x + rect.w < 0 ||
      rect.x > cw ||
      rect.y + rect.h < 0 ||
      rect.y > ch
    ) {
      bar.style.opacity = "0";
      bar.style.pointerEvents = "none";
      return;
    }
    const barW = bar.offsetWidth || 200;
    const barH = bar.offsetHeight || 30;
    const rightBound = detailOpenRef.current ? Math.max(180, cw - 396) : cw - 12;
    const rawLeft = rect.x;
    const left = Math.max(10, Math.min(rawLeft, Math.max(10, rightBound - barW)));
    const top =
      rect.y - barH - 8 >= 8
        ? rect.y - barH - 8
        : Math.min(ch - barH - 48, rect.y + rect.h + 8);
    bar.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    bar.style.opacity = "1";
    bar.style.pointerEvents = "auto";
  }, []);

  const drawNow = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderMindMapCanvas(
      ctx,
      w,
      h,
      dpr,
      layoutRef.current,
      transformRef.current,
      themeRef.current,
      {
        selectedNodeId: selectedIdRef.current,
        hoveredNodeId: hoverStateRef.current.nodeId,
        hoveredExpandNodeId: hoverStateRef.current.expandNodeId,
        highlightKeyword: highlightRef.current,
      }
    );
    syncFloatingBarPosition();
  }, [syncFloatingBarPosition]);

  const scheduleDraw = useCallback(() => {
    if (rafIdRef.current) return;
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = 0;
      drawNow();
    });
  }, [drawNow]);

  // 行内编辑初始化与自动全选
  useEffect(() => {
    if (!inlineEdit) return;
    inlineCancelledRef.current = false;
    setInlineDraft(inlineEdit.initialText);
    const frame = window.requestAnimationFrame(() => {
      inlineInputRef.current?.focus();
      inlineInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [inlineEdit]);

  // 监听明暗主题切换
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncTheme = () => setDark(detectDarkMode());
    media.addEventListener("change", syncTheme);
    const classObserver = new MutationObserver(syncTheme);
    classObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => {
      media.removeEventListener("change", syncTheme);
      classObserver.disconnect();
    };
  }, []);

  // 监听容器尺寸变化
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleResize = (nextW: number, nextH: number) => {
      if (nextW <= 0 || nextH <= 0) return;
      const prev = sizeRef.current;
      if (prev.w === nextW && prev.h === nextH) return;
      sizeRef.current = { w: nextW, h: nextH };

      if (!hasFittedRef.current || !userInteractedRef.current) {
        transformRef.current = computeFitTransform(
          layoutRef.current,
          nextW,
          nextH,
          36
        );
        hasFittedRef.current = true;
      } else if (prev.w > 0 && prev.h > 0) {
        transformRef.current = {
          scale: transformRef.current.scale,
          x: transformRef.current.x + (nextW - prev.w) / 2,
          y: transformRef.current.y + (nextH - prev.h) / 2,
        };
      }
      scheduleDraw();
    };

    handleResize(container.clientWidth, container.clientHeight);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const w = entry ? Math.round(entry.contentRect.width) : container.clientWidth;
      const h = entry ? Math.round(entry.contentRect.height) : container.clientHeight;
      handleResize(w, h);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, [scheduleDraw]);

  // 布局更新时的视口策略：
  // 1) 若有新增/定位请求 -> 聚焦该节点（并可自动弹出原位编辑框）
  // 2) 若有单节点折叠锚点 -> 保持原屏幕坐标不跳动
  // 3) 仅在筛选/分组/层级/套件切换（fitTriggerKey 改变）时重置全景适配；纯编辑不打断当前视野
  useLayoutEffect(() => {
    const { w, h } = sizeRef.current;
    const fitKeyChanged = prevFitKeyRef.current !== fitTriggerKey;
    prevFitKeyRef.current = fitTriggerKey;

    if (w <= 0 || h <= 0) return;

    if (focusRequest && focusRequest.token !== handledFocusTokenRef.current) {
      const targetNode = layout.nodeById.get(focusRequest.nodeId);
      if (targetNode) {
        handledFocusTokenRef.current = focusRequest.token;
        const rightInset = detailOpenRef.current ? 388 : 0;
        transformRef.current = computeFocusNodeTransform(
          targetNode,
          transformRef.current,
          w,
          h,
          rightInset
        );
        hasFittedRef.current = true;
        userInteractedRef.current = true;
        drawNow();
        if (focusRequest.startInlineEdit) {
          const rect = worldRectToScreenRect(
            {
              x: targetNode.x,
              y: targetNode.y,
              w: targetNode.w,
              h: targetNode.h,
            },
            transformRef.current
          );
          onStartInlineEditRef.current(
            targetNode.id,
            targetNode.source.data.meta,
            rect
          );
        }
        return;
      }
    }

    if (anchorRef.current) {
      const anchor = anchorRef.current;
      anchorRef.current = null;
      const nextNode = layout.nodeById.get(anchor.nodeId);
      if (nextNode) {
        const t = transformRef.current;
        transformRef.current = {
          scale: t.scale,
          x: anchor.screenX - nextNode.x * t.scale,
          y: anchor.screenY - (nextNode.y + nextNode.h / 2) * t.scale,
        };
      }
    } else if (!hasFittedRef.current || fitKeyChanged) {
      transformRef.current = computeFitTransform(layout, w, h, 36);
      hasFittedRef.current = true;
      userInteractedRef.current = false;
    }

    drawNow();
  }, [layout, fitTriggerKey, focusRequest, drawNow]);

  // 主题、选中态、操作条内容或高亮关键词变化时同步重绘与定位
  useEffect(() => {
    scheduleDraw();
  }, [
    theme,
    selectedNode,
    highlightKeyword,
    detailOpen,
    inlineEdit,
    quickActions,
    deleteConfirmHint,
    scheduleDraw,
  ]);

  // 滚轮围绕鼠标指针平滑缩放
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (inlineEditRef.current) {
        onCancelInlineEditRef.current();
      }
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const prev = transformRef.current;
      const clampedDelta = Math.max(-180, Math.min(180, event.deltaY));
      const factor = Math.exp(-clampedDelta * 0.0016);
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev.scale * factor));
      if (nextScale === prev.scale) return;
      const ratio = nextScale / prev.scale;
      transformRef.current = {
        scale: nextScale,
        x: localX - (localX - prev.x) * ratio,
        y: localY - (localY - prev.y) * ratio,
      };
      userInteractedRef.current = true;
      scheduleDraw();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [scheduleDraw]);

  const zoomAtCenter = useCallback(
    (factor: number) => {
      const { w, h } = sizeRef.current;
      if (w <= 0 || h <= 0) return;
      const prev = transformRef.current;
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev.scale * factor));
      if (nextScale === prev.scale) return;
      const cx = w / 2;
      const cy = h / 2;
      const ratio = nextScale / prev.scale;
      transformRef.current = {
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
      userInteractedRef.current = true;
      scheduleDraw();
    },
    [scheduleDraw]
  );

  const fitView = useCallback(() => {
    const { w, h } = sizeRef.current;
    if (w <= 0 || h <= 0) return;
    transformRef.current = computeFitTransform(layoutRef.current, w, h, 36);
    hasFittedRef.current = true;
    userInteractedRef.current = false;
    scheduleDraw();
  }, [scheduleDraw]);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.button !== 0) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.setPointerCapture(event.pointerId);
      dragRef.current = {
        active: true,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
      };
      canvas.style.cursor = "grabbing";
    },
    []
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const drag = dragRef.current;
      if (drag.active) {
        const dx = event.clientX - drag.lastX;
        const dy = event.clientY - drag.lastY;
        drag.lastX = event.clientX;
        drag.lastY = event.clientY;
        if (
          !drag.moved &&
          Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4
        ) {
          drag.moved = true;
        }
        if (drag.moved) {
          transformRef.current = {
            ...transformRef.current,
            x: transformRef.current.x + dx,
            y: transformRef.current.y + dy,
          };
          userInteractedRef.current = true;
          scheduleDraw();
        }
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const hit = hitTestMindMap(
        layoutRef.current,
        transformRef.current,
        localX,
        localY
      );

      const nextNodeId = hit?.kind === "node" ? hit.node.id : null;
      const nextExpandNodeId = hit?.kind === "expand" ? hit.node.id : null;

      const prevHover = hoverStateRef.current;
      if (
        prevHover.nodeId !== nextNodeId ||
        prevHover.expandNodeId !== nextExpandNodeId
      ) {
        hoverStateRef.current = {
          nodeId: nextNodeId,
          expandNodeId: nextExpandNodeId,
        };
        scheduleDraw();
      }

      canvas.style.cursor = hit ? "pointer" : "grab";
    },
    [scheduleDraw]
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      const drag = dragRef.current;
      if (!drag.active) return;
      const wasMoved = drag.moved;
      drag.active = false;
      drag.moved = false;
      if (canvas && canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      if (canvas) canvas.style.cursor = "grab";

      if (wasMoved || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const hit = hitTestMindMap(
        layoutRef.current,
        transformRef.current,
        localX,
        localY
      );

      if (!hit) {
        onNodeSelectRef.current(null, null);
        return;
      }

      if (hit.kind === "expand") {
        const t = transformRef.current;
        anchorRef.current = {
          nodeId: hit.node.id,
          screenX: hit.node.x * t.scale + t.x,
          screenY: (hit.node.y + hit.node.h / 2) * t.scale + t.y,
        };
        onToggleExpandRef.current(hit.node.id, !hit.node.expanded);
        return;
      }

      onNodeSelectRef.current(hit.node.id, hit.node.source.data.meta);
    },
    []
  );

  const handleDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const hit = hitTestMindMap(
        layoutRef.current,
        transformRef.current,
        localX,
        localY
      );
      if (!hit || hit.kind !== "node") return;
      if (!isInlineEditableNode(hit.node.source.data.meta)) return;
      const screenRect = worldRectToScreenRect(
        { x: hit.node.x, y: hit.node.y, w: hit.node.w, h: hit.node.h },
        transformRef.current
      );
      onNodeSelectRef.current(hit.node.id, hit.node.source.data.meta);
      onStartInlineEditRef.current(
        hit.node.id,
        hit.node.source.data.meta,
        screenRect
      );
    },
    []
  );

  const handlePointerLeave = useCallback(() => {
    const prev = hoverStateRef.current;
    if (prev.nodeId || prev.expandNodeId) {
      hoverStateRef.current = {
        nodeId: null,
        expandNodeId: null,
      };
      scheduleDraw();
    }
  }, [scheduleDraw]);

  const exportPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const result = await exportMindMapPng(
        layoutRef.current,
        themeRef.current,
        `${title}-测试套件脑图`
      );
      if (result.ok) {
        toast.success(
          result.scaledDown
            ? "脑图 PNG 已导出（节点较多，已自动适配分辨率）"
            : "脑图 PNG 已导出"
        );
      } else {
        toast.error("PNG 导出失败，请重试");
      }
    } catch (error) {
      console.error("Failed to export XMind PNG:", error);
      toast.error("PNG 导出失败，请重试");
    } finally {
      setExporting(false);
    }
  };

  // 计算原位行内输入框的屏幕边界，防溢出画布
  const inlineBoxStyle = useMemo(() => {
    if (!inlineEdit) return undefined;
    const { w: cw, h: ch } = sizeRef.current;
    const width = Math.max(
      220,
      Math.min(380, Math.max(inlineEdit.screenRect.w + 32, 240), cw - 24)
    );
    const height = Math.max(54, Math.min(120, inlineEdit.screenRect.h + 22));
    const left = Math.max(
      12,
      Math.min(inlineEdit.screenRect.x, Math.max(12, cw - width - 12))
    );
    const top = Math.max(
      12,
      Math.min(inlineEdit.screenRect.y, Math.max(12, ch - height - 56))
    );
    return { left, top, width, minHeight: height };
  }, [inlineEdit]);

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-0 w-full select-none overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        style={{ cursor: "grab" }}
        aria-label={`${title}测试用例脑图画布`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
      />

      {/* 选中节点上下文悬浮快捷操作条（随画布 60fps 贴合节点，零 React 重渲染） */}
      <div
        ref={floatingBarRef}
        style={{ opacity: 0, pointerEvents: "none" }}
        onPointerDown={(event) => event.stopPropagation()}
        className="absolute left-0 top-0 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-popover/95 p-1 text-popover-foreground shadow-lg backdrop-blur-sm transition-opacity duration-75"
      >
        {deleteConfirmHint ? (
          <div className="flex items-center gap-1.5 px-1 text-[11px]">
            <span className="text-destructive">{deleteConfirmHint}</span>
            <button
              type="button"
              onClick={onCancelDelete}
              className="rounded border border-border bg-card px-1.5 py-0.5 text-foreground hover:bg-accent"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onConfirmDelete}
              className="rounded bg-destructive px-1.5 py-0.5 font-medium text-destructive-foreground hover:opacity-90"
            >
              确认
            </button>
          </div>
        ) : (
          quickActions.map((action) => (
            <button
              key={action.id}
              type="button"
              title={action.title ?? action.label}
              onClick={action.onClick}
              className={cn(
                "inline-flex h-6 items-center gap-1 whitespace-nowrap rounded px-1.5 text-[11px] font-medium transition-colors",
                action.danger
                  ? "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  : "text-foreground hover:bg-accent"
              )}
            >
              <QuickActionIcon icon={action.icon} />
              {action.label}
            </button>
          ))
        )}
      </div>

      {/* 双击 / F2 原位行内编辑框 */}
      {inlineEdit && inlineBoxStyle && (
        <div
          style={inlineBoxStyle}
          onPointerDown={(event) => event.stopPropagation()}
          className="absolute z-30 flex flex-col overflow-hidden rounded-lg border-2 border-primary bg-popover shadow-xl"
        >
          <textarea
            ref={inlineInputRef}
            rows={2}
            value={inlineDraft}
            onChange={(event) => setInlineDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                onCommitInlineEdit(inlineDraft);
              } else if (event.key === "Escape") {
                event.preventDefault();
                inlineCancelledRef.current = true;
                onCancelInlineEdit();
              }
            }}
            onBlur={() => {
              if (inlineCancelledRef.current) {
                inlineCancelledRef.current = false;
                return;
              }
              onCommitInlineEdit(inlineDraft);
            }}
            className="w-full flex-1 resize-none bg-transparent px-2.5 py-1.5 text-xs leading-5 text-foreground outline-none"
          />
          <div className="flex items-center justify-between border-t border-border/60 bg-muted/40 px-2 py-0.5 text-[10px] text-muted-foreground">
            <span>Enter 保存 · Esc 取消</span>
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                onCommitInlineEdit(inlineDraft);
              }}
              className="font-medium text-primary hover:underline"
            >
              确定
            </button>
          </div>
        </div>
      )}

      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1 rounded-lg border border-border bg-card/95 p-1 shadow-sm backdrop-blur">
        <button
          type="button"
          title="缩小"
          aria-label="缩小脑图"
          className="flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-accent"
          onClick={() => zoomAtCenter(1 / 1.2)}
        >
          <ZoomOut size={14} />
        </button>
        <button
          type="button"
          title="放大"
          aria-label="放大脑图"
          className="flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-accent"
          onClick={() => zoomAtCenter(1.2)}
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          title="居中适配"
          aria-label="居中适配脑图"
          className="flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-accent"
          onClick={fitView}
        >
          <Focus size={14} />
        </button>
        <button
          type="button"
          title="导出 PNG"
          aria-label="导出脑图 PNG"
          disabled={exporting}
          className="flex h-7 items-center gap-1 rounded px-2 text-[11px] text-foreground hover:bg-accent disabled:opacity-50"
          onClick={exportPng}
        >
          <Download size={13} />
          PNG
        </button>
      </div>
    </div>
  );
}

export default function TestCaseXmindView({
  suite,
  filteredCases,
  query,
  highlightQuery,
  priorityFilter,
  categoryFilter,
  onQueryChange,
  onPriorityFilterChange,
  onCategoryFilterChange,
  onSuiteChange,
  saveStatus = "idle",
  saveError = null,
  onSaveNow,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
}: {
  suite: TestSuite;
  filteredCases: GeneratedTestCase[];
  query: string;
  highlightQuery?: string;
  priorityFilter: string;
  categoryFilter: string;
  onQueryChange: (value: string) => void;
  onPriorityFilterChange: (value: string) => void;
  onCategoryFilterChange: (value: string) => void;
  onSuiteChange: (nextSuite: TestSuite) => void;
  saveStatus?: SuiteSaveStatus;
  saveError?: string | null;
  onSaveNow?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}) {
  const [groupBy, setGroupBy] = useState<XmindGroupBy>("point");
  const [expandLevel, setExpandLevel] = useState<XmindExpandLevel>(2);
  const [includeQuestions, setIncludeQuestions] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [selectedNode, setSelectedNode] = useState<SelectedNodeState | null>(null);
  const [drawerEditing, setDrawerEditing] = useState(false);
  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [confirmDeletePointId, setConfirmDeletePointId] = useState<string | null>(
    null
  );
  const [expandOverrides, setExpandOverrides] = useState<Map<string, boolean>>(
    () => new Map()
  );
  const focusTokenRef = useRef(0);

  const effectiveQuery = highlightQuery ?? query;
  const isFiltered =
    effectiveQuery.trim().length > 0 ||
    priorityFilter !== "all" ||
    categoryFilter !== "all";

  // O(1) 节点索引
  const caseById = useMemo(() => {
    const map = new Map<string, GeneratedTestCase>();
    for (let i = 0; i < suite.cases.length; i++) {
      map.set(suite.cases[i].id, suite.cases[i]);
    }
    return map;
  }, [suite]);

  const pointById = useMemo(() => {
    const map = new Map<string, GeneratedTestPoint>();
    for (let i = 0; i < suite.points.length; i++) {
      map.set(suite.points[i].id, suite.points[i]);
    }
    return map;
  }, [suite]);

  const caseCountByPoint = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < suite.cases.length; i++) {
      const pid = suite.cases[i].point_id;
      map.set(pid, (map.get(pid) ?? 0) + 1);
    }
    return map;
  }, [suite]);

  // 切换套件时重置局部状态
  useEffect(() => {
    setExpandOverrides(new Map());
    setSelectedNode(null);
    setDrawerEditing(false);
    setInlineEdit(null);
    setConfirmDeletePointId(null);
  }, [suite.suite_id]);

  const tree = useMemo(
    () =>
      buildXmindTree(suite, filteredCases, {
        groupBy,
        expandLevel,
        includeQuestions,
        showEmptyPoints: !isFiltered,
      }),
    [suite, filteredCases, groupBy, expandLevel, includeQuestions, isFiltered]
  );

  const fitTriggerKey = `${suite.suite_id}|${groupBy}|${expandLevel}|${includeQuestions}|${priorityFilter}|${categoryFilter}|${effectiveQuery}`;

  const ensureExpanded = useCallback((nodeIds: string[]) => {
    if (nodeIds.length === 0) return;
    setExpandOverrides((prev) => {
      const next = new Map(prev);
      for (const id of nodeIds) {
        next.set(id, true);
      }
      return next;
    });
  }, []);

  const requestFocus = useCallback(
    (nodeId: string, startInlineEdit = false) => {
      focusTokenRef.current += 1;
      setFocusRequest({
        nodeId,
        token: focusTokenRef.current,
        startInlineEdit,
      });
    },
    []
  );

  const clearBlockingSearchForNewCase = useCallback(() => {
    if (query.trim().length > 0) {
      onQueryChange("");
      toast.info("已清空搜索词以显示新增用例");
    }
  }, [query, onQueryChange]);

  const handleGroupByChange = useCallback((value: XmindGroupBy) => {
    setGroupBy(value);
    setExpandOverrides(new Map());
    setSelectedNode(null);
    setDrawerEditing(false);
    setInlineEdit(null);
    setConfirmDeletePointId(null);
  }, []);

  const handleExpandLevelChange = useCallback((value: XmindExpandLevel) => {
    setExpandLevel(value);
    setExpandOverrides(new Map());
  }, []);

  const handleToggleExpand = useCallback(
    (nodeId: string, nextExpanded: boolean) => {
      setExpandOverrides((prev) => {
        const next = new Map(prev);
        next.set(nodeId, nextExpanded);
        return next;
      });
    },
    []
  );

  const handleNodeSelect = useCallback(
    (nodeId: string | null, meta: XmindNodeMeta | null) => {
      setConfirmDeletePointId(null);
      if (nodeId && meta) {
        setSelectedNode((prev) => {
          if (prev?.id !== nodeId) {
            setDrawerEditing(false);
          }
          return { id: nodeId, meta };
        });
      } else {
        setSelectedNode(null);
        setDrawerEditing(false);
      }
    },
    []
  );

  const handleStartInlineEdit = useCallback(
    (nodeId: string, meta: XmindNodeMeta, screenRect: Rect) => {
      const text = getEditableNodeText(suite, meta);
      if (text === null) return;
      setDrawerEditing(false);
      setConfirmDeletePointId(null);
      setInlineEdit({
        nodeId,
        meta,
        initialText: text,
        screenRect,
      });
    },
    [suite]
  );

  const handleCommitInlineEdit = useCallback(
    (rawValue: string) => {
      if (!inlineEdit) return;
      const nextSuite = applyInlineNodeEdit(suite, inlineEdit.meta, rawValue);
      setInlineEdit(null);
      if (nextSuite !== suite) {
        onSuiteChange(nextSuite);
      }
    },
    [inlineEdit, suite, onSuiteChange]
  );

  const handleCancelInlineEdit = useCallback(() => {
    setInlineEdit(null);
  }, []);

  // ---------- 编辑动作 ----------

  const handleAddPoint = useCallback(
    (afterPointId?: string) => {
      if (groupBy !== "point") {
        setGroupBy("point");
      }
      clearBlockingSearchForNewCase();
      if (priorityFilter !== "all") onPriorityFilterChange("all");
      if (categoryFilter !== "all") onCategoryFilterChange("all");
      const { suite: nextSuite, point } = addTestPoint(suite, { afterPointId });
      const nodeId = `point:${point.id}`;
      onSuiteChange(nextSuite);
      ensureExpanded([`root:${suite.suite_id}`]);
      setSelectedNode({
        id: nodeId,
        meta: { nodeType: "point", pointId: point.id },
      });
      setDrawerEditing(false);
      requestFocus(nodeId, true);
    },
    [
      groupBy,
      clearBlockingSearchForNewCase,
      priorityFilter,
      categoryFilter,
      onPriorityFilterChange,
      onCategoryFilterChange,
      suite,
      onSuiteChange,
      ensureExpanded,
      requestFocus,
    ]
  );

  const handleAddCase = useCallback(
    (options?: {
      pointId?: string;
      afterCaseId?: string;
      priority?: Priority;
      category?: CaseCategory;
      openDrawerEditor?: boolean;
      inlineEdit?: boolean;
    }) => {
      clearBlockingSearchForNewCase();
      const presetPriority =
        options?.priority ??
        (priorityFilter !== "all" ? (priorityFilter as Priority) : undefined);
      const presetCategory =
        options?.category ??
        (categoryFilter !== "all" ? (categoryFilter as CaseCategory) : undefined);

      const { suite: nextSuite, testCase } = addTestCase(suite, {
        pointId: options?.pointId,
        afterCaseId: options?.afterCaseId,
        priority: presetPriority,
        category: presetCategory,
      });

      const nodeId = `case:${testCase.id}`;
      const parentsToExpand = [`root:${suite.suite_id}`];
      if (groupBy === "point") {
        parentsToExpand.push(`point:${testCase.point_id}`);
      } else if (groupBy === "priority") {
        parentsToExpand.push(`group:priority:${testCase.priority}`);
      } else {
        parentsToExpand.push(`group:category:${testCase.category}`);
      }
      onSuiteChange(nextSuite);
      ensureExpanded(parentsToExpand);
      setSelectedNode({
        id: nodeId,
        meta: {
          nodeType: "case",
          caseId: testCase.id,
          pointId: testCase.point_id,
        },
      });
      setDrawerEditing(Boolean(options?.openDrawerEditor));
      requestFocus(nodeId, Boolean(options?.inlineEdit));
    },
    [
      clearBlockingSearchForNewCase,
      priorityFilter,
      categoryFilter,
      suite,
      groupBy,
      onSuiteChange,
      ensureExpanded,
      requestFocus,
    ]
  );

  const handleDuplicateCase = useCallback(
    (caseId: string) => {
      const duplicated = duplicateTestCase(suite, caseId);
      if (!duplicated) return;
      const { suite: nextSuite, testCase } = duplicated;
      const nodeId = `case:${testCase.id}`;
      onSuiteChange(nextSuite);
      ensureExpanded([
        `root:${suite.suite_id}`,
        `point:${testCase.point_id}`,
        `group:priority:${testCase.priority}`,
        `group:category:${testCase.category}`,
      ]);
      setSelectedNode({
        id: nodeId,
        meta: {
          nodeType: "case",
          caseId: testCase.id,
          pointId: testCase.point_id,
        },
      });
      setDrawerEditing(true);
      requestFocus(nodeId, false);
      toast.success(`已复制为 ${testCase.id}`);
    },
    [suite, onSuiteChange, ensureExpanded, requestFocus]
  );

  const handleDeleteCase = useCallback(
    (caseId: string) => {
      const nextSuite = deleteTestCase(suite, caseId);
      if (nextSuite === suite) return;
      onSuiteChange(nextSuite);
      setSelectedNode(null);
      setDrawerEditing(false);
      setInlineEdit(null);
      toast.success(`已删除用例 ${caseId}（Ctrl+Z 可撤销）`);
    },
    [suite, onSuiteChange]
  );

  const handleDeletePoint = useCallback(
    (pointId: string) => {
      const nextSuite = deleteTestPoint(suite, pointId);
      if (nextSuite === suite) return;
      onSuiteChange(nextSuite);
      setSelectedNode(null);
      setDrawerEditing(false);
      setInlineEdit(null);
      setConfirmDeletePointId(null);
      toast.success(`已删除测试点 ${pointId}（Ctrl+Z 可撤销）`);
    },
    [suite, onSuiteChange]
  );

  const handleAddStep = useCallback(
    (caseId: string, afterStepIndex?: number) => {
      const added = addCaseStep(suite, caseId, afterStepIndex);
      if (!added) {
        toast.error("单条用例最多包含 20 个步骤");
        return;
      }
      const targetCase = caseById.get(caseId);
      const stepNodeId = `step:${caseId}:${added.stepIndex}`;
      onSuiteChange(added.suite);
      ensureExpanded([
        `root:${suite.suite_id}`,
        ...(targetCase ? [`point:${targetCase.point_id}`] : []),
        `case:${caseId}`,
        stepNodeId,
      ]);
      setSelectedNode({
        id: stepNodeId,
        meta: {
          nodeType: "step",
          caseId,
          pointId: targetCase?.point_id,
          stepIndex: added.stepIndex,
        },
      });
      setDrawerEditing(false);
      requestFocus(stepNodeId, true);
    },
    [suite, caseById, onSuiteChange, ensureExpanded, requestFocus]
  );

  const handleDeleteStep = useCallback(
    (caseId: string, stepIndex: number) => {
      const nextSuite = deleteCaseStep(suite, caseId, stepIndex);
      if (!nextSuite) {
        toast.error("测试用例至少需要保留 1 条步骤");
        return;
      }
      const targetCase = caseById.get(caseId);
      onSuiteChange(nextSuite);
      setSelectedNode({
        id: `case:${caseId}`,
        meta: { nodeType: "case", caseId, pointId: targetCase?.point_id },
      });
      setInlineEdit(null);
    },
    [suite, caseById, onSuiteChange]
  );

  const handleAddQuestion = useCallback(
    (afterIndex?: number) => {
      setIncludeQuestions(true);
      const added = addOpenQuestion(suite, undefined, afterIndex);
      const qNodeId = `question:${added.questionIndex}`;
      onSuiteChange(added.suite);
      ensureExpanded([`root:${suite.suite_id}`, "group:questions"]);
      setSelectedNode({
        id: qNodeId,
        meta: { nodeType: "questions", questionIndex: added.questionIndex },
      });
      setDrawerEditing(false);
      requestFocus(qNodeId, true);
    },
    [suite, onSuiteChange, ensureExpanded, requestFocus]
  );

  const handleDeleteQuestion = useCallback(
    (index: number) => {
      const nextSuite = deleteOpenQuestion(suite, index);
      if (nextSuite === suite) return;
      onSuiteChange(nextSuite);
      setSelectedNode(null);
      setInlineEdit(null);
    },
    [suite, onSuiteChange]
  );

  const handleSaveCaseFromDrawer = useCallback(
    (
      caseId: string,
      patch: {
        point_id: string;
        title: string;
        priority: Priority;
        category: CaseCategory;
        preconditions: string[];
        test_data: string[];
        steps: TestStep[];
        assumptions: string[];
      }
    ) => {
      const nextSuite = updateTestCase(suite, caseId, patch);
      onSuiteChange(nextSuite);
      setSelectedNode({
        id: `case:${caseId}`,
        meta: { nodeType: "case", caseId, pointId: patch.point_id },
      });
    },
    [suite, onSuiteChange]
  );

  const handleSavePointFromDrawer = useCallback(
    (
      pointId: string,
      patch: {
        title: string;
        business_rule: string;
        scenario: string;
        source_excerpt: string;
      }
    ) => {
      const nextSuite = updateTestPoint(suite, pointId, patch);
      onSuiteChange(nextSuite);
    },
    [suite, onSuiteChange]
  );

  // ---------- 快捷键支持（Tab/Enter/F2/Delete/Ctrl+Z/Ctrl+Y/Ctrl+S/Esc） ----------
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;

      // Ctrl/Cmd + S 立即保存
      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        onSaveNow?.();
        return;
      }

      if (inlineEdit || isEditableTarget(event.target)) {
        return;
      }

      // 撤销 / 重做
      if (mod && event.key.toLowerCase() === "z" && !event.shiftKey) {
        if (canUndo && onUndo) {
          event.preventDefault();
          onUndo();
        }
        return;
      }
      if (
        (mod && event.key.toLowerCase() === "y") ||
        (mod && event.shiftKey && event.key.toLowerCase() === "z")
      ) {
        if (canRedo && onRedo) {
          event.preventDefault();
          onRedo();
        }
        return;
      }

      if (event.key === "Escape") {
        if (confirmDeletePointId) {
          setConfirmDeletePointId(null);
          return;
        }
        if (drawerEditing) {
          setDrawerEditing(false);
          return;
        }
        if (fullscreen) {
          setFullscreen(false);
          return;
        }
        if (selectedNode) {
          setSelectedNode(null);
        }
        return;
      }

      if (!selectedNode) return;
      const meta = selectedNode.meta;

      if (event.key === "F2" && isInlineEditableNode(meta)) {
        event.preventDefault();
        requestFocus(selectedNode.id, true);
        return;
      }

      if (event.key === "Tab") {
        event.preventDefault();
        if (meta.nodeType === "root") {
          handleAddPoint();
        } else if (meta.nodeType === "point" && meta.pointId) {
          handleAddCase({ pointId: meta.pointId, inlineEdit: true });
        } else if (meta.nodeType === "group") {
          handleAddCase({
            priority:
              meta.groupKind === "priority"
                ? (meta.groupValue as Priority)
                : undefined,
            category:
              meta.groupKind === "category"
                ? (meta.groupValue as CaseCategory)
                : undefined,
            inlineEdit: true,
          });
        } else if (meta.nodeType === "case" && meta.caseId) {
          handleAddStep(meta.caseId);
        } else if (
          meta.nodeType === "questions" &&
          meta.questionIndex === undefined
        ) {
          handleAddQuestion();
        }
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        if (meta.nodeType === "point" && meta.pointId) {
          handleAddPoint(meta.pointId);
        } else if (meta.nodeType === "case" && meta.caseId) {
          const current = caseById.get(meta.caseId);
          handleAddCase({
            pointId: current?.point_id,
            afterCaseId: meta.caseId,
            priority: current?.priority,
            category: current?.category as CaseCategory | undefined,
            inlineEdit: true,
          });
        } else if (
          (meta.nodeType === "step" || meta.nodeType === "expected") &&
          meta.caseId
        ) {
          handleAddStep(meta.caseId, meta.stepIndex);
        } else if (
          meta.nodeType === "questions" &&
          meta.questionIndex !== undefined
        ) {
          handleAddQuestion(meta.questionIndex);
        }
        return;
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        if (meta.nodeType === "point" && meta.pointId) {
          const linked = caseCountByPoint.get(meta.pointId) ?? 0;
          if (linked > 0) {
            setConfirmDeletePointId(meta.pointId);
          } else {
            handleDeletePoint(meta.pointId);
          }
        } else if (meta.nodeType === "case" && meta.caseId) {
          handleDeleteCase(meta.caseId);
        } else if (
          meta.nodeType === "step" &&
          meta.caseId &&
          meta.stepIndex !== undefined
        ) {
          handleDeleteStep(meta.caseId, meta.stepIndex);
        } else if (
          meta.nodeType === "questions" &&
          meta.questionIndex !== undefined
        ) {
          handleDeleteQuestion(meta.questionIndex);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    inlineEdit,
    onSaveNow,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    confirmDeletePointId,
    drawerEditing,
    fullscreen,
    selectedNode,
    caseById,
    caseCountByPoint,
    requestFocus,
    handleAddPoint,
    handleAddCase,
    handleAddStep,
    handleAddQuestion,
    handleDeletePoint,
    handleDeleteCase,
    handleDeleteStep,
    handleDeleteQuestion,
  ]);

  // ---------- 选中节点悬浮快捷操作按钮 ----------
  const quickActions = useMemo<QuickActionSpec[]>(() => {
    if (!selectedNode) return [];
    const meta = selectedNode.meta;

    if (meta.nodeType === "root") {
      return [
        {
          id: "add-point",
          label: "测试点",
          title: "新增测试点（Tab）",
          icon: "plus",
          onClick: () => handleAddPoint(),
        },
        {
          id: "add-question",
          label: "待澄清",
          title: "新增待澄清问题",
          icon: "plus",
          onClick: () => handleAddQuestion(),
        },
        {
          id: "rename-root",
          label: "改名",
          title: "编辑套件标题（双击 / F2）",
          icon: "edit",
          onClick: () => requestFocus(selectedNode.id, true),
        },
      ];
    }

    if (meta.nodeType === "point" && meta.pointId) {
      const pid = meta.pointId;
      return [
        {
          id: "add-case",
          label: "补用例",
          title: "在此测试点下补充用例（Tab）",
          icon: "plus",
          onClick: () =>
            handleAddCase({ pointId: pid, openDrawerEditor: true }),
        },
        {
          id: "add-sibling-point",
          label: "同级测试点",
          title: "新增同级测试点（Enter）",
          icon: "plus",
          onClick: () => handleAddPoint(pid),
        },
        {
          id: "edit-point",
          label: "编辑",
          title: "编辑测试点详情",
          icon: "edit",
          onClick: () => setDrawerEditing(true),
        },
        {
          id: "delete-point",
          label: "删除",
          title: "删除测试点（Delete）",
          icon: "delete",
          danger: true,
          onClick: () => {
            const linked = caseCountByPoint.get(pid) ?? 0;
            if (linked > 0) {
              setConfirmDeletePointId(pid);
            } else {
              handleDeletePoint(pid);
            }
          },
        },
      ];
    }

    if (meta.nodeType === "group") {
      return [
        {
          id: "add-group-case",
          label: "补用例",
          title: "按当前分组预设补充用例（Tab）",
          icon: "plus",
          onClick: () =>
            handleAddCase({
              priority:
                meta.groupKind === "priority"
                  ? (meta.groupValue as Priority)
                  : undefined,
              category:
                meta.groupKind === "category"
                  ? (meta.groupValue as CaseCategory)
                  : undefined,
              openDrawerEditor: true,
            }),
        },
      ];
    }

    if (meta.nodeType === "case" && meta.caseId) {
      const cid = meta.caseId;
      return [
        {
          id: "add-step",
          label: "步骤",
          title: "为用例新增步骤（Tab）",
          icon: "plus",
          onClick: () => handleAddStep(cid),
        },
        {
          id: "dup-case",
          label: "复制",
          title: "复制一条相似用例快速微调",
          icon: "copy",
          onClick: () => handleDuplicateCase(cid),
        },
        {
          id: "edit-case",
          label: "编辑",
          title: "在右侧编辑完整用例字段",
          icon: "edit",
          onClick: () => setDrawerEditing(true),
        },
        {
          id: "del-case",
          label: "删除",
          title: "删除此用例（Delete）",
          icon: "delete",
          danger: true,
          onClick: () => handleDeleteCase(cid),
        },
      ];
    }

    if (meta.nodeType === "step" && meta.caseId && meta.stepIndex !== undefined) {
      const cid = meta.caseId;
      const stepIdx = meta.stepIndex;
      const currentCase = caseById.get(cid);
      const actions: QuickActionSpec[] = [
        {
          id: "add-next-step",
          label: "下一步",
          title: "在下方插入步骤（Enter）",
          icon: "plus",
          onClick: () => handleAddStep(cid, stepIdx),
        },
        {
          id: "edit-step",
          label: "改操作",
          title: "编辑操作内容（双击 / F2）",
          icon: "edit",
          onClick: () => requestFocus(selectedNode.id, true),
        },
      ];
      if (currentCase && currentCase.steps.length > 1) {
        actions.push({
          id: "del-step",
          label: "删除",
          title: "删除此步骤（Delete）",
          icon: "delete",
          danger: true,
          onClick: () => handleDeleteStep(cid, stepIdx),
        });
      }
      return actions;
    }

    if (
      meta.nodeType === "expected" &&
      meta.caseId &&
      meta.stepIndex !== undefined
    ) {
      const cid = meta.caseId;
      const stepIdx = meta.stepIndex;
      return [
        {
          id: "edit-exp",
          label: "改预期",
          title: "编辑预期结果（双击 / F2）",
          icon: "edit",
          onClick: () => requestFocus(selectedNode.id, true),
        },
        {
          id: "add-next-step-exp",
          label: "下一步",
          title: "新增后续步骤（Enter）",
          icon: "plus",
          onClick: () => handleAddStep(cid, stepIdx),
        },
      ];
    }

    if (meta.nodeType === "questions") {
      if (meta.questionIndex === undefined) {
        return [
          {
            id: "add-q",
            label: "待澄清",
            title: "补充待澄清问题（Tab）",
            icon: "plus",
            onClick: () => handleAddQuestion(),
          },
        ];
      }
      const qIdx = meta.questionIndex;
      return [
        {
          id: "add-sibling-q",
          label: "加一条",
          title: "新增待澄清问题（Enter）",
          icon: "plus",
          onClick: () => handleAddQuestion(qIdx),
        },
        {
          id: "edit-q",
          label: "编辑",
          title: "编辑问题内容（双击 / F2）",
          icon: "edit",
          onClick: () => requestFocus(selectedNode.id, true),
        },
        {
          id: "del-q",
          label: "删除",
          title: "删除问题（Delete）",
          icon: "delete",
          danger: true,
          onClick: () => handleDeleteQuestion(qIdx),
        },
      ];
    }

    return [];
  }, [
    selectedNode,
    caseById,
    caseCountByPoint,
    handleAddPoint,
    handleAddCase,
    handleAddStep,
    handleDuplicateCase,
    handleDeleteCase,
    handleDeletePoint,
    handleDeleteStep,
    handleAddQuestion,
    handleDeleteQuestion,
    requestFocus,
  ]);

  const showDetailDrawer = Boolean(
    selectedNode &&
      (selectedNode.meta.nodeType === "case" ||
        selectedNode.meta.nodeType === "point")
  );

  const deleteConfirmHint = confirmDeletePointId
    ? `删除含 ${caseCountByPoint.get(confirmDeletePointId) ?? 0} 条用例？`
    : null;

  // 工具栏快速补充用例时的默认目标测试点
  const quickTargetPointId =
    selectedNode?.meta.pointId ??
    (selectedNode?.meta.caseId
      ? caseById.get(selectedNode.meta.caseId)?.point_id
      : undefined);

  return (
    <div className="relative h-full min-h-0">
      {fullscreen && (
        <div
          aria-hidden="true"
          onClick={() => setFullscreen(false)}
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]"
        />
      )}

      <div
        role={fullscreen ? "dialog" : undefined}
        aria-modal={fullscreen ? true : undefined}
        aria-label={fullscreen ? `${suite.title} - 测试用例脑图` : undefined}
        className={cn(
          "flex flex-col gap-2",
          fullscreen
            ? "fixed inset-4 z-50 rounded-xl border border-border bg-card p-4 shadow-2xl"
            : "relative h-full min-h-0"
        )}
      >
        {fullscreen && (
          <div className="flex shrink-0 items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              {suite.title} · 测试用例脑图
            </h3>
            <button
              type="button"
              aria-label="关闭全屏脑图"
              onClick={() => setFullscreen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X size={16} />
            </button>
          </div>
        )}

        <div className="shrink-0 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative min-w-[180px] flex-1">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder="搜索用例、测试点或步骤"
                aria-label="搜索脑图测试用例"
                className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
              />
            </div>
            {[
              {
                label: "按优先级筛选脑图",
                value: priorityFilter,
                onChange: onPriorityFilterChange,
                all: "全部优先级",
                options: PRIORITIES.map((value) => ({ value, label: value })),
              },
              {
                label: "按测试类型筛选脑图",
                value: categoryFilter,
                onChange: onCategoryFilterChange,
                all: "全部类型",
                options: CATEGORIES.map((value) => ({
                  value,
                  label: CATEGORY_LABELS[value],
                })),
              },
            ].map((filter) => (
              <div
                className="relative"
                key={filter.label}
              >
                <select
                  aria-label={filter.label}
                  value={filter.value}
                  onChange={(event) => filter.onChange(event.target.value)}
                  className="h-8 min-w-[7rem] appearance-none rounded-md border border-border bg-background bg-none py-0 pl-2.5 pr-8 text-xs leading-5 text-foreground outline-none focus:border-primary"
                >
                  <option value="all">{filter.all}</option>
                  {filter.options.map((option) => (
                    <option
                      key={option.value}
                      value={option.value}
                    >
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={13}
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
              </div>
            ))}
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {filteredCases.length} / {suite.cases.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <div className="flex items-center gap-1">
              <span className="mr-0.5 text-[11px] text-muted-foreground">分组</span>
              <div className="flex rounded-md border border-border bg-background p-0.5">
                {(
                  [
                    ["point", "按测试点"],
                    ["priority", "按优先级"],
                    ["category", "按类型"],
                  ] as Array<[XmindGroupBy, string]>
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => handleGroupByChange(value)}
                    aria-pressed={groupBy === value}
                    className={cn(
                      "h-6 rounded px-2 text-[11px] text-muted-foreground hover:text-foreground",
                      groupBy === value &&
                        "bg-primary text-primary-foreground hover:text-primary-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <span className="mr-0.5 text-[11px] text-muted-foreground">层级</span>
              <div className="flex rounded-md border border-border bg-background p-0.5">
                {(
                  [
                    [1, "1级", "展开到测试点或分组"],
                    [2, "2级", "展开到用例"],
                    [3, "3级", "展开到步骤"],
                    [4, "全展", "展开到预期结果"],
                  ] as Array<[XmindExpandLevel, string, string]>
                ).map(([value, label, btnTitle]) => (
                  <button
                    key={value}
                    type="button"
                    title={btnTitle}
                    onClick={() => handleExpandLevelChange(value)}
                    aria-pressed={expandLevel === value}
                    className={cn(
                      "h-6 rounded px-2 text-[11px] text-muted-foreground hover:text-foreground",
                      expandLevel === value &&
                        "bg-primary text-primary-foreground hover:text-primary-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              aria-pressed={includeQuestions}
              onClick={() => setIncludeQuestions((prev) => !prev)}
              className={cn(
                "h-7 rounded-md border border-border bg-card px-2 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground",
                includeQuestions && "border-amber-500/40 bg-amber-500/10 text-amber-700"
              )}
            >
              ⚠ 待澄清 {suite.open_questions.length}
            </button>

            {/* 快捷补充与撤销/重做/保存状态 */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="快速补充一条测试用例（自动归属当前选中测试点）"
                onClick={() =>
                  handleAddCase({
                    pointId: quickTargetPointId,
                    openDrawerEditor: true,
                  })
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 text-[11px] font-medium text-primary hover:bg-primary/15"
              >
                <Plus size={12} />
                补用例
              </button>
              <button
                type="button"
                title="新增测试点"
                onClick={() => handleAddPoint()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] text-foreground hover:bg-accent"
              >
                <Plus size={12} />
                测试点
              </button>
              <div className="flex rounded-md border border-border bg-background p-0.5">
                <button
                  type="button"
                  title="撤销（Ctrl+Z）"
                  aria-label="撤销脑图编辑"
                  disabled={!canUndo}
                  onClick={() => onUndo?.()}
                  className="flex h-6 w-6 items-center justify-center rounded text-foreground hover:bg-accent disabled:opacity-35"
                >
                  <Undo2 size={12} />
                </button>
                <button
                  type="button"
                  title="重做（Ctrl+Y）"
                  aria-label="重做脑图编辑"
                  disabled={!canRedo}
                  onClick={() => onRedo?.()}
                  className="flex h-6 w-6 items-center justify-center rounded text-foreground hover:bg-accent disabled:opacity-35"
                >
                  <Redo2 size={12} />
                </button>
              </div>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              {saveStatus === "saving" && (
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Loader2
                    size={11}
                    className="animate-spin"
                  />
                  保存中
                </span>
              )}
              {saveStatus === "dirty" && (
                <button
                  type="button"
                  onClick={() => onSaveNow?.()}
                  title="点击立即保存（Ctrl+S）"
                  className="inline-flex items-center gap-1 text-[11px] text-amber-600 hover:underline"
                >
                  待保存
                </button>
              )}
              {saveStatus === "saved" && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
                  <Check size={11} />
                  已保存
                </span>
              )}
              {saveStatus === "error" && (
                <button
                  type="button"
                  title={saveError ?? "保存失败，点击重试"}
                  onClick={() => onSaveNow?.()}
                  className="inline-flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive hover:bg-destructive/15"
                >
                  <AlertCircle size={11} />
                  保存失败·重试
                </button>
              )}

              <button
                type="button"
                onClick={() => setFullscreen((prev) => !prev)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] text-foreground hover:bg-accent"
              >
                {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                {fullscreen ? "退出全屏" : "全屏"}
              </button>
            </div>
          </div>
        </div>

        <div className="relative min-h-[280px] flex-1 overflow-hidden rounded-lg border border-border bg-background">
          <XmindCanvas
            tree={tree}
            title={suite.title}
            highlightKeyword={effectiveQuery}
            fitTriggerKey={fitTriggerKey}
            expandOverrides={expandOverrides}
            onToggleExpand={handleToggleExpand}
            selectedNode={selectedNode}
            onNodeSelect={handleNodeSelect}
            detailOpen={showDetailDrawer}
            focusRequest={focusRequest}
            onStartInlineEdit={handleStartInlineEdit}
            inlineEdit={inlineEdit}
            onCommitInlineEdit={handleCommitInlineEdit}
            onCancelInlineEdit={handleCancelInlineEdit}
            quickActions={quickActions}
            deleteConfirmHint={deleteConfirmHint}
            onConfirmDelete={() => {
              if (confirmDeletePointId) {
                handleDeletePoint(confirmDeletePointId);
              }
            }}
            onCancelDelete={() => setConfirmDeletePointId(null)}
          />
          {filteredCases.length === 0 && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground shadow-sm">
              没有匹配的测试用例
            </div>
          )}
          <div className="pointer-events-none absolute bottom-3 right-3 z-10 hidden rounded-md border border-border/70 bg-card/85 px-2 py-1 text-[10px] text-muted-foreground backdrop-blur sm:block">
            双击改字 · Tab 子节点 · Enter 同级 · Delete 删除
          </div>
          {showDetailDrawer && selectedNode && (
            <TestCaseDetailDrawer
              selection={selectedNode.meta}
              points={suite.points}
              caseById={caseById}
              pointById={pointById}
              caseCountByPoint={caseCountByPoint}
              editing={drawerEditing}
              onEditingChange={setDrawerEditing}
              onClose={() => {
                setDrawerEditing(false);
                setSelectedNode(null);
              }}
              onSaveCase={handleSaveCaseFromDrawer}
              onSavePoint={handleSavePointFromDrawer}
              onAddCaseUnderPoint={(pid) =>
                handleAddCase({ pointId: pid, openDrawerEditor: true })
              }
              onDuplicateCase={handleDuplicateCase}
              onDeleteCase={handleDeleteCase}
              onDeletePoint={handleDeletePoint}
            />
          )}
        </div>
      </div>
    </div>
  );
}
