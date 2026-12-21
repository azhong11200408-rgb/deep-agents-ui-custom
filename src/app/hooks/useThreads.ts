import useSWRInfinite from "swr/infinite";
import type { Message, Thread } from "@langchain/langgraph-sdk";
import { Client } from "@langchain/langgraph-sdk";
import { getConfig } from "@/lib/config";
import { extractStringFromMessageContent } from "@/app/utils/utils";

export interface ThreadItem {
  id: string;
  updatedAt: Date;
  status: Thread["status"];
  title: string;
  description: string;
  assistantId?: string;
}

export interface ThreadsPage {
  items: ThreadItem[];
  /** 基于后端返回条数判断是否还可能有下一页（客户端过滤前） */
  hasMore: boolean;
}

const DEFAULT_PAGE_SIZE = 20;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function readMetaGraphId(thread: Thread): string | undefined {
  const metadata = thread.metadata as Record<string, unknown> | undefined;
  const graphId = metadata?.graph_id;
  return typeof graphId === "string" ? graphId : undefined;
}

function isPinnedSkillNotification(message: any): boolean {
  return message?.additional_kwargs?.lc_source === "pinned_skill";
}

/** 提取可用于会话标题/摘要的首条人类文本：跳过 pinned_skill 通知、带 tool_calls 的消息与空文本。 */
function readHumanMessageText(message: any): string {
  if (!message || message.type !== "human") return "";
  if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) return "";
  if (isPinnedSkillNotification(message)) return "";
  return extractStringFromMessageContent(message as Message).trim();
}

/** 提取首条带文本的 AI 回复作为摘要：跳过 tool_calls 消息、空文本与非 AI 消息。 */
function readAiMessageText(message: any): string {
  if (!message || message.type !== "ai") return "";
  if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) return "";
  return extractStringFromMessageContent(message as Message).trim();
}

export function useThreads(props: {
  status?: Thread["status"];
  limit?: number;
  /** 优先使用传入的智能体 ID（图名或 UUID），否则回退 config.assistantId */
  assistantId?: string;
}) {
  const pageSize = props.limit || DEFAULT_PAGE_SIZE;

  return useSWRInfinite(
    (pageIndex: number, previousPageData: ThreadsPage | null) => {
      const config = getConfig();
      const apiKey =
        config?.langsmithApiKey ||
        process.env.NEXT_PUBLIC_LANGSMITH_API_KEY ||
        "";

      if (!config) {
        return null;
      }

      const assistantId = props.assistantId || config.assistantId;
      if (!assistantId) {
        return null;
      }

      // 上一页已经没有更多数据时停止翻页（以后端条数为准，避免客户端过滤误判）
      if (previousPageData && !previousPageData.hasMore) {
        return null;
      }

      return {
        kind: "threads" as const,
        pageIndex,
        pageSize,
        deploymentUrl: config.deploymentUrl,
        assistantId,
        apiKey,
        status: props?.status,
      };
    },
    async ({
      deploymentUrl,
      assistantId,
      apiKey,
      status,
      pageIndex,
      pageSize,
    }: {
      kind: "threads";
      pageIndex: number;
      pageSize: number;
      deploymentUrl: string;
      assistantId: string;
      apiKey: string;
      status?: Thread["status"];
    }): Promise<ThreadsPage> => {
      const client = new Client({
        apiUrl: deploymentUrl,
        defaultHeaders: apiKey ? { "X-Api-Key": apiKey } : {},
      });

      // Check if assistantId is a UUID (deployed) or graph name (local)
      const assistantIsUuid = isUuid(assistantId);

      // 请求侧过滤：
      // - UUID（云端部署）：按 assistant_id 元数据过滤
      // - 默认智能体 agent：兼容早期未写 graph_id 的旧会话，请求不传过滤条件
      // - research / prd_clean 等图名：按 graph_id 元数据过滤
      let requestMetadata:
        | { assistant_id?: string; graph_id?: string }
        | undefined;
      if (assistantIsUuid) {
        requestMetadata = { assistant_id: assistantId };
      } else if (assistantId !== "agent") {
        requestMetadata = { graph_id: assistantId };
      }

      const threads = await client.threads.search({
        limit: pageSize,
        offset: pageIndex * pageSize,
        sortBy: "updated_at" as const,
        sortOrder: "desc" as const,
        status,
        ...(requestMetadata ? { metadata: requestMetadata } : {}),
      });

      // 客户端兜底校验，确保会话严格归属当前智能体
      const ownedThreads = threads.filter((thread) => {
        if (assistantIsUuid) return true;
        const metaGraphId = readMetaGraphId(thread);
        if (assistantId === "agent") {
          return !metaGraphId || metaGraphId === "agent";
        }
        return metaGraphId === assistantId;
      });

      const items = ownedThreads.map(
        (thread): ThreadItem => {
          let title = "未命名会话";
          let description = "";

          try {
            if (thread.values && typeof thread.values === "object") {
              const values = thread.values as any;
              const messages: any[] = Array.isArray(values.messages)
                ? values.messages
                : [];
              for (const message of messages) {
                const content = readHumanMessageText(message);
                if (!content) continue;
                title =
                  content.slice(0, 50) + (content.length > 50 ? "..." : "");
                break;
              }
              for (const message of messages) {
                const content = readAiMessageText(message);
                if (!content) continue;
                description = content.slice(0, 100);
                break;
              }
            }
          } catch {
            // Fallback to thread ID
            title = `会话 ${thread.thread_id.slice(0, 8)}`;
          }

          return {
            id: thread.thread_id,
            updatedAt: new Date(thread.updated_at),
            status: thread.status,
            title,
            description,
            assistantId,
          };
        }
      );

      return {
        items,
        hasMore: threads.length >= pageSize,
      };
    },
    {
      revalidateFirstPage: true,
      revalidateOnFocus: true,
    }
  );
}
