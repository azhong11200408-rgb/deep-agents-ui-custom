"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import MindMap from "simple-mind-map";
import ExportPlugin from "simple-mind-map/src/plugins/Export.js";
import {
  ChevronDown,
  Download,
  Focus,
  Maximize2,
  Minimize2,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CaseCategory,
  GeneratedTestCase,
  Priority,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const registerExportPlugin = MindMap.usePlugin.bind(MindMap);
registerExportPlugin(ExportPlugin);
MindMap.extendNodeDataNoStylePropList(["meta"]);

const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];
const CATEGORIES = Object.keys(CATEGORY_LABELS) as CaseCategory[];

function themeConfig(dark: boolean): Record<string, unknown> {
  return {
    backgroundColor: dark ? "#202020" : "#fafafa",
    lineColor: dark ? "#5aa9a1" : "#549688",
    lineStyle: "curve",
    root: {
      fillColor: dark ? "#2dd4bf" : "#2f6868",
      color: dark ? "#202020" : "#ffffff",
      fontSize: 16,
    },
    second: {
      fillColor: dark ? "#2d2d2d" : "#ffffff",
      color: dark ? "#f3f4f6" : "#374151",
      borderColor: dark ? "#5aa9a1" : "#549688",
      fontSize: 14,
    },
    node: {
      fillColor: dark ? "#292929" : "#ffffff",
      color: dark ? "#d1d5db" : "#4b5563",
      borderColor: dark ? "#484848" : "#d8e4e1",
      borderWidth: 1,
      fontSize: 13,
    },
  };
}

interface MindMapNodeInstance {
  nodeData?: {
    data?: {
      meta?: XmindNodeMeta;
    };
  };
}

function XmindCanvas({
  tree,
  title,
  onNodeSelect,
}: {
  tree: XmindTreeNode;
  title: string;
  onNodeSelect: (meta: XmindNodeMeta) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mindMapRef = useRef<MindMap | null>(null);
  const treeRef = useRef(tree);
  const onNodeSelectRef = useRef(onNodeSelect);
  treeRef.current = tree;
  onNodeSelectRef.current = onNodeSelect;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let instance: MindMap | null = null;
    let initFrame = 0;
    let resizeTimer = 0;
    let observer: ResizeObserver | null = null;
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const initialize = () => {
      if (cancelled) return;
      if (container.clientWidth <= 0 || container.clientHeight <= 0) {
        initFrame = window.requestAnimationFrame(initialize);
        return;
      }
      instance = new MindMap({
        el: container,
        data: treeRef.current,
        layout: "logicalStructure",
        readonly: true,
        fit: true,
        fitPadding: 36,
        theme: "default",
        themeConfig: themeConfig(media.matches),
        textAutoWrapWidth: 300,
        mousewheelAction: "zoom",
        openPerformance: true,
        errorHandler: (code, error) => {
          console.error("XMind canvas error:", code, error);
        },
      });
      mindMapRef.current = instance;

      const handleNodeClick = (node: unknown) => {
        const meta = (node as MindMapNodeInstance).nodeData?.data?.meta;
        if (meta) onNodeSelectRef.current(meta);
      };
      instance.on("node_click", handleNodeClick);

      const handleThemeChange = (event: MediaQueryListEvent) => {
        instance?.setThemeConfig(themeConfig(event.matches));
      };
      media.addEventListener("change", handleThemeChange);

      observer = new ResizeObserver(() => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          if (!instance || cancelled) return;
          instance.resize();
          instance.view.fit();
        }, 100);
      });
      observer.observe(container);

      const currentInstance = instance;
      const currentMedia = media;
      const cleanupLocal = () => {
        currentInstance.off("node_click", handleNodeClick);
        currentMedia.removeEventListener("change", handleThemeChange);
      };
      container.dataset.xmindCleanup = "registered";
      // Store the local event cleanup on the instance owner via a closure below.
      cleanupCallbacks.push(cleanupLocal);
    };

    const cleanupCallbacks: Array<() => void> = [];
    initFrame = window.requestAnimationFrame(initialize);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(initFrame);
      window.clearTimeout(resizeTimer);
      observer?.disconnect();
      cleanupCallbacks.forEach((cleanup) => cleanup());
      if (instance) instance.destroy();
      mindMapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = mindMapRef.current;
    if (!instance) return;
    instance.updateData(tree);
    const frame = window.requestAnimationFrame(() => {
      mindMapRef.current?.view.fit();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [tree]);

  const exportPng = async () => {
    const instance = mindMapRef.current;
    if (!instance) return;
    try {
      const result = await instance.export(
        "png",
        true,
        `${title}-测试套件脑图`
      );
      if (result) {
        toast.success("脑图 PNG 已导出");
      } else {
        toast.error("PNG 导出失败，请重试");
      }
    } catch (error) {
      console.error("Failed to export XMind PNG:", error);
      toast.error("PNG 导出失败，请重试");
    }
  };

  return (
    <div className="relative h-full min-h-0 w-full overflow-hidden">
      <div
        ref={containerRef}
        className="absolute inset-0"
        aria-label={`${title}测试用例脑图画布`}
      />
      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-1 rounded-lg border border-border bg-card/95 p-1 shadow-sm backdrop-blur">
        <button
          type="button"
          title="缩小"
          aria-label="缩小脑图"
          className="flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-accent"
          onClick={() => mindMapRef.current?.view.narrow()}
        >
          <ZoomOut size={14} />
        </button>
        <button
          type="button"
          title="放大"
          aria-label="放大脑图"
          className="flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-accent"
          onClick={() => mindMapRef.current?.view.enlarge()}
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          title="居中适配"
          aria-label="居中适配脑图"
          className="flex h-7 w-7 items-center justify-center rounded text-foreground hover:bg-accent"
          onClick={() => mindMapRef.current?.view.fit()}
        >
          <Focus size={14} />
        </button>
        <button
          type="button"
          title="导出 PNG"
          aria-label="导出脑图 PNG"
          className="flex h-7 items-center gap-1 rounded px-2 text-[11px] text-foreground hover:bg-accent"
          onClick={exportPng}
        >
          <Download size={13} />
          PNG
        </button>
      </div>
    </div>
  );
}

