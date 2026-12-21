import type { XmindTag, XmindTreeNode } from "@/app/utils/xmindTransform";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewportTransform {
  x: number;
  y: number;
  scale: number;
}

export interface MindMapTheme {
  dark: boolean;
  background: string;
  dotColor: string;
  lineColor: string;
  rootFill: string;
  rootText: string;
  secondFill: string;
  secondText: string;
  secondBorder: string;
  nodeFill: string;
  nodeText: string;
  nodeBorder: string;
  questionFill: string;
  questionBorder: string;
  questionText: string;
  selectedBorder: string;
  selectedRing: string;
  hoverBorder: string;
  matchBorder: string;
  matchFill: string;
  expandBg: string;
  expandBorder: string;
  expandText: string;
  expandCollapsedBg: string;
  expandCollapsedText: string;
}

export interface LayoutNode {
  id: string;
  source: XmindTreeNode;
  depth: number;
  expanded: boolean;
  hasChildren: boolean;
  hiddenCount: number;
  lines: string[];
  fontSize: number;
  lineHeight: number;
  tags: XmindTag[];
  tagWidths: number[];
  x: number;
  y: number;
  w: number;
  h: number;
  textX: number;
  textY: number;
  tagsY: number;
  expandBtnRect: Rect | null;
  subtreeMinY: number;
  subtreeMaxY: number;
  subtreeMaxX: number;
  parent: LayoutNode | null;
  children: LayoutNode[];
}

export interface MindMapLayout {
  root: LayoutNode;
  nodes: LayoutNode[];
  nodeById: Map<string, LayoutNode>;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
}

export type MindMapHit =
  | { kind: "expand"; node: LayoutNode }
  | { kind: "node"; node: LayoutNode };

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
const MAX_TEXT_WIDTH = 280;
const MAX_LINES = 4;
const GAP_X_ROOT = 68;
const GAP_X_CHILD = 56;
const GAP_Y = 12;
const TAG_HEIGHT = 18;
const TAG_GAP = 5;
const TAG_PADDING_X = 6;
const EXPAND_BTN_OFFSET = 10;
const EXPAND_BTN_HEIGHT = 18;

export function getMindMapTheme(dark: boolean): MindMapTheme {
  if (dark) {
    return {
      dark: true,
      background: "#1c1c1e",
      dotColor: "rgba(255,255,255,0.04)",
      lineColor: "#4f9a92",
      rootFill: "#2dd4bf",
      rootText: "#132120",
      secondFill: "#26282a",
      secondText: "#f3f4f6",
      secondBorder: "#5aa9a1",
      nodeFill: "#232527",
      nodeText: "#d8dee6",
      nodeBorder: "#3f4348",
      questionFill: "#2e261a",
      questionBorder: "#b45309",
      questionText: "#fcd34d",
      selectedBorder: "#2dd4bf",
      selectedRing: "rgba(45, 212, 191, 0.25)",
      hoverBorder: "#6ee7b7",
      matchBorder: "#f59e0b",
      matchFill: "rgba(245, 158, 11, 0.14)",
      expandBg: "#26282a",
      expandBorder: "#5aa9a1",
      expandText: "#9ca3af",
      expandCollapsedBg: "#1f3a37",
      expandCollapsedText: "#5eead4",
    };
  }
  return {
    dark: false,
    background: "#fafafa",
    dotColor: "rgba(15,23,42,0.045)",
    lineColor: "#549688",
    rootFill: "#2f6868",
    rootText: "#ffffff",
    secondFill: "#ffffff",
    secondText: "#1f2937",
    secondBorder: "#549688",
    nodeFill: "#ffffff",
    nodeText: "#374151",
    nodeBorder: "#d6e2df",
    questionFill: "#fffbeb",
    questionBorder: "#d97706",
    questionText: "#92400e",
    selectedBorder: "#2f6868",
    selectedRing: "rgba(47, 104, 104, 0.18)",
    hoverBorder: "#3b8278",
    matchBorder: "#d97706",
    matchFill: "#fef3c7",
    expandBg: "#ffffff",
    expandBorder: "#8fb8b0",
    expandText: "#4b5563",
    expandCollapsedBg: "#e6f4f1",
    expandCollapsedText: "#1f5656",
  };
}

