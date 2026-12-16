"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import {
  Brain,
  ChevronDown,
  ChevronUp,
  Download,
  List,
  Loader2,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useChatContext } from "@/providers/ChatProvider";
import {
  fetchTestSuite,
  testSuiteDownloadUrl,
} from "@/app/utils/documentApi";
import type {
  TestCaseProgress,
  TestCaseSuiteArtifact,
  TestSuite,
  ToolCall,
} from "@/app/types/types";
import { cn } from "@/lib/utils";
import { RunProgress } from "@/app/components/RunProgress";

const TestCaseXmindView = dynamic(() => import("./TestCaseXmindView"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2
        size={16}
        className="animate-spin"
      />
      正在加载脑图工作区...
    </div>
  ),
});

export type SuiteViewMode = "list" | "xmind";

const CATEGORY_LABELS: Record<string, string> = {
  positive: "正向",
  negative: "反向",
  boundary: "边界",
  permission: "权限",
  exception: "异常",
  state_transition: "状态转换",
};

const PRIORITY_OPTIONS = ["P0", "P1", "P2", "P3"] as const;
const CATEGORY_OPTIONS = [
  "positive",
  "negative",
  "boundary",
  "permission",
  "exception",
  "state_transition",
] as const;

type ResultTab = "cases" | "points" | "questions";

const GENERATION_STEPS = [
  { id: "parsing", label: "解析文档" },
  { id: "analyzing", label: "提取测试点" },
  { id: "generating", label: "生成用例" },
  { id: "saving", label: "保存结果" },
];

function generationLabel(progress?: TestCaseProgress): string {
  const stage = progress?.stage;
  const counter =
    progress?.current && progress?.total
      ? `（${progress.current}/${progress.total}）`
      : "";
  switch (stage) {
    case "parsing":
      return progress?.waiting
        ? "正在等待相同文档解析完成"
        : progress?.cached
          ? "已复用文档解析缓存"
          : "正在解析需求文档";
    case "analyzing":
      return `正在提取测试点${counter}`;
    case "generating":
      return `正在生成测试用例${counter}`;
    case "saving":
      return "正在校验并保存测试套件";
    default:
      return "正在准备生成任务";
  }
}

