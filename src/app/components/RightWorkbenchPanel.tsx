"use client";

import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Circle,
  Compass,
  Download,
  ExternalLink,
  Eye,
  FileSearch,
  FileText,
  Globe,
  Loader2,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import type {
  ActiveDocument,
  CaseCategory,
  PrdCleanArtifact,
  PrdCleanProgress,
  PrdPageProgress,
  Priority,
  TaskDistribution,
  TaskStageStatus,
  TodoItem,
  ToolCall,
} from "@/app/types/types";
import { cn } from "@/lib/utils";
import { useChatContext } from "@/providers/ChatProvider";
import { useProcessedMessages } from "@/app/hooks/useProcessedMessages";
import { FilesPopover } from "@/app/components/TasksFilesSidebar";
import { MarkdownContent } from "@/app/components/MarkdownContent";
import { isSuiteToolCall } from "@/app/utils/skills";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  fetchPrdIssues,
  prdCleanDownloadUrl,
  prdIssuesDownloadUrl,
  promotePrdJobToDocument,
} from "@/app/utils/documentApi";
import {
  TestCaseResultCard,
  type SuiteViewMode,
} from "@/app/components/TestCaseResultCard";
import { RunLogsPanel } from "@/app/components/RunLogsPanel";
import type { AgentMeta } from "@/lib/agents";

export type WorkbenchTab =
  | "distribution"
  | "suite"
  | "progress"
  | "sources"
  | "pages"
  | "audit"
  | "files"
  | "logs";

interface RightWorkbenchPanelProps {
  agent: AgentMeta;
  activeTab: WorkbenchTab;
  onTabChange: (tab: WorkbenchTab) => void;
  onClose: () => void;
  selectedToolCallId?: string | null;
  selectedLogRunId?: string | null;
  isTaskRunning?: boolean;
  suiteViewMode?: SuiteViewMode;
  onSuiteViewModeChange?: (mode: SuiteViewMode) => void;
  /** PRD 清洗「一键送去生成测试用例」：父组件负责切换智能体、新会话并预挂载文档 */
  onPromotePrdToDocument?: (document: ActiveDocument) => void;
  /** 结果套件快捷指令：在当前会话直接发送并自动 Pin 对应技能 */
  onSuiteQuickAction?: (kind: "review" | "report") => void;
}

const PRIORITY_META: Array<{
  key: Priority;
  label: string;
  bar: string;
}> = [
  { key: "P0", label: "P0 阻断", bar: "bg-red-500" },
  { key: "P1", label: "P1 高", bar: "bg-amber-500" },
  { key: "P2", label: "P2 中", bar: "bg-sky-500" },
  { key: "P3", label: "P3 低", bar: "bg-slate-400" },
];

const CATEGORY_META: Array<{
  key: CaseCategory;
  label: string;
  dot: string;
}> = [
  { key: "positive", label: "正向", dot: "bg-emerald-500" },
  { key: "negative", label: "反向", dot: "bg-rose-500" },
  { key: "boundary", label: "边界", dot: "bg-sky-500" },
  { key: "permission", label: "权限", dot: "bg-violet-500" },
  { key: "exception", label: "异常", dot: "bg-amber-500" },
  { key: "state_transition", label: "状态转换", dot: "bg-cyan-500" },
];

const STAGE_STATUS_LABEL: Record<TaskStageStatus, string> = {
  pending: "待开始",
  running: "进行中",
  done: "已完成",
  error: "失败",
};

