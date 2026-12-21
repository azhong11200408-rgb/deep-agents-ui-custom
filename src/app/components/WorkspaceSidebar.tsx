"use client";

import React from "react";
import { PanelLeftClose, Plus, Settings } from "lucide-react";
import { AGENT_REGISTRY } from "@/lib/agents";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ThreadList } from "@/app/components/ThreadList";
import { cn } from "@/lib/utils";

interface WorkspaceSidebarProps {
  activeAgentId: string;
  activeAgentName: string;
  /** 桌面端是否收起为 60px 图标轨 */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** 窄屏（< md）左侧滑出抽屉是否打开 */
  mobileOpen: boolean;
  onCloseMobile: () => void;
  /** 后端 / 智能体是否就绪 */
  connected: boolean;
  hasThreadId: boolean;
  /** 需要关注（已中断）的会话数量 */
  interruptCount?: number;
  onSelectAgent: (agentId: string) => void;
  onNewThread: () => void;
  onOpenConfig: () => void;
  onThreadSelect: (id: string) => void;
  onMutateReady: (fn: () => void) => void;
  onInterruptCountChange: (count: number) => void;
  onActiveThreadTitleChange: (title: string | null) => void;
  /** 会话删除成功后回调（若删除的是当前会话，父组件应清空 threadId） */
  onThreadDeleted?: (id: string) => void;
}

