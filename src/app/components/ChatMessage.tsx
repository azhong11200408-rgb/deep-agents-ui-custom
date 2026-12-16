"use client";

import React, {
  useMemo,
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { toast } from "sonner";
import { Check, ChevronDown, Copy } from "lucide-react";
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
import {
  extractSubAgentContent,
  extractStringFromMessageContent,
} from "@/app/utils/utils";
import { cn } from "@/lib/utils";

const PRIMARY_TOOL_NAMES = new Set([
  "generate_test_cases",
  "answer_document_question",
  "task",
]);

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
  onOpenSuite?: (toolCallId: string) => void;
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
  }) => {
    const isUser = message.type === "human";
    const messageContent = extractStringFromMessageContent(message);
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
        />
      );
    };

    return (
      <div
        className={cn(
          "flex w-full max-w-full overflow-x-hidden",
          isUser && "flex-row-reverse"
        )}
      >
        <div
          className={cn(
            "min-w-0 max-w-full",
            isUser ? "max-w-[70%]" : "w-full"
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
                <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] leading-4 text-muted-foreground">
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
                    ? "mt-4 rounded-xl rounded-br-none border border-border px-3 py-2 text-foreground"
                    : "mt-1 w-full text-foreground"
                )}
                style={
                  isUser
                    ? { backgroundColor: "var(--color-user-message-bg)" }
                    : undefined
                }
              >
                {isUser ? (
                  <p className="m-0 whitespace-pre-wrap break-words text-sm leading-relaxed">
                    {messageContent}
                  </p>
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