function formatElapsedMs(ms: number): string {
  const seconds = Math.max(0, ms || 0) / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)} 秒`;
  return `${Math.round(seconds)} 秒`;
}

function StageIcon({
  status,
  size = 13,
}: {
  status: TaskStageStatus;
  size?: number;
}) {
  if (status === "running") {
    return (
      <Loader2
        size={size}
        className="shrink-0 animate-spin text-[hsl(var(--primary))]"
      />
    );
  }
  if (status === "done") {
    return (
      <CheckCircle2
        size={size}
        className="shrink-0 text-[color:var(--color-success)]"
      />
    );
  }
  if (status === "error") {
    return (
      <AlertCircle
        size={size}
        className="shrink-0 text-destructive"
      />
    );
  }
  return (
    <Circle
      size={size}
      className="shrink-0 text-muted-foreground/60"
    />
  );
}

function TodoStatusIcon({ status }: { status: TodoItem["status"] }) {
  if (status === "completed") {
    return (
      <CheckCircle2
        size={13}
        className="mt-0.5 shrink-0 text-[color:var(--color-success)]"
      />
    );
  }
  if (status === "in_progress") {
    return (
      <Loader2
        size={13}
        className="mt-0.5 shrink-0 animate-spin text-[hsl(var(--primary))]"
      />
    );
  }
  return (
    <Circle
      size={11}
      className="mt-1 shrink-0 text-muted-foreground/60"
    />
  );
}

function TodoList({ todos }: { todos: TodoItem[] }) {
  if (todos.length === 0) return null;
  return (
    <section>
      <h4 className="m-0 mb-2 text-xs font-semibold text-foreground">
        待办事项（{todos.length}）
      </h4>
      <div className="space-y-1.5 rounded-lg border border-border bg-card p-2.5">
        {todos.map((todo, index) => (
          <div
            key={`${todo.id}-${index}`}
            className="flex items-start gap-2 text-xs leading-5"
          >
            <TodoStatusIcon status={todo.status} />
            <span
              className={cn(
                "min-w-0 flex-1 break-words",
                todo.status === "completed"
                  ? "text-muted-foreground line-through"
                  : "text-foreground"
              )}
            >
              {todo.content}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function FilesSection({
  files,
  setFiles,
  editDisabled,
}: {
  files: Record<string, string>;
  setFiles: (files: Record<string, string>) => Promise<void>;
  editDisabled: boolean;
}) {
  const fileCount = Object.keys(files).length;
  if (fileCount === 0) return null;
  return (
    <section>
      <h4 className="m-0 mb-2 text-xs font-semibold text-foreground">
        相关文件（{fileCount}）
      </h4>
      <div className="rounded-lg border border-border bg-card p-2.5">
        <FilesPopover
          files={files}
          setFiles={setFiles}
          editDisabled={editDisabled}
        />
      </div>
    </section>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <Icon
        size={20}
        className="text-muted-foreground/70"
      />
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="m-0 text-xs leading-5 text-muted-foreground">{description}</p>
    </div>
  );
}

/* ---------- 通用工具调用列表（research / prd_clean / 自定义智能体） ---------- */

function ToolCallStatusIcon({
  toolCall,
  isLoading,
}: {
  toolCall: ToolCall;
  isLoading: boolean;
}) {
  const rawStatus = toolCall.status ?? "pending";
  if (rawStatus === "pending") {
    return (
      <Loader2
        size={13}
        className={cn(
          "shrink-0",
          isLoading ? "animate-spin text-[hsl(var(--primary))]" : "text-muted-foreground/60"
        )}
      />
    );
  }
  if (rawStatus === "error") {
    return (
      <AlertCircle
        size={13}
        className="shrink-0 text-destructive"
      />
    );
  }
  if (rawStatus === "interrupted") {
    return (
      <AlertCircle
        size={13}
        className="shrink-0 text-orange-500"
      />
    );
  }
  return (
    <CheckCircle2
      size={13}
      className="shrink-0 text-[color:var(--color-success)]"
    />
  );
}

function ToolCallStatusLabel({
  toolCall,
  isLoading,
}: {
  toolCall: ToolCall;
  isLoading: boolean;
}) {
  switch (toolCall.status) {
    case "completed":
      return "已完成";
    case "error":
      return "失败";
    case "interrupted":
      return "已中断";
    default:
      return isLoading ? "进行中" : "等待中";
  }
}

interface ToolCallRowSpec {
  key: string;
  toolCall: ToolCall;
  title: string;
  meta?: string;
  detail?: string;
}

function ToolCallRows({
  rows,
  isLoading,
}: {
  rows: ToolCallRowSpec[];
  isLoading: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-card p-2.5">
      {rows.map((row) => (
        <div
          key={row.key}
          className="flex items-start gap-2 text-xs leading-5"
        >
          <ToolCallStatusIcon
            toolCall={row.toolCall}
            isLoading={isLoading}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="min-w-0 truncate font-medium text-foreground">
                {row.title}
              </span>
              <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                <ToolCallStatusLabel
                  toolCall={row.toolCall}
                  isLoading={isLoading}
                />
              </span>
            </div>
            {row.meta && (
              <div className="truncate text-[11px] text-muted-foreground">
                {row.meta}
              </div>
            )}
            {row.detail && (
              <div className="mt-1 whitespace-pre-wrap break-words rounded bg-muted/40 p-2 text-[11px] leading-5 text-muted-foreground">
                {row.detail}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="m-0 mb-2 text-xs font-semibold text-foreground">{children}</h4>
  );
}

/* ---------- research ---------- */

interface SearchSource {
  title?: string;
  url?: string;
  content?: string;
}

/** 安全解析 internet_search 工具结果中的来源列表，解析失败返回空数组 */
function parseSearchSources(result?: string): SearchSource[] {
  if (!result) return [];
  try {
    const parsed: unknown = JSON.parse(result);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === "object" &&
          Array.isArray((parsed as { results?: unknown }).results)
        ? (parsed as { results: unknown[] }).results
        : null;
    if (!list) return [];
    return list
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map((item) => ({
        title: typeof item.title === "string" ? item.title : undefined,
        url: typeof item.url === "string" ? item.url : undefined,
        content: typeof item.content === "string" ? item.content : undefined,
      }));
  } catch {
    return [];
  }
}

function ResearchProgressContent({
  todos,
  searchCalls,
  isLoading,
}: {
  todos: TodoItem[];
  searchCalls: ToolCall[];
  isLoading: boolean;
}) {
  if (todos.length === 0 && searchCalls.length === 0) {
    return (
      <EmptyState
        icon={Compass}
        title="等待研究开始"
        description="发送调研问题后，这里会展示研究待办与每一次联网检索的查询词和状态。"
      />
    );
  }
  return (
    <div className="space-y-4 p-3">
      <TodoList todos={todos} />
      {searchCalls.length > 0 && (
        <section>
          <SectionTitle>联网检索（{searchCalls.length}）</SectionTitle>
          <ToolCallRows
            isLoading={isLoading}
            rows={searchCalls.map((toolCall, index) => {
              const query =
                typeof toolCall.args?.query === "string"
                  ? toolCall.args.query
                  : "";
              const sourceCount = parseSearchSources(toolCall.result).length;
              return {
                key: toolCall.id || `search-${index}`,
                toolCall,
                title: query || "未命名查询",
                meta: [
                  typeof toolCall.args?.topic === "string"
                    ? `主题：${toolCall.args.topic}`
                    : "",
                  sourceCount > 0 ? `命中 ${sourceCount} 条来源` : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              };
            })}
          />
        </section>
      )}
    </div>
  );
}

function ResearchSourcesContent({
  searchCalls,
  files,
  setFiles,
  editDisabled,
}: {
  searchCalls: ToolCall[];
  files: Record<string, string>;
  setFiles: (files: Record<string, string>) => Promise<void>;
  editDisabled: boolean;
}) {
  const sources = useMemo(() => {
    const seen = new Set<string>();
    const result: Array<SearchSource & { key: string }> = [];
    searchCalls.forEach((toolCall, callIndex) => {
      parseSearchSources(toolCall.result).forEach((source, index) => {
        const key = source.url || `${callIndex}-${index}`;
        if (seen.has(key)) return;
        seen.add(key);
        result.push({ ...source, key });
      });
    });
    return result;
  }, [searchCalls]);

  const fileCount = Object.keys(files).length;

  if (sources.length === 0 && fileCount === 0) {
    return (
      <EmptyState
        icon={Globe}
        title="暂无来源与报告"
        description="联网检索完成后，这里会列出命中的来源卡片；研究报告若写入文件也会在此展示。"
      />
    );
  }

  return (
    <div className="space-y-4 p-3">
      {sources.length > 0 && (
        <section>
          <SectionTitle>参考来源（{sources.length}）</SectionTitle>
          <div className="space-y-2">
            {sources.map((source) => (
              <div
                key={source.key}
                className="rounded-lg border border-border bg-card p-2.5"
              >
                <div className="flex items-start gap-2">
                  <Globe
                    size={13}
                    className="mt-1 shrink-0 text-[hsl(var(--primary))]"
                  />
                  <div className="min-w-0 flex-1">
                    {source.url ? (
                      <a
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-xs font-medium text-foreground hover:text-[hsl(var(--primary))]"
                        title={source.url}
                      >
                        <span className="truncate">
                          {source.title || source.url}
                        </span>
                        <ExternalLink size={11} className="shrink-0" />
                      </a>
                    ) : (
                      <span className="block truncate text-xs font-medium text-foreground">
                        {source.title || "未命名来源"}
                      </span>
                    )}
                    {source.url && (
                      <div className="truncate text-[11px] text-muted-foreground">
                        {source.url}
                      </div>
                    )}
                    {source.content && (
                      <p className="m-0 mt-1 line-clamp-3 text-[11px] leading-5 text-muted-foreground">
                        {source.content}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <FilesSection
        files={files}
        setFiles={setFiles}
        editDisabled={editDisabled}
      />
    </div>
  );
}

/* ---------- prd_clean ---------- */

const ROUTE_LABEL: Record<string, { text: string; className: string }> = {
  vision: {
    text: "视觉",
    className: "border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400",
  },
  text: {
    text: "纯文快通道",
    className:
      "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  cache: {
    text: "缓存",
    className: "border-border bg-muted text-muted-foreground",
  },
};

function PrdPageStatusIcon({ status }: { status: PrdPageProgress["status"] }) {
  if (status === "running") {
    return (
      <Loader2
        size={13}
        className="shrink-0 animate-spin text-[hsl(var(--primary))]"
      />
    );
  }
  if (status === "done") {
    return (
      <CheckCircle2
        size={13}
        className="shrink-0 text-[color:var(--color-success)]"
      />
    );
  }
  if (status === "error") {
    return (
      <AlertCircle
        size={13}
        className="shrink-0 text-destructive"
      />
    );
  }
  return (
    <Circle
      size={12}
      className="shrink-0 text-muted-foreground/50"
    />
  );
}

function PrdPagesContent({
  todos,
  toolCalls,
  latestCleanCall,
  isLoading,
}: {
  todos: TodoItem[];
  toolCalls: ToolCall[];
  latestCleanCall: ToolCall | null;
  isLoading: boolean;
}) {
  const liveProgress =
    latestCleanCall?.progress?.type === "prd_clean_progress"
      ? (latestCleanCall.progress as PrdCleanProgress)
      : undefined;
  const artifact = latestCleanCall?.prdArtifact as PrdCleanArtifact | undefined;

  const pages: PrdPageProgress[] =
    (liveProgress?.pages && liveProgress.pages.length > 0
      ? liveProgress.pages
      : artifact?.pages) ?? [];

  const total = liveProgress?.total || artifact?.kept_count || pages.length;
  const completed =
    liveProgress?.completed ??
    (artifact
      ? artifact.kept_count
      : pages.filter((p) => p.status === "done" || p.status === "error").length);
  const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
  const visionCount = liveProgress?.vision_count ?? artifact?.vision_count ?? 0;
  const textCount = liveProgress?.text_count ?? artifact?.text_count ?? 0;
  const cachedCount = liveProgress?.cached_count ?? artifact?.cached_count ?? 0;
  const converter = liveProgress?.converter ?? artifact?.converter;

  if (!latestCleanCall && todos.length === 0 && toolCalls.length === 0) {
    return (
      <EmptyState
        icon={FileSearch}
        title="等待清洗任务开始"
        description="上传 PRD 并发送清洗指令后，这里会实时展示拆页、并发逐页提取进度与通道分布。"
      />
    );
  }

  return (
    <div className="space-y-4 p-3">
      {latestCleanCall && (
        <section className="space-y-2.5">
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground">
                并发逐页提取进度
              </span>
              <span className="tabular-nums text-muted-foreground">
                {total > 0 ? `${completed}/${total} 页 (${pct}%)` : "准备中…"}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full bg-primary transition-[width] duration-300 ease-out",
                  liveProgress?.stage === "extracting" && "progress-active"
                )}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              {converter && (
                <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-muted-foreground">
                  引擎：{converter}
                </span>
              )}
              <span className="rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-sky-600 dark:text-sky-400">
                视觉 {visionCount}
              </span>
              <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-emerald-600 dark:text-emerald-400">
                纯文 {textCount}
              </span>
              {cachedCount > 0 && (
                <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-muted-foreground">
                  缓存 {cachedCount}
                </span>
              )}
            </div>
            {liveProgress?.detail && (
              <p className="m-0 mt-2 text-[11px] leading-5 text-muted-foreground">
                {liveProgress.detail}
              </p>
            )}
          </div>

          {pages.length > 0 && (
            <div>
              <SectionTitle>页面提取明细（{pages.length}）</SectionTitle>
              <div className="space-y-1 rounded-lg border border-border bg-card p-2">
                {pages.map((page) => {
                  const routeMeta =
                    page.route && ROUTE_LABEL[page.route]
                      ? ROUTE_LABEL[page.route]
                      : null;
                  return (
                    <div
                      key={page.page_no}
                      className="flex items-center gap-2 rounded px-1.5 py-1 text-xs leading-5 hover:bg-muted/40"
                    >
                      <PrdPageStatusIcon status={page.status} />
                      <span className="w-9 shrink-0 font-mono text-[11px] text-muted-foreground">
                        p{String(page.page_no).padStart(2, "0")}
                      </span>
                      <span
                        className="min-w-0 flex-1 truncate text-foreground"
                        title={page.title ?? page.error ?? undefined}
                      >
                        {page.error
                          ? page.error
                          : page.title || (page.status === "running" ? "正在提取…" : "排队中")}
                      </span>
                      {typeof page.anomaly_count === "number" &&
                        page.anomaly_count > 0 && (
                          <span className="shrink-0 rounded-full border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--color-warning)]">
                            {page.anomaly_count} 异常
                          </span>
                        )}
                      {routeMeta && (
                        <span
                          className={cn(
                            "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none",
                            routeMeta.className
                          )}
                        >
                          {routeMeta.text}
                        </span>
                      )}
                      {typeof page.elapsed_ms === "number" &&
                        page.elapsed_ms > 0 && (
                          <span className="w-10 shrink-0 text-right font-mono text-[10px] tabular-nums text-muted-foreground">
                            {(page.elapsed_ms / 1000).toFixed(1)}s
                          </span>
                        )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
      <TodoList todos={todos} />
      {!latestCleanCall && toolCalls.length > 0 && (
        <section>
          <SectionTitle>清洗步骤（{toolCalls.length}）</SectionTitle>
          <ToolCallRows
            isLoading={isLoading}
            rows={toolCalls.map((toolCall, index) => {
              const isTask = toolCall.name === "task";
              const subagentType =
                typeof toolCall.args?.subagent_type === "string"
                  ? toolCall.args.subagent_type
                  : "";
              const description =
                typeof toolCall.args?.description === "string"
                  ? toolCall.args.description
                  : "";
              const title = isTask
                ? subagentType || "子智能体"
                : toolCall.name === "parse_prd"
                  ? "解析 PRD"
                  : toolCall.name;
              return {
                key: toolCall.id || `prd-${index}`,
                toolCall,
                title,
                meta: description
                  .split("\n")
                  .map((line) => line.trim())
                  .find(Boolean),
              };
            })}
          />
        </section>
      )}
    </div>
  );
}

function PrdAuditContent({
  prdJob,
  cleanArtifact,
  toolCalls,
  files,
  setFiles,
  editDisabled,
  isLoading,
  onPromoteToDocument,
}: {
  prdJob: {
    job_id: string;
    manifest_path: string;
    clean_prd_path: string;
    issues_path: string;
  } | null;
  cleanArtifact?: PrdCleanArtifact | null;
  toolCalls: ToolCall[];
  files: Record<string, string>;
  setFiles: (files: Record<string, string>) => Promise<void>;
  editDisabled: boolean;
  isLoading: boolean;
  /** 一键送去生成测试用例：回调返回已预挂载的文档，由父组件切换智能体/新会话 */
  onPromoteToDocument?: (document: ActiveDocument) => void;
}) {
  const { deploymentUrl } = useChatContext();
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [issuesMarkdown, setIssuesMarkdown] = useState<string | null>(null);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [promoting, setPromoting] = useState(false);

  const handlePreviewIssues = async () => {
    if (!prdJob) return;
    setIssuesOpen(true);
    if (issuesMarkdown !== null || issuesLoading) return;
    setIssuesLoading(true);
    try {
      const data = await fetchPrdIssues(deploymentUrl, prdJob.job_id);
      setIssuesMarkdown(data.markdown || "（暂无疑点记录）");
    } catch (error) {
      setIssuesMarkdown(
        `疑点加载失败：${error instanceof Error ? error.message : "请稍后重试"}`
      );
    } finally {
      setIssuesLoading(false);
    }
  };

  const handlePromote = async () => {
    if (!prdJob || !onPromoteToDocument || promoting) return;
    setPromoting(true);
    try {
      const document = await promotePrdJobToDocument(
        deploymentUrl,
        prdJob.job_id
      );
      onPromoteToDocument(document);
      toast.success("清洗版 PRD 已送去生成测试用例", {
        description: `已在新会话中挂载 ${document.filename}`,
      });
    } catch (error) {
      toast.error(
        `送去生成失败：${error instanceof Error ? error.message : "请稍后重试"}`
      );
    } finally {
      setPromoting(false);
    }
  };

  const fileCount = Object.keys(files).length;
  if (!prdJob && !cleanArtifact && toolCalls.length === 0 && fileCount === 0) {
    return (
      <EmptyState
        icon={Sparkles}
        title="暂无清洗结果"
        description="清洗完成后，这里会展示成稿与疑点文件路径、保存结果摘要，以及可在线查看的文件。"
      />
    );
  }
  const smallButtonClass =
    "inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <div className="space-y-4 p-3">
      {cleanArtifact && (
        <section className="grid grid-cols-3 gap-2">
          {[
            { label: "需求条目", value: cleanArtifact.item_count },
            {
              label: "高危标签",
              value:
                (cleanArtifact.tag_counts?.NOT_DEVELOPED ?? 0) +
                (cleanArtifact.tag_counts?.SUSPECT_BUG ?? 0) +
                (cleanArtifact.tag_counts?.ENTRY_ONLY ?? 0),
            },
            {
              label: "总耗时",
              value:
                typeof cleanArtifact.total_elapsed_ms === "number"
                  ? `${(cleanArtifact.total_elapsed_ms / 1000).toFixed(1)}s`
                  : "—",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-border bg-card px-2.5 py-2"
            >
              <div className="text-base font-semibold tabular-nums leading-6 text-foreground">
                {item.value}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {item.label}
              </div>
            </div>
          ))}
        </section>
      )}
      {prdJob && (
        <section>
          <SectionTitle>清洗任务</SectionTitle>
          <div className="space-y-1.5 rounded-lg border border-border bg-card p-2.5 text-xs">
            {[
              ["任务 ID", prdJob.job_id],
              ["页面清单", prdJob.manifest_path],
              ["清洗成稿", prdJob.clean_prd_path],
              ["疑点清单", prdJob.issues_path],
            ].map(([label, value]) => (
              <div
                key={label}
                className="flex items-start gap-2 leading-5"
              >
                <span className="w-16 shrink-0 text-muted-foreground">{label}</span>
                <span
                  className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground"
                  title={value}
                >
                  {value}
                </span>
              </div>
            ))}
          </div>
          {/* 清洗结果操作栏：预览 / 下载 / 一键送去生成测试用例 */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handlePreviewIssues()}
              className={smallButtonClass}
              title="在线查看待澄清疑点"
            >
              <Eye size={13} />
              预览疑点
            </button>
            <a
              href={prdCleanDownloadUrl(deploymentUrl, prdJob.job_id, "md")}
              download
              className={smallButtonClass}
              title="下载清洗版 Markdown"
            >
              <Download size={13} />
              清洗版 .md
            </a>
            <a
              href={prdCleanDownloadUrl(deploymentUrl, prdJob.job_id, "json")}
              download
              className={smallButtonClass}
              title="下载清洗版 JSON"
            >
              <Download size={13} />
              .json
            </a>
            <a
              href={prdIssuesDownloadUrl(deploymentUrl, prdJob.job_id)}
              download
              className={smallButtonClass}
              title="下载疑点清单 Markdown"
            >
              <Download size={13} />
              疑点 .md
            </a>
            <button
              type="button"
              onClick={() => void handlePromote()}
              disabled={!onPromoteToDocument || promoting || editDisabled}
              className="ml-auto inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              title="把清洗版 PRD 作为文档挂到用例生成智能体的新会话"
            >
              {promoting ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Send size={13} />
              )}
              一键送去生成测试用例
            </button>
          </div>
        </section>
      )}
      {toolCalls.length > 0 && (
        <section>
          <SectionTitle>保存结果（{toolCalls.length}）</SectionTitle>
          <ToolCallRows
            isLoading={isLoading}
            rows={toolCalls.map((toolCall, index) => ({
              key: toolCall.id || `save-${index}`,
              toolCall,
              title:
                toolCall.name === "save_clean_prd"
                  ? "保存清洗成稿"
                  : toolCall.name === "save_issues"
                    ? "保存疑点清单"
                    : toolCall.name,
              detail: toolCall.result,
            }))}
          />
        </section>
      )}
      <FilesSection
        files={files}
        setFiles={setFiles}
        editDisabled={editDisabled}
      />
      <Dialog open={issuesOpen} onOpenChange={setIssuesOpen}>
        <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>待澄清疑点</DialogTitle>
            <DialogDescription>
              {prdJob ? `清洗任务 ${prdJob.job_id}` : "清洗任务"}
            </DialogDescription>
          </DialogHeader>
          {issuesLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 size={16} className="animate-spin" />
              正在加载疑点…
            </div>
          ) : (
            <div className="text-sm">
              <MarkdownContent content={issuesMarkdown ?? ""} />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ---------- 自定义智能体（未知图名 / UUID） ---------- */

function GenericProgressContent({
  todos,
  toolCalls,
  isLoading,
  agentName,
}: {
  todos: TodoItem[];
  toolCalls: ToolCall[];
  isLoading: boolean;
  agentName: string;
}) {
  if (todos.length === 0 && toolCalls.length === 0) {
    return (
      <EmptyState
        icon={Activity}
        title="等待任务开始"
        description={`发送消息后，这里会展示「${agentName}」的待办事项与工具调用进度。`}
      />
    );
  }
  return (
    <div className="space-y-4 p-3">
      <TodoList todos={todos} />
      {toolCalls.length > 0 && (
        <section>
          <SectionTitle>工具调用（{toolCalls.length}）</SectionTitle>
          <ToolCallRows
            isLoading={isLoading}
            rows={toolCalls.map((toolCall, index) => ({
              key: toolCall.id || `tool-${index}`,
              toolCall,
              title: toolCall.name,
            }))}
          />
        </section>
      )}
    </div>
  );
}

/* ---------- agent：任务分布 ---------- */

function TaskDistributionContent({
  distribution,
  todos,
  files,
  setFiles,
  editDisabled,
}: {
  distribution: TaskDistribution | null;
  todos: TodoItem[];
  files: Record<string, string>;
  setFiles: (files: Record<string, string>) => Promise<void>;
  editDisabled: boolean;
}) {
  const priorityTotal = distribution
    ? PRIORITY_META.reduce(
        (sum, item) => sum + (distribution.priority_counts[item.key] || 0),
        0
      )
    : 0;
  const fileCount = Object.keys(files).length;

  if (!distribution && todos.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <Activity
          size={20}
          className="text-muted-foreground/70"
        />
        <p className="text-sm font-medium text-foreground">等待任务开始</p>
        <p className="m-0 text-xs leading-5 text-muted-foreground">
          发送任务后，这里会实时展示阶段进度、优先级与测试类型分布。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 p-3">
      {distribution && (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "测试点", value: distribution.point_count },
              { label: "测试用例", value: distribution.case_count },
              { label: "待澄清", value: distribution.question_count },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-lg border border-border bg-card px-2.5 py-2"
              >
                <div className="text-lg font-semibold tabular-nums leading-6 text-foreground">
                  {item.value}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {item.label}
                </div>
              </div>
            ))}
          </div>

          <section>
            <SectionTitle>阶段进度</SectionTitle>
            <div className="space-y-2">
              {distribution.stages.map((stage) => {
                const percentage =
                  stage.total > 0
                    ? Math.min(
                        100,
                        Math.round((stage.current / stage.total) * 100)
                      )
                    : stage.status === "done"
                      ? 100
                      : 0;
                return (
                  <div
                    key={stage.id}
                    className="rounded-lg border border-border bg-card px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <StageIcon status={stage.status} />
                      <span className="font-medium text-foreground">
                        {stage.name}
                      </span>
                      <span className="ml-auto text-[11px] text-muted-foreground">
                        {STAGE_STATUS_LABEL[stage.status]}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full transition-[width] duration-300 ease-out",
                            stage.status === "error"
                              ? "bg-destructive"
                              : "bg-primary",
                            stage.status === "running" && "progress-active"
                          )}
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                      <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                        {stage.total > 0
                          ? `${stage.current}/${stage.total}`
                          : "—"}
                      </span>
                      <span className="w-16 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                        {formatElapsedMs(stage.elapsed_ms)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <SectionTitle>优先级分布</SectionTitle>
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                {priorityTotal > 0 &&
                  PRIORITY_META.map((item) => {
                    const count = distribution.priority_counts[item.key] || 0;
                    if (!count) return null;
                    return (
                      <div
                        key={item.key}
                        className={cn("h-full transition-all duration-300", item.bar)}
                        style={{ width: `${(count / priorityTotal) * 100}%` }}
                        title={`${item.label}：${count}`}
                      />
                    );
                  })}
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5">
                {PRIORITY_META.map((item) => {
                  const count = distribution.priority_counts[item.key] || 0;
                  const percentage =
                    priorityTotal > 0
                      ? Math.round((count / priorityTotal) * 100)
                      : 0;
                  return (
                    <div
                      key={item.key}
                      className="flex items-center gap-1.5 text-[11px]"
                    >
                      <span
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          item.bar
                        )}
                      />
                      <span className="text-muted-foreground">{item.label}</span>
                      <span className="ml-auto font-medium tabular-nums text-foreground">
                        {count}
                      </span>
                      <span className="w-8 text-right tabular-nums text-muted-foreground">
                        {percentage}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section>
            <SectionTitle>测试类型分布</SectionTitle>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_META.map((item) => (
                <span
                  key={item.key}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-foreground"
                >
                  <span
                    className={cn("h-1.5 w-1.5 rounded-full", item.dot)}
                  />
                  <span className="text-muted-foreground">{item.label}</span>
                  <span className="font-semibold tabular-nums">
                    {distribution.category_counts[item.key] || 0}
                  </span>
                </span>
              ))}
            </div>
          </section>
        </>
      )}

      <TodoList todos={todos} />

      {fileCount > 0 && (
        <details className="rounded-lg border border-border bg-card p-3">
          <summary className="cursor-pointer text-xs font-semibold text-foreground">
            相关文件（{fileCount}）
          </summary>
          <div className="mt-2">
            <FilesPopover
              files={files}
              setFiles={setFiles}
              editDisabled={editDisabled}
            />
          </div>
        </details>
      )}
    </div>
  );
}

export function RightWorkbenchPanel({
  agent,
  activeTab,
  onTabChange,
  onClose,
  selectedToolCallId,
  selectedLogRunId,
  isTaskRunning,
  suiteViewMode,
  onSuiteViewModeChange,
  onPromotePrdToDocument,
  onSuiteQuickAction,
}: RightWorkbenchPanelProps) {
  const {
    todos,
    files,
    setFiles,
    isLoading,
    interrupt,
    taskDistributions,
    prdJob,
  } = useChatContext();
  const processedMessages = useProcessedMessages();

  const allToolCalls = useMemo(() => {
    const calls: ToolCall[] = [];
    processedMessages.forEach((entry) => {
      entry.toolCalls.forEach((toolCall) => {
        calls.push(toolCall);
      });
    });
    return calls;
  }, [processedMessages]);

  // generate_test_cases 与 supplement_test_cases 同等作为主工具
  const generateCalls = useMemo(
    () => allToolCalls.filter((toolCall) => isSuiteToolCall(toolCall)),
    [allToolCalls]
  );

  const searchCalls = useMemo(
    () => allToolCalls.filter((toolCall) => toolCall.name === "internet_search"),
    [allToolCalls]
  );

  const prdStepCalls = useMemo(
    () =>
      allToolCalls.filter(
        (toolCall) =>
          toolCall.name === "clean_prd" ||
          toolCall.name === "task" ||
          toolCall.name === "parse_prd"
      ),
    [allToolCalls]
  );

  const latestCleanCall = useMemo(() => {
    for (let index = allToolCalls.length - 1; index >= 0; index--) {
      if (allToolCalls[index].name === "clean_prd") {
        return allToolCalls[index];
      }
    }
    return null;
  }, [allToolCalls]);

  const prdSaveCalls = useMemo(
    () =>
      allToolCalls.filter(
        (toolCall) =>
          toolCall.name === "save_clean_prd" || toolCall.name === "save_issues"
      ),
    [allToolCalls]
  );

  const selectedCall = useMemo(() => {
    if (selectedToolCallId) {
      const exact = generateCalls.find(
        (toolCall) => toolCall.id === selectedToolCallId
      );
      if (exact) return exact;
    }
    return generateCalls.length > 0
      ? generateCalls[generateCalls.length - 1]
      : null;
  }, [generateCalls, selectedToolCallId]);

  const distribution = useMemo(() => {
    if (selectedCall) {
      return (
        taskDistributions[selectedCall.id] ??
        selectedCall.distribution ??
        selectedCall.artifact?.distribution ??
        null
      );
    }
    const live = Object.values(taskDistributions);
    return live.length > 0 ? live[live.length - 1] : null;
  }, [selectedCall, taskDistributions]);

  const suiteCount = selectedCall?.artifact?.case_count;
  const editDisabled = isLoading || interrupt !== undefined;

  const failedToolCount = useMemo(
    () =>
      allToolCalls.filter(
        (call) =>
          call.status === "error" ||
          (typeof call.result === "string" &&
            /^(生成失败|补漏失败|文档问答失败|PRD 清洗失败|PRD 拆分失败)/.test(
              call.result.trim()
            ))
      ).length,
    [allToolCalls]
  );

  const tabBadge = (tabId: string): number | undefined => {
    if (tabId === "suite") {
      return typeof suiteCount === "number" ? suiteCount : undefined;
    }
    if (tabId === "sources") return searchCalls.length || undefined;
    if (tabId === "audit") {
      if (latestCleanCall?.prdArtifact) {
        return latestCleanCall.prdArtifact.item_count || undefined;
      }
      return prdSaveCalls.length || undefined;
    }
    if (tabId === "logs") {
      return failedToolCount > 0 ? failedToolCount : undefined;
    }
    return undefined;
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case "distribution":
        return (
          <TaskDistributionContent
            distribution={distribution}
            todos={todos}
            files={files}
            setFiles={setFiles}
            editDisabled={editDisabled}
          />
        );
      case "suite":
        return selectedCall ? (
          <TestCaseResultCard
            artifact={selectedCall.artifact}
            progress={
              selectedCall.progress?.type === "test_case_progress"
                ? selectedCall.progress
                : undefined
            }
            result={selectedCall.result}
            status={selectedCall.status}
            viewMode={suiteViewMode}
            onViewModeChange={onSuiteViewModeChange}
            onQuickAction={onSuiteQuickAction}
            onViewLogs={() => onTabChange("logs")}
            className="h-full"
          />
        ) : (
          <EmptyState
            icon={Activity}
            title="暂无结果套件"
            description="生成测试用例后，可在这里预览全部用例、搜索筛选并下载导出文件。"
          />
        );
      case "progress":
        if (agent.id === "research") {
          return (
            <ResearchProgressContent
              todos={todos}
              searchCalls={searchCalls}
              isLoading={isLoading}
            />
          );
        }
        return (
          <GenericProgressContent
            todos={todos}
            toolCalls={allToolCalls}
            isLoading={isLoading}
            agentName={agent.name}
          />
        );
      case "sources":
        return (
          <ResearchSourcesContent
            searchCalls={searchCalls}
            files={files}
            setFiles={setFiles}
            editDisabled={editDisabled}
          />
        );
      case "pages":
        return (
          <PrdPagesContent
            todos={todos}
            toolCalls={prdStepCalls}
            latestCleanCall={latestCleanCall}
            isLoading={isLoading}
          />
        );
      case "audit":
        return (
          <PrdAuditContent
            prdJob={prdJob}
            cleanArtifact={latestCleanCall?.prdArtifact ?? null}
            toolCalls={prdSaveCalls}
            files={files}
            setFiles={setFiles}
            editDisabled={editDisabled}
            isLoading={isLoading}
            onPromoteToDocument={onPromotePrdToDocument}
          />
        );
      case "logs":
        return (
          <RunLogsPanel
            preferredRunId={
              selectedLogRunId ??
              selectedCall?.id ??
              latestCleanCall?.id ??
              null
            }
            isTaskRunning={Boolean(isTaskRunning || isLoading)}
          />
        );
      case "files":
      default:
        return Object.keys(files).length > 0 ? (
          <div className="space-y-2 p-3">
            <SectionTitle>文件（{Object.keys(files).length}）</SectionTitle>
            <FilesPopover
              files={files}
              setFiles={setFiles}
              editDisabled={editDisabled}
            />
          </div>
        ) : (
          <EmptyState
            icon={FileText}
            title="暂无文件"
            description="智能体写入的文件会在这里展示，支持在线查看与编辑。"
          />
        );
    }
  };

  const scrollable = activeTab !== "suite" && activeTab !== "logs";

  return (
    <aside className="flex h-full min-h-0 flex-col bg-[hsl(var(--sidebar))]">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border pl-2 pr-1.5">
        <div className="flex h-full items-center gap-0.5">
          {agent.tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            const badge = tabBadge(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id as WorkbenchTab)}
                className={cn(
                  "relative flex h-full items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                  isActive && "text-foreground"
                )}
                aria-pressed={isActive}
              >
                {tab.label}
                {typeof badge === "number" && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums",
                      tab.id === "logs"
                        ? "bg-destructive/15 text-destructive"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {badge}
                  </span>
                )}
                {isActive && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[hsl(var(--primary))]" />
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭任务面板"
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X size={15} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {scrollable ? (
          <div className="h-full overflow-y-auto">{renderTabContent()}</div>
        ) : (
          <div className="h-full min-h-0 overflow-hidden p-3">
            {renderTabContent()}
          </div>
        )}
      </div>
    </aside>
  );
}

RightWorkbenchPanel.displayName = "RightWorkbenchPanel";
