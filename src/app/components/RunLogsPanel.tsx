"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Server,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import type {
  RunLogDetail,
  RunLogEntry,
  RunLogSummary,
} from "@/app/types/types";
import {
  fetchRunLogDetail,
  fetchRunLogs,
  fetchServerLogs,
  runLogDownloadUrl,
  serverLogDownloadUrl,
} from "@/app/utils/documentApi";
import { useChatContext } from "@/providers/ChatProvider";
import { cn } from "@/lib/utils";

type LogScope = "run" | "server";
type LevelFilter = "ALL" | "ERROR" | "WARN" | "INFO";

const TOOL_LABELS: Record<string, string> = {
  generate_test_cases: "用例生成",
  supplement_test_cases: "用例补漏",
  clean_prd: "PRD 清洗",
};

const STAGE_LABELS: Record<string, string> = {
  preparing: "准备",
  parsing: "解析文档",
  converting: "转换文档",
  cleaning: "粗清洗",
  analyzing: "提取测试点",
  extracting: "逐页提取",
  generating: "生成用例",
  auditing: "跨页质检",
  saving: "保存结果",
  complete: "已完成",
};

function formatTime(iso?: string): string {
  if (!iso) return "--:--:--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(11, 19) || iso;
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  const ms = String(date.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${ms}`;
}

function formatDurationMs(ms?: number): string {
  if (!ms || ms <= 0) return "0.0s";
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return rem ? `${m}m ${rem}s` : `${m}m`;
}

function formatRunOptionLabel(run: RunLogSummary): string {
  const statusMark =
    run.status === "error" ? "✗" : run.status === "running" ? "●" : "✓";
  const toolLabel = TOOL_LABELS[run.tool] ?? run.tool;
  const title = run.title ? ` · ${run.title}` : "";
  const errTag =
    (run.error_count ?? 0) > 0 ? ` [${run.error_count}错]` : "";
  const timeStr = run.started_at ? formatTime(run.started_at).slice(0, 8) : "";
  return `${statusMark} ${timeStr} ${toolLabel}${title}${errTag}`;
}

function buildDiagnosticMarkdown(
  scope: LogScope,
  detail: RunLogDetail | null,
  entries: RunLogEntry[]
): string {
  const lines: string[] = [];
  if (scope === "run" && detail) {
    const s = detail.summary;
    lines.push(`### DeepAgents 任务诊断报告`);
    lines.push(`- **run_id**: \`${s.run_id}\``);
    lines.push(`- **工具 / 文档**: ${TOOL_LABELS[s.tool] ?? s.tool} · ${s.title || "-"}`);
    lines.push(
      `- **状态 / 耗时**: ${s.status} · ${formatDurationMs(s.elapsed_ms)}${s.failed_stage ? `（失败阶段：${STAGE_LABELS[s.failed_stage] ?? s.failed_stage}）` : ""}`
    );
    if (s.error_code || s.error_summary) {
      lines.push(`- **错误摘要**: \`${s.error_code ?? "-"}\` ${s.error_summary ?? ""}`);
    }
    if (s.checkpoint_progress) {
      lines.push(`- **断点进度**: ${s.checkpoint_progress}`);
    }
    lines.push("");
  } else {
    lines.push(`### DeepAgents 服务端日志摘录`);
    lines.push("");
  }

  const keyEntries = entries.filter(
    (item) => item.level === "ERROR" || item.level === "WARN"
  );
  const target = (keyEntries.length > 0 ? keyEntries : entries).slice(-40);
  lines.push("```text");
  for (const item of target) {
    const span = item.span ? ` [${item.span}]` : "";
    lines.push(
      `${item.ts} [${item.level}] [${item.stage ?? "-"}]${span} ${item.message}`
    );
    if (item.attributes) {
      lines.push(`  attrs: ${JSON.stringify(item.attributes)}`);
    }
    if (item.error) {
      lines.push(
        `  error: ${item.error.type}${item.error.status_code ? ` (HTTP ${item.error.status_code})` : ""}: ${item.error.message}`
      );
      if (item.error.traceback) {
        lines.push(item.error.traceback);
      }
    }
  }
  lines.push("```");
  return lines.join("\n");
}

