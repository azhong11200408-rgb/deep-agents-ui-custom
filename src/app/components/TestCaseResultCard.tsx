"use client";

import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Brain,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  List,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useChatContext } from "@/providers/ChatProvider";
import {
  fetchTestSuite,
  getCachedTestSuite,
  setCachedTestSuite,
  testSuiteDownloadUrl,
  updateTestSuite,
} from "@/app/utils/documentApi";
import { buildUpdatePayload } from "@/app/utils/suiteEditor";
import type {
  SuiteAuditSummary,
  TestCaseProgress,
  TestCaseSuiteArtifact,
  TestSuite,
  ToolCall,
} from "@/app/types/types";
import { cn } from "@/lib/utils";
import { getSkillDisplayName } from "@/app/utils/skills";
import { RunProgress } from "@/app/components/RunProgress";
import TestCaseXmindView, { type SuiteSaveStatus } from "./TestCaseXmindView";

const MAX_UNDO_HISTORY = 50;
const AUTOSAVE_DELAY_MS = 600;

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

function qualityScoreTone(score: number): "green" | "amber" | "red" {
  if (score >= 85) return "green";
  if (score >= 70) return "amber";
  return "red";
}

const QUALITY_TONE_CLASSES: Record<
  ReturnType<typeof qualityScoreTone>,
  string
> = {
  green: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600",
  amber: "border-amber-500/25 bg-amber-500/10 text-amber-700",
  red: "border-red-500/25 bg-red-500/10 text-red-600",
};

/** 生成完成时自动亮出的质量分徽标：>=85 绿、70–84 琥珀、<70 红 */
export function QualityScoreBadge({
  summary,
}: {
  summary: NonNullable<TestCaseSuiteArtifact["audit_summary"]>;
}) {
  const tone = qualityScoreTone(summary.quality_score);
  const title = [
    `质量分 ${summary.quality_score}`,
    `模糊预期 ${summary.vague_expectation_case_count} 条`,
    `疑似重复 ${summary.duplicate_pair_count} 对`,
    `仅正向覆盖的测试点 ${summary.positive_only_count} 个`,
    `优先级健康度：${summary.priority_status}`,
  ].join("\n");
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-7 shrink-0 items-center rounded-md border px-2 text-xs font-semibold tabular-nums",
        QUALITY_TONE_CLASSES[tone]
      )}
    >
      质量分 {summary.quality_score}
    </span>
  );
}