export function WorkspaceSidebar({
  activeAgentId,
  activeAgentName,
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
  connected,
  hasThreadId,
  interruptCount = 0,
  onSelectAgent,
  onNewThread,
  onOpenConfig,
  onThreadSelect,
  onMutateReady,
  onInterruptCountChange,
  onActiveThreadTitleChange,
  onThreadDeleted,
}: WorkspaceSidebarProps) {
  // 桌面端收起时隐藏 / 仅收起态显示；窄屏抽屉始终按展开布局渲染
  const expandedOnly = cn(collapsed && "md:hidden");
  const collapsedOnly = cn("hidden", collapsed && "md:flex");
  const collapsedOnlyBlock = cn("hidden", collapsed && "md:block");

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[248px] shrink-0 select-none flex-col border-r border-border bg-[hsl(var(--sidebar))] transition-[width,transform] duration-200 ease-out md:static md:translate-x-0",
          collapsed ? "md:w-[60px]" : "md:w-[248px]",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
        aria-label="工作台侧栏"
      >
        {/* 品牌栏 */}
        <div
          className={cn(
            "flex h-12 shrink-0 items-center justify-between gap-2 px-3",
            collapsed && "md:justify-center md:px-0"
          )}
        >
          <button
            type="button"
            onClick={collapsed ? onToggleCollapsed : undefined}
            className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-accent"
            title={collapsed ? "展开智良工作台" : "智良工作台"}
            aria-label="智良工作台"
          >
            <img
              src="/zl-logo.svg"
              alt="智良工作台 Logo"
              className="h-8 w-8 shrink-0"
            />
            <span
              className={cn(
                "truncate text-[15px] font-semibold tracking-tight text-foreground",
                expandedOnly
              )}
            >
              智良工作台
            </span>
          </button>
          <button
            type="button"
            onClick={onToggleCollapsed}
            className={cn(
              "hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              !collapsed && "md:flex"
            )}
            aria-label="收起侧栏为图标轨"
            title="收起侧栏"
          >
            <PanelLeftClose size={16} />
          </button>
        </div>

        {/* 新建会话 */}
        <div className={cn("shrink-0 px-3 pb-3 pt-1", collapsed && "md:px-2")}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onNewThread}
                disabled={!hasThreadId}
                className={cn(
                  "flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary text-[13px] font-medium text-primary-foreground shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
                  collapsed && "md:px-0"
                )}
                aria-label="新建会话"
              >
                <Plus size={16} />
                <span className={expandedOnly}>新建会话</span>
              </button>
            </TooltipTrigger>
            {collapsed && <TooltipContent side="right">新建会话</TooltipContent>}
          </Tooltip>
        </div>

        {/* 智能体切换区 */}
        <div className={cn("shrink-0 px-3 pb-3", collapsed && "md:px-2")}>
          <div
            className={cn(
              "flex items-center justify-between px-2 pb-1.5 text-xs text-muted-foreground",
              expandedOnly
            )}
          >
            <span className="font-medium">智能体</span>
            <span>{AGENT_REGISTRY.length} 个</span>
          </div>
          <div className="space-y-1">
            {AGENT_REGISTRY.map((agent) => {
              const AgentIcon = agent.icon;
              const isActive = agent.id === activeAgentId;
              return (
                <Tooltip key={agent.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onSelectAgent(agent.id)}
                      aria-pressed={isActive}
                      className={cn(
                        "flex h-9 w-full items-center justify-between gap-2 rounded-xl px-2.5 text-[13px] transition-colors",
                        isActive
                          ? "border border-border bg-card font-medium text-foreground shadow-sm"
                          : "border border-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                        collapsed && "md:justify-center md:px-0"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <AgentIcon
                          size={16}
                          className={cn(
                            "shrink-0",
                            isActive && "text-[hsl(var(--primary))]"
                          )}
                        />
                        <span className={cn("truncate", expandedOnly)}>
                          {agent.name}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-1.5 py-0.5 text-xs",
                          isActive
                            ? "bg-[hsl(var(--primary)/0.1)] font-medium text-[hsl(var(--primary))]"
                            : "bg-muted text-muted-foreground",
                          expandedOnly
                        )}
                      >
                        {agent.shortTag}
                      </span>
                    </button>
                  </TooltipTrigger>
                  {collapsed && (
                    <TooltipContent side="right">
                      {agent.name} · {agent.shortTag}
                    </TooltipContent>
                  )}
                </Tooltip>
              );
            })}
          </div>
        </div>

        <div className={cn("mx-3 shrink-0 border-t border-border", expandedOnly)} />

        {/* 历史会话（仅展开态显示） */}
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col pt-3",
            expandedOnly
          )}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-1 text-xs text-muted-foreground">
            <span className="truncate font-medium">
              历史会话 · {activeAgentName}
            </span>
            {interruptCount > 0 && (
              <span
                className="inline-flex shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold leading-none text-destructive-foreground"
                title={`${interruptCount} 个会话需要关注`}
              >
                {interruptCount}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 px-1 pb-2">
            <ThreadList
              embedded
              assistantId={activeAgentId}
              onThreadSelect={onThreadSelect}
              onMutateReady={onMutateReady}
              onInterruptCountChange={onInterruptCountChange}
              onActiveThreadTitleChange={onActiveThreadTitleChange}
              onThreadDeleted={onThreadDeleted}
            />
          </div>
        </div>

        {/* 收起态占位 */}
        <div className={collapsedOnlyBlock} />

        {/* 底部固定栏 */}
        <div className="shrink-0 border-t border-border p-2.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onOpenConfig}
                className={cn(
                  "flex h-9 w-full items-center justify-between gap-2 rounded-xl px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                  collapsed && "md:justify-center md:px-0"
                )}
                aria-label="设置"
              >
                <span className="relative flex min-w-0 items-center gap-2">
                  <Settings size={16} className="shrink-0" />
                  {connected && (
                    <span
                      className={cn(
                        collapsedOnly,
                        "absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[hsl(var(--sidebar))]"
                      )}
                    />
                  )}
                  <span className={cn("truncate", expandedOnly)}>设置</span>
                </span>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 text-xs",
                    connected
                      ? "text-[color:var(--color-success)]"
                      : "text-muted-foreground",
                    expandedOnly
                  )}
                >
                  {connected ? (
                    <>
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[color:var(--color-success)]" />
                      已连接
                    </>
                  ) : (
                    "未连接"
                  )}
                </span>
              </button>
            </TooltipTrigger>
            {collapsed && (
              <TooltipContent side="right">
                设置 · {connected ? "后端已连接" : "后端未连接"}
              </TooltipContent>
            )}
          </Tooltip>
        </div>
      </aside>
    </>
  );
}

WorkspaceSidebar.displayName = "WorkspaceSidebar";
