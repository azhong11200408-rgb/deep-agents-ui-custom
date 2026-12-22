"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  Suspense,
} from "react";
import { useQueryState } from "nuqs";
import { toast } from "sonner";
import { getConfig, saveConfig, StandaloneConfig } from "@/lib/config";
import { getAgentMeta } from "@/lib/agents";
import { ConfigDialog } from "@/app/components/ConfigDialog";
import { Button } from "@/components/ui/button";
import { Assistant } from "@langchain/langgraph-sdk";
import { ClientProvider, useClient } from "@/providers/ClientProvider";
import { Menu, PanelLeftOpen, PanelRight } from "lucide-react";
import type { ActiveDocument } from "@/app/types/types";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import type { ImperativePanelHandle } from "react-resizable-panels";
import type { SuiteViewMode } from "@/app/components/TestCaseResultCard";
import { WorkspaceSidebar } from "@/app/components/WorkspaceSidebar";
import { ChatProvider, useChatContext } from "@/providers/ChatProvider";
import { ChatInterface } from "@/app/components/ChatInterface";
import { useProcessedMessages } from "@/app/hooks/useProcessedMessages";
import {
  RightWorkbenchPanel,
  type WorkbenchTab,
} from "@/app/components/RightWorkbenchPanel";
import { extractStringFromMessageContent } from "@/app/utils/utils";
import { isPinnedSkillMessage } from "@/app/utils/skills";
import { cn } from "@/lib/utils";

interface WorkspaceShellProps {
  assistant: Assistant | null;
  activeAgentId: string;
  hasThreadId: boolean;
  interruptCount: number;
  onThreadSelect: (id: string) => Promise<void> | void;
  onNewThread: () => Promise<void> | void;
  onMutateReady: (fn: () => void) => void;
  onInterruptCountChange: (count: number) => void;
  onOpenConfig: () => void;
  onSelectAgent: (agentId: string) => void;
  activeThreadTitle: string | null;
  onActiveThreadTitleChange: (title: string | null) => void;
}

