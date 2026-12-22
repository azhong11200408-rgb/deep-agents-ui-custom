"use client";

import React, {
  useMemo,
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { toast } from "sonner";
import { Check, ChevronDown, Copy, Download } from "lucide-react";
import { SubAgentIndicator } from "@/app/components/SubAgentIndicator";
import { ToolCallBox } from "@/app/components/ToolCallBox";
import { MarkdownContent } from "@/app/components/MarkdownContent";
import type {
  SubAgent,
  ToolCall,
  ActionRequest,
  ReviewConfig,
} from "@/app/types/types";
import { Message } from "@langchain/langgraph-sdk";
import type { SuiteViewMode } from "@/app/components/TestCaseResultCard";
import {
  extractSubAgentContent,
  extractStringFromMessageContent,
} from "@/app/utils/utils";
import {
  getPinnedSkillMeta,
  getSkillDisplayName,
} from "@/app/utils/skills";
import { cn } from "@/lib/utils";

const PRIMARY_TOOL_NAMES = new Set([
  "generate_test_cases",
  "supplement_test_cases",
  "answer_document_question",
  "clean_prd",
  "task",
]);

/** 规范消息正文：pinned_skill 只显示简洁技能标签，不展开整段 SKILL.md。 */
function extractMessageContent(message: Message): string {
  const pinnedSkill = getPinnedSkillMeta(message);
  if (pinnedSkill) {
    const name =
      typeof pinnedSkill.name === "string" && pinnedSkill.name.trim()
        ? pinnedSkill.name.trim()
        : "";
    return name ? `已启用技能：${getSkillDisplayName(name)}` : "已启用技能";
  }
  return extractStringFromMessageContent(message);
}

function getMessageTimestamp(message: Message): Date | null {
  const additional = message.additional_kwargs as
    | Record<string, unknown>
    | undefined;
  const metadata = message.response_metadata as
    | Record<string, unknown>
    | undefined;
  const candidates = [
    additional?.created_at,
    additional?.timestamp,
    metadata?.created_at,
    metadata?.timestamp,
  ];
  for (const raw of candidates) {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      const date = new Date(raw < 1e12 ? raw * 1000 : raw);
      if (!Number.isNaN(date.getTime())) return date;
    }
    if (typeof raw === "string" && raw.trim()) {
      const date = new Date(raw);
      if (!Number.isNaN(date.getTime())) return date;
    }
  }
  return null;
}

interface ChatMessageProps {
  message: Message;
  toolCalls: ToolCall[];
  isLoading?: boolean;
  actionRequestsMap?: Map<string, ActionRequest>;
  reviewConfigsMap?: Map<string, ReviewConfig>;
  ui?: any[];
  stream?: any;
  onResumeInterrupt?: (value: any) => void;
  graphId?: string;
  hasAnswerStarted?: boolean;
  onOpenSuite?: (toolCallId: string, mode?: SuiteViewMode) => void;
  onOpenLogs?: (runId?: string) => void;
  /** 交付物卡片由对话轮次统一渲染时，隐藏工具框内就地渲染的卡片 */
  hideSuiteSummary?: boolean;
  /** 轮次首条 AI 消息顶部显示「ZL 图标 + 智能体名称」 */
  showAgentHeader?: boolean;
  agentName?: string;
}

