"use client";

import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  ChevronDown,
  ChevronUp,
  Terminal,
  AlertCircle,
  Loader2,
  CircleCheckBigIcon,
  StopCircle,
  Download,
  FileSpreadsheet,
  PanelRightOpen,
  Brain,
  Sparkles,
} from "lucide-react";
import { useChatContext } from "@/providers/ChatProvider";
import {
  ToolCall,
  ActionRequest,
  ReviewConfig,
  DocumentQuestionProgress,
  PrdCleanArtifact,
  PrdCleanProgress,
  TestCaseSuiteArtifact,
} from "@/app/types/types";
import { cn } from "@/lib/utils";
import {
  prdCleanDownloadUrl,
  testSuiteDownloadUrl,
} from "@/app/utils/documentApi";
import { getSkillDisplayName, isSuiteToolCall } from "@/app/utils/skills";
import type { SuiteViewMode } from "@/app/components/TestCaseResultCard";
import { QualityScoreBadge } from "@/app/components/TestCaseResultCard";
import { LoadExternalComponent } from "@langchain/langgraph-sdk/react-ui";
import { ToolApprovalInterrupt } from "@/app/components/ToolApprovalInterrupt";
import { RunProgress } from "@/app/components/RunProgress";
import { ExecutionTimeline } from "@/app/components/ExecutionTimeline";

const QUESTION_STEPS = [
  { id: "parsing", label: "解析文档" },
  { id: "understanding", label: "理解图片" },
  { id: "answering", label: "生成答案" },
];

const QUESTION_LABELS: Record<string, string> = {
  preparing: "正在准备文档",
  parsing: "正在解析文档",
  understanding: "正在理解文档中的图片",
  answering: "正在生成答案",
};

const QUESTION_HINT =
  "首次解析要做版面和 OCR 识别，通常 1–2 分钟；同一份文件再次提问会直接复用缓存。";

const FAILURE_PREFIX = /^(文档问答失败|生成失败|补漏失败|PRD 清洗失败|PRD 拆分失败)/;

function isFailureResult(result?: string): boolean {
  return typeof result === "string" && FAILURE_PREFIX.test(result.trim());
}

function DocumentQuestionStatus({
  progress,
  result,
  status,
}: {
  progress?: DocumentQuestionProgress;
  result?: string;
  status: ToolCall["status"];
}) {
  const errorText =
    result && /^文档问答失败/.test(result.trim()) ? result : undefined;
  const stage = progress?.stage;
  const waiting = Boolean(progress?.waiting);
  const cached = Boolean(progress?.cached);

  let label = stage ? QUESTION_LABELS[stage] : "正在处理文档";
  if (waiting) label = "正在等待相同文档解析完成";
  else if (cached && stage === "parsing") label = "已命中缓存，正在准备答案";

  return (
    <RunProgress
      steps={QUESTION_STEPS}
      stage={stage}
      status={status}
      label={label}
      runningLabel="文档问答"
      detail={progress?.detail}
      cached={cached}
      elapsedSeconds={progress?.elapsed_seconds}
      errorText={errorText}
      hint={stage === "parsing" ? QUESTION_HINT : undefined}
    />
  );
}