function ProgressLine({
  progress,
  result,
  status,
  onViewLogs,
}: {
  progress?: TestCaseProgress;
  result?: string;
  status: ToolCall["status"];
  onViewLogs?: () => void;
}) {
  const errorText =
    result && /^(生成失败|补漏失败|文档问答失败)/.test(result.trim())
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
      onViewLogs={onViewLogs}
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
  viewMode: externalViewMode,
  onViewModeChange,
  onQuickAction,
  onViewLogs,
}: {
  artifact?: TestCaseSuiteArtifact;
  progress?: TestCaseProgress;
  result?: string;
  status: ToolCall["status"];
  className?: string;
  /** 受控视图模式：传入时由父组件决定「列表 / 脑图」 */
  viewMode?: SuiteViewMode;
  onViewModeChange?: (mode: SuiteViewMode) => void;
  /** 「深度评审 / 测试报告」快捷指令：当前会话直接发送并自动 Pin 对应技能 */
  onQuickAction?: (kind: "review" | "report") => void;
  /** 点击查看右侧工作台「运行日志」 */
  onViewLogs?: () => void;
}) {
  const { deploymentUrl, isLoading, interrupt } = useChatContext();
  const [suite, setSuite] = useState<TestSuite | null>(() =>
    artifact?.suite_id
      ? getCachedTestSuite(deploymentUrl, artifact.suite_id)
      : null
  );
  const [liveAuditSummary, setLiveAuditSummary] =
    useState<SuiteAuditSummary | null>(null);
  const [saveStatus, setSaveStatus] = useState<SuiteSaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [historyCounts, setHistoryCounts] = useState<{
    undo: number;
    redo: number;
  }>({ undo: 0, redo: 0 });
  const undoStackRef = useRef<TestSuite[]>([]);
  const redoStackRef = useRef<TestSuite[]>([]);
  const latestSuiteRef = useRef<TestSuite | null>(suite);
  const saveTimerRef = useRef<number>(0);
  const saveVersionRef = useRef(0);
  const lastSavedVersionRef = useRef(0);
  const currentSuiteIdRef = useRef<string | undefined>(artifact?.suite_id);
  latestSuiteRef.current = suite;
  currentSuiteIdRef.current = artifact?.suite_id;

  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const forceReloadRef = useRef(false);
  const [activeTab, setActiveTab] = useState<ResultTab>("cases");
  const [expandedCases, setExpandedCases] = useState<Record<string, boolean>>(
    {}
  );
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [internalViewMode, setInternalViewMode] =
    useState<SuiteViewMode>("list");
  const viewMode = externalViewMode ?? internalViewMode;
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const onViewModeChangeRef = useRef(onViewModeChange);
  useEffect(() => {
    onViewModeChangeRef.current = onViewModeChange;
  }, [onViewModeChange]);

  const handleViewModeChange = useCallback((mode: SuiteViewMode) => {
    setInternalViewMode(mode);
    onViewModeChangeRef.current?.(mode);
  }, []);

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

  // 仅当 suite_id 从一个已有非空值变为另一个值时才重置为「列表」，
  // 避免首次挂载时把外部传入的 viewMode="xmind" 重置为 "list"
  const prevSuiteIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const nextSuiteId = artifact?.suite_id;
    const prevSuiteId = prevSuiteIdRef.current;
    prevSuiteIdRef.current = nextSuiteId;
    if (prevSuiteId && nextSuiteId && prevSuiteId !== nextSuiteId) {
      handleViewModeChange("list");
    }
  }, [artifact?.suite_id, handleViewModeChange]);

  const flushSave = useCallback(async () => {
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = 0;
    const target = latestSuiteRef.current;
    const version = saveVersionRef.current;
    if (!target || version <= lastSavedVersionRef.current) {
      return;
    }
    setSaveStatus("saving");
    setSaveError(null);
    try {
      const response = await updateTestSuite(
        deploymentUrl,
        target.suite_id,
        buildUpdatePayload(target)
      );
      if (currentSuiteIdRef.current !== target.suite_id) return;
      lastSavedVersionRef.current = Math.max(
        lastSavedVersionRef.current,
        version
      );
      if (response.audit_summary) {
        setLiveAuditSummary(response.audit_summary);
      }
      if (saveVersionRef.current === version) {
        setSaveStatus("saved");
      } else {
        // 请求期间又有新编辑，立即继续落盘
        saveTimerRef.current = window.setTimeout(() => {
          void flushSave();
        }, 250);
      }
    } catch (error: unknown) {
      if (currentSuiteIdRef.current !== target.suite_id) return;
      const message =
        error instanceof Error ? error.message : "测试套件保存失败";
      setSaveStatus("error");
      setSaveError(message);
      toast.error(message);
    }
  }, [deploymentUrl]);

  const commitSuiteEdit = useCallback(
    (nextSuite: TestSuite, recordHistory = true) => {
      const previous = latestSuiteRef.current;
      if (recordHistory && previous && previous !== nextSuite) {
        const nextUndo = [...undoStackRef.current, previous];
        if (nextUndo.length > MAX_UNDO_HISTORY) {
          nextUndo.shift();
        }
        undoStackRef.current = nextUndo;
        redoStackRef.current = [];
        setHistoryCounts({ undo: nextUndo.length, redo: 0 });
      }
      latestSuiteRef.current = nextSuite;
      setSuite(nextSuite);
      setCachedTestSuite(deploymentUrl, nextSuite);
      saveVersionRef.current += 1;
      setSaveStatus("dirty");
      setSaveError(null);
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void flushSave();
      }, AUTOSAVE_DELAY_MS);
    },
    [deploymentUrl, flushSave]
  );

  const handleUndo = useCallback(() => {
    const current = latestSuiteRef.current;
    if (!current || undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current, current];
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    commitSuiteEdit(prev, false);
  }, [commitSuiteEdit]);

  const handleRedo = useCallback(() => {
    const current = latestSuiteRef.current;
    if (!current || redoStackRef.current.length === 0) return;
    const next = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current, current];
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
    commitSuiteEdit(next, false);
  }, [commitSuiteEdit]);

  useEffect(() => {
    const suiteId = artifact?.suite_id;
    if (!suiteId) return;
    let cancelled = false;
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = 0;
    undoStackRef.current = [];
    redoStackRef.current = [];
    saveVersionRef.current = 0;
    lastSavedVersionRef.current = 0;
    setHistoryCounts({ undo: 0, redo: 0 });
    setSaveStatus("idle");
    setSaveError(null);
    setLiveAuditSummary(null);

    const force = forceReloadRef.current;
    forceReloadRef.current = false;
    const cached = !force ? getCachedTestSuite(deploymentUrl, suiteId) : null;

    setSuite(cached);
    setLoadError(null);
    setActiveTab("cases");
    setExpandedCases({});
    setQuery("");
    setPriorityFilter("all");
    setCategoryFilter("all");

    if (!cached) {
      fetchTestSuite(deploymentUrl, suiteId, { force })
        .then((data) => {
          if (!cancelled) setSuite(data);
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setLoadError(error instanceof Error ? error.message : "结果加载失败");
          }
        });
    }

    return () => {
      cancelled = true;
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = 0;
      const pending = latestSuiteRef.current;
      if (
        pending &&
        pending.suite_id === suiteId &&
        saveVersionRef.current > lastSavedVersionRef.current
      ) {
        lastSavedVersionRef.current = saveVersionRef.current;
        void updateTestSuite(
          deploymentUrl,
          pending.suite_id,
          buildUpdatePayload(pending)
        );
      }
    };
  }, [artifact?.suite_id, deploymentUrl, reloadToken]);

  // 预构建检索索引，避免每次输入按键遍历上千条步骤做字符串拼接
  const caseSearchIndex = useMemo(() => {
    const index = new Map<string, string>();
    if (!suite) return index;
    for (let i = 0; i < suite.cases.length; i++) {
      const testCase = suite.cases[i];
      const parts: string[] = [
        testCase.id,
        testCase.title,
        testCase.point_id,
        ...testCase.test_data,
        ...testCase.assumptions,
      ];
      for (let j = 0; j < testCase.steps.length; j++) {
        const step = testCase.steps[j];
        parts.push(step.action, step.expected_result);
      }
      index.set(testCase.id, parts.join(" ").toLowerCase());
    }
    return index;
  }, [suite]);

  const filteredCases = useMemo(() => {
    if (!suite) return [];
    const keyword = deferredQuery.trim().toLowerCase();
    if (!keyword && priorityFilter === "all" && categoryFilter === "all") {
      return suite.cases;
    }
    return suite.cases.filter((testCase) => {
      if (priorityFilter !== "all" && testCase.priority !== priorityFilter) {
        return false;
      }
      if (categoryFilter !== "all" && testCase.category !== categoryFilter) {
        return false;
      }
      if (!keyword) return true;
      return (caseSearchIndex.get(testCase.id) ?? "").includes(keyword);
    });
  }, [suite, caseSearchIndex, deferredQuery, priorityFilter, categoryFilter]);

  if (!artifact) {
    return (
      <div className={className}>
        <ProgressLine
          progress={progress}
          result={result}
          status={status}
          onViewLogs={onViewLogs}
        />
      </div>
    );
  }

  const appliedSkills = Array.from(
    new Set([
      ...(artifact.applied_skills ?? []),
      ...(suite?.applied_skills ?? []),
    ])
  ).filter((name) => typeof name === "string" && name.trim().length > 0);

  const quickActionDisabled = isLoading || interrupt !== undefined;
  const quickButtonClass =
    "inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";

  const displayTitle = suite?.title ?? artifact.title;
  const pointCount = suite ? suite.points.length : artifact.point_count;
  const caseCount = suite ? suite.cases.length : artifact.case_count;
  const questionCount = suite
    ? suite.open_questions.length
    : artifact.question_count;
  const effectiveAuditSummary = liveAuditSummary ?? artifact.audit_summary;

  const tabs: Array<{ id: ResultTab; label: string; count: number }> = [
    { id: "cases", label: "测试用例", count: caseCount },
    { id: "points", label: "测试点", count: pointCount },
    { id: "questions", label: "待澄清问题", count: questionCount },
  ];

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card",
        className
      )}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-3">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3
              className="truncate text-sm font-semibold text-foreground"
              title={`${displayTitle} - 测试套件`}
            >
              {displayTitle} - 测试套件
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {pointCount} 个测试点 · {caseCount} 条用例 · {questionCount} 个待澄清问题
            </p>
          </div>
          {effectiveAuditSummary && (
            <QualityScoreBadge summary={effectiveAuditSummary} />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onQuickAction && (
            <>
              <button
                type="button"
                onClick={() => onQuickAction("review")}
                disabled={quickActionDisabled}
                className={quickButtonClass}
                title="自动 Pin「qa-suite-review」并在当前会话发起深度评审"
              >
                <Sparkles size={13} />
                深度评审
              </button>
              <button
                type="button"
                onClick={() => onQuickAction("report")}
                disabled={quickActionDisabled}
                className={quickButtonClass}
                title="自动 Pin「qa-test-report」并在当前会话生成提测准入测试报告"
              >
                <FileText size={13} />
                测试报告
              </button>
            </>
          )}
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
              onClick={() => {
                if (saveVersionRef.current > lastSavedVersionRef.current) {
                  void flushSave();
                }
                setExportOpen((open) => !open);
              }}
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
                        "bg-[hsl(var(--primary)/0.1)] font-medium text-[hsl(var(--primary))] hover:bg-[hsl(var(--primary)/0.15)]"
                    )}
                  >
                    <span>{label}</span>
                    <span
                      className={cn(
                        "text-[11px] text-muted-foreground",
                        format === "xmind" && "text-[hsl(var(--primary))]"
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

      {appliedSkills.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1 font-medium">
            <Sparkles
              size={11}
              className="text-[hsl(var(--primary))]"
            />
            生效技能
          </span>
          {appliedSkills.map((name) => (
            <span
              key={name}
              title={name}
              className="inline-flex items-center rounded-full border border-[hsl(var(--primary)/0.2)] bg-[hsl(var(--primary)/0.06)] px-2 py-0.5 leading-none text-[hsl(var(--primary))]"
            >
              {getSkillDisplayName(name)}
            </span>
          ))}
        </div>
      )}

      {viewMode === "list" && (
        <div className="flex shrink-0 overflow-x-auto border-b border-border px-3">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={cn(
                "whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-xs text-muted-foreground transition-colors hover:text-foreground",
                activeTab === tab.id &&
                  "border-[hsl(var(--primary))] font-medium text-[hsl(var(--primary))]"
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
              onClick={() => {
                forceReloadRef.current = true;
                setReloadToken((value) => value + 1);
              }}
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
              highlightQuery={deferredQuery}
              priorityFilter={priorityFilter}
              categoryFilter={categoryFilter}
              onQueryChange={setQuery}
              onPriorityFilterChange={setPriorityFilter}
              onCategoryFilterChange={setCategoryFilter}
              onSuiteChange={(nextSuite) => commitSuiteEdit(nextSuite, true)}
              saveStatus={saveStatus}
              saveError={saveError}
              onSaveNow={() => void flushSave()}
              canUndo={historyCounts.undo > 0}
              canRedo={historyCounts.redo > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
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
                                  className="flex w-full items-start justify-between gap-2 text-left text-foreground hover:text-[hsl(var(--primary))]"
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