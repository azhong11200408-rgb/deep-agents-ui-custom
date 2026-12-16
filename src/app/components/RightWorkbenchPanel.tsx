"use client";

import React, { useMemo } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Circle,
  Loader2,
  X,
} from "lucide-react";
import type {
  CaseCategory,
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
import {
  TestCaseResultCard,
  type SuiteViewMode,
} from "@/app/components/TestCaseResultCard";

export type WorkbenchTab = "distribution" | "suite";

interface RightWorkbenchPanelProps {
  activeTab: WorkbenchTab;
  onTabChange: (tab: WorkbenchTab) => void;
  onClose: () => void;
  selectedToolCallId?: string | null;
  onSuiteViewModeChange?: (mode: SuiteViewMode) => void;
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
        className="shrink-0 animate-spin text-primary"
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
        className="mt-0.5 shrink-0 animate-spin text-primary"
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
        <p className="text-xs leading-5 text-muted-foreground">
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
            <h4 className="mb-2 text-xs font-semibold text-foreground">
              阶段进度
            </h4>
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
            <h4 className="mb-2 text-xs font-semibold text-foreground">
              优先级分布
            </h4>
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
            <h4 className="mb-2 text-xs font-semibold text-foreground">
              测试类型分布
            </h4>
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

      {todos.length > 0 && (
        <section>
          <h4 className="mb-2 text-xs font-semibold text-foreground">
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
      )}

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
  activeTab,
  onTabChange,
  onClose,
  selectedToolCallId,
  onSuiteViewModeChange,
}: RightWorkbenchPanelProps) {
  const { todos, files, setFiles, isLoading, interrupt, taskDistributions } =
    useChatContext();
  const processedMessages = useProcessedMessages();

  const generateCalls = useMemo(() => {
    const calls: ToolCall[] = [];
    processedMessages.forEach((entry) => {
      entry.toolCalls.forEach((toolCall) => {
        if (toolCall.name === "generate_test_cases") calls.push(toolCall);
      });
    });
    return calls;
  }, [processedMessages]);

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

  return (
    <aside className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-border pl-2 pr-1.5">
        <div className="flex h-full items-center gap-0.5">
          <button
            type="button"
            onClick={() => onTabChange("distribution")}
            className={cn(
              "relative flex h-full items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
              activeTab === "distribution" && "text-foreground"
            )}
            aria-pressed={activeTab === "distribution"}
          >
            任务分布
            {activeTab === "distribution" && (
              <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onTabChange("suite")}
            className={cn(
              "relative flex h-full items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
              activeTab === "suite" && "text-foreground"
            )}
            aria-pressed={activeTab === "suite"}
          >
            结果套件
            {typeof suiteCount === "number" && (
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
                {suiteCount}
              </span>
            )}
            {activeTab === "suite" && (
              <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />
            )}
          </button>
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
        {activeTab === "distribution" ? (
          <div className="h-full overflow-y-auto">
            <TaskDistributionContent
              distribution={distribution}
              todos={todos}
              files={files}
              setFiles={setFiles}
              editDisabled={isLoading || interrupt !== undefined}
            />
          </div>
        ) : (
          <div className="h-full min-h-0 overflow-hidden p-3">
            {selectedCall ? (
              <TestCaseResultCard
                artifact={selectedCall.artifact}
                progress={
                  selectedCall.progress?.type === "test_case_progress"
                    ? selectedCall.progress
                    : undefined
                }
                result={selectedCall.result}
                status={selectedCall.status}
                onViewModeChange={onSuiteViewModeChange}
                className="h-full"
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                <Activity
                  size={20}
                  className="text-muted-foreground/70"
                />
                <p className="text-sm font-medium text-foreground">
                  暂无结果套件
                </p>
                <p className="text-xs leading-5 text-muted-foreground">
                  生成测试用例后，可在这里预览全部用例、搜索筛选并下载导出文件。
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

RightWorkbenchPanel.displayName = "RightWorkbenchPanel";