/* ---------- 零 DOM 回流高速文本测量与智能折行缓存 ---------- */

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;
const fontCharCaches = new Map<string, Map<string, number>>();

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx) return sharedMeasureCtx;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  sharedMeasureCtx = canvas.getContext("2d");
  return sharedMeasureCtx;
}

function makeFont(fontSize: number, bold = false): string {
  return `${bold ? 600 : 400} ${fontSize}px ${FONT_FAMILY}`;
}

function getFontCharCache(font: string): Map<string, number> {
  let cache = fontCharCaches.get(font);
  if (!cache) {
    cache = new Map<string, number>();
    fontCharCaches.set(font, cache);
  }
  return cache;
}

function measureCharWidth(
  ctx: CanvasRenderingContext2D | null,
  font: string,
  cache: Map<string, number>,
  ch: string,
  fontSize: number
): number {
  const cached = cache.get(ch);
  if (cached !== undefined) return cached;
  let width: number;
  if (ctx) {
    if (ctx.font !== font) ctx.font = font;
    width = ctx.measureText(ch).width;
  } else {
    // 非浏览器/测试环境近似宽度兜底
    width = ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.58;
  }
  if (cache.size > 8000) {
    cache.clear();
  }
  cache.set(ch, width);
  return width;
}

function measureStringWidth(
  ctx: CanvasRenderingContext2D | null,
  font: string,
  text: string,
  fontSize: number
): number {
  const cache = getFontCharCache(font);
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    total += measureCharWidth(ctx, font, cache, text[i], fontSize);
  }
  return total;
}

function wrapTextFast(
  text: string,
  fontSize: number,
  bold: boolean,
  maxWidth: number,
  maxLines = MAX_LINES
): { lines: string[]; width: number } {
  const ctx = getMeasureCtx();
  const font = makeFont(fontSize, bold);
  const cache = getFontCharCache(font);
  const paragraphs = String(text || "").split(/\r?\n/);
  const lines: string[] = [];
  let maxLineWidth = 0;
  const ellipsisW = measureCharWidth(ctx, font, cache, "…", fontSize);

  outer: for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p];
    if (!para) {
      if (lines.length < maxLines) lines.push("");
      continue;
    }
    let line = "";
    let lineW = 0;
    for (let i = 0; i < para.length; i++) {
      const ch = para[i];
      const cw = measureCharWidth(ctx, font, cache, ch, fontSize);
      if (lineW + cw <= maxWidth || line.length === 0) {
        line += ch;
        lineW += cw;
      } else {
        if (lines.length + 1 >= maxLines) {
          // 达到最大行数，优雅截断加省略号
          while (line.length > 1 && lineW + ellipsisW > maxWidth) {
            const last = line[line.length - 1];
            line = line.slice(0, -1);
            lineW -= measureCharWidth(ctx, font, cache, last, fontSize);
          }
          lines.push(`${line}…`);
          maxLineWidth = Math.max(maxLineWidth, Math.min(maxWidth, lineW + ellipsisW));
          break outer;
        }
        lines.push(line);
        maxLineWidth = Math.max(maxLineWidth, lineW);
        line = ch;
        lineW = cw;
      }
    }
    if (line.length > 0) {
      if (lines.length + 1 >= maxLines && p < paragraphs.length - 1) {
        while (line.length > 1 && lineW + ellipsisW > maxWidth) {
          const last = line[line.length - 1];
          line = line.slice(0, -1);
          lineW -= measureCharWidth(ctx, font, cache, last, fontSize);
        }
        lines.push(`${line}…`);
        maxLineWidth = Math.max(maxLineWidth, Math.min(maxWidth, lineW + ellipsisW));
        break outer;
      }
      lines.push(line);
      maxLineWidth = Math.max(maxLineWidth, lineW);
    }
  }

  if (lines.length === 0) {
    lines.push(" ");
    maxLineWidth = fontSize;
  }
  return { lines, width: Math.ceil(maxLineWidth) };
}

