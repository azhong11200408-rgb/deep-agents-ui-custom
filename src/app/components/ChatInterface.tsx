"use client";

import React, {
  useState,
  useRef,
  useCallback,
  useMemo,
  useEffect,
  FormEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { Square, ArrowUp, Loader2 } from "lucide-react";
import { ChatMessage } from "@/app/components/ChatMessage";
import type {
  ActiveDocument,
  ActionRequest,
  ReviewConfig,
} from "@/app/types/types";
import { Assistant } from "@langchain/langgraph-sdk";
import { extractStringFromMessageContent } from "@/app/utils/utils";
import { useChatContext } from "@/providers/ChatProvider";
import { useProcessedMessages } from "@/app/hooks/useProcessedMessages";
import { useStickToBottom } from "use-stick-to-bottom";
import { DocumentUploader } from "@/app/components/DocumentUploader";

interface ChatInterfaceProps {
  assistant: Assistant | null;
  onOpenSuite?: (toolCallId: string) => void;
}

const QUICK_ACTIONS = [
  { label: "解析这份文档", prompt: "解析这份文档，说明文档概况和主要内容" },
  { label: "总结要点", prompt: "总结这份文档的核心要点" },
  { label: "生成测试用例", prompt: "基于这份文档生成测试用例" },
];

export const ChatInterface = React.memo<ChatInterfaceProps>(
  ({ assistant, onOpenSuite }) => {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);

    const [input, setInput] = useState("");
    const [documentOverride, setDocumentOverride] = useState<{
      value: ActiveDocument | null;
    } | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const { scrollRef, contentRef } = useStickToBottom();
    const processedMessages = useProcessedMessages();

    const {
      stream,
      threadId,
      activeDocument,
      ui,
      isLoading,
      isThreadLoading,
      interrupt,
      sendMessage,
      uploadDocument,
      stopStream,
      resumeInterrupt,
    } = useChatContext();

    useEffect(() => {
      setDocumentOverride(null);
      setIsUploading(false);
    }, [threadId]);

    const selectedDocument = documentOverride
      ? documentOverride.value
      : activeDocument;
    const submitDisabled = isLoading || !assistant || isUploading;

    const handleUploadDocument = useCallback(
      async (file: File) => {
        const uploaded = await uploadDocument(file);
        setDocumentOverride({ value: uploaded });
      },
      [uploadDocument]
    );

    const handleSubmit = useCallback(
      (e?: FormEvent) => {
        if (e) {
          e.preventDefault();
        }
        const messageText = input.trim();
        if (!messageText || isLoading || submitDisabled) return;
        sendMessage(messageText, selectedDocument);
        setInput("");
      },
      [input, isLoading, selectedDocument, sendMessage, submitDisabled]
    );

    const handleQuickAction = useCallback(
      (prompt: string) => {
        if (submitDisabled) return;
        sendMessage(prompt, selectedDocument);
        setInput("");
      },
      [selectedDocument, sendMessage, submitDisabled]
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (submitDisabled) return;
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          handleSubmit();
        }
      },
      [handleSubmit, submitDisabled]
    );

    const lastProcessedMessage = processedMessages.at(-1);
    const showInitialWaiting = Boolean(
      isLoading &&
        lastProcessedMessage &&
        (lastProcessedMessage.message.type === "human" ||
          (lastProcessedMessage.message.type === "ai" &&
            lastProcessedMessage.toolCalls.length === 0 &&
            !extractStringFromMessageContent(
              lastProcessedMessage.message
            ).trim()))
    );

    // Parse out any action requests or review configs from the interrupt
    const actionRequestsMap: Map<string, ActionRequest> | null =
      useMemo(() => {
        const actionRequests =
          interrupt?.value && (interrupt.value as any)["action_requests"];
        if (!actionRequests) return new Map<string, ActionRequest>();
        return new Map(
          actionRequests.map((ar: ActionRequest) => [ar.name, ar])
        );
      }, [interrupt]);

    const reviewConfigsMap: Map<string, ReviewConfig> | null = useMemo(() => {
      const reviewConfigs =
        interrupt?.value && (interrupt.value as any)["review_configs"];
      if (!reviewConfigs) return new Map<string, ReviewConfig>();
      return new Map(
        reviewConfigs.map((rc: ReviewConfig) => [rc.actionName, rc])
      );
    }, [interrupt]);

    return (
      <div className="flex flex-1 flex-col overflow-hidden">
        <div
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
          ref={scrollRef}
        >
          <div
            className="mx-auto w-full max-w-[1024px] px-6 pb-6 pt-4"
            ref={contentRef}
          >
            {isThreadLoading ? (
              <div className="flex items-center justify-center p-8">
                <p className="text-muted-foreground">加载中...</p>
              </div>
            ) : (
              <>
                {processedMessages.map((data, index) => {
                  const messageUi = ui?.filter(
                    (u: any) => u.metadata?.message_id === data.message.id
                  );
                  const isLastMessage = index === processedMessages.length - 1;
                  const hasCurrentText =
                    data.message.type === "ai" &&
                    extractStringFromMessageContent(data.message).trim()
                      .length > 0;
                  const hasFollowingAiText =
                    data.message.type === "ai" &&
                    processedMessages
                      .slice(index + 1)
                      .some(
                        (following) =>
                          following.message.type === "ai" &&
                          extractStringFromMessageContent(
                            following.message
                          ).trim().length > 0
                      );
                  const hasAnswerStarted = hasCurrentText || hasFollowingAiText;
                  return (
                    <ChatMessage
                      key={data.message.id}
                      message={data.message}
                      toolCalls={data.toolCalls}
                      isLoading={isLoading}
                      actionRequestsMap={
                        isLastMessage ? actionRequestsMap : undefined
                      }
                      reviewConfigsMap={
                        isLastMessage ? reviewConfigsMap : undefined
                      }
                      ui={messageUi}
                      stream={stream}
                      onResumeInterrupt={resumeInterrupt}
                      graphId={assistant?.graph_id}
                      hasAnswerStarted={hasAnswerStarted}
                      onOpenSuite={onOpenSuite}
                    />
                  );
                })}
                {showInitialWaiting && (
                  <div
                    className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader2
                      size={16}
                      className="animate-spin"
                    />
                    正在理解你的问题并准备文档处理...
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex-shrink-0 bg-background">
          <div className="mx-auto mb-3 flex w-[calc(100%-24px)] max-w-[1024px] flex-shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-background transition-colors duration-200 ease-in-out">
            <form
              onSubmit={handleSubmit}
              className="flex flex-col"
            >
              <DocumentUploader
                document={selectedDocument}
                disabled={isLoading || !assistant}
                onUpload={handleUploadDocument}
                onRemove={() => setDocumentOverride({ value: null })}
                onUploadingChange={setIsUploading}
              />
              {selectedDocument && !isLoading && (
                <div className="flex flex-wrap gap-2 px-[18px] pt-2">
                  <span className="py-1 text-xs leading-5 text-muted-foreground">
                    快捷提问
                  </span>
                  {QUICK_ACTIONS.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      onClick={() => handleQuickAction(action.prompt)}
                      className="rounded-full border border-border bg-muted/40 px-3 py-1 text-xs leading-5 text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  isUploading
                    ? "正在上传文档…"
                    : isLoading
                      ? "正在处理，可点击“停止”中断"
                      : selectedDocument
                        ? "就这份文档提问，Enter 发送"
                        : "上传文档后提问，或直接输入消息"
                }
                className="font-inherit field-sizing-content flex-1 resize-none border-0 bg-transparent px-[18px] pb-2 pt-2.5 text-sm leading-7 text-foreground outline-none placeholder:text-placeholder"
                rows={1}
              />
              <div className="flex items-center justify-end gap-2 px-3 pb-2.5 pt-0.5">
                <Button
                  type={isLoading ? "button" : "submit"}
                  variant={isLoading ? "destructive" : "default"}
                  onClick={isLoading ? stopStream : handleSubmit}
                  disabled={!isLoading && (submitDisabled || !input.trim())}
                >
                  {isLoading ? (
                    <>
                      <Square size={14} />
                      <span>停止</span>
                    </>
                  ) : (
                    <>
                      <ArrowUp size={18} />
                      <span>发送</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }
);

ChatInterface.displayName = "ChatInterface";