function priorityBadgeClass(priority: string): string {
  switch (priority) {
    case "P0":
      return "border-red-500/25 bg-red-500/10 text-red-600";
    case "P1":
      return "border-amber-500/25 bg-amber-500/10 text-amber-700";
    case "P2":
      return "border-sky-500/25 bg-sky-500/10 text-sky-700";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function ProgressLine({
  progress,
  result,
  status,
}: {
  progress?: TestCaseProgress;
  result?: string;
  status: ToolCall["status"];
}) {
  const errorText =
    result && /^(生成失败|文档问答失败)/.test(result.trim())
      ? result
      : undefined;

  return (
    <RunProgress
      steps={GENERATION_STEPS}
      stage={progress?.stage}
      status={status}
      label={generationLabel(progress)}
      runningLabel="测试用例生成"
      detail={progress?.detail}
      cached={Boolean(progress?.cached)}
      elapsedSeconds={progress?.elapsed_seconds}
      errorText={errorText}
      hint={
        progress?.stage === "parsing"
          ? "首次解析要做版面和 OCR 识别，同一份文件再次生成会复用缓存。"
          : undefined
      }
    />
  );
}

export function TestCaseResultCard({
  artifact,
  progress,
  result,
  status,
  className,
  onViewModeChange,
}: {
  artifact?: TestCaseSuiteArtifact;
  progress?: TestCaseProgress;
  result?: string;
  status: ToolCall["status"];
  className?: string;
  onViewModeChange?: (mode: SuiteViewMode) => void;
}) {
  const { deploymentUrl } = useChatContext();
  const [suite, setSuite] = useState<TestSuite | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [activeTab, setActiveTab] = useState<ResultTab>("cases");
  const [expandedCases, setExpandedCases] = useState<Record<string, boolean>>(
    {}
  );
  const [query, setQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [viewMode, setViewMode] = useState<SuiteViewMode>("list");
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const handleViewModeChange = useCallback(
    (mode: SuiteViewMode) => {
      setViewMode(mode);
      onViewModeChange?.(mode);
    },
    [onViewModeChange]
  );

  useEffect(() => {
    if (!exportOpen) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) {
        setExportOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [exportOpen]);

  useEffect(() => {
    handleViewModeChange("list");
  }, [artifact?.suite_id, handleViewModeChange]);

  useEffect(() => {
    if (!artifact?.suite_id) return;
    let cancelled = false;
    setSuite(null);
    setLoadError(null);
    setActiveTab("cases");
    setExpandedCases({});
    setQuery("");
    setPriorityFilter("all");
    setCategoryFilter("all");
    fetchTestSuite(deploymentUrl, artifact.suite_id)
      .then((data) => {
        if (!cancelled) setSuite(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "结果加载失败");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [artifact?.suite_id, deploymentUrl, reloadToken]);

  const filteredCases = useMemo(() => {
    if (!suite) return [];
    const keyword = query.trim().toLowerCase();
    return suite.cases.filter((testCase) => {
      if (priorityFilter !== "all" && testCase.priority !== priorityFilter) {
        return false;
      }
      if (categoryFilter !== "all" && testCase.category !== categoryFilter) {
        return false;
      }
      if (!keyword) return true;
      const haystack = [
        testCase.id,
        testCase.title,
        testCase.point_id,
        ...testCase.test_data,
        ...testCase.assumptions,
        ...testCase.steps.map((step) => `${step.action} ${step.expected_result}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [suite, query, priorityFilter, categoryFilter]);

  if (!artifact) {
    return (
      <div className={className}>
        <ProgressLine
          progress={progress}
          result={result}
          status={status}
        />
      </div>
    );
  }

  const tabs: Array<{ id: ResultTab; label: string; count: number }> = [
    { id: "cases", label: "测试用例", count: artifact.case_count },
    { id: "points", label: "测试点", count: artifact.point_count },
    { id: "questions", label: "待澄清问题", count: artifact.question_count },
  ];

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card",
        className
      )}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-3">
        <div className="min-w-0 flex-1">
          <h3
            className="truncate text-sm font-semibold text-foreground"
            title={`${artifact.title} - 测试套件`}
          >
            {artifact.title} - 测试套件
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {artifact.point_count} 个测试点 · {artifact.case_count} 条用例 ·{" "}
            {artifact.question_count} 个待澄清问题
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <div
            className="flex h-8 rounded-md border border-border bg-background p-0.5"
            aria-label="结果视图"
          >
            <button
              type="button"
              onClick={() => handleViewModeChange("list")}
              aria-pressed={viewMode === "list"}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-muted-foreground hover:text-foreground",
                viewMode === "list" && "bg-primary text-primary-foreground hover:text-primary-foreground"
              )}
            >
              <List size={13} />
              列表
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange("xmind")}
              aria-pressed={viewMode === "xmind"}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-muted-foreground hover:text-foreground",
                viewMode === "xmind" && "bg-primary text-primary-foreground hover:text-primary-foreground"
              )}
            >
              <Brain size={13} />
              脑图
            </button>
          </div>
          <div
            className="relative"
            ref={exportMenuRef}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((open) => !open)}
              className="h-8 border-border bg-card px-2.5 text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <Download size={14} />
              导出
              <ChevronDown size={13} />
            </Button>
            {exportOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-40 mt-1.5 w-52 overflow-hidden rounded-lg border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
              >
                {(
                  [
                    ["xmind", "XMind 脑图", ".xmind"],
                    ["xlsx", "Excel 表格", ".xlsx"],
                    ["md", "Markdown", ".md"],
                    ["json", "JSON 数据", ".json"],
                  ] as const
                ).map(([format, label, extension]) => (
                  <a
                    key={format}
                    role="menuitem"
                    href={testSuiteDownloadUrl(
                      deploymentUrl,
                      artifact.suite_id,
                      format
                    )}
                    download
                    onClick={() => setExportOpen(false)}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-md px-2.5 py-2 text-xs text-foreground hover:bg-accent",
                      format === "xmind" &&
                        "bg-primary/10 font-medium text-primary hover:bg-primary/15"
                    )}
                  >
                    <span>{label}</span>
                    <span
                      className={cn(
                        "text-[11px] text-muted-foreground",
                        format === "xmind" && "text-primary"
                      )}
                    >
                      {extension}
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {viewMode === "list" && (
        <div className="flex shrink-0 overflow-x-auto border-b border-border px-3">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={cn(
                "whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground",
                activeTab === tab.id && "border-primary font-medium text-primary"
              )}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}（{tab.count}）
            </button>
          ))}
        </div>
      )}

      <div
        className={cn(
          "min-h-0 flex-1",
          viewMode === "list" ? "overflow-auto" : "overflow-hidden"
        )}
      >
        {!suite && !loadError && (
          <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
            <Loader2
              size={16}
              className="animate-spin"
            />
            正在加载完整结果...
          </div>
        )}
        {loadError && (
          <div className="p-4 text-center">
            <p className="text-sm text-destructive">{loadError}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3 border-border bg-card text-foreground hover:bg-accent"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              重新加载
            </Button>
          </div>
        )}

        {suite && viewMode === "xmind" && (
          <div className="h-full min-h-0 p-3">
            <TestCaseXmindView
              suite={suite}
              filteredCases={filteredCases}
              query={query}
              priorityFilter={priorityFilter}
              categoryFilter={categoryFilter}
              onQueryChange={setQuery}
              onPriorityFilterChange={setPriorityFilter}
              onCategoryFilterChange={setCategoryFilter}
            />
          </div>
        )}

        {suite && viewMode === "list" && activeTab === "cases" && (
          <>
            <div className="sticky top-0 z-10 space-y-2 border-b border-border bg-card p-3">
              <div className="relative">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索用例 ID、标题、测试点或步骤关键词"
                  className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
                  aria-label="搜索测试用例"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative">
                  <select
                    value={priorityFilter}
                    onChange={(event) => setPriorityFilter(event.target.value)}
                    aria-label="按优先级筛选"
                    className="h-8 min-w-[7.5rem] appearance-none rounded-md border border-border bg-background bg-none py-0 pl-2.5 pr-8 text-xs leading-5 text-foreground outline-none focus:border-primary"
                  >
                    <option value="all">全部优先级</option>
                    {PRIORITY_OPTIONS.map((priority) => (
                      <option
                        key={priority}
                        value={priority}
                      >
                        {priority}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={13}
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
                <div className="relative">
                  <select
                    value={categoryFilter}
                    onChange={(event) => setCategoryFilter(event.target.value)}
                    aria-label="按测试类型筛选"
                    className="h-8 min-w-[7rem] appearance-none rounded-md border border-border bg-background bg-none py-0 pl-2.5 pr-8 text-xs leading-5 text-foreground outline-none focus:border-primary"
                  >
                    <option value="all">全部类型</option>
                    {CATEGORY_OPTIONS.map((category) => (
                      <option
                        key={category}
                        value={category}
                      >
                        {CATEGORY_LABELS[category]}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={13}
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                </div>
                <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
                  显示 {filteredCases.length} / {suite.cases.length}
                </span>
              </div>
            </div>

            <div className="p-3">
              {filteredCases.length === 0 ? (
                <p className="p-6 text-center text-xs text-muted-foreground">
                  没有匹配的测试用例
                </p>
              ) : (
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                    <thead className="bg-muted/60 text-muted-foreground">
                      <tr>
                        <th className="w-24 px-2.5 py-2 font-medium">用例 ID</th>
                        <th className="px-2.5 py-2 font-medium">标题</th>
                        <th className="w-20 px-2.5 py-2 font-medium">优先级</th>
                        <th className="w-24 px-2.5 py-2 font-medium">类型</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCases.map((testCase) => {
                        const expanded = Boolean(expandedCases[testCase.id]);
                        return (
                          <React.Fragment key={testCase.id}>
                            <tr className="border-t border-border/70 align-top">
                              <td className="px-2.5 py-2 font-mono text-muted-foreground">
                                {testCase.id}
                              </td>
                              <td className="px-2.5 py-2">
                                <button
                                  type="button"
                                  className="flex w-full items-start justify-between gap-2 text-left text-foreground hover:text-primary"
                                  onClick={() =>
                                    setExpandedCases((current) => ({
                                      ...current,
                                      [testCase.id]: !expanded,
                                    }))
                                  }
                                >
                                  <span>{testCase.title}</span>
                                  {expanded ? (
                                    <ChevronUp
                                      size={14}
                                      className="shrink-0"
                                    />
                                  ) : (
                                    <ChevronDown
                                      size={14}
                                      className="shrink-0"
                                    />
                                  )}
                                </button>
                                <span className="mt-1 block text-muted-foreground">
                                  {testCase.point_id}
                                </span>
                              </td>
                              <td className="px-2.5 py-2">
                                <span
                                  className={cn(
                                    "inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none",
                                    priorityBadgeClass(testCase.priority)
                                  )}
                                >
                                  {testCase.priority}
                                </span>
                              </td>
                              <td className="px-2.5 py-2 text-foreground">
                                {CATEGORY_LABELS[testCase.category] ||
                                  testCase.category}
                              </td>
                            </tr>
                            {expanded && (
                              <tr className="border-t border-border/60 bg-muted/20">
                                <td
                                  colSpan={4}
                                  className="p-4"
                                >
                                  <div className="grid gap-4 md:grid-cols-2">
                                    <div>
                                      <h4 className="font-medium">前置条件</h4>
                                      <ul className="mt-1 list-inside list-disc text-muted-foreground">
                                        {testCase.preconditions.map(
                                          (item, index) => (
                                            <li key={index}>{item}</li>
                                          )
                                        )}
                                      </ul>
                                    </div>
                                    <div>
                                      <h4 className="font-medium">测试数据</h4>
                                      {testCase.test_data.length ? (
                                        <ul className="mt-1 list-inside list-disc text-muted-foreground">
                                          {testCase.test_data.map(
                                            (item, index) => (
                                              <li key={index}>{item}</li>
                                            )
                                          )}
                                        </ul>
                                      ) : (
                                        <p className="mt-1 text-muted-foreground">
                                          无
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <h4 className="mt-4 font-medium">
                                    步骤与预期结果
                                  </h4>
                                  <div className="mt-2 space-y-2">
                                    {testCase.steps.map((step, index) => (
                                      <div
                                        key={index}
                                        className="grid gap-1 rounded border border-border/60 p-2 md:grid-cols-2 md:gap-4"
                                      >
                                        <p>
                                          <span className="font-medium">
                                            步骤 {index + 1}：
                                          </span>
                                          {step.action}
                                        </p>
                                        <p>
                                          <span className="font-medium">
                                            预期：
                                          </span>
                                          {step.expected_result}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                  {testCase.assumptions.length > 0 && (
                                    <div className="mt-3">
                                      <h4 className="font-medium">
                                        假设与待确认
                                      </h4>
                                      <ul className="mt-1 list-inside list-disc text-muted-foreground">
                                        {testCase.assumptions.map(
                                          (item, index) => (
                                            <li key={index}>{item}</li>
                                          )
                                        )}
                                      </ul>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {suite && viewMode === "list" && activeTab === "points" && (
          <div className="space-y-2 p-3">
            {suite.points.map((point) => (
              <details
                key={point.id}
                className="rounded-md border border-border/70 p-3 text-xs"
              >
                <summary className="cursor-pointer font-medium text-foreground">
                  {point.id} · {point.title}
                </summary>
                <div className="mt-3 space-y-2 leading-5 text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">业务规则：</span>
                    {point.business_rule}
                  </p>
                  <p>
                    <span className="font-medium text-foreground">测试场景：</span>
                    {point.scenario}
                  </p>
                  <p className="whitespace-pre-wrap rounded bg-muted/30 p-2">
                    <span className="font-medium text-foreground">原文依据：</span>
                    {point.source_excerpt}
                  </p>
                </div>
              </details>
            ))}
          </div>
        )}

        {suite && viewMode === "list" && activeTab === "questions" && (
          <div className="p-4 text-sm text-foreground">
            {suite.open_questions.length ? (
              <ol className="list-inside list-decimal space-y-2">
                {suite.open_questions.map((question, index) => (
                  <li key={index}>{question}</li>
                ))}
              </ol>
            ) : (
              <p className="p-4 text-center text-muted-foreground">
                没有待澄清问题
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}