/* ---------- 单趟 O(N) 逻辑结构树布局 ---------- */

function countTotalDescendants(node: XmindTreeNode): number {
  const kids = node.children;
  if (!kids || kids.length === 0) return 0;
  let total = kids.length;
  for (let i = 0; i < kids.length; i++) {
    total += countTotalDescendants(kids[i]);
  }
  return total;
}

function nodePadding(depth: number): { px: number; py: number; fontSize: number; bold: boolean } {
  if (depth === 0) return { px: 18, py: 11, fontSize: 15, bold: true };
  if (depth === 1) return { px: 13, py: 8, fontSize: 13.5, bold: true };
  return { px: 11, py: 7, fontSize: 12.5, bold: false };
}

export function layoutMindMapTree(
  rootSource: XmindTreeNode,
  expandOverrides?: ReadonlyMap<string, boolean>
): MindMapLayout {
  const ctx = getMeasureCtx();
  const tagFont = makeFont(11, true);
  const expandFont = makeFont(10.5, true);
  const nodes: LayoutNode[] = [];
  const nodeById = new Map<string, LayoutNode>();

  const buildNode = (
    src: XmindTreeNode,
    depth: number,
    parent: LayoutNode | null
  ): { layout: LayoutNode; subtreeHeight: number } => {
    const hasChildren = src.children.length > 0;
    const override = expandOverrides?.get(src.id);
    const expanded = hasChildren
      ? override !== undefined
        ? override
        : src.data.expand
      : false;

    const { px, py, fontSize, bold } = nodePadding(depth);
    const lineHeight = Math.round(fontSize * 1.42);
    const { lines, width: textWidth } = wrapTextFast(
      src.data.text,
      fontSize,
      bold,
      MAX_TEXT_WIDTH
    );
    const textHeight = lines.length * lineHeight;

    const tags = src.data.tag ?? [];
    const tagWidths: number[] = [];
    let tagsRowWidth = 0;
    for (let i = 0; i < tags.length; i++) {
      const tw =
        Math.ceil(measureStringWidth(ctx, tagFont, tags[i].text, 11)) +
        TAG_PADDING_X * 2;
      tagWidths.push(tw);
      tagsRowWidth += tw + (i > 0 ? TAG_GAP : 0);
    }

    const contentWidth = Math.max(textWidth, tagsRowWidth);
    const tagsExtraH = tags.length > 0 ? TAG_HEIGHT + 6 : 0;

    const w = Math.max(48, Math.ceil(contentWidth + px * 2));
    const h = Math.ceil(textHeight + tagsExtraH + py * 2);

    const layout: LayoutNode = {
      id: src.id,
      source: src,
      depth,
      expanded,
      hasChildren,
      hiddenCount: !expanded && hasChildren ? countTotalDescendants(src) : 0,
      lines,
      fontSize,
      lineHeight,
      tags,
      tagWidths,
      x: 0,
      y: 0,
      w,
      h,
      textX: px,
      textY: py,
      tagsY: py + textHeight + 6,
      expandBtnRect: null,
      subtreeMinY: 0,
      subtreeMaxY: h,
      subtreeMaxX: w,
      parent,
      children: [],
    };

    nodes.push(layout);
    nodeById.set(layout.id, layout);

    if (!expanded || !hasChildren) {
      return { layout, subtreeHeight: h };
    }

    let childrenHeightSum = 0;
    const childHeights: number[] = [];
    for (let i = 0; i < src.children.length; i++) {
      const childRes = buildNode(src.children[i], depth + 1, layout);
      layout.children.push(childRes.layout);
      childHeights.push(childRes.subtreeHeight);
      childrenHeightSum += childRes.subtreeHeight;
    }
    childrenHeightSum += Math.max(0, src.children.length - 1) * GAP_Y;
    // 暂存在 subtreeMaxY 里传递给前序定位阶段
    (layout as LayoutNode & { _childHeights?: number[] })._childHeights = childHeights;
    (layout as LayoutNode & { _childrenHeightSum?: number })._childrenHeightSum =
      childrenHeightSum;

    return { layout, subtreeHeight: Math.max(h, childrenHeightSum) };
  };

  const { layout: root, subtreeHeight: rootSubtreeHeight } = buildNode(
    rootSource,
    0,
    null
  );

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const positionNode = (node: LayoutNode, x: number, bandTop: number, bandHeight: number) => {
    node.x = x;
    node.y = bandTop + (bandHeight - node.h) / 2;

    if (node.hasChildren && node.depth > 0) {
      const label = node.expanded ? "−" : String(node.hiddenCount);
      const labelW = measureStringWidth(ctx, expandFont, label, 10.5);
      const btnW = node.expanded
        ? EXPAND_BTN_HEIGHT
        : Math.max(EXPAND_BTN_HEIGHT, Math.ceil(labelW) + 10);
      node.expandBtnRect = {
        x: node.x + node.w + EXPAND_BTN_OFFSET,
        y: node.y + (node.h - EXPAND_BTN_HEIGHT) / 2,
        w: btnW,
        h: EXPAND_BTN_HEIGHT,
      };
    }

    let sMinY = node.y;
    let sMaxY = node.y + node.h;
    let sMaxX = node.expandBtnRect
      ? node.expandBtnRect.x + node.expandBtnRect.w
      : node.x + node.w;

    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, sMaxX);
    maxY = Math.max(maxY, sMaxY);

    if (node.children.length > 0) {
      const annotated = node as LayoutNode & {
        _childHeights?: number[];
        _childrenHeightSum?: number;
      };
      const childHeights = annotated._childHeights ?? [];
      const totalChildrenH = annotated._childrenHeightSum ?? bandHeight;
      const gapX = node.depth === 0 ? GAP_X_ROOT : GAP_X_CHILD;
      const childX = node.x + node.w + gapX;
      let cursorY = bandTop + (bandHeight - totalChildrenH) / 2;
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        const ch = childHeights[i] ?? child.h;
        positionNode(child, childX, cursorY, ch);
        sMinY = Math.min(sMinY, child.subtreeMinY);
        sMaxY = Math.max(sMaxY, child.subtreeMaxY);
        sMaxX = Math.max(sMaxX, child.subtreeMaxX);
        cursorY += ch + GAP_Y;
      }
      delete annotated._childHeights;
      delete annotated._childrenHeightSum;
    }

    node.subtreeMinY = sMinY;
    node.subtreeMaxY = sMaxY;
    node.subtreeMaxX = sMaxX;
  };

  positionNode(root, 0, 0, rootSubtreeHeight);

  return {
    root,
    nodes,
    nodeById,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 100,
      maxY: Number.isFinite(maxY) ? maxY : 100,
      width: Number.isFinite(maxX - minX) ? Math.max(1, maxX - minX) : 100,
      height: Number.isFinite(maxY - minY) ? Math.max(1, maxY - minY) : 100,
    },
  };
}