function WorkspaceShell({
  assistant,
  activeAgentId,
  hasThreadId,
  interruptCount,
  onThreadSelect,
  onNewThread,
  onMutateReady,
  onInterruptCountChange,
  onOpenConfig,
  onSelectAgent,
  activeThreadTitle,
  onActiveThreadTitleChange,
}: WorkspaceShellProps) {
  const {
    documentProgress,
    activityTimelines,
    taskDistributions,
    todos,
    isLoading,
    sendMessage,
  } = useChatContext();
  const processedMessages = useProcessedMessages();
  const [threadId] = useQueryState("threadId");
  const [, setThreadId] = useQueryState("threadId");

  const activeAgent = getAgentMeta(activeAgentId);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>(
    (activeAgent.tabs[0]?.id as WorkbenchTab) ?? "progress"
  );
  const [selectedToolCallId, setSelectedToolCallId] = useState<string | null>(
    null
  );
  const [selectedLogRunId, setSelectedLogRunId] = useState<string | null>(null);
  const dismissedRoundRef = useRef<string | null>(null);
  const [suiteViewMode, setSuiteViewMode] =
    useState<SuiteViewMode>("list");
  const workbenchPanelRef = useRef<ImperativePanelHandle>(null);
  const prevWorkbenchSizeRef = useRef(34);
  const xmindWidenedRef = useRef(false);
  const autoCollapsedSidebarRef = useRef(false);
  const prevXmindActiveRef = useRef(false);

  // pinned_skill 通知消息不算作用户轮次，避免新会话首轮 Pin 技能后面包屑/轮次判断错乱
  const roundKey = useMemo(() => {
    for (let index = processedMessages.length - 1; index >= 0; index--) {
      const message = processedMessages[index].message;
      if (message.type === "human" && !isPinnedSkillMessage(message)) {
        return String(message.id ?? `human-${index}`);
      }
    }
    return null;
  }, [processedMessages]);

  const currentRoundToolCallIds = useMemo(() => {
    let lastHumanIndex = -1;
    for (let index = processedMessages.length - 1; index >= 0; index--) {
      const message = processedMessages[index].message;
      if (message.type === "human" && !isPinnedSkillMessage(message)) {
        lastHumanIndex = index;
        break;
      }
    }
    const ids: string[] = [];
    for (
      let index = lastHumanIndex + 1;
      index < processedMessages.length;
      index++
    ) {
      processedMessages[index].toolCalls.forEach((toolCall) => {
        ids.push(toolCall.id);
      });
    }
    return ids;
  }, [processedMessages]);

  const hasCurrentRoundSignal = useMemo(() => {
    if (!roundKey) return false;
    const hasLiveEvent = currentRoundToolCallIds.some(
      (id) =>
        (activityTimelines[id]?.length ?? 0) > 0 ||
        Boolean(taskDistributions[id]) ||
        documentProgress[id]?.type === "prd_clean_progress"
    );
    if (hasLiveEvent) return true;
    return Boolean(isLoading && todos.length > 0);
  }, [
    roundKey,
    currentRoundToolCallIds,
    activityTimelines,
    taskDistributions,
    documentProgress,
    isLoading,
    todos.length,
  ]);

  // 历史会话列表回调的标题缺失时，回退到当前会话第一条用户消息
  const fallbackThreadTitle = useMemo(() => {
    const firstHuman = processedMessages.find(
      (entry) =>
        entry.message.type === "human" && !isPinnedSkillMessage(entry.message)
    );
    if (!firstHuman) return null;
    const text = extractStringFromMessageContent(firstHuman.message).trim();
    return text ? text.slice(0, 50) : null;
  }, [processedMessages]);
  const displayThreadTitle = activeThreadTitle ?? fallbackThreadTitle;

  useEffect(() => {
    setSelectedToolCallId(null);
    setSelectedLogRunId(null);
    setSuiteViewMode("list");
  }, [threadId]);

  // 切换智能体时，右侧面板重置为该智能体的第一个 Tab
  useEffect(() => {
    const firstTab = getAgentMeta(activeAgentId).tabs[0]?.id as
      | WorkbenchTab
      | undefined;
    setActiveTab(firstTab ?? "progress");
  }, [activeAgentId]);

  useEffect(() => {
    if (!roundKey) return;
    if (dismissedRoundRef.current === roundKey) return;
    if (!hasCurrentRoundSignal) return;
    setWorkbenchOpen(true);
    const tabs = getAgentMeta(activeAgentId).tabs;
    setActiveTab((current) =>
      tabs.some((tab) => tab.id === current)
        ? current
        : ((tabs[0]?.id as WorkbenchTab) ?? "progress")
    );
  }, [roundKey, hasCurrentRoundSignal, activeAgentId]);

  const isXmindActive =
    workbenchOpen &&
    activeAgent.id === "agent" &&
    activeTab === "suite" &&
    suiteViewMode === "xmind";

  useEffect(() => {
    const panel = workbenchPanelRef.current;
    if (!workbenchOpen || !panel) {
      xmindWidenedRef.current = false;
      return;
    }
    const shouldWiden = activeTab === "suite" && suiteViewMode === "xmind";
    if (shouldWiden) {
      if (!xmindWidenedRef.current) {
        prevWorkbenchSizeRef.current = panel.getSize();
        xmindWidenedRef.current = true;
      }
      const targetSize = sidebarCollapsed ? 62 : 52;
      if (Math.abs(panel.getSize() - targetSize) > 0.25) {
        panel.resize(targetSize);
      }
      return;
    }
    if (xmindWidenedRef.current) {
      panel.resize(prevWorkbenchSizeRef.current);
      xmindWidenedRef.current = false;
    }
  }, [activeTab, sidebarCollapsed, suiteViewMode, workbenchOpen]);

  // 进入脑图视图时，自动把桌面端左侧栏收起为 60px 图标轨
  useEffect(() => {
    const wasActive = prevXmindActiveRef.current;
    prevXmindActiveRef.current = isXmindActive;
    if (!isXmindActive || wasActive || sidebarCollapsed) return;
    autoCollapsedSidebarRef.current = true;
    setSidebarCollapsed(true);
    toast.info("已切换脑图视图并自动收起左侧栏", {
      action: {
        label: "恢复",
        onClick: () => {
          autoCollapsedSidebarRef.current = false;
          setSidebarCollapsed(false);
        },
      },
    });
  }, [isXmindActive, sidebarCollapsed]);

  // 切回列表 / 其他 Tab、关闭面板或切换智能体时，恢复被自动收起的左侧栏
  useEffect(() => {
    if (!autoCollapsedSidebarRef.current) return;
    if (isXmindActive) return;
    autoCollapsedSidebarRef.current = false;
    setSidebarCollapsed(false);
  }, [isXmindActive]);

  const handleCloseWorkbench = useCallback(() => {
    setWorkbenchOpen(false);
    if (roundKey) {
      dismissedRoundRef.current = roundKey;
    }
  }, [roundKey]);

  /** PRD 清洗「一键送去生成」：切到用例生成智能体 + 新会话 + 预挂载清洗版文档 */
  const [pendingDocument, setPendingDocument] =
    useState<ActiveDocument | null>(null);
  const handlePromotePrdToDocument = useCallback(
    async (document: ActiveDocument) => {
      setPendingDocument(document);
      onSelectAgent("agent");
      await setThreadId(null);
      setWorkbenchOpen(false);
    },
    [onSelectAgent, setThreadId]
  );

  /** 结果套件「深度评审 / 测试报告」：当前会话直接发送指令并自动 Pin 对应技能 */
  const handleSuiteQuickAction = useCallback(
    (kind: "review" | "report") => {
      if (activeAgentId !== "agent" || isLoading) return;
      const prompt =
        kind === "review"
          ? "请评审当前测试套件的质量并给出补漏建议"
          : "请基于当前测试套件输出一份提测准入测试报告";
      sendMessage(
        prompt,
        undefined,
        kind === "review" ? ["qa-suite-review"] : ["qa-test-report"]
      );
    },
    [activeAgentId, isLoading, sendMessage]
  );

  const handleOpenSuite = useCallback(
    (toolCallId: string, mode: SuiteViewMode = "list") => {
      setSelectedToolCallId(toolCallId);
      setSuiteViewMode(mode);
      setActiveTab("suite");
      setWorkbenchOpen(true);
    },
    []
  );

  const handleOpenLogs = useCallback((runId?: string) => {
    if (runId) {
      setSelectedLogRunId(runId);
    }
    setActiveTab("logs");
    setWorkbenchOpen(true);
  }, []);

  const isTaskRunning = useMemo(() => {
    if (isLoading) return true;
    if (todos.some((todo) => todo.status === "in_progress")) return true;
    return currentRoundToolCallIds.some(
      (id) =>
        activityTimelines[id]?.some((event) => event.status === "running") ||
        taskDistributions[id]?.stages.some(
          (stage) => stage.status === "running"
        )
    );
  }, [
    isLoading,
    todos,
    currentRoundToolCallIds,
    activityTimelines,
    taskDistributions,
  ]);

  const AgentIcon = activeAgent.icon;

  return (
    <div className="flex h-screen overflow-hidden">
      <WorkspaceSidebar
        activeAgentId={activeAgentId}
        activeAgentName={activeAgent.name}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        connected={Boolean(assistant)}
        hasThreadId={hasThreadId}
        interruptCount={interruptCount}
        onSelectAgent={onSelectAgent}
        onNewThread={async () => {
          await onNewThread();
          setMobileOpen(false);
        }}
        onOpenConfig={onOpenConfig}
        onThreadSelect={(id) => {
          void onThreadSelect(id);
          setMobileOpen(false);
        }}
        onMutateReady={onMutateReady}
        onInterruptCountChange={onInterruptCountChange}
        onActiveThreadTitleChange={onActiveThreadTitleChange}
        onThreadDeleted={(id) => {
          // 删除的是当前打开的会话时，回到空态页
          if (threadId === id) {
            void setThreadId(null);
          }
        }}
      />

      <main className="relative flex min-w-0 flex-1 flex-col bg-card">
        {/* 极简上下文栏 */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:hidden"
              aria-label="打开导航"
              title="打开导航"
            >
              <Menu size={17} />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className={cn(
                "hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:flex",
                !sidebarCollapsed && "md:hidden"
              )}
              aria-label="展开侧栏"
              title="展开侧栏"
            >
              <PanelLeftOpen size={16} />
            </button>
            <nav
              className="flex min-w-0 items-center gap-1.5 text-[13px]"
              aria-label="当前位置"
            >
              <AgentIcon
                size={14}
                className="shrink-0 text-[hsl(var(--primary))]"
              />
              <span className="shrink-0 text-muted-foreground">
                {activeAgent.name}
              </span>
              <span className="shrink-0 text-muted-foreground/50">/</span>
              <span className="truncate font-medium text-foreground">
                {displayThreadTitle || "新会话"}
              </span>
            </nav>
          </div>
          <button
            type="button"
            onClick={() =>
              workbenchOpen ? handleCloseWorkbench() : setWorkbenchOpen(true)
            }
            aria-pressed={workbenchOpen}
            className={cn(
              "relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-[13px] font-medium transition-colors",
              workbenchOpen
                ? "bg-accent text-foreground"
                : "bg-card text-foreground hover:bg-accent"
            )}
          >
            <PanelRight size={15} />
            <span className="hidden sm:inline">任务面板</span>
            {isTaskRunning && (
              <span className="relative ml-0.5 inline-flex h-2 w-2 shrink-0">
                <span className="absolute inline-flex h-2 w-2 animate-ping rounded-full bg-emerald-500 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
            )}
          </button>
        </header>

        <div className="relative min-h-0 flex-1">
          <ResizablePanelGroup
            direction="horizontal"
            autoSaveId="standalone-chat-v2"
          >
            <ResizablePanel
              id="chat"
              className="relative flex min-w-[360px] flex-col bg-card"
              order={1}
            >
              <ChatInterface
                agent={activeAgent}
                assistant={assistant}
                onOpenSuite={handleOpenSuite}
                onOpenLogs={handleOpenLogs}
                pendingDocument={pendingDocument}
                onPendingDocumentConsumed={() => setPendingDocument(null)}
              />
            </ResizablePanel>

            {workbenchOpen && (
              <>
                <ResizableHandle />
                <ResizablePanel
                  ref={workbenchPanelRef}
                  id="workbench"
                  order={2}
                  defaultSize={34}
                  minSize={25}
                  className="relative flex min-w-[320px] flex-col"
                >
                  <RightWorkbenchPanel
                    agent={activeAgent}
                    activeTab={activeTab}
                    onTabChange={setActiveTab}
                    onClose={handleCloseWorkbench}
                    selectedToolCallId={selectedToolCallId}
                    selectedLogRunId={selectedLogRunId}
                    isTaskRunning={isTaskRunning}
                    suiteViewMode={suiteViewMode}
                    onSuiteViewModeChange={setSuiteViewMode}
                    onPromotePrdToDocument={(document) =>
                      void handlePromotePrdToDocument(document)
                    }
                    onSuiteQuickAction={handleSuiteQuickAction}
                  />
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        </div>
      </main>
    </div>
  );
}

interface HomePageInnerProps {
  config: StandaloneConfig;
  activeAssistantId: string;
  configDialogOpen: boolean;
  setConfigDialogOpen: (open: boolean) => void;
  handleSaveConfig: (config: StandaloneConfig) => void;
  onSelectAgent: (agentId: string) => void;
}

function HomePageInner({
  config,
  activeAssistantId,
  configDialogOpen,
  setConfigDialogOpen,
  handleSaveConfig,
  onSelectAgent,
}: HomePageInnerProps) {
  const client = useClient();
  const [threadId, setThreadId] = useQueryState("threadId");

  const [mutateThreads, setMutateThreads] = useState<(() => void) | null>(null);
  const [interruptCount, setInterruptCount] = useState(0);
  const [activeThreadTitle, setActiveThreadTitle] = useState<string | null>(
    null
  );
  const [assistant, setAssistant] = useState<Assistant | null>(null);

  const fetchAssistant = useCallback(async () => {
    const isUUID =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        activeAssistantId
      );

    if (isUUID) {
      // We should try to fetch the assistant directly with this UUID
      try {
        const data = await client.assistants.get(activeAssistantId);
        setAssistant(data);
      } catch (error) {
        console.error("Failed to fetch assistant:", error);
        setAssistant({
          assistant_id: activeAssistantId,
          graph_id: activeAssistantId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          config: {},
          metadata: {},
          version: 1,
          name: "智能体",
          context: {},
        });
      }
    } else {
      try {
        // We should try to list out the assistants for this graph, and then use the default one.
        // TODO: Paginate this search, but 100 should be enough for graph name
        const assistants = await client.assistants.search({
          graphId: activeAssistantId,
          limit: 100,
        });
        const defaultAssistant = assistants.find(
          (assistant) => assistant.metadata?.["created_by"] === "system"
        );
        if (defaultAssistant === undefined) {
          throw new Error("No default assistant found");
        }
        setAssistant(defaultAssistant);
      } catch (error) {
        console.error(
          "Failed to find default assistant from graph_id: try setting the assistant_id directly:",
          error
        );
        setAssistant({
          assistant_id: activeAssistantId,
          graph_id: activeAssistantId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          config: {},
          metadata: {},
          version: 1,
          name: activeAssistantId,
          context: {},
        });
      }
    }
  }, [client, activeAssistantId]);

  // 切换智能体时先清空旧智能体，避免新会话复用旧的 assistant_id
  useEffect(() => {
    setAssistant(null);
    setActiveThreadTitle(null);
    fetchAssistant();
  }, [fetchAssistant]);

  return (
    <>
      <ConfigDialog
        open={configDialogOpen}
        onOpenChange={setConfigDialogOpen}
        onSave={handleSaveConfig}
        initialConfig={config}
      />
      <ChatProvider
        activeAssistant={assistant}
        deploymentUrl={config.deploymentUrl}
        onHistoryRevalidate={() => mutateThreads?.()}
      >
        <WorkspaceShell
          assistant={assistant}
          activeAgentId={activeAssistantId}
          hasThreadId={Boolean(threadId)}
          interruptCount={interruptCount}
          onThreadSelect={async (id) => {
            await setThreadId(id);
          }}
          onNewThread={async () => {
            await setThreadId(null);
          }}
          onMutateReady={(fn) => setMutateThreads(() => fn)}
          onInterruptCountChange={setInterruptCount}
          onOpenConfig={() => setConfigDialogOpen(true)}
          onSelectAgent={onSelectAgent}
          activeThreadTitle={activeThreadTitle}
          onActiveThreadTitleChange={setActiveThreadTitle}
        />
      </ChatProvider>
    </>
  );
}

function HomePageContent() {
  const [config, setConfig] = useState<StandaloneConfig | null>(null);
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [assistantId, setAssistantId] = useQueryState("assistantId");
  const [, setThreadId] = useQueryState("threadId");

  // On mount, check for saved config, otherwise show config dialog
  useEffect(() => {
    const savedConfig = getConfig();
    if (savedConfig) {
      setConfig(savedConfig);
      if (!assistantId) {
        setAssistantId(savedConfig.assistantId);
      }
    } else {
      setConfigDialogOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If config changes, update the assistantId
  useEffect(() => {
    if (config && !assistantId) {
      setAssistantId(config.assistantId);
    }
  }, [config, assistantId, setAssistantId]);

  const handleSaveConfig = useCallback((newConfig: StandaloneConfig) => {
    saveConfig(newConfig);
    setConfig(newConfig);
  }, []);

  // URL 中的 assistantId 优先，其次回退到配置中的默认智能体
  const activeAssistantId = assistantId || config?.assistantId || "agent";

  // 切换智能体：更新 URL、清空旧 thread、同步默认配置
  const handleSelectAgent = useCallback(
    async (nextId: string) => {
      if (!config || nextId === activeAssistantId) return;
      await setAssistantId(nextId);
      await setThreadId(null);
      handleSaveConfig({
        ...config,
        assistantId: nextId,
      });
    },
    [config, activeAssistantId, setAssistantId, setThreadId, handleSaveConfig]
  );

  const langsmithApiKey =
    config?.langsmithApiKey || process.env.NEXT_PUBLIC_LANGSMITH_API_KEY || "";

  if (!config) {
    return (
      <>
        <ConfigDialog
          open={configDialogOpen}
          onOpenChange={setConfigDialogOpen}
          onSave={handleSaveConfig}
        />
        <div className="flex h-screen items-center justify-center">
          <div className="text-center">
            <h1 className="text-2xl font-bold">欢迎使用智良工作台</h1>
            <p className="mt-2 text-muted-foreground">
              请先配置部署连接信息以开始使用
            </p>
            <Button
              onClick={() => setConfigDialogOpen(true)}
              className="mt-4"
            >
              打开配置
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <ClientProvider
      deploymentUrl={config.deploymentUrl}
      apiKey={langsmithApiKey}
    >
      <HomePageInner
        config={config}
        activeAssistantId={activeAssistantId}
        configDialogOpen={configDialogOpen}
        setConfigDialogOpen={setConfigDialogOpen}
        handleSaveConfig={handleSaveConfig}
        onSelectAgent={handleSelectAgent}
      />
    </ClientProvider>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center">
          <p className="text-muted-foreground">加载中...</p>
        </div>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}
