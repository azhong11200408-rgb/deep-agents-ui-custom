"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown } from "lucide-react";
import type {
  ActivityEvent,
  ActivityKind,
  ToolCall,
} from "@/app/types/types";
import { cn } from "@/lib/utils";

const KIND_META: Record<
  ActivityKind,
  { symbol: string; className: string; label: string }
> = {
  thinking: { symbol: "?", className: "text-violet-500/80", label: "思考" },
  parse: { symbol: "</>", className: "text-sky-600/80", label: "解析" },
  analyze: { symbol: "</>", className: "text-primary/80", label: "分析" },
  generate: {
    symbol: "</>",
    className: "text-emerald-600/80",
    label: "生成",
  },
  save: { symbol: "✎", className: "text-amber-600/80", label: "保存" },
  tool_group: {
    symbol: "◈",
    className: "text-muted-foreground",
    label: "工具",
  },
};

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} 秒`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分钟`;
}

function badgeClassName(tone: string): string {
  if (tone === "added") {
    return "border-emerald-500/20 bg-emerald-500/10 text-[color:var(--color-success)]";
  }
  if (tone === "warn") {
    return "border-amber-500/20 bg-amber-500/10 text-[color:var(--color-warning)]";
  }
  return "border-border bg-muted text-muted-foreground";
}

export interface ExecutionTimelineProps {
  events: ActivityEvent[];
  isRunning?: boolean;
  hasAnswerStarted?: boolean;
  totalElapsedMs?: number;
  status?: ToolCall["status"];
  className?: string;
}

export function ExecutionTimeline({
  events,
  isRunning,
  hasAnswerStarted = false,
  totalElapsedMs,
  status,
  className,
}: ExecutionTimelineProps) {
  const running = isRunning ?? events.some((event) => event.status === "running");
  const failed =
    status === "error" || events.some((event) => event.status === "error");
  const stopped = !running && !failed && status === "interrupted";
  const [expanded, setExpanded] = useState<boolean>(() =>
    Boolean(
      running ||
        events.some(
          (event) => event.status === "running" || event.status === "error"
        )
    )
  );
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>(
    {}
  );
  const [liveElapsedMs, setLiveElapsedMs] = useState<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const autoCollapsedRef = useRef(false);

  useEffect(() => {
    if (!hasAnswerStarted || autoCollapsedRef.current) return;
    autoCollapsedRef.current = true;
    setExpanded(false);
  }, [hasAnswerStarted]);

  useEffect(() => {
    if (!running) return;
    if (startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }
    const tick = () => {
      setLiveElapsedMs(Date.now() - (startedAtRef.current ?? Date.now()));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const timelineElapsed = events.reduce(
    (max, event) => Math.max(max, event.elapsed_ms || 0),
    0
  );
  const displayMs =
    typeof totalElapsedMs === "number"
      ? totalElapsedMs
      : liveElapsedMs ?? timelineElapsed;
  const durationText = formatElapsed(displayMs);

  let headerText = `共用时 ${durationText}`;
  if (running) {
    headerText = `正在执行 · ${durationText}`;
  } else if (failed) {
    headerText = `执行失败 · 用时 ${durationText}`;
  } else if (stopped) {
    headerText = `已停止 · 用时 ${durationText}`;
  }

  const toggleDetail = (key: string) => {
    setExpandedItems((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <div className={cn("w-full", className)}>
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        className="flex h-7 w-full items-center gap-2 rounded-md px-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
        aria-expanded={expanded}
      >
        {running ? (
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/50" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
          </span>
        ) : failed ? (
          <AlertCircle
            size={13}
            className="shrink-0 text-destructive"
          />
        ) : (
          <CheckCircle2
            size={13}
            className="shrink-0 text-[color:var(--color-success)]"
          />
        )}
        <span className="tabular-nums">{headerText}</span>
        <ChevronDown
          size={13}
          className={cn(
            "ml-auto shrink-0 transition-transform duration-200",
            expanded && "rotate-180"
          )}
        />
      </button>

      <div
        className={cn(
          "grid transition-all duration-300 ease-out",
          expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="overflow-hidden">
          <div className="mt-1 space-y-0.5 pl-0.5">
            {events.length === 0 ? (
              <div className="flex h-7 items-center gap-2 text-xs text-muted-foreground">
                <span className="flex w-[14px] shrink-0 justify-center font-mono text-[11px] text-violet-500/80">
                  ?
                </span>
                <span>正在准备任务...</span>
              </div>
            ) : (
              events.map((event, index) => {
                const meta = KIND_META[event.kind] ?? KIND_META.thinking;
                const key = event.item_id || `event-${index}`;
                const interactive = Boolean(event.detail);
                const detailOpen = Boolean(expandedItems[key]);
                const isLast = index === events.length - 1;
                const rowClassName = cn(
                  "flex min-h-7 w-full items-center gap-2 rounded-md px-0.5 text-left text-xs transition-colors",
                  interactive && "hover:bg-accent/40"
                );
                const rowContent = (
                  <>
                    <span
                      className={cn(
                        "relative z-10 flex h-7 w-[14px] shrink-0 items-center justify-center bg-background font-mono text-[11px] leading-none",
                        meta.className,
                        event.status === "error" && "text-destructive",
                        event.status === "running" && "animate-pulse"
                      )}
                    >
                      {meta.symbol}
                    </span>
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        event.status === "error"
                          ? "text-destructive"
                          : event.status === "done"
                            ? "text-muted-foreground"
                            : "font-medium text-foreground"
                      )}
                      title={event.title}
                    >
                      {event.title}
                    </span>
                    {event.badge && (
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none",
                          badgeClassName(event.badge.tone)
                        )}
                      >
                        {event.badge.text}
                      </span>
                    )}
                    {interactive && (
                      <ChevronDown
                        size={12}
                        className={cn(
                          "shrink-0 text-muted-foreground transition-transform",
                          detailOpen && "rotate-180"
                        )}
                      />
                    )}
                  </>
                );

                return (
                  <React.Fragment key={key}>
                    <div className="relative">
                      {!isLast && (
                        <span
                          className="absolute left-[6.5px] top-5 h-[calc(100%-8px)] w-px bg-border/80"
                          aria-hidden="true"
                        />
                      )}
                      {interactive ? (
                        <button
                          type="button"
                          onClick={() => toggleDetail(key)}
                          className={rowClassName}
                          aria-expanded={detailOpen}
                        >
                          {rowContent}
                        </button>
                      ) : (
                        <div className={rowClassName}>{rowContent}</div>
                      )}
                    </div>
                    {interactive && detailOpen && event.detail && (
                      <div className="ml-6 rounded-md bg-muted/40 px-2.5 py-1.5 text-[11px] leading-5 text-muted-foreground whitespace-pre-wrap break-words">
                        {event.detail}
                      </div>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

ExecutionTimeline.displayName = "ExecutionTimeline";