export function computeFitTransform(
  layout: MindMapLayout,
  viewportW: number,
  viewportH: number,
  padding = 36
): ViewportTransform {
  const safeW = Math.max(1, viewportW - padding * 2);
  const safeH = Math.max(1, viewportH - padding * 2);
  const scaleX = safeW / layout.bounds.width;
  const scaleY = safeH / layout.bounds.height;
  const fullFitScale = Math.min(scaleX, scaleY);

  // 中小套件：整棵脑图完整居中适配，同时不把极小脑图过度放大
  if (fullFitScale >= 0.45) {
    const scale = Math.min(1.15, fullFitScale);
    const contentW = layout.bounds.width * scale;
    const contentH = layout.bounds.height * scale;
    const x = (viewportW - contentW) / 2 - layout.bounds.minX * scale;
    const y = (viewportH - contentH) / 2 - layout.bounds.minY * scale;
    return { x, y, scale };
  }

  // 超大套件（如数百条用例纵向延伸数万像素）：避免缩成不可辨认的细线，
  // 保持清晰可读比例并居中聚焦根节点，用户仍可自由拖拽或滚轮缩放到全景
  const readableScale = Math.max(0.55, Math.min(0.95, scaleX));
  const contentW = layout.bounds.width * readableScale;
  const x =
    contentW <= safeW
      ? (viewportW - contentW) / 2 - layout.bounds.minX * readableScale
      : padding - layout.bounds.minX * readableScale;
  const rootCenterY = layout.root.y + layout.root.h / 2;
  const y = viewportH / 2 - rootCenterY * readableScale;
  return { x, y, scale: readableScale };
}

