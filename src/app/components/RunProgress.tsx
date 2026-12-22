"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, CircleSlash, Loader2, Terminal } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ToolCall } from "@/app/types/types";

export interface ProgressStep {
  id: string;
  label: string;
}

export interface RunProgressProps {
  steps: ProgressStep[];
  stage?: string;
  status?: ToolCall["status"];
  /** 当前阶段的人话描述，缺省按 steps 自动生成 */
  label?: string;
  /** 正在运行的阶段名，用于标题兜底 */
  runningLabel?: string;
  detail?: string;
  cached?: boolean;
  elapsedSeconds?: number;
  /** 失败时的原始错误文本（由调用方判定是否失败） */
  errorText?: string;
  hint?: string;
  /** 点击查看右侧工作台「运行日志」的回调 */
  onViewLogs?: () => void;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
}

export function RunProgress({
  steps,
  stage,
  status,
  label,
  runningLabel,
  detail,
  cached,
  elapsedSeconds,
  errorText,
  hint,
  onViewLogs,
}: RunProgressProps) {
  const failed =
    stage === "failed" || status === "error" || Boolean(errorText?.trim());
  const stopped = !failed && status === "interrupted";
  const done =
    !failed && !stopped && (stage === "complete" || status === "completed");
  const running = !failed && !stopped && !done;

  const base = Math.max(0, Math.floor(elapsedSeconds ?? 0));
  const [elapsed, setElapsed] = useState(base);
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    setElapsed(base);
  }, [base]);

  useEffect(() => {
    if (!running) return;
    if (startedAt.current === null) startedAt.current = Date.now();
    const tick = () => {
      const now = Date.now();
      setElapsed(
        Math.max(base, Math.floor((now - (startedAt.current ?? now)) / 1000))
      );
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [running, base]);

  const activeIndex = Math.max(
    0,
    steps.findIndex((step) => step.id === stage)
  );
  const activeLabel = steps[activeIndex]?.label;

  if (done) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted-foreground">
        <CheckCircle2
          size={14}
          className="shrink-0 text-success"
        />
        <span className="text-foreground">已完成</span>
        {cached && <span>· 命中解析缓存</span>}
        {elapsed > 0 && <span>· 用时 {formatDuration(elapsed)}</span>}
      </div>
    );
  }

  if (stopped) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted-foreground">
        <CircleSlash
          size={14}
          className="shrink-0"
        />
        <span className="text-foreground">已停止</span>
        <span>· 可重新发送同样的请求</span>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
        <div className="flex items-center gap-2 text-sm font-medium text-destructive">
          <AlertCircle
            size={16}
            className="shrink-0"
          />
          {runningLabel ? `${runningLabel}失败` : "处理失败"}
        </div>
        {errorText && (
          <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-destructive">
            {errorText}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-xs leading-5 text-muted-foreground">
            {hint ?? "可直接重新发送（已保存断点进度）；点击右侧查看详细运行日志。"}
          </p>
          {onViewLogs && (
            <button
              type="button"
              onClick={onViewLogs}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-destructive/30 bg-card px-2 text-[11px] font-medium text-destructive hover:bg-destructive/10"
            >
              <Terminal size={12} />
              查看运行日志
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-lg border border-border bg-muted/20 p-3"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2">
        <Loader2
          size={15}
          className="shrink-0 animate-spin text-primary"
        />
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {label ?? `正在${activeLabel ?? "处理"}`}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs tabular-nums text-muted-foreground">
          {steps.length > 1 && (
            <span>
              {activeIndex + 1}/{steps.length}
            </span>
          )}
          {elapsed > 0 && <span>{formatDuration(elapsed)}</span>}
        </span>
      </div>

      <div
        className="mt-2.5 flex gap-1"
        aria-hidden="true"
      >
        {steps.map((step, index) => (
          <div
            key={step.id}
            className="h-1 flex-1 overflow-hidden rounded-full bg-border"
          >
            <div
              className={cn(
                "h-full rounded-full bg-primary transition-[width] duration-500 ease-out",
                index < activeIndex && "w-full opacity-60",
                index === activeIndex && "progress-active w-full",
                index > activeIndex && "w-0"
              )}
            />
          </div>
        ))}
      </div>

      <div className="mt-1.5 flex gap-2 text-[11px] leading-4">
        {steps.map((step, index) => (
          <span
            key={step.id}
            className={cn(
              "flex-1 truncate transition-colors",
              index === activeIndex
                ? "font-medium text-foreground"
                : "text-muted-foreground"
            )}
          >
            {step.label}
          </span>
        ))}
      </div>

      {(detail || hint) && (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {detail || hint}
        </p>
      )}
    </div>
  );
}