export function SuiteSummaryBar({
  artifact,
  toolCallId,
  onOpenSuite,
  onOpenMindmap,
  className,
}: {
  artifact: TestCaseSuiteArtifact;
  toolCallId: string;
  onOpenSuite?: (toolCallId: string, mode?: SuiteViewMode) => void;
  onOpenMindmap?: () => void;
  className?: string;
}) {
  const { deploymentUrl } = useChatContext();
  const appliedSkills = Array.from(
    new Set(artifact.applied_skills ?? [])
  ).filter((name) => typeof name === "string" && name.trim().length > 0);
  const openMindmap = () => {
    if (onOpenMindmap) {
      onOpenMindmap();
      return;
    }
    onOpenSuite?.(toolCallId, "xmind");
  };
  return (
    <div
      className={cn(
        "flex w-full flex-col rounded-lg border border-border bg-card",
        className
      )}
    >
      <div className="flex min-h-10 w-full items-center justify-between gap-2 px-3 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <FileSpreadsheet
            size={14}
            className="shrink-0 text-[hsl(var(--primary))]"
          />
          <span
            className="truncate font-medium text-foreground"
            title={artifact.title}
          >
            {artifact.title}
          </span>
          <span className="hidden shrink-0 text-muted-foreground sm:inline">
            · {artifact.point_count} 测试点 · {artifact.case_count} 用例 ·{" "}
            {artifact.question_count} 待澄清
          </span>
          <span className="shrink-0 text-muted-foreground sm:hidden">
            · {artifact.case_count} 用例
          </span>
          {artifact.audit_summary && (
            <QualityScoreBadge summary={artifact.audit_summary} />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenSuite && (
            <button
              type="button"
              onClick={openMindmap}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              title="在右侧以脑图方式预览"
            >
              <Brain size={13} className="text-[hsl(var(--primary))]" />
              脑图预览
            </button>
          )}
          {onOpenSuite && (
            <button
              type="button"
              onClick={() => onOpenSuite(toolCallId, "list")}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              <PanelRightOpen size={13} />
              在右侧查看
            </button>
          )}
          <a
            href={testSuiteDownloadUrl(deploymentUrl, artifact.suite_id, "xlsx")}
            download
            title="下载 Excel（JSON / Markdown 可在右侧结果套件中下载）"
            className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Download size={13} />
            下载
          </a>
        </div>
      </div>
      {appliedSkills.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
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
    </div>
  );
}

interface ToolCallBoxProps {
  toolCall: ToolCall;
  uiComponent?: any;
  stream?: any;
  graphId?: string;
  actionRequest?: ActionRequest;
  reviewConfig?: ReviewConfig;
  onResume?: (value: any) => void;
  isLoading?: boolean;
  hasAnswerStarted?: boolean;
  onOpenSuite?: (toolCallId: string, mode?: SuiteViewMode) => void;
  onOpenLogs?: (runId?: string) => void;
  /** 由对话轮次统一渲染交付物卡片时，隐藏就地渲染的 SuiteSummaryBar */
  hideSuiteSummary?: boolean;
}

export const ToolCallBox = React.memo<ToolCallBoxProps>(
  ({
    toolCall,
    uiComponent,
    stream,
    graphId,
    actionRequest,
    reviewConfig,
    onResume,
    isLoading,
    hasAnswerStarted,
    onOpenSuite,
    onOpenLogs,
    hideSuiteSummary = false,
  }) => {
    const isDocumentQa = toolCall.name === "answer_document_question";
    const isGenerate = isSuiteToolCall(toolCall);
    const isCleanPrd = toolCall.name === "clean_prd";
    const [isExpanded, setIsExpanded] = useState(() => {
      if (uiComponent || actionRequest) return true;
      if (isGenerate || isCleanPrd) return false;
      if (!isDocumentQa) return false;
      const rawStatus = toolCall.status ?? "pending";
      return rawStatus !== "completed" || isFailureResult(toolCall.result);
    });
    const [expandedArgs, setExpandedArgs] = useState<Record<string, boolean>>(
      {}
    );

    const { name, args, result, status } = useMemo(() => {
      const rawStatus = toolCall.status || "completed";
      const resultFailed = isFailureResult(toolCall.result);
      let settledStatus: ToolCall["status"] = rawStatus;
      if (resultFailed) {
        settledStatus = "error";
      } else if (rawStatus === "pending" && isLoading === false) {
        settledStatus = "interrupted";
      }
      return {
        name: toolCall.name || "未知工具",
        args: toolCall.args || {},
        result: toolCall.result,
        status: settledStatus,
      };
    }, [toolCall, isLoading]);

    // 文档问答完成后收起过程，答案本身作为主要内容
    const autoCollapsedRef = useRef(false);
    useEffect(() => {
      if (!isDocumentQa || autoCollapsedRef.current) return;
      if (status === "completed") {
        autoCollapsedRef.current = true;
        setIsExpanded(false);
      }
    }, [isDocumentQa, status]);

    const statusIcon = useMemo(() => {
      switch (status) {
        case "completed":
          return (
            <CircleCheckBigIcon
              size={13}
              className="text-[color:var(--color-success)]"
            />
          );
        case "error":
          return (
            <AlertCircle
              size={13}
              className="text-destructive"
            />
          );
        case "pending":
          return (
            <Loader2
              size={13}
              className="animate-spin"
            />
          );
        case "interrupted":
          return (
            <StopCircle
              size={13}
              className="text-orange-500"
            />
          );
        default:
          return (
            <Terminal
              size={13}
              className="text-muted-foreground"
            />
          );
      }
    }, [status]);

    const toggleExpanded = useCallback(() => {
      setIsExpanded((prev) => !prev);
    }, []);

    const toggleArgExpanded = useCallback((argKey: string) => {
      setExpandedArgs((prev) => ({
        ...prev,
        [argKey]: !prev[argKey],
      }));
    }, []);

    if (isGenerate) {
      const events = toolCall.timeline ?? toolCall.artifact?.timeline ?? [];
      const isRunning =
        status === "pending" || events.some((event) => event.status === "running");
      const showTimeline = events.length > 0 || isRunning;
      return (
        <div className="w-full space-y-1.5 py-0.5">
          {showTimeline && (
            <ExecutionTimeline
              events={events}
              isRunning={
                isRunning &&
                status !== "completed" &&
                status !== "error" &&
                status !== "interrupted"
              }
              hasAnswerStarted={hasAnswerStarted}
              totalElapsedMs={toolCall.artifact?.total_elapsed_ms}
              status={status}
            />
          )}
          {!hideSuiteSummary && toolCall.artifact ? (
            <SuiteSummaryBar
              artifact={toolCall.artifact}
              toolCallId={toolCall.id}
              onOpenSuite={onOpenSuite}
            />
          ) : status === "error" && result ? (
            <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs leading-5 text-destructive">
              <div className="whitespace-pre-wrap break-words">{result}</div>
              {onOpenLogs && (
                <div className="flex items-center justify-between gap-2 border-t border-destructive/15 pt-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    已完成分段/批次已自动保存断点，重试将直接续跑
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenLogs(toolCall.id)}
                    className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-destructive/30 bg-card px-2 text-[11px] font-medium text-destructive hover:bg-destructive/10"
                  >
                    <Terminal size={12} />
                    查看运行日志
                  </button>
                </div>
              )}
            </div>
          ) : !showTimeline ? (
            <ProgressLine
              progress={
                toolCall.progress?.type === "test_case_progress"
                  ? toolCall.progress
                  : undefined
              }
              result={result}
              status={status}
              onViewLogs={onOpenLogs ? () => onOpenLogs(toolCall.id) : undefined}
            />
          ) : null}
        </div>
      );
    }

    if (isCleanPrd) {
      const events = toolCall.timeline ?? toolCall.prdArtifact?.timeline ?? [];
      const prdProgress =
        toolCall.progress?.type === "prd_clean_progress"
          ? toolCall.progress
          : undefined;
      const isRunning =
        status === "pending" || events.some((event) => event.status === "running");
      const activeRunning =
        isRunning &&
        status !== "completed" &&
        status !== "error" &&
        status !== "interrupted";
      return (
        <div className="w-full space-y-1.5 py-0.5">
          {(events.length > 0 || activeRunning) && (
            <ExecutionTimeline
              events={events}
              isRunning={activeRunning}
              hasAnswerStarted={hasAnswerStarted}
              totalElapsedMs={toolCall.prdArtifact?.total_elapsed_ms}
              status={status}
            />
          )}
          {activeRunning || status === "error" || status === "interrupted" ? (
            <PrdCleanProgressCard
              progress={prdProgress}
              result={result}
              status={status}
              onViewLogs={onOpenLogs ? () => onOpenLogs(toolCall.id) : undefined}
            />
          ) : toolCall.prdArtifact ? (
            <PrdCleanSummaryBar artifact={toolCall.prdArtifact} />
          ) : null}
        </div>
      );
    }

    if (isDocumentQa) {
      return (
        <div className="w-full py-0.5">
          <button
            type="button"
            onClick={toggleExpanded}
            className="flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
            aria-expanded={isExpanded}
          >
            {statusIcon}
            <span className="font-medium text-foreground">文档问答</span>
            {!isExpanded && status === "completed" && <span>已完成</span>}
            <ChevronDown
              size={13}
              className={cn(
                "ml-auto shrink-0 transition-transform",
                isExpanded && "rotate-180"
              )}
            />
          </button>
          {isExpanded && (
            <div className="mt-1.5 pl-1">
              <DocumentQuestionStatus
                progress={
                  toolCall.progress?.type === "document_qa_progress"
                    ? toolCall.progress
                    : undefined
                }
                result={result}
                status={status}
              />
            </div>
          )}
        </div>
      );
    }

    const hasContent =
      result ||
      Object.keys(args).length > 0 ||
      Boolean(uiComponent) ||
      Boolean(actionRequest);

    return (
      <div className="w-full">
        <button
          type="button"
          onClick={toggleExpanded}
          className="flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
          disabled={!hasContent}
          aria-expanded={isExpanded}
        >
          {statusIcon}
          <span className="font-medium text-foreground">{name}</span>
          {hasContent && (
            <ChevronDown
              size={13}
              className={cn(
                "ml-auto shrink-0 transition-transform",
                isExpanded && "rotate-180"
              )}
            />
          )}
        </button>

        {isExpanded && hasContent && (
          <div className="mt-1 rounded-md border border-border/70 px-3 py-2">
            {uiComponent && stream && graphId ? (
              <LoadExternalComponent
                key={uiComponent.id}
                stream={stream}
                message={uiComponent}
                namespace={graphId}
                meta={{ status, args, result: result ?? "暂无结果" }}
              />
            ) : actionRequest && onResume ? (
              <ToolApprovalInterrupt
                actionRequest={actionRequest}
                reviewConfig={reviewConfig}
                onResume={onResume}
                isLoading={isLoading}
              />
            ) : (
              <>
                {Object.keys(args).length > 0 && (
                  <div>
                    <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      参数
                    </h4>
                    <div className="space-y-1.5">
                      {Object.entries(args).map(([key, value]) => (
                        <div
                          key={key}
                          className="rounded-sm border border-border"
                        >
                          <button
                            onClick={() => toggleArgExpanded(key)}
                            className="flex w-full items-center justify-between bg-muted/30 p-2 text-left text-xs font-medium transition-colors hover:bg-muted/50"
                          >
                            <span className="font-mono">{key}</span>
                            {expandedArgs[key] ? (
                              <ChevronUp
                                size={12}
                                className="text-muted-foreground"
                              />
                            ) : (
                              <ChevronDown
                                size={12}
                                className="text-muted-foreground"
                              />
                            )}
                          </button>
                          {expandedArgs[key] && (
                            <div className="border-t border-border bg-muted/20 p-2">
                              <pre className="m-0 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-6 text-foreground">
                                {typeof value === "string"
                                  ? value
                                  : JSON.stringify(value, null, 2)}
                              </pre>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {result && (
                  <div className={cn(Object.keys(args).length > 0 && "mt-3")}>
                    <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      结果
                    </h4>
                    <pre className="m-0 overflow-x-auto whitespace-pre-wrap break-all rounded-sm border border-border bg-muted/40 p-2 font-mono text-xs leading-6 text-foreground">
                      {typeof result === "string"
                        ? result
                        : JSON.stringify(result, null, 2)}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  }
);

const GENERATION_STEPS = [
  { id: "parsing", label: "解析文档" },
  { id: "analyzing", label: "提取测试点" },
  { id: "generating", label: "生成用例" },
  { id: "saving", label: "保存结果" },
];

function generationLabel(progress?: ToolCall["progress"]): string {
  if (!progress || progress.type !== "test_case_progress") {
    return "正在准备生成任务";
  }
  const stage = progress.stage;
  const counter =
    progress.current && progress.total
      ? `（${progress.current}/${progress.total}）`
      : "";
  switch (stage) {
    case "parsing":
      return progress.waiting
        ? "正在等待相同文档解析完成"
        : progress.cached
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

function ProgressLine({
  progress,
  result,
  status,
  onViewLogs,
}: {
  progress?: ToolCall["progress"];
  result?: string;
  status: ToolCall["status"];
  onViewLogs?: () => void;
}) {
  const errorText =
    result && /^(生成失败|补漏失败|文档问答失败)/.test(result.trim())
      ? result
      : undefined;
  const testCaseProgress =
    progress?.type === "test_case_progress" ? progress : undefined;

  return (
    <RunProgress
      steps={GENERATION_STEPS}
      stage={testCaseProgress?.stage}
      status={status}
      label={generationLabel(progress)}
      runningLabel="测试用例生成"
      detail={testCaseProgress?.detail}
      cached={Boolean(testCaseProgress?.cached)}
      elapsedSeconds={testCaseProgress?.elapsed_seconds}
      errorText={errorText}
      onViewLogs={onViewLogs}
      hint={
        testCaseProgress?.stage === "parsing"
          ? "首次解析要做版面和 OCR 识别，同一份文件再次生成会复用缓存。"
          : undefined
      }
    />
  );
}

const PRD_CLEAN_STEPS = [
  { id: "converting", label: "拆页清洗" },
  { id: "extracting", label: "并发提取" },
  { id: "auditing", label: "跨页质检" },
  { id: "complete", label: "生成结果" },
];

function mapPrdStage(stage?: PrdCleanProgress["stage"]): string | undefined {
  if (!stage) return undefined;
  if (stage === "preparing" || stage === "converting" || stage === "cleaning" || stage === "parsed") {
    return "converting";
  }
  return stage;
}

function prdCleanLabel(progress?: PrdCleanProgress): string {
  if (!progress) return "正在准备 PRD 清洗任务";
  switch (progress.stage) {
    case "preparing":
    case "converting":
    case "cleaning":
      return "正在拆页与粗清洗";
    case "parsed":
      return progress.kept_count
        ? `拆页完成（保留 ${progress.kept_count}/${progress.page_count ?? progress.kept_count} 页），启动并发提取`
        : "拆页完成，准备逐页提取";
    case "extracting": {
      const counter =
        progress.total && progress.total > 0
          ? `（${progress.completed ?? 0}/${progress.total} 页）`
          : "";
      return `正在并发逐页提取${counter}`;
    }
    case "auditing":
      return "正在跨页质检并并行生成成稿与疑点";
    case "complete":
      return "PRD 清洗已完成";
    case "failed":
      return "PRD 清洗失败";
    default:
      return "正在清洗 PRD 文档";
  }
}

function PrdCleanProgressCard({
  progress,
  result,
  status,
  onViewLogs,
}: {
  progress?: PrdCleanProgress;
  result?: string;
  status: ToolCall["status"];
  onViewLogs?: () => void;
}) {
  const errorText =
    result && /^(PRD 清洗失败|PRD 拆分失败)/.test(result.trim())
      ? result
      : undefined;
  return (
    <RunProgress
      steps={PRD_CLEAN_STEPS}
      stage={mapPrdStage(progress?.stage)}
      status={status}
      label={prdCleanLabel(progress)}
      runningLabel="PRD 清洗"
      detail={progress?.detail}
      cached={Boolean(progress?.cached)}
      elapsedSeconds={
        typeof progress?.elapsed_ms === "number"
          ? Math.floor(progress.elapsed_ms / 1000)
          : undefined
      }
      errorText={errorText}
      onViewLogs={onViewLogs}
    />
  );
}

function PrdCleanSummaryBar({ artifact }: { artifact: PrdCleanArtifact }) {
  const { deploymentUrl } = useChatContext();
  const tags = artifact.tag_counts ?? {};
  const flagged =
    (tags.NOT_DEVELOPED ?? 0) +
    (tags.SUSPECT_BUG ?? 0) +
    (tags.ENTRY_ONLY ?? 0);
  const elapsedSec =
    typeof artifact.total_elapsed_ms === "number"
      ? (artifact.total_elapsed_ms / 1000).toFixed(1)
      : null;

  return (
    <div className="flex w-full flex-col rounded-lg border border-border bg-card">
      <div className="flex min-h-10 w-full flex-wrap items-center justify-between gap-2 px-3 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <Sparkles
            size={14}
            className="shrink-0 text-[hsl(var(--primary))]"
          />
          <span
            className="truncate font-medium text-foreground"
            title={artifact.filename}
          >
            {artifact.filename}
          </span>
          <span className="shrink-0 text-muted-foreground">
            · {artifact.kept_count}/{artifact.page_count} 页 · {artifact.item_count} 条需求
            {elapsedSec ? ` · ${elapsedSec}s` : ""}
          </span>
          {flagged > 0 && (
            <span className="shrink-0 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-[color:var(--color-warning)]">
              {flagged} 项高危疑点
            </span>
          )}
        </div>
        <a
          href={prdCleanDownloadUrl(deploymentUrl, artifact.job_id, "md")}
          download
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
          title="下载清洗版 Markdown"
        >
          <Download size={13} />
          下载 .md
        </a>
      </div>
    </div>
  );
}

ToolCallBox.displayName = "ToolCallBox";