/** 将世界坐标矩形换算为画布容器内的屏幕像素矩形（供原位行内编辑器与快捷工具条定位） */
export function worldRectToScreenRect(
  rect: Rect,
  transform: ViewportTransform
): Rect {
  return {
    x: rect.x * transform.scale + transform.x,
    y: rect.y * transform.scale + transform.y,
    w: rect.w * transform.scale,
    h: rect.h * transform.scale,
  };
}

/** 计算聚焦指定节点的视口变换：尽量保持当前缩放，若缩放过小则拉回清晰可读比例，并避开右侧抽屉 */
export function computeFocusNodeTransform(
  node: LayoutNode,
  current: ViewportTransform,
  viewportW: number,
  viewportH: number,
  rightInset = 0
): ViewportTransform {
  const usableW = Math.max(160, viewportW - rightInset);
  const scale = current.scale < 0.6 ? 0.85 : Math.min(2, current.scale);
  const targetCenterX = usableW * 0.45;
  const targetCenterY = viewportH * 0.48;
  const nodeCenterX = node.x + node.w / 2;
  const nodeCenterY = node.y + node.h / 2;
  return {
    scale,
    x: targetCenterX - nodeCenterX * scale,
    y: targetCenterY - nodeCenterY * scale,
  };
}

/* ---------- 精准子树剪枝命中测试 (<0.05ms) ---------- */

function rectContains(rect: Rect, wx: number, wy: number, pad = 0): boolean {
  return (
    wx >= rect.x - pad &&
    wx <= rect.x + rect.w + pad &&
    wy >= rect.y - pad &&
    wy <= rect.y + rect.h + pad
  );
}

export function hitTestMindMap(
  layout: MindMapLayout,
  transform: ViewportTransform,
  screenX: number,
  screenY: number
): MindMapHit | null {
  const wx = (screenX - transform.x) / transform.scale;
  const wy = (screenY - transform.y) / transform.scale;
  const btnPad = Math.min(8, Math.max(3, 3.5 / Math.max(transform.scale, 0.2)));
  const prunePad = Math.max(12, btnPad + 4);

  const search = (node: LayoutNode): MindMapHit | null => {
    if (wy < node.subtreeMinY - prunePad || wy > node.subtreeMaxY + prunePad) {
      return null;
    }
    if (wx < node.x - prunePad || wx > node.subtreeMaxX + prunePad) {
      return null;
    }
    if (node.expandBtnRect && rectContains(node.expandBtnRect, wx, wy, btnPad)) {
      return { kind: "expand", node };
    }
    if (
      wx >= node.x &&
      wx <= node.x + node.w &&
      wy >= node.y &&
      wy <= node.y + node.h
    ) {
      return { kind: "node", node };
    }
    for (let i = 0; i < node.children.length; i++) {
      const hit = search(node.children[i]);
      if (hit) return hit;
    }
    return null;
  };

  return search(layout.root);
}

