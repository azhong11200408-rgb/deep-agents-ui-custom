"use client";

import { useCallback, useEffect, useState } from "react";
import { useStream } from "@langchain/langgraph-sdk/react";
import {
  type Message,
  type Assistant,
  type Checkpoint,
} from "@langchain/langgraph-sdk";
import { v4 as uuidv4 } from "uuid";
import type { UseStreamThread } from "@langchain/langgraph-sdk/react";
import type {
  ActivityEvent,
  ActiveDocument,
  DocumentProgress,
  StreamCustomEvent,
  TaskDistribution,
  TodoItem,
} from "@/app/types/types";
import { uploadDocument as uploadDocumentRequest } from "@/app/utils/documentApi";
import { useClient } from "@/providers/ClientProvider";
import { useQueryState } from "nuqs";

export type StateType = {
  messages: Message[];
  todos: TodoItem[];
  files: Record<string, string>;
  active_document?: ActiveDocument | null;
  email?: {
    id?: string;
    subject?: string;
    page_content?: string;
  };
  ui?: any;
};

export function useChat({
  activeAssistant,
  deploymentUrl,
  onHistoryRevalidate,
  thread,
}: {
  activeAssistant: Assistant | null;
  deploymentUrl: string;
  onHistoryRevalidate?: () => void;
  thread?: UseStreamThread<StateType>;
}) {
  const [threadId, setThreadId] = useQueryState("threadId");
  const [documentProgress, setDocumentProgress] = useState<
    Record<string, DocumentProgress>
  >({});
  const [activityTimelines, setActivityTimelines] = useState<
    Record<string, ActivityEvent[]>
  >({});
  const [taskDistributions, setTaskDistributions] = useState<
    Record<string, TaskDistribution>
  >({});
  const client = useClient();

  // 切会话时清掉上一次运行残留的瞬态流缓存，避免旧阶段/时间线挂到新消息上
  useEffect(() => {
    setDocumentProgress({});
    setActivityTimelines({});
    setTaskDistributions({});
  }, [threadId]);

  const stream = useStream<
    StateType,
    { CustomEventType: StreamCustomEvent }
  >({
    assistantId: activeAssistant?.assistant_id || "",
    client: client ?? undefined,
    reconnectOnMount: true,
    threadId: threadId ?? null,
    onThreadId: setThreadId,
    onCustomEvent: (data) => {
      const payload = data as Partial<StreamCustomEvent> | undefined;
      const toolCallId =
        typeof payload?.tool_call_id === "string"
          ? payload.tool_call_id
          : undefined;
      if (!payload || !toolCallId || !payload.type) {
        return;
      }

      if (
        payload.type === "test_case_progress" ||
        payload.type === "document_qa_progress"
      ) {
        const progress = payload as DocumentProgress;
        setDocumentProgress((current) => ({
          ...current,
          [toolCallId]: progress,
        }));
        return;
      }

      if (payload.type === "activity_event") {
        const event = payload as ActivityEvent;
        if (!event.item_id) return;
        setActivityTimelines((current) => {
          const timeline = current[toolCallId] ?? [];
          const index = timeline.findIndex(
            (item) => item.item_id === event.item_id
          );
          if (index >= 0) {
            const next = [...timeline];
            next[index] = { ...event };
            return { ...current, [toolCallId]: next };
          }
          return { ...current, [toolCallId]: [...timeline, { ...event }] };
        });
        return;
      }

      if (payload.type === "task_distribution") {
        const distribution = payload as TaskDistribution;
        setTaskDistributions((current) => ({
          ...current,
          [toolCallId]: distribution,
        }));
      }
    },
    defaultHeaders: { "x-auth-scheme": "langsmith" },
    // Enable fetching state history when switching to existing threads
    fetchStateHistory: true,
    // Revalidate thread list when stream finishes, errors, or creates new thread
    onFinish: onHistoryRevalidate,
    onError: onHistoryRevalidate,
    onCreated: onHistoryRevalidate,
    experimental_thread: thread,
  });

  const sendMessage = useCallback(
    (content: string, activeDocument?: ActiveDocument | null) => {
      const newMessage: Message = { id: uuidv4(), type: "human", content };
      stream.submit(
        {
          messages: [newMessage],
          active_document: activeDocument ?? null,
        },
        {
          optimisticValues: (prev) => ({
            ...prev,
            messages: [...(prev.messages ?? []), newMessage],
            active_document: activeDocument ?? null,
          }),
          config: { ...(activeAssistant?.config ?? {}), recursion_limit: 100 },
        }
      );
      // Update thread list immediately when sending a message
      onHistoryRevalidate?.();
    },
    [stream, activeAssistant?.config, onHistoryRevalidate]
  );

  const uploadDocument = useCallback(
    (file: File) => uploadDocumentRequest(deploymentUrl, file),
    [deploymentUrl]
  );

  const runSingleStep = useCallback(
    (
      messages: Message[],
      checkpoint?: Checkpoint,
      isRerunningSubagent?: boolean,
      optimisticMessages?: Message[]
    ) => {
      if (checkpoint) {
        stream.submit(undefined, {
          ...(optimisticMessages
            ? { optimisticValues: { messages: optimisticMessages } }
            : {}),
          config: activeAssistant?.config,
          checkpoint: checkpoint,
          ...(isRerunningSubagent
            ? { interruptAfter: ["tools"] }
            : { interruptBefore: ["tools"] }),
        });
      } else {
        stream.submit(
          { messages },
          { config: activeAssistant?.config, interruptBefore: ["tools"] }
        );
      }
    },
    [stream, activeAssistant?.config]
  );

  const setFiles = useCallback(
    async (files: Record<string, string>) => {
      if (!threadId) return;
      // TODO: missing a way how to revalidate the internal state
      // I think we do want to have the ability to externally manage the state
      await client.threads.updateState(threadId, { values: { files } });
    },
    [client, threadId]
  );

  const continueStream = useCallback(
    (hasTaskToolCall?: boolean) => {
      stream.submit(undefined, {
        config: {
          ...(activeAssistant?.config || {}),
          recursion_limit: 100,
        },
        ...(hasTaskToolCall
          ? { interruptAfter: ["tools"] }
          : { interruptBefore: ["tools"] }),
      });
      // Update thread list when continuing stream
      onHistoryRevalidate?.();
    },
    [stream, activeAssistant?.config, onHistoryRevalidate]
  );

  const markCurrentThreadAsResolved = useCallback(() => {
    stream.submit(null, { command: { goto: "__end__", update: null } });
    // Update thread list when marking thread as resolved
    onHistoryRevalidate?.();
  }, [stream, onHistoryRevalidate]);

  const resumeInterrupt = useCallback(
    (value: any) => {
      stream.submit(null, { command: { resume: value } });
      // Update thread list when resuming from interrupt
      onHistoryRevalidate?.();
    },
    [stream, onHistoryRevalidate]
  );

  const stopStream = useCallback(() => {
    stream.stop();
  }, [stream]);

  return {
    stream,
    deploymentUrl,
    threadId,
    todos: stream.values.todos ?? [],
    files: stream.values.files ?? {},
    activeDocument: stream.values.active_document ?? null,
    documentProgress,
    activityTimelines,
    taskDistributions,
    email: stream.values.email,
    ui: stream.values.ui,
    setFiles,
    messages: stream.messages,
    isLoading: stream.isLoading,
    isThreadLoading: stream.isThreadLoading,
    interrupt: stream.interrupt,
    getMessagesMetadata: stream.getMessagesMetadata,
    sendMessage,
    uploadDocument,
    runSingleStep,
    continueStream,
    stopStream,
    markCurrentThreadAsResolved,
    resumeInterrupt,
  };
}
