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
} from "lucide-react";
import { useChatContext } from "@/providers/ChatProvider";
import {
  ToolCall,
  ActionRequest,
  ReviewConfig,
  DocumentQuestionProgress,
  TestCaseSuiteArtifact,
} from "@/app/types/types";
import { cn } from "@/lib/utils";
import { testSuiteDownloadUrl } from "@/app/utils/documentApi";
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

const FAILURE_PREFIX = /^(文档问答失败|生成失败)/;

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

function SuiteSummaryBar({
  artifact,
  toolCallId,
  onOpenSuite,
}: {
  artifact: TestCaseSuiteArtifact;
  toolCallId: string;
  onOpenSuite?: (toolCallId: string) => void;
}) {
  const { deploymentUrl } = useChatContext();
  return (
    <div className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
      <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
        <FileSpreadsheet
          size={14}
          className="shrink-0 text-primary"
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
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {onOpenSuite && (
          <button
            type="button"
            onClick={() => onOpenSuite(toolCallId)}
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
  onOpenSuite?: (toolCallId: string) => void;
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
  }) => {
    const isDocumentQa = toolCall.name === "answer_document_question";
    const isGenerate = toolCall.name === "generate_test_cases";
    const [isExpanded, setIsExpanded] = useState(() => {
      if (uiComponent || actionRequest) return true;
      if (toolCall.name === "generate_test_cases") return false;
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
          {toolCall.artifact ? (
            <SuiteSummaryBar
              artifact={toolCall.artifact}
              toolCallId={toolCall.id}
              onOpenSuite={onOpenSuite}
            />
          ) : status === "error" && result ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs leading-5 text-destructive whitespace-pre-wrap break-words">
              {result}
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
            />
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
}: {
  progress?: ToolCall["progress"];
  result?: string;
  status: ToolCall["status"];
}) {
  const errorText =
    result && /^(生成失败|文档问答失败)/.test(result.trim())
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
      hint={
        testCaseProgress?.stage === "parsing"
          ? "首次解析要做版面和 OCR 识别，同一份文件再次生成会复用缓存。"
          : undefined
      }
    />
  );
}

ToolCallBox.displayName = "ToolCallBox";