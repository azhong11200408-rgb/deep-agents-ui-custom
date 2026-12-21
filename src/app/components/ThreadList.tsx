"use client";

import { useEffect, useMemo, useState, useRef, useCallback } from "react";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";
import { Loader2, MessageSquare, Trash2, X } from "lucide-react";
import { useQueryState } from "nuqs";
import { toast } from "sonner";
import { useClient } from "@/providers/ClientProvider";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { ThreadItem } from "@/app/hooks/useThreads";
import { useThreads } from "@/app/hooks/useThreads";

type StatusFilter = "all" | "idle" | "busy" | "interrupted" | "error";

const GROUP_LABELS = {
  interrupted: "需要关注",
  today: "今天",
  yesterday: "昨天",
  week: "本周",
  older: "更早",
} as const;

const STATUS_COLORS: Record<ThreadItem["status"], string> = {
  idle: "bg-green-500",
  busy: "bg-blue-500",
  interrupted: "bg-orange-500",
  error: "bg-red-600",
};

function getThreadColor(status: ThreadItem["status"]): string {
  return STATUS_COLORS[status] ?? "bg-gray-400";
}

function formatTime(date: Date, now = new Date()): string {
  const diff = now.getTime() - date.getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));

  if (days === 0) return format(date, "HH:mm");
  if (days === 1) return "昨天";
  if (days < 7) return format(date, "EEEE", { locale: zhCN });
  return format(date, "M月d日");
}

function StatusFilterItem({
  status,
  label,
  badge,
}: {
  status: ThreadItem["status"];
  label: string;
  badge?: number;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={cn(
          "inline-block size-2 rounded-full",
          getThreadColor(status)
        )}
      />
      {label}
      {badge !== undefined && badge > 0 && (
        <span className="ml-1 inline-flex items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-xs font-bold leading-none text-white">
          {badge}
        </span>
      )}
    </span>
  );
}

function ErrorState({ message, embedded }: { message: string; embedded: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center p-8 text-center">
      <p className={cn("text-sm text-red-600", embedded && "text-xs")}>
        会话加载失败
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{message}</p>
    </div>
  );
}

function LoadingState({ embedded }: { embedded: boolean }) {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton
          key={i}
          className={embedded ? "h-8 w-full" : "h-16 w-full"}
        />
      ))}
    </div>
  );
}