/* ---------- HiDPI 视口裁剪 Canvas 2D 渲染 ---------- */

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface RenderOptions {
  selectedNodeId?: string | null;
  hoveredNodeId?: string | null;
  hoveredExpandNodeId?: string | null;
  highlightKeyword?: string;
  /** 导出 PNG 时关闭视口裁剪与极低缩放 LOD 文本跳过 */
  exportMode?: boolean;
}

export function renderMindMapCanvas(
  ctx: CanvasRenderingContext2D,
  viewportW: number,
  viewportH: number,
  dpr: number,
  layout: MindMapLayout,
  transform: ViewportTransform,
  theme: MindMapTheme,
  options: RenderOptions = {}
): void {
  const {
    selectedNodeId,
    hoveredNodeId,
    hoveredExpandNodeId,
    highlightKeyword,
    exportMode = false,
  } = options;
  const keyword = highlightKeyword?.trim().toLowerCase() || "";

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 背景
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, viewportW, viewportH);

  // 轻点阵背景（仅交互画布绘制，自适应步长保证高帧率）
  if (!exportMode && transform.scale >= 0.3) {
    let step = 24 * transform.scale;
    while (step < 20) step *= 2;
    while (step > 48) step /= 2;
    const offsetX = ((transform.x % step) + step) % step;
    const offsetY = ((transform.y % step) + step) % step;
    ctx.fillStyle = theme.dotColor;
    for (let gx = offsetX; gx < viewportW; gx += step) {
      for (let gy = offsetY; gy < viewportH; gy += step) {
        ctx.fillRect(gx, gy, 1.5, 1.5);
      }
    }
  }

  ctx.translate(transform.x, transform.y);
  ctx.scale(transform.scale, transform.scale);

  const margin = 80 / Math.max(transform.scale, 0.1);
  const viewMinX = exportMode ? -Infinity : -transform.x / transform.scale - margin;
  const viewMaxX = exportMode
    ? Infinity
    : (viewportW - transform.x) / transform.scale + margin;
  const viewMinY = exportMode ? -Infinity : -transform.y / transform.scale - margin;
  const viewMaxY = exportMode
    ? Infinity
    : (viewportH - transform.y) / transform.scale + margin;

  // 收集视口内可见节点（利用子树包围盒瞬间跳过屏幕外整棵子树）
  const visibleNodes: LayoutNode[] = [];
  const collectVisible = (node: LayoutNode) => {
    if (
      node.subtreeMaxY < viewMinY ||
      node.subtreeMinY > viewMaxY ||
      node.subtreeMaxX < viewMinX ||
      node.x > viewMaxX
    ) {
      return;
    }
    const nodeRight = node.expandBtnRect
      ? node.expandBtnRect.x + node.expandBtnRect.w
      : node.x + node.w;
    if (
      node.y + node.h >= viewMinY &&
      node.y <= viewMaxY &&
      nodeRight >= viewMinX &&
      node.x <= viewMaxX
    ) {
      visibleNodes.push(node);
    }
    for (let i = 0; i < node.children.length; i++) {
      collectVisible(node.children[i]);
    }
  };
  collectVisible(layout.root);

  // 1. 批量绘制三次贝塞尔连线及折叠钮连接短线
  ctx.strokeStyle = theme.lineColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < visibleNodes.length; i++) {
    const node = visibleNodes[i];
    if (node.expandBtnRect) {
      const cy = node.y + node.h / 2;
      ctx.moveTo(node.x + node.w, cy);
      ctx.lineTo(node.expandBtnRect.x, cy);
    }
  }
  const drawLines = (node: LayoutNode) => {
    if (
      node.children.length === 0 ||
      node.subtreeMaxY < viewMinY ||
      node.subtreeMinY > viewMaxY ||
      node.subtreeMaxX < viewMinX ||
      node.x > viewMaxX
    ) {
      return;
    }
    const startX = node.expandBtnRect
      ? node.expandBtnRect.x + node.expandBtnRect.w
      : node.x + node.w;
    const startY = node.y + node.h / 2;

    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (child.subtreeMaxY < viewMinY || child.subtreeMinY > viewMaxY) {
        continue;
      }
      const endX = child.x;
      const endY = child.y + child.h / 2;
      if (
        Math.max(startX, endX) >= viewMinX &&
        Math.min(startX, endX) <= viewMaxX &&
        Math.max(startY, endY) >= viewMinY &&
        Math.min(startY, endY) <= viewMaxY
      ) {
        const ctrlOffset = (endX - startX) * 0.48;
        ctx.moveTo(startX, startY);
        ctx.bezierCurveTo(
          startX + ctrlOffset,
          startY,
          endX - ctrlOffset,
          endY,
          endX,
          endY
        );
      }
      drawLines(child);
    }
  };
  drawLines(layout.root);
  ctx.stroke();

  const drawDetails = exportMode || transform.scale >= 0.24;
  const tagFont = makeFont(11, true);
  const expandFont = makeFont(10.5, true);

  // 2. 绘制视口内节点卡片、文本、胶囊标签、备注图标与折叠钮
  for (let i = 0; i < visibleNodes.length; i++) {
    const node = visibleNodes[i];
    const isRoot = node.depth === 0;
    const isSecond = node.depth === 1;
    const isQuestion = node.source.data.meta.nodeType === "questions";
    const isSelected = selectedNodeId === node.id;
    const isHovered = hoveredNodeId === node.id;
    const isMatched =
      Boolean(keyword) &&
      !isRoot &&
      node.source.data.text.toLowerCase().includes(keyword);

    const radius = isRoot ? 9 : isSecond ? 7 : 6;
    let fill = isRoot
      ? theme.rootFill
      : isQuestion
        ? theme.questionFill
        : isSecond
          ? theme.secondFill
          : theme.nodeFill;
    let border = isRoot
      ? theme.rootFill
      : isQuestion
        ? theme.questionBorder
        : isSecond
          ? theme.secondBorder
          : theme.nodeBorder;
    const textColor = isRoot
      ? theme.rootText
      : isQuestion
        ? theme.questionText
        : isSecond
          ? theme.secondText
          : theme.nodeText;
    let lineWidth = isSecond ? 1.4 : 1;

    if (isMatched) {
      fill = isRoot ? fill : theme.matchFill;
      border = theme.matchBorder;
      lineWidth = 1.8;
    }
    if (isHovered && !isRoot) {
      border = theme.hoverBorder;
      lineWidth = 1.6;
    }
    if (isSelected) {
      border = theme.selectedBorder;
      lineWidth = 2;
    }

    // 选中外光环
    if (isSelected) {
      drawRoundedRect(ctx, node.x - 3, node.y - 3, node.w + 6, node.h + 6, radius + 2);
      ctx.fillStyle = theme.selectedRing;
      ctx.fill();
    }

    // 卡片底色与描边
    drawRoundedRect(ctx, node.x, node.y, node.w, node.h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (!isRoot || isSelected) {
      ctx.strokeStyle = border;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }

    if (drawDetails) {
      // 文本
      const bold = node.depth <= 1;
      ctx.font = makeFont(node.fontSize, bold);
      ctx.fillStyle = textColor;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const baseTextX = node.x + node.textX;
      const baseTextY = node.y + node.textY + node.lineHeight / 2;
      for (let lineIdx = 0; lineIdx < node.lines.length; lineIdx++) {
        ctx.fillText(
          node.lines[lineIdx],
          baseTextX,
          baseTextY + lineIdx * node.lineHeight
        );
      }

      // 彩色标签胶囊
      if (node.tags.length > 0) {
        ctx.font = tagFont;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        let tagX = node.x + node.textX;
        const tagY = node.y + node.tagsY;
        for (let t = 0; t < node.tags.length; t++) {
          const tag = node.tags[t];
          const tw = node.tagWidths[t];
          drawRoundedRect(ctx, tagX, tagY, tw, TAG_HEIGHT, 4);
          ctx.fillStyle = tag.style.fill;
          ctx.fill();
          ctx.fillStyle = tag.style.color;
          ctx.fillText(tag.text, tagX + tw / 2, tagY + TAG_HEIGHT / 2 + 0.5);
          tagX += tw + TAG_GAP;
        }
      }
    }

    // 展开/收起按钮（收起时始终显示隐藏数量；展开时显示轻柔的 "−" 钮）
    if (node.expandBtnRect) {
      const btn = node.expandBtnRect;
      const btnHovered = hoveredExpandNodeId === node.id;
      const collapsed = !node.expanded;
      drawRoundedRect(ctx, btn.x, btn.y, btn.w, btn.h, btn.h / 2);
      ctx.fillStyle = collapsed
        ? theme.expandCollapsedBg
        : btnHovered
          ? theme.expandCollapsedBg
          : theme.expandBg;
      ctx.fill();
      ctx.strokeStyle =
        collapsed || btnHovered ? theme.selectedBorder : theme.expandBorder;
      ctx.lineWidth = btnHovered ? 1.5 : 1.1;
      ctx.stroke();

      if (drawDetails) {
        ctx.font = expandFont;
        ctx.fillStyle = collapsed
          ? theme.expandCollapsedText
          : btnHovered
            ? theme.expandCollapsedText
            : theme.expandText;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          collapsed ? String(node.hiddenCount) : "−",
          btn.x + btn.w / 2,
          btn.y + btn.h / 2 + 0.5
        );
      }
    }
  }

  ctx.restore();
}