function LevelBadge({ level }: { level: string }) {
  const upper = level.toUpperCase();
  if (upper === "ERROR") {
    return (
      <span className="inline-flex shrink-0 items-center rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-red-600 dark:text-red-400">
        ERR
      </span>
    );
  }
  if (upper === "WARN") {
    return (
      <span className="inline-flex shrink-0 items-center rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-amber-700 dark:text-amber-400">
        WARN
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
      INFO
    </span>
  );
}

function LogRow({
  entry,
  defaultExpanded = false,
}: {
  entry: RunLogEntry;
  defaultExpanded?: boolean;
}) {
  const hasDetails = Boolean(
    (entry.attributes && Object.keys(entry.attributes).length > 0) ||
      entry.error
  );
  const [expanded, setExpanded] = useState(defaultExpanded && hasDetails);

  return (
    <div
      className={cn(
        "rounded-md border px-2 py-1.5 text-[11px] leading-5 transition-colors",
        entry.level === "ERROR"
          ? "border-destructive/30 bg-destructive/5"
          : entry.level === "WARN"
            ? "border-amber-500/25 bg-amber-500/5"
            : "border-border/60 bg-card"
      )}
    >
      <div
        className={cn(
          "flex items-start gap-1.5",
          hasDetails && "cursor-pointer"
        )}
        onClick={() => hasDetails && setExpanded((prev) => !prev)}
      >
        <span className="mt-1 shrink-0 text-muted-foreground">
          {hasDetails ? (
            expanded ? (
              <ChevronDown size={11} />
            ) : (
              <ChevronRight size={11} />
            )
          ) : (
            <span className="inline-block w-[11px]" />
          )}
        </span>
        <span className="mt-0.5 shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {formatTime(entry.ts)}
        </span>
        <LevelBadge level={entry.level} />
        {entry.stage && (
          <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] leading-none text-muted-foreground">
            {STAGE_LABELS[entry.stage] ?? entry.stage}
          </span>
        )}
        {entry.span && (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            {entry.span}
          </span>
        )}
        <span className="min-w-0 flex-1 break-words text-foreground">
          {entry.message}
        </span>
        {typeof entry.duration_ms === "number" && entry.duration_ms > 0 && (
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
            {formatDurationMs(entry.duration_ms)}
          </span>
        )}
      </div>

      {expanded && hasDetails && (
        <div className="mt-2 space-y-1.5 border-t border-border/60 pt-1.5 pl-4 font-mono text-[10px] leading-4">
          {entry.error && (
            <div className="space-y-1 rounded bg-destructive/10 p-2 text-destructive">
              <div className="font-semibold">
                {entry.error.type}
                {entry.error.code ? ` · ${entry.error.code}` : ""}
                {entry.error.status_code ? ` · HTTP ${entry.error.status_code}` : ""}
              </div>
              <div className="whitespace-pre-wrap break-words">
                {entry.error.message}
              </div>
              {entry.error.traceback && (
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-background/80 p-2 text-[10px] text-foreground">
                  {entry.error.traceback}
                </pre>
              )}
            </div>
          )}
          {entry.attributes && Object.keys(entry.attributes).length > 0 && (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/60 p-2 text-[10px] text-muted-foreground">
              {JSON.stringify(entry.attributes, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export function RunLogsPanel({
  preferredRunId,
  isTaskRunning = false,
}: {
  /** 优先定位的 run_id（通常为当前选中的 tool_call_id） */
  preferredRunId?: string | null;
  isTaskRunning?: boolean;
}) {
  const { deploymentUrl } = useChatContext();
  const [scope, setScope] = useState<LogScope>("run");
  const [runs, setRuns] = useState<RunLogSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>(
    preferredRunId ?? ""
  );
  const [detail, setDetail] = useState<RunLogDetail | null>(null);
  const [serverEntries, setServerEntries] = useState<RunLogEntry[]>([]);
  const [levelFilter, setLevelFilter] = useState<LevelFilter>("ALL");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 当外部点击「查看运行日志」指定了具体 runId 时自动切换过去
  useEffect(() => {
    if (preferredRunId) {
      setScope("run");
      setSelectedRunId(preferredRunId);
    }
  }, [preferredRunId]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setLoadError(null);
      try {
        if (scope === "server") {
          const entries = await fetchServerLogs(deploymentUrl, { limit: 300 });
          setServerEntries(entries);
        } else {
          const list = await fetchRunLogs(deploymentUrl, { limit: 40 });
          setRuns(list);
          const candidateId =
            selectedRunId && list.some((r) => r.run_id === selectedRunId)
              ? selectedRunId
              : preferredRunId && list.some((r) => r.run_id === preferredRunId)
                ? preferredRunId
                : list[0]?.run_id ?? "";
          if (candidateId && candidateId !== selectedRunId) {
            setSelectedRunId(candidateId);
          }
          if (candidateId) {
            const runDetail = await fetchRunLogDetail(deploymentUrl, candidateId);
            setDetail(runDetail);
          } else {
            setDetail(null);
          }
        }
      } catch (error: unknown) {
        setLoadError(
          error instanceof Error ? error.message : "运行日志加载失败"
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [deploymentUrl, scope, selectedRunId, preferredRunId]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // 任务执行中自动每 2.5s 静默轮询刷新最新日志
  useEffect(() => {
    const shouldPoll =
      isTaskRunning || (scope === "run" && detail?.summary.status === "running");
    if (!shouldPoll) return;
    const timer = window.setInterval(() => {
      void loadData(true);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [isTaskRunning, scope, detail?.summary.status, loadData]);

  const rawEntries = useMemo(
    () => (scope === "run" ? (detail?.entries ?? []) : serverEntries),
    [scope, detail, serverEntries]
  );

  const counts = useMemo(() => {
    let err = 0;
    let warn = 0;
    let info = 0;
    for (const item of rawEntries) {
      if (item.level === "ERROR") err += 1;
      else if (item.level === "WARN") warn += 1;
      else info += 1;
    }
    return { all: rawEntries.length, err, warn, info };
  }, [rawEntries]);

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rawEntries.filter((item) => {
      if (levelFilter !== "ALL" && item.level !== levelFilter) return false;
      if (!needle) return true;
      return JSON.stringify(item).toLowerCase().includes(needle);
    });
  }, [rawEntries, levelFilter, query]);

  const handleCopyReport = async () => {
    const text = buildDiagnosticMarkdown(scope, detail, rawEntries);
    try {
      await navigator.clipboard.writeText(text);
      toast.success("已复制脱敏诊断报告到剪贴板");
    } catch {
      toast.error("复制失败，请使用下载日志");
    }
  };

  const summary = scope === "run" ? detail?.summary ?? null : null;
  const downloadHref =
    scope === "run" && selectedRunId
      ? runLogDownloadUrl(deploymentUrl, selectedRunId)
      : serverLogDownloadUrl(deploymentUrl);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 p-3">
      {/* 顶部视角切换与操作栏 */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <div className="flex rounded-md border border-border bg-background p-0.5">
          <button
            type="button"
            onClick={() => setScope("run")}
            aria-pressed={scope === "run"}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] text-muted-foreground hover:text-foreground",
              scope === "run" &&
                "bg-primary text-primary-foreground hover:text-primary-foreground"
            )}
          >
            <Terminal size={12} />
            任务日志
          </button>
          <button
            type="button"
            onClick={() => setScope("server")}
            aria-pressed={scope === "server"}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded px-2 text-[11px] text-muted-foreground hover:text-foreground",
              scope === "server" &&
                "bg-primary text-primary-foreground hover:text-primary-foreground"
            )}
          >
            <Server size={12} />
            服务端日志
          </button>
        </div>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => void loadData(false)}
            disabled={loading}
            title="刷新日志"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] text-foreground hover:bg-accent disabled:opacity-50"
          >
            <RefreshCw
              size={12}
              className={cn(loading && "animate-spin")}
            />
            刷新
          </button>
          <button
            type="button"
            onClick={() => void handleCopyReport()}
            disabled={rawEntries.length === 0}
            title="复制脱敏后的错误摘要与关键日志，可直接发给开发排查"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] text-foreground hover:bg-accent disabled:opacity-40"
          >
            <Copy size={12} />
            复制诊断
          </button>
          <a
            href={downloadHref}
            download
            title="下载完整 .log 文件"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] text-foreground hover:bg-accent"
          >
            <Download size={12} />
            .log
          </a>
        </div>
      </div>

      {/* 历史运行记录选择器 */}
      {scope === "run" && runs.length > 0 && (
        <div className="relative shrink-0">
          <select
            aria-label="选择任务运行记录"
            value={selectedRunId}
            onChange={(event) => {
              const nextId = event.target.value;
              setSelectedRunId(nextId);
              setLevelFilter("ALL");
            }}
            className="h-8 w-full appearance-none rounded-md border border-border bg-background pl-2.5 pr-8 text-xs text-foreground outline-none focus:border-primary"
          >
            {runs.map((run) => (
              <option
                key={run.run_id}
                value={run.run_id}
              >
                {formatRunOptionLabel(run)}
              </option>
            ))}
          </select>
          <ChevronDown
            size={13}
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
        </div>
      )}

      {/* 当前运行摘要卡片 */}
      {summary && (
        <div className="shrink-0 space-y-1.5 rounded-lg border border-border bg-card p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {summary.status === "error" ? (
                <AlertCircle
                  size={14}
                  className="shrink-0 text-destructive"
                />
              ) : summary.status === "running" ? (
                <Loader2
                  size={14}
                  className="shrink-0 animate-spin text-primary"
                />
              ) : (
                <CheckCircle2
                  size={14}
                  className="shrink-0 text-emerald-600"
                />
              )}
              <span className="truncate font-semibold text-foreground">
                {TOOL_LABELS[summary.tool] ?? summary.tool}
                {summary.title ? ` · ${summary.title}` : ""}
              </span>
            </div>
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatDurationMs(summary.elapsed_ms)}
            </span>
          </div>

          {(summary.error_code || summary.error_summary) && (
            <div className="rounded bg-destructive/10 px-2 py-1.5 text-[11px] leading-5 text-destructive">
              <span className="font-mono font-semibold">
                [{summary.error_code ?? "error"}]
              </span>{" "}
              {summary.failed_stage && (
                <span className="mr-1 rounded bg-destructive/15 px-1 py-0.5 text-[10px]">
                  {STAGE_LABELS[summary.failed_stage] ?? summary.failed_stage}
                </span>
              )}
              <span className="break-words">{summary.error_summary}</span>
            </div>
          )}

          {summary.checkpoint_progress && (
            <div className="flex items-start gap-1.5 rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-1.5 text-[11px] leading-5 text-emerald-700 dark:text-emerald-400">
              <BookmarkCheck
                size={13}
                className="mt-0.5 shrink-0"
              />
              <span>
                已保存断点：{summary.checkpoint_progress}（重新发送将直接续跑剩余部分，无需重跑已完成进度）
              </span>
            </div>
          )}
        </div>
      )}

      {/* 级别过滤 + 关键词搜索 */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <div className="flex rounded-md border border-border bg-background p-0.5 text-[11px]">
          {(
            [
              ["ALL", `全部 ${counts.all}`],
              ["ERROR", `错误 ${counts.err}`],
              ["WARN", `警告 ${counts.warn}`],
              ["INFO", `信息 ${counts.info}`],
            ] as Array<[LevelFilter, string]>
          ).map(([lv, label]) => (
            <button
              key={lv}
              type="button"
              onClick={() => setLevelFilter(lv)}
              className={cn(
                "h-6 rounded px-2 text-muted-foreground hover:text-foreground",
                levelFilter === lv &&
                  (lv === "ERROR"
                    ? "bg-destructive text-destructive-foreground hover:text-destructive-foreground"
                    : lv === "WARN"
                      ? "bg-amber-500 text-white hover:text-white"
                      : "bg-primary text-primary-foreground hover:text-primary-foreground")
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[140px] flex-1">
          <Search
            size={12}
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="过滤日志（如 429 / 批次 18 / timeout）"
            className="h-7 w-full rounded-md border border-border bg-background pl-7 pr-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
          />
        </div>
      </div>

      {/* 日志流正文 */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loadError ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-6 text-center text-xs text-destructive">
            <AlertTriangle size={18} />
            <p className="m-0">{loadError}</p>
            <p className="m-0 text-[11px] text-muted-foreground">
              如果刚更新代码，请先重启后端服务以启用 /logs 接口。
            </p>
          </div>
        ) : loading && rawEntries.length === 0 ? (
          <div className="flex items-center justify-center gap-2 p-8 text-xs text-muted-foreground">
            <Loader2
              size={14}
              className="animate-spin"
            />
            正在加载运行日志...
          </div>
        ) : visibleEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 p-8 text-center text-xs text-muted-foreground">
            <Terminal
              size={18}
              className="opacity-60"
            />
            <p className="m-0 font-medium text-foreground">
              {rawEntries.length === 0 ? "暂无运行日志记录" : "没有匹配当前筛选条件的日志"}
            </p>
            <p className="m-0 text-[11px]">
              发起「用例生成」或「PRD 清洗」后，所有阶段耗时、重试与报错堆栈都会自动记录在此。
            </p>
          </div>
        ) : (
          <div className="space-y-1.5 pb-2">
            {visibleEntries.map((entry, idx) => (
              <LogRow
                key={`${entry.ts}-${idx}`}
                entry={entry}
                defaultExpanded={entry.level === "ERROR"}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