function DetailList({ items, empty = "无" }: { items: string[]; empty?: string }) {
  if (items.length === 0) {
    return <p className="text-xs text-muted-foreground">{empty}</p>;
  }
  return (
    <ul className="list-inside list-disc space-y-1 text-xs leading-5 text-muted-foreground">
      {items.map((item, index) => (
        <li key={`${item}-${index}`}>{item}</li>
      ))}
    </ul>
  );
}

function NodeDetailCard({
  selection,
  suite,
  onClose,
}: {
  selection: XmindNodeMeta;
  suite: TestSuite;
  onClose: () => void;
}) {
  const testCase = selection.caseId
    ? suite.cases.find((item) => item.id === selection.caseId)
    : undefined;
  const pointId = selection.pointId ?? testCase?.point_id;
  const point = pointId
    ? suite.points.find((item) => item.id === pointId)
    : undefined;
  if (!testCase && !point) return null;

  return (
    <aside className="absolute bottom-12 right-3 top-3 z-20 flex w-[min(360px,calc(100%-24px))] flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl">
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {testCase ? "测试用例详情" : "测试点详情"}
          </p>
          <h4 className="mt-0.5 break-words text-sm font-semibold leading-5 text-foreground">
            {testCase
              ? `${testCase.id} ${testCase.title}`
              : `${point?.id} ${point?.title}`}
          </h4>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭节点详情"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X size={14} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {testCase && (
          <>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                {testCase.priority}
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">
                {CATEGORY_LABELS[testCase.category as CaseCategory] ??
                  testCase.category}
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                {testCase.point_id}
              </span>
            </div>
            <section>
              <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                前置条件
              </h5>
              <DetailList items={testCase.preconditions} />
            </section>
            <section>
              <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                测试数据
              </h5>
              <DetailList items={testCase.test_data} />
            </section>
            <section>
              <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                步骤与预期
              </h5>
              <div className="space-y-2">
                {testCase.steps.map((step, index) => (
                  <div
                    key={`${step.action}-${index}`}
                    className="rounded-md border border-border/70 p-2 text-xs leading-5"
                  >
                    <p className="text-foreground">
                      <span className="font-medium">步骤 {index + 1}：</span>
                      {step.action}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      <span className="font-medium text-foreground">预期：</span>
                      {step.expected_result}
                    </p>
                  </div>
                ))}
              </div>
            </section>
            <section>
              <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                假设与待确认
              </h5>
              <DetailList items={testCase.assumptions} />
            </section>
          </>
        )}
        {point && (
          <section>
            <h5 className="mb-1.5 text-xs font-semibold text-foreground">
              所属测试点 · {point.id}
            </h5>
            {!testCase && (
              <div className="mb-3 space-y-2 text-xs leading-5">
                <p>
                  <span className="font-medium text-foreground">业务规则：</span>
                  <span className="text-muted-foreground">{point.business_rule}</span>
                </p>
                <p>
                  <span className="font-medium text-foreground">测试场景：</span>
                  <span className="text-muted-foreground">{point.scenario}</span>
                </p>
              </div>
            )}
            <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-2.5 text-xs leading-5 text-muted-foreground">
              <span className="font-medium text-foreground">原文依据：</span>
              {point.source_excerpt}
            </p>
          </section>
        )}
      </div>
    </aside>
  );
}

interface XmindWorkspaceProps {
  suite: TestSuite;
  filteredCases: GeneratedTestCase[];
  query: string;
  priorityFilter: string;
  categoryFilter: string;
  onQueryChange: (value: string) => void;
  onPriorityFilterChange: (value: string) => void;
  onCategoryFilterChange: (value: string) => void;
  groupBy: XmindGroupBy;
  onGroupByChange: (value: XmindGroupBy) => void;
  expandLevel: XmindExpandLevel;
  onExpandLevelChange: (value: XmindExpandLevel) => void;
  includeQuestions: boolean;
  onIncludeQuestionsChange: (value: boolean) => void;
  fullscreen: boolean;
  onFullscreenChange: (value: boolean) => void;
}