/* ---------- 离屏高清 PNG 导出（自动防超限） ---------- */

const MAX_EXPORT_EDGE = 12000;
const MAX_EXPORT_PIXELS = 64_000_000;

export async function exportMindMapPng(
  layout: MindMapLayout,
  theme: MindMapTheme,
  filename: string
): Promise<{ ok: boolean; scaledDown: boolean }> {
  const padding = 48;
  const logicalW = Math.ceil(layout.bounds.width + padding * 2);
  const logicalH = Math.ceil(layout.bounds.height + padding * 2);

  let scale = 2;
  let scaledDown = false;
  if (logicalW * scale > MAX_EXPORT_EDGE || logicalH * scale > MAX_EXPORT_EDGE) {
    scale = Math.min(MAX_EXPORT_EDGE / logicalW, MAX_EXPORT_EDGE / logicalH);
    scaledDown = true;
  }
  if (logicalW * logicalH * scale * scale > MAX_EXPORT_PIXELS) {
    scale = Math.min(scale, Math.sqrt(MAX_EXPORT_PIXELS / (logicalW * logicalH)));
    scaledDown = true;
  }
  scale = Math.max(0.25, scale);

  const pixelW = Math.max(1, Math.ceil(logicalW * scale));
  const pixelH = Math.max(1, Math.ceil(logicalH * scale));
  const offscreen = document.createElement("canvas");
  offscreen.width = pixelW;
  offscreen.height = pixelH;
  const ctx = offscreen.getContext("2d");
  if (!ctx) return { ok: false, scaledDown };

  const transform: ViewportTransform = {
    x: padding - layout.bounds.minX,
    y: padding - layout.bounds.minY,
    scale: 1,
  };
  renderMindMapCanvas(
    ctx,
    logicalW,
    logicalH,
    scale,
    layout,
    transform,
    theme,
    { exportMode: true }
  );

  const blob = await new Promise<Blob | null>((resolve) =>
    offscreen.toBlob((result) => resolve(result), "image/png")
  );
  if (!blob) return { ok: false, scaledDown };

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${filename}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { ok: true, scaledDown };
}