export const ChatMessage = React.memo<ChatMessageProps>(
  ({
    message,
    toolCalls,
    isLoading,
    actionRequestsMap,
    reviewConfigsMap,
    ui,
    stream,
    onResumeInterrupt,
    graphId,
    hasAnswerStarted = false,
    onOpenSuite,
    onOpenLogs,
    hideSuiteSummary = false,
    showAgentHeader = false,
    agentName,
  }) => {
    const isUser = message.type === "human";
    const pinnedSkillMeta = getPinnedSkillMeta(message);
    const isPinnedSkill = pinnedSkillMeta !== null;
    const pinnedSkillDescription =
      typeof pinnedSkillMeta?.description === "string"
        ? pinnedSkillMeta.description
        : undefined;
    const messageContent = extractMessageContent(message);
    const hasContent = messageContent && messageContent.trim() !== "";
    const hasToolCalls = toolCalls.length > 0;
    const timestampRef = useRef<Date>(
      getMessageTimestamp(message) ?? new Date()
    );
    const formattedTime = useMemo(
      () =>
        timestampRef.current.toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
      []
    );
    const [copied, setCopied] = useState(false);
    const copyTimerRef = useRef<number | null>(null);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
      };
    }, []);

    const handleCopy = useCallback(async () => {
      if (!messageContent) return;
      try {
        await navigator.clipboard.writeText(messageContent);
        setCopied(true);
        toast.success("已复制全文");
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopied(false);
          copyTimerRef.current = null;
        }, 1600);
      } catch {
        toast.error("复制失败，请手动复制");
      }
    }, [messageContent]);

    /** 纯前端导出当前 Markdown 正文：从首行标题提取安全文件名，兜底时间戳 */
    const handleExportMarkdown = useCallback(() => {
      if (!messageContent.trim()) {
        toast.error("当前回复没有可导出的正文");
        return;
      }
      const headingMatch = messageContent.match(/^\s*#{1,6}\s+(.+?)\s*$/m);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const safeHeading = (headingMatch?.[1] ?? "")
        .replace(/[\\/:*?"<>|\r\n]+/g, "")
        .trim()
        .slice(0, 60);
      const filename = safeHeading
        ? `${safeHeading}.md`
        : `智良报告-${stamp}.md`;
      const blob = new Blob([messageContent], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`已导出 ${filename}`);
    }, [messageContent]);

    const subAgents = useMemo(() => {
      return toolCalls
        .filter((toolCall: ToolCall) => {
          return (
            toolCall.name === "task" &&
            toolCall.args["subagent_type"] &&
            toolCall.args["subagent_type"] !== "" &&
            toolCall.args["subagent_type"] !== null
          );
        })
        .map((toolCall: ToolCall) => {
          const subagentType = (toolCall.args as Record<string, unknown>)[
            "subagent_type"
          ] as string;
          return {
            id: toolCall.id,
            name: toolCall.name,
            subAgentName: subagentType,
            input: toolCall.args,
            output: toolCall.result ? { result: toolCall.result } : undefined,
            status: toolCall.status,
          } as SubAgent;
        });
    }, [toolCalls]);

    const primaryToolCalls = useMemo(
      () => toolCalls.filter((toolCall) => PRIMARY_TOOL_NAMES.has(toolCall.name)),
      [toolCalls]
    );
    const secondaryToolCalls = useMemo(
      () =>
        toolCalls.filter((toolCall) => !PRIMARY_TOOL_NAMES.has(toolCall.name)),
      [toolCalls]
    );

    const [expandedSubAgents, setExpandedSubAgents] = useState<
      Record<string, boolean>
    >({});
    const [secondaryToolsExpanded, setSecondaryToolsExpanded] = useState(false);
    const isSubAgentExpanded = useCallback(
      (id: string) => expandedSubAgents[id] ?? true,
      [expandedSubAgents]
    );
    const toggleSubAgent = useCallback((id: string) => {
      setExpandedSubAgents((prev) => ({
        ...prev,
        [id]: prev[id] === undefined ? false : !prev[id],
      }));
    }, []);

    const renderToolCall = (toolCall: ToolCall) => {
      if (toolCall.name === "task") return null;
      const toolCallGenUiComponent = ui?.find(
        (u) => u.metadata?.tool_call_id === toolCall.id
      );
      const actionRequest = actionRequestsMap?.get(toolCall.name);
      const reviewConfig = reviewConfigsMap?.get(toolCall.name);
      return (
        <ToolCallBox
          key={toolCall.id}
          toolCall={toolCall}
          uiComponent={toolCallGenUiComponent}
          stream={stream}
          graphId={graphId}
          actionRequest={actionRequest}
          reviewConfig={reviewConfig}
          onResume={onResumeInterrupt}
          isLoading={isLoading}
          hasAnswerStarted={hasAnswerStarted}
          onOpenSuite={onOpenSuite}
          onOpenLogs={onOpenLogs}
          hideSuiteSummary={hideSuiteSummary}
        />
      );
    };

    return (
      <div
        className={cn(
          "group flex w-full max-w-full overflow-x-hidden",
          isUser && "flex-row-reverse"
        )}
      >
        <div
          className={cn(
            "min-w-0 max-w-full",
            isUser ? "max-w-[74%]" : "w-full"
          )}
        >
          {hasContent && (
            <div
              className={cn(
                "relative flex flex-col",
                isUser ? "items-end" : "w-full"
              )}
            >
              {!isUser && (
                <div className="mt-3 flex min-h-5 items-center justify-between gap-2 text-[11px] leading-4 text-muted-foreground">
                  <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium leading-5 text-foreground">
                    {showAgentHeader && (
                      <>
                        <img
                          src="/zl-logo.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="h-5 w-5 shrink-0"
                        />
                        <span className="truncate">{agentName}</span>
                      </>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
                    <span className="tabular-nums">{formattedTime}</span>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-accent hover:text-foreground"
                      aria-label="复制全文"
                    >
                      {copied ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copied ? "已复制" : "复制"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMarkdown}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-accent hover:text-foreground"
                      aria-label="导出 Markdown"
                      title="把当前回复导出为 .md 文件"
                    >
                      <Download size={12} />
                      导出 .md
                    </button>
                  </span>
                </div>
              )}
              {isUser && (
                <div className="mb-1 flex items-center gap-2 pr-1 text-[11px] text-muted-foreground opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
                  <span className="tabular-nums">{formattedTime}</span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-accent hover:text-foreground"
                    aria-label="复制全文"
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copied ? "已复制" : "复制"}</span>
                  </button>
                </div>
              )}
              <div
                className={cn(
                  "overflow-hidden break-words text-sm font-normal leading-[150%]",
                  isUser
                    ? isPinnedSkill
                      ? "rounded-full border border-[hsl(var(--primary)/0.25)] px-3 py-1 text-xs text-foreground"
                      : "rounded-2xl rounded-tr-sm border border-border px-4 py-2.5 text-foreground shadow-sm"
                    : "w-full text-foreground"
                )}
                style={
                  isUser
                    ? {
                        backgroundColor: isPinnedSkill
                          ? "hsl(var(--primary) / 0.08)"
                          : "var(--color-user-message-bg)",
                      }
                    : undefined
                }
              >
                {isUser ? (
                  isPinnedSkill ? (
                    <span
                      className="block whitespace-nowrap"
                      title={pinnedSkillDescription}
                    >
                      {messageContent}
                    </span>
                  ) : (
                    <p className="m-0 whitespace-pre-wrap break-words text-sm leading-relaxed">
                      {messageContent}
                    </p>
                  )
                ) : (
                  <MarkdownContent content={messageContent} />
                )}
              </div>
            </div>
          )}

          {hasToolCalls && (primaryToolCalls.length > 0 || secondaryToolCalls.length > 0) && (
            <div
              className={cn(
                "flex w-full flex-col gap-1",
                hasContent ? "mt-3" : "mt-2"
              )}
            >
              {primaryToolCalls.map((toolCall) => renderToolCall(toolCall))}
              {secondaryToolCalls.length > 0 && (
                <div className="w-full">
                  <button
                    type="button"
                    onClick={() => setSecondaryToolsExpanded((value) => !value)}
                    className="flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                    aria-expanded={secondaryToolsExpanded}
                  >
                    <span className="flex w-[14px] shrink-0 justify-center font-mono text-[11px] text-muted-foreground">
                      ◈
                    </span>
                    <span>已使用相关工具</span>
                    <span className="text-[11px] text-muted-foreground/70">
                      {secondaryToolCalls.length}
                    </span>
                    <ChevronDown
                      size={13}
                      className={cn(
                        "ml-auto shrink-0 transition-transform",
                        secondaryToolsExpanded && "rotate-180"
                      )}
                    />
                  </button>
                  {secondaryToolsExpanded && (
                    <div className="mt-1 space-y-1 pl-5">
                      {secondaryToolCalls.map((toolCall) =>
                        renderToolCall(toolCall)
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {!isUser && subAgents.length > 0 && (
            <div className="flex w-fit max-w-full flex-col gap-4">
              {subAgents.map((subAgent) => (
                <div
                  key={subAgent.id}
                  className="flex w-full flex-col gap-2"
                >
                  <div className="flex items-end gap-2">
                    <div className="w-[calc(100%-100px)]">
                      <SubAgentIndicator
                        subAgent={subAgent}
                        onClick={() => toggleSubAgent(subAgent.id)}
                        isExpanded={isSubAgentExpanded(subAgent.id)}
                      />
                    </div>
                  </div>
                  {isSubAgentExpanded(subAgent.id) && (
                    <div className="w-full max-w-full">
                      <div className="bg-surface border-border-light rounded-md border p-4">
                        <h4 className="text-primary/70 mb-2 text-xs font-semibold uppercase tracking-wider">
                          输入
                        </h4>
                        <div className="mb-4">
                          <MarkdownContent
                            content={extractSubAgentContent(subAgent.input)}
                          />
                        </div>
                        {subAgent.output && (
                          <>
                            <h4 className="text-primary/70 mb-2 text-xs font-semibold uppercase tracking-wider">
                              输出
                            </h4>
                            <MarkdownContent
                              content={extractSubAgentContent(subAgent.output)}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
);

ChatMessage.displayName = "ChatMessage";