"use client";

import { useMemo } from "react";
import type { Message } from "@langchain/langgraph-sdk";
import type {
  PrdCleanArtifact,
  TestCaseSuiteArtifact,
  ToolCall,
} from "@/app/types/types";
import { extractStringFromMessageContent } from "@/app/utils/utils";
import { useChatContext } from "@/providers/ChatProvider";

export interface ProcessedMessage {
  message: Message;
  toolCalls: ToolCall[];
  showAvatar: boolean;
}

/**
 * Merge AI tool calls with tool results, live stream snapshots and persisted
 * artifact timelines/distributions. History restores directly from the artifact.
 */
export function useProcessedMessages(): ProcessedMessage[] {
  const {
    messages,
    interrupt,
    documentProgress,
    activityTimelines,
    taskDistributions,
  } = useChatContext();

  return useMemo(() => {
    const messageMap = new Map<
      string,
      { message: Message; toolCalls: ToolCall[] }
    >();

    messages.forEach((message: Message, messageIndex: number) => {
      if (message.type === "ai") {
        const toolCallsInMessage: Array<{
          id?: string;
          function?: { name?: string; arguments?: unknown };
          name?: string;
          type?: string;
          args?: unknown;
          input?: unknown;
        }> = [];
        if (
          message.additional_kwargs?.tool_calls &&
          Array.isArray(message.additional_kwargs.tool_calls)
        ) {
          toolCallsInMessage.push(...message.additional_kwargs.tool_calls);
        } else if (message.tool_calls && Array.isArray(message.tool_calls)) {
          toolCallsInMessage.push(
            ...message.tool_calls.filter(
              (toolCall: { name?: string }) => toolCall.name !== ""
            )
          );
        } else if (Array.isArray(message.content)) {
          const toolUseBlocks = message.content.filter(
            (block: { type?: string }) => block.type === "tool_use"
          );
          toolCallsInMessage.push(...toolUseBlocks);
        }

        const messageKey = message.id ?? `ai-${messageIndex}`;
        const toolCallsWithStatus = toolCallsInMessage.map(
          (toolCall, toolIndex) => {
            const name =
              toolCall.function?.name ||
              toolCall.name ||
              toolCall.type ||
              "unknown";
            const args =
              toolCall.function?.arguments ||
              toolCall.args ||
              toolCall.input ||
              {};
            const id =
              toolCall.id ?? `tool-${messageKey}-${toolIndex}`;
            return {
              id,
              name,
              args,
              status: interrupt ? "interrupted" : ("pending" as const),
              progress: documentProgress[id],
              timeline: activityTimelines[id],
              distribution: taskDistributions[id],
            } as ToolCall;
          }
        );
        messageMap.set(messageKey, {
          message,
          toolCalls: toolCallsWithStatus,
        });
      } else if (message.type === "tool") {
        const toolCallId = message.tool_call_id;
        if (!toolCallId) {
          return;
        }
        for (const [, data] of messageMap.entries()) {
          const toolCallIndex = data.toolCalls.findIndex(
            (toolCall) => toolCall.id === toolCallId
          );
          if (toolCallIndex === -1) {
            continue;
          }
          const rawArtifact = message.artifact as
            | TestCaseSuiteArtifact
            | PrdCleanArtifact
            | undefined;
          const artifact =
            rawArtifact?.type === "test_case_suite"
              ? rawArtifact
              : undefined;
          const prdArtifact =
            rawArtifact?.type === "prd_clean_result"
              ? rawArtifact
              : undefined;
          const liveTimeline = activityTimelines[toolCallId];
          const persistedTimeline =
            artifact?.timeline ?? prdArtifact?.timeline;
          const timeline =
            liveTimeline?.length &&
            (!persistedTimeline ||
              liveTimeline.length >= persistedTimeline.length)
              ? liveTimeline
              : persistedTimeline ?? liveTimeline;
          const liveDistribution = taskDistributions[toolCallId];
          data.toolCalls[toolCallIndex] = {
            ...data.toolCalls[toolCallIndex],
            status: "completed" as const,
            result: extractStringFromMessageContent(message),
            artifact,
            prdArtifact,
            progress: documentProgress[toolCallId],
            timeline,
            distribution: liveDistribution ?? artifact?.distribution,
          };
          break;
        }
      } else if (message.type === "human") {
        messageMap.set(message.id ?? `human-${messageIndex}`, {
          message,
          toolCalls: [],
        });
      }
    });

    const processedArray = Array.from(messageMap.values());
    return processedArray.map((data, index) => {
      const prevMessage = index > 0 ? processedArray[index - 1].message : null;
      return {
        ...data,
        showAvatar: data.message.type !== prevMessage?.type,
      };
    });
  }, [
    messages,
    interrupt,
    documentProgress,
    activityTimelines,
    taskDistributions,
  ]);
}