function XmindWorkspace(props: XmindWorkspaceProps) {
  const {
    suite,
    filteredCases,
    query,
    priorityFilter,
    categoryFilter,
    onQueryChange,
    onPriorityFilterChange,
    onCategoryFilterChange,
    groupBy,
    onGroupByChange,
    expandLevel,
    onExpandLevelChange,
    includeQuestions,
    onIncludeQuestionsChange,
    fullscreen,
    onFullscreenChange,
  } = props;
  const [selection, setSelection] = useState<XmindNodeMeta | null>(null);
  const tree = useMemo(
    () =>
      buildXmindTree(suite, filteredCases, {
        groupBy,
        expandLevel,
        includeQuestions,
      }),
    [suite, filteredCases, groupBy, expandLevel, includeQuestions]
  );
  const handleNodeSelect = useCallback((meta: XmindNodeMeta) => {
    if (meta.nodeType === "case" || meta.nodeType === "point") {
      setSelection(meta);
    } else {
      setSelection(null);
    }
  }, []);

  return (
    <div className="relative flex h-full min-h-0 flex-col gap-2">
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

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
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
                  onClick={() => onGroupByChange(value)}
                  aria-pressed={groupBy === value}
                  className={cn(
                    "h-6 rounded px-2 text-[11px] text-muted-foreground hover:text-foreground",
                    groupBy === value && "bg-primary text-primary-foreground hover:text-primary-foreground"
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
              ).map(([value, label, title]) => (
                <button
                  key={value}
                  type="button"
                  title={title}
                  onClick={() => onExpandLevelChange(value)}
                  aria-pressed={expandLevel === value}
                  className={cn(
                    "h-6 rounded px-2 text-[11px] text-muted-foreground hover:text-foreground",
                    expandLevel === value && "bg-primary text-primary-foreground hover:text-primary-foreground"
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
            onClick={() => onIncludeQuestionsChange(!includeQuestions)}
            className={cn(
              "h-7 rounded-md border border-border bg-card px-2 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground",
              includeQuestions && "border-amber-500/40 bg-amber-500/10 text-amber-700"
            )}
          >
            ⚠ 待澄清 {suite.open_questions.length}
          </button>
          <button
            type="button"
            onClick={() => onFullscreenChange(!fullscreen)}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] text-foreground hover:bg-accent"
          >
            {fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {fullscreen ? "退出全屏" : "全屏"}
          </button>
        </div>
      </div>

      <div className="relative min-h-[280px] flex-1 overflow-hidden rounded-lg border border-border bg-background">
        <XmindCanvas
          tree={tree}
          title={suite.title}
          onNodeSelect={handleNodeSelect}
        />
        {filteredCases.length === 0 && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground shadow-sm">
            没有匹配的测试用例
          </div>
        )}
        {selection && (
          <NodeDetailCard
            selection={selection}
            suite={suite}
            onClose={() => setSelection(null)}
          />
        )}
      </div>
    </div>
  );
}

export default function TestCaseXmindView({
  suite,
  filteredCases,
  query,
  priorityFilter,
  categoryFilter,
  onQueryChange,
  onPriorityFilterChange,
  onCategoryFilterChange,
}: {
  suite: TestSuite;
  filteredCases: GeneratedTestCase[];
  query: string;
  priorityFilter: string;
  categoryFilter: string;
  onQueryChange: (value: string) => void;
  onPriorityFilterChange: (value: string) => void;
  onCategoryFilterChange: (value: string) => void;
}) {
  const [groupBy, setGroupBy] = useState<XmindGroupBy>("point");
  const [expandLevel, setExpandLevel] = useState<XmindExpandLevel>(2);
  const [includeQuestions, setIncludeQuestions] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  const workspaceProps: XmindWorkspaceProps = {
    suite,
    filteredCases,
    query,
    priorityFilter,
    categoryFilter,
    onQueryChange,
    onPriorityFilterChange,
    onCategoryFilterChange,
    groupBy,
    onGroupByChange: setGroupBy,
    expandLevel,
    onExpandLevelChange: setExpandLevel,
    includeQuestions,
    onIncludeQuestionsChange: setIncludeQuestions,
    fullscreen,
    onFullscreenChange: setFullscreen,
  };

  return (
    <>
      {!fullscreen ? (
        <XmindWorkspace {...workspaceProps} />
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          脑图已在全屏窗口中打开
        </div>
      )}
      <Dialog
        open={fullscreen}
        onOpenChange={setFullscreen}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[90vh] w-[94vw] max-w-none flex-col gap-3 overflow-hidden p-4 sm:max-w-none"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{suite.title} - 测试用例脑图</DialogTitle>
            <DialogDescription>
              可拖拽、缩放、折叠脑图，点击测试点或用例节点查看完整详情。
            </DialogDescription>
          </DialogHeader>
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
          <div className="min-h-0 flex-1">
            {fullscreen && <XmindWorkspace {...workspaceProps} />}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