function EmptyState({ embedded }: { embedded: boolean }) {
  if (embedded) {
    return (
      <div className="px-2 py-6 text-center text-xs text-muted-foreground">
        暂无历史会话
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center justify-center p-8 text-center">
      <MessageSquare className="mb-2 h-12 w-12 text-gray-300" />
      <p className="text-sm text-muted-foreground">暂无会话</p>
    </div>
  );
}

interface ThreadListProps {
  onThreadSelect: (id: string) => void;
  onMutateReady?: (mutate: () => void) => void;
  onClose?: () => void;
  onInterruptCountChange?: (count: number) => void;
  /** 嵌入左侧栏模式：隐藏大标题与关闭按钮，条目改为紧凑单行 */
  embedded?: boolean;
  /** 当前智能体 ID，用于隔离历史会话列表 */
  assistantId?: string;
  /** 当前 threadId 对应标题变化时回调（供顶部面包屑显示） */
  onActiveThreadTitleChange?: (title: string | null) => void;
  /** 会话删除成功后回调（若删除的是当前打开的会话，父组件应清空 threadId） */
  onThreadDeleted?: (id: string) => void;
}

export function ThreadList({
  onThreadSelect,
  onMutateReady,
  onClose,
  onInterruptCountChange,
  embedded = false,
  assistantId,
  onActiveThreadTitleChange,
  onThreadDeleted,
}: ThreadListProps) {
  const [currentThreadId] = useQueryState("threadId");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const client = useClient();
  /** 正在行内确认删除的会话 ID */
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDeleteThread = useCallback(
    async (thread: ThreadItem) => {
      if (deletingId) return;
      setDeletingId(thread.id);
      try {
        await client.threads.delete(thread.id);
        setConfirmingId(null);
        toast.success(`已删除会话「${thread.title}」`);
        mutateRef.current();
        onThreadDeleted?.(thread.id);
      } catch (error) {
        toast.error(
          `删除会话失败：${error instanceof Error ? error.message : "请稍后重试"}`
        );
      } finally {
        setDeletingId(null);
      }
    },
    [client, deletingId, onThreadDeleted]
  );

  /** 会话条目悬停时显示的删除按钮 + 行内确认 */
  const renderDeleteControl = (thread: ThreadItem) => {
    if (confirmingId === thread.id) {
      return (
        <span
          className="flex shrink-0 items-center gap-1"
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            disabled={deletingId === thread.id}
            onClick={() => void handleDeleteThread(thread)}
            className="inline-flex h-5 items-center rounded bg-destructive px-1.5 text-[10px] font-medium leading-none text-destructive-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            title="确认删除该会话"
          >
            {deletingId === thread.id ? "删除中" : "确认"}
          </button>
          <button
            type="button"
            onClick={() => setConfirmingId(null)}
            className="inline-flex h-5 items-center rounded px-1.5 text-[10px] leading-none text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title="取消删除"
          >
            取消
          </button>
        </span>
      );
    }
    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setConfirmingId(thread.id);
        }}
        aria-label={`删除会话 ${thread.title}`}
        title="删除会话"
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-destructive focus-visible:opacity-100 group-hover/thread:opacity-100"
      >
        <Trash2 size={12} />
      </button>
    );
  };

  const threads = useThreads({
    status: statusFilter === "all" ? undefined : statusFilter,
    limit: 20,
    assistantId,
  });

  const flattened = useMemo(() => {
    return threads.data?.flatMap((page) => page.items) ?? [];
  }, [threads.data]);

  const lastPage = threads.data?.at(-1);
  const isLoadingMore = threads.size > 0 && lastPage == null;
  // 所有已加载页都没有数据且后端确认没有下一页时，才判定为空
  const isEmpty =
    !threads.error &&
    !threads.isLoading &&
    Boolean(threads.data) &&
    flattened.length === 0 &&
    !lastPage?.hasMore;
  const isReachingEnd = !lastPage || !lastPage.hasMore;

  // Group threads by time and status
  const grouped = useMemo(() => {
    const now = new Date();
    const groups: Record<keyof typeof GROUP_LABELS, ThreadItem[]> = {
      interrupted: [],
      today: [],
      yesterday: [],
      week: [],
      older: [],
    };

    flattened.forEach((thread) => {
      if (thread.status === "interrupted") {
        groups.interrupted.push(thread);
        return;
      }

      const diff = now.getTime() - thread.updatedAt.getTime();
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));

      if (days === 0) {
        groups.today.push(thread);
      } else if (days === 1) {
        groups.yesterday.push(thread);
      } else if (days < 7) {
        groups.week.push(thread);
      } else {
        groups.older.push(thread);
      }
    });

    return groups;
  }, [flattened]);

  const interruptedCount = useMemo(() => {
    return flattened.filter((t) => t.status === "interrupted").length;
  }, [flattened]);

  const activeThreadTitle = useMemo(() => {
    if (!currentThreadId) return null;
    return flattened.find((thread) => thread.id === currentThreadId)?.title ?? null;
  }, [currentThreadId, flattened]);

  // Expose thread list revalidation to parent component
  // Use refs to create a stable callback that always calls the latest mutate function
  const onMutateReadyRef = useRef(onMutateReady);
  const mutateRef = useRef(threads.mutate);

  useEffect(() => {
    onMutateReadyRef.current = onMutateReady;
  }, [onMutateReady]);

  useEffect(() => {
    mutateRef.current = threads.mutate;
  }, [threads.mutate]);

  const mutateFn = useCallback(() => {
    mutateRef.current();
  }, []);

  useEffect(() => {
    onMutateReadyRef.current?.(mutateFn);
    // Only run once on mount to avoid infinite loops
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Notify parent of interrupt count changes
  useEffect(() => {
    onInterruptCountChange?.(interruptedCount);
  }, [interruptedCount, onInterruptCountChange]);

  // 当前会话标题同步给父组件（面包屑）
  const onActiveThreadTitleChangeRef = useRef(onActiveThreadTitleChange);
  useEffect(() => {
    onActiveThreadTitleChangeRef.current = onActiveThreadTitleChange;
  }, [onActiveThreadTitleChange]);
  useEffect(() => {
    onActiveThreadTitleChangeRef.current?.(activeThreadTitle);
  }, [activeThreadTitle]);

  const statusFilterControl = (
    <Select
      value={statusFilter}
      onValueChange={(v) => setStatusFilter(v as StatusFilter)}
    >
      <SelectTrigger
        className={cn(
          "w-fit",
          embedded && "h-7 border-transparent bg-transparent text-[11px] text-muted-foreground shadow-none"
        )}
        aria-label="按状态筛选会话"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="all">全部状态</SelectItem>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>进行中</SelectLabel>
          <SelectItem value="idle">
            <StatusFilterItem
              status="idle"
              label="空闲"
            />
          </SelectItem>
          <SelectItem value="busy">
            <StatusFilterItem
              status="busy"
              label="运行中"
            />
          </SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>需要关注</SelectLabel>
          <SelectItem value="interrupted">
            <StatusFilterItem
              status="interrupted"
              label="已中断"
              badge={interruptedCount}
            />
          </SelectItem>
          <SelectItem value="error">
            <StatusFilterItem
              status="error"
              label="错误"
            />
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );

  return (
    <div
      className={cn(
        "flex flex-col",
        embedded ? "h-full min-h-0" : "absolute inset-0"
      )}
    >
      {embedded ? (
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-1">
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {threads.data && !threads.error ? `${flattened.length} 条` : ""}
          </span>
          {statusFilterControl}
        </div>
      ) : (
        // Header with title, filter, and close button
        <div className="grid flex-shrink-0 grid-cols-[1fr_auto] items-center gap-3 border-b border-border p-4">
          <h2 className="m-0 text-lg font-semibold tracking-tight">会话列表</h2>
          <div className="flex items-center gap-2">
            {statusFilterControl}
            {onClose && (
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8"
                aria-label="关闭会话侧栏"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      )}

      <ScrollArea className="h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:min-w-0">
        {threads.error && (
          <ErrorState message={threads.error.message} embedded={embedded} />
        )}

        {!threads.error && !threads.data && threads.isLoading && (
          <LoadingState embedded={embedded} />
        )}

        {!threads.error && isEmpty && (
          <EmptyState embedded={embedded} />
        )}

        {!threads.error && Boolean(threads.data) && !isEmpty && (
          <div className="box-border w-full max-w-full overflow-hidden p-2">
            {(
              Object.keys(GROUP_LABELS) as Array<keyof typeof GROUP_LABELS>
            ).map((group) => {
              const groupThreads = grouped[group];
              if (groupThreads.length === 0) return null;

              return (
                <div
                  key={group}
                  className={embedded ? "mb-3" : "mb-4"}
                >
                  <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {GROUP_LABELS[group]}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {groupThreads.map((thread) => {
                      const isActive = currentThreadId === thread.id;
                      return (
                        // 外层用 div[role=button]：条目内含删除/确认按钮，不能出现嵌套 <button>
                        <div
                          key={thread.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => onThreadSelect(thread.id)}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget) return;
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              onThreadSelect(thread.id);
                            }
                          }}
                          className={cn(
                            "group/thread w-full cursor-pointer text-left transition-colors duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[hsl(var(--primary))]",
                            embedded
                              ? cn(
                                  "flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px]",
                                  isActive
                                    ? "border border-border bg-card font-medium text-foreground"
                                    : "border border-transparent text-muted-foreground hover:bg-accent hover:text-foreground"
                                )
                              : cn(
                                  "grid items-center gap-3 rounded-lg px-3 py-3",
                                  "hover:bg-accent",
                                  isActive
                                    ? "border border-primary bg-accent hover:bg-accent"
                                    : "border border-transparent bg-transparent"
                                )
                          )}
                          aria-current={isActive}
                        >
                          {embedded ? (
                            <>
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 shrink-0 rounded-full",
                                  getThreadColor(thread.status)
                                )}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {thread.title}
                              </span>
                              {confirmingId === thread.id ? (
                                renderDeleteControl(thread)
                              ) : (
                                <>
                                  <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                                    {formatTime(thread.updatedAt)}
                                  </span>
                                  {renderDeleteControl(thread)}
                                </>
                              )}
                            </>
                          ) : (
                            <div className="min-w-0 flex-1">
                              {/* Title + Timestamp Row */}
                              <div className="mb-1 flex items-center justify-between">
                                <h3 className="m-0 truncate text-sm font-semibold">
                                  {thread.title}
                                </h3>
                                <span className="ml-2 flex shrink-0 items-center gap-2">
                                  <span className="text-xs text-muted-foreground">
                                    {formatTime(thread.updatedAt)}
                                  </span>
                                  {renderDeleteControl(thread)}
                                </span>
                              </div>
                              {/* Description + Status Row */}
                              <div className="flex items-center justify-between">
                                <p className="m-0 flex-1 truncate text-sm text-muted-foreground">
                                  {thread.description}
                                </p>
                                <div className="ml-2 flex-shrink-0">
                                  <div
                                    className={cn(
                                      "h-2 w-2 rounded-full",
                                      getThreadColor(thread.status)
                                    )}
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {!isReachingEnd && (
              <div className="flex justify-center py-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => threads.setSize(threads.size + 1)}
                  disabled={isLoadingMore}
                  className="border-border bg-card text-foreground hover:bg-accent hover:text-accent-foreground"
                >
                  {isLoadingMore ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      加载中...
                    </>
                  ) : (
                    "加载更多"
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
