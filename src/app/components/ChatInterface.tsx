"use client";

import React, {
  useState,
  useRef,
  useCallback,
  useMemo,
  useEffect,
  FormEvent,
  DragEvent,
} from "react";
import {
  ArrowUp,
  Check,
  Eye,
  Globe,
  Loader2,
  Sparkles,
  Square,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";
import { Assistant } from "@langchain/langgraph-sdk";
import { ChatMessage } from "@/app/components/ChatMessage";
import { SuiteSummaryBar } from "@/app/components/ToolCallBox";
import { MarkdownContent } from "@/app/components/MarkdownContent";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SuiteViewMode } from "@/app/components/TestCaseResultCard";
import type {
  ActiveDocument,
  ActionRequest,
  ReviewConfig,
  SkillDetail,
  SkillSummary,
} from "@/app/types/types";
import { extractStringFromMessageContent } from "@/app/utils/utils";
import { fetchSkillDetail, fetchSkills } from "@/app/utils/documentApi";
import {
  getPinnedSkillMeta,
  getSkillDisplayName,
  MAX_PINNED_SKILLS,
  SKILL_DISPLAY_NAMES,
} from "@/app/utils/skills";
import { useChatContext } from "@/providers/ChatProvider";
import {
  useProcessedMessages,
  type ProcessedMessage,
} from "@/app/hooks/useProcessedMessages";
import { useStickToBottom } from "use-stick-to-bottom";
import {
  clipboardHasImage,
  DOCUMENT_TYPE_HINT,
  formatBytes,
  getClipboardImageFile,
  isImageFileName,
  useDocumentUpload,
} from "@/app/utils/documentUpload";
import {
  DocumentChip,
  DocumentUploadButton,
  ImageAttachmentTile,
} from "@/app/components/DocumentUploader";
import type { AgentMeta } from "@/lib/agents";
import { cn } from "@/lib/utils";

interface ChatInterfaceProps {
  agent: AgentMeta;
  assistant: Assistant | null;
  onOpenSuite?: (toolCallId: string, mode?: SuiteViewMode) => void;
  onOpenLogs?: (runId?: string) => void;
  /** 父组件预挂载的文档（如 PRD 清洗「一键送去生成」），消费后由父组件清空 */
  pendingDocument?: ActiveDocument | null;
  onPendingDocumentConsumed?: () => void;
}

type ChatTurn =
  | { kind: "human"; key: string; message: ProcessedMessage }
  | { kind: "pinned_skill"; key: string; message: ProcessedMessage }
  | { kind: "ai"; key: string; messages: ProcessedMessage[] };

const SKILL_MENTION_PATTERN = /(?<!\S)\/([a-z0-9-]+)/g;

/** 光标前以行首或空白起始的 `/xxx` 片段，用于实时技能联想 */
const SLASH_QUERY_PATTERN = /(?:^|\s)\/([a-z0-9-]*)$/;
const MAX_SLASH_SUGGESTIONS = 6;

interface SlashQuery {
  /** `/` 在输入文本中的下标 */
  start: number;
  query: string;
  matches: SkillSummary[];
}

function detectSlashQuery(text: string, caret: number, skills: SkillSummary[]): SlashQuery | null {
  const before = text.slice(0, caret);
  const match = SLASH_QUERY_PATTERN.exec(before);
  if (!match) return null;
  const query = match[1].toLowerCase();
  const needle = query.trim();
  const matches = skills
    .filter((skill) => {
      if (!needle) return true;
      const haystack = `${skill.name} ${skill.display_name ?? ""} ${skill.description ?? ""}`.toLowerCase();
      return haystack.includes(needle);
    })
    .slice(0, MAX_SLASH_SUGGESTIONS);
  if (matches.length === 0) return null;
  return { start: match.index + match[0].length - match[1].length - 1, query, matches };
}

/** 同源技能列表按 deploymentUrl 缓存，避免切换会话 / 智能体时重复请求。 */
const skillsRequestCache = new Map<string, Promise<SkillSummary[]>>();

function loadSkills(deploymentUrl: string): Promise<SkillSummary[]> {
  const cached = skillsRequestCache.get(deploymentUrl);
  if (cached) return cached;
  const request = fetchSkills(deploymentUrl).then((skills) => {
    // 请求失败会降级为空数组，不缓存失败结果，便于下次进入时重试
    if (skills.length === 0) skillsRequestCache.delete(deploymentUrl);
    return skills;
  });
  skillsRequestCache.set(deploymentUrl, request);
  return request;
}

interface SkillGroup {
  label: string;
  skills: SkillSummary[];
}

function groupSkillsForMenu(skills: SkillSummary[]): SkillGroup[] {
  const assigned = new Set<string>();
  const take = (predicate: (skill: SkillSummary) => boolean) => {
    const picked = skills.filter(
      (skill) => !assigned.has(skill.name) && predicate(skill)
    );
    picked.forEach((skill) => assigned.add(skill.name));
    return picked;
  };
  const coreDomain = take(
    (skill) => skill.category === "core" || skill.category === "domain"
  );
  const reviewReport = take(
    (skill) => skill.category === "review" || skill.category === "report"
  );
  const team = take(
    (skill) => skill.category === "team" || skill.source === "team"
  );
  const others = take(() => true);
  const coreFirst = [...coreDomain].sort((a, b) => {
    if (a.category === "core" && b.category !== "core") return -1;
    if (b.category === "core" && a.category !== "core") return 1;
    return 0;
  });
  return [
    { label: "核心与领域", skills: coreFirst },
    { label: "评审与报告", skills: reviewReport },
    { label: "团队避坑库", skills: team },
    { label: "其他", skills: others },
  ].filter((group) => group.skills.length > 0);
}

/**
 * 按 Turn（轮次）分组：每条 human 单独一轮，其后直到下一条 human 之间的
 * 所有非 human 消息合并为一个 AI 轮次，便于在轮次末尾统一渲染交付物卡片。
 * 后端 SkillsMiddleware 注入的 pinned_skill 通知单独成轮，不打断用户提问与 AI 轮次的衔接。
 */
function groupIntoTurns(processedMessages: ProcessedMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let current: ProcessedMessage[] | null = null;
  processedMessages.forEach((entry, index) => {
    if (getPinnedSkillMeta(entry.message) !== null) {
      turns.push({
        kind: "pinned_skill",
        key: entry.message.id ?? `pinned-skill-${index}`,
        message: entry,
      });
      return;
    }
    if (entry.message.type === "human") {
      current = null;
      turns.push({
        kind: "human",
        key: entry.message.id ?? `human-${index}`,
        message: entry,
      });
      return;
    }
    if (!current) {
      current = [];
      turns.push({ kind: "ai", key: `ai-${index}`, messages: current });
    }
    current.push(entry);
  });
  return turns;
}

function messageHasText(message: ProcessedMessage["message"]): boolean {
  return extractStringFromMessageContent(message).trim().length > 0;
}

export const ChatInterface = React.memo<ChatInterfaceProps>(
  ({ agent, assistant, onOpenSuite, onOpenLogs, pendingDocument, onPendingDocumentConsumed }) => {
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const AgentIcon = agent.icon;

    const [input, setInput] = useState("");
    const [quickOpen, setQuickOpen] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [documentOverride, setDocumentOverride] = useState<{
      value: ActiveDocument | null;
    } | null>(null);
    /** 点击图片缩略卡后打开的大图预览 */
    const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [skills, setSkills] = useState<SkillSummary[]>([]);
    const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
    const [skillMenuOpen, setSkillMenuOpen] = useState(false);
    /** 输入框 `/` 实时联想 */
    const [slashQuery, setSlashQuery] = useState<SlashQuery | null>(null);
    const [slashIndex, setSlashIndex] = useState(0);
    /** 技能详情弹窗（只读 SKILL.md 与 references） */
    const [detailSkill, setDetailSkill] = useState<SkillDetail | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState<string | null>(null);
    const { scrollRef, contentRef } = useStickToBottom();
    const processedMessages = useProcessedMessages();

    const {
      stream,
      deploymentUrl,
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

    // 仅用例生成智能体拉取可用技能；失败时 fetchSkills 已降级为空数组
    useEffect(() => {
      if (agent.id !== "agent") {
        setSkills([]);
        return;
      }
      let cancelled = false;
      loadSkills(deploymentUrl).then((loaded) => {
        if (!cancelled) setSkills(loaded);
      });
      return () => {
        cancelled = true;
      };
    }, [agent.id, deploymentUrl]);

    // 父组件预挂载的文档先存入 ref：随后的智能体 / 会话切换重置时仍能重新挂载
    const premountedDocumentRef = useRef<ActiveDocument | null>(null);
    const onPendingDocumentConsumedRef = useRef(onPendingDocumentConsumed);
    useEffect(() => {
      onPendingDocumentConsumedRef.current = onPendingDocumentConsumed;
    }, [onPendingDocumentConsumed]);
    useEffect(() => {
      if (!pendingDocument) return;
      premountedDocumentRef.current = pendingDocument;
      setDocumentOverride({ value: pendingDocument });
      onPendingDocumentConsumedRef.current?.();
    }, [pendingDocument]);

    // 切换会话或智能体时重置文档覆盖、已选技能与菜单状态，避免把旧状态带过来
    useEffect(() => {
      const premounted = premountedDocumentRef.current;
      premountedDocumentRef.current = null;
      setDocumentOverride(premounted ? { value: premounted } : null);
      setIsUploading(false);
      setQuickOpen(false);
      setSelectedSkills([]);
      setSkillMenuOpen(false);
      setSlashQuery(null);
      setSlashIndex(0);
    }, [threadId, agent.id]);

    const selectedDocument = documentOverride
      ? documentOverride.value
      : activeDocument;
    const effectiveDocument = agent.supportsDocumentUpload
      ? selectedDocument
      : null;
    const submitDisabled = isLoading || !assistant || isUploading;
    const groupedSkills = useMemo(() => groupSkillsForMenu(skills), [skills]);

    const toggleSkill = useCallback((name: string) => {
      setSelectedSkills((current) => {
        if (current.includes(name)) {
          return current.filter((item) => item !== name);
        }
        if (current.length >= MAX_PINNED_SKILLS) return current;
        return [...current, name];
      });
    }, []);

    const removeSkill = useCallback((name: string) => {
      setSelectedSkills((current) => current.filter((item) => item !== name));
    }, []);

    /**
     * 合并 UI 勾选与消息文本中的 `/skill-name` 快捷 Pin：
     * 去重、仅保留 /skills 返回的有效技能名，上限 3 个。
     */
    const buildPinnedSkills = useCallback(
      (text: string): string[] => {
        if (agent.id !== "agent") return [];
        const validNames = new Set(skills.map((skill) => skill.name));
        if (validNames.size === 0) {
          // 技能列表尚未返回或接口降级时，仍允许识别内置技能名
          Object.keys(SKILL_DISPLAY_NAMES).forEach((name) =>
            validNames.add(name)
          );
        }
        const result: string[] = [];
        const push = (name: string) => {
          if (result.length >= MAX_PINNED_SKILLS) return;
          if (!validNames.has(name)) return;
          if (result.includes(name)) return;
          result.push(name);
        };
        selectedSkills.forEach(push);
        const regex = new RegExp(SKILL_MENTION_PATTERN.source, "g");
        let match: RegExpExecArray | null;
        while ((match = regex.exec(text)) !== null) {
          push(match[1]);
        }
        return result;
      },
      [agent.id, selectedSkills, skills]
    );

    /** 本地图片预览：与 document_id 绑定，避免切换线程 / 发送首条消息后缩略图丢失或串到别的文档上 */
    const [imagePreview, setImagePreview] = useState<{
      documentId: string;
      url: string;
    } | null>(null);
    const imagePreviewRef = useRef<{ documentId: string; url: string } | null>(
      null
    );

    const replaceImagePreview = useCallback(
      (next: { documentId: string; url: string } | null) => {
        if (imagePreviewRef.current) {
          URL.revokeObjectURL(imagePreviewRef.current.url);
        }
        imagePreviewRef.current = next;
        setImagePreview(next);
      },
      []
    );

    useEffect(
      () => () => {
        if (imagePreviewRef.current) {
          URL.revokeObjectURL(imagePreviewRef.current.url);
          imagePreviewRef.current = null;
        }
      },
      []
    );

    // 只有预览对应的文档仍是当前附件时才展示缩略图
    const imagePreviewUrl =
      effectiveDocument && imagePreview?.documentId === effectiveDocument.document_id
        ? imagePreview.url
        : null;

    // 切换会话或智能体时关闭大图预览弹窗
    useEffect(() => {
      setImagePreviewOpen(false);
    }, [threadId, agent.id]);

    const handleUploadDocument = useCallback(
      async (file: File) => {
        try {
          const uploaded = await uploadDocument(file);
          setDocumentOverride({ value: uploaded });
          replaceImagePreview(
            isImageFileName(uploaded.filename)
              ? {
                  documentId: uploaded.document_id,
                  url: URL.createObjectURL(file),
                }
              : null
          );
        } finally {
          // 上传成功或失败都把焦点还给输入框，方便直接继续输入或重试粘贴
          window.requestAnimationFrame(() => textareaRef.current?.focus());
        }
      },
      [uploadDocument, replaceImagePreview]
    );

    const uploadController = useDocumentUpload({
      onUpload: handleUploadDocument,
      onUploadingChange: setIsUploading,
    });
    const { setError: setUploadError } = uploadController;

    /** 把剪贴板图片交给统一上传链路（上传 → 解析 → active_document）；剪贴板里没有图片时返回 false */
    const pasteImageFromClipboard = useCallback(
      (data: DataTransfer | null | undefined): boolean => {
        if (!clipboardHasImage(data)) return false;
        // 上传中忽略重复粘贴
        if (isUploading) return true;
        if (!assistant || isLoading) {
          setUploadError(
            agent.supportsDocumentUpload && !assistant
              ? "连接尚未就绪，请稍候再粘贴图片。"
              : "当前正在生成回复，请稍候再粘贴图片。"
          );
          return true;
        }
        const file = getClipboardImageFile(data);
        if (!file) return false;
        setUploadError(null);
        void uploadController.handleFile(file);
        return true;
      },
      [
        agent.supportsDocumentUpload,
        assistant,
        isLoading,
        isUploading,
        setUploadError,
        uploadController,
      ]
    );

    // 输入框未聚焦时（例如刚点过附件区或空白处）也允许 Ctrl+V 直接粘贴图片
    const pasteImageRef = useRef(pasteImageFromClipboard);
    useEffect(() => {
      pasteImageRef.current = pasteImageFromClipboard;
    }, [pasteImageFromClipboard]);
    useEffect(() => {
      if (!agent.supportsDocumentUpload) return;
      const onWindowPaste = (event: ClipboardEvent) => {
        const target = event.target as HTMLElement | null;
        // 输入框自身的粘贴交给 onPaste，避免重复处理
        if (target === textareaRef.current) return;
        // 其它可编辑控件与弹窗内保留原生粘贴行为
        if (
          target &&
          (target.isContentEditable ||
            ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
            target.closest('[role="dialog"]'))
        ) {
          return;
        }
        if (!clipboardHasImage(event.clipboardData)) return;
        event.preventDefault();
        pasteImageRef.current(event.clipboardData);
        textareaRef.current?.focus();
      };
      window.addEventListener("paste", onWindowPaste);
      return () => window.removeEventListener("paste", onWindowPaste);
    }, [agent.supportsDocumentUpload]);

    /** 直接粘贴剪贴板图片：与「上传文档」走同一条链路（上传 → 解析 → active_document） */
    const handlePaste = useCallback(
      (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
        if (!agent.supportsDocumentUpload) return;
        if (!clipboardHasImage(event.clipboardData)) return;
        // 阻止浏览器把图片当作文本或无意义内容插入输入框
        event.preventDefault();
        pasteImageFromClipboard(event.clipboardData);
      },
      [agent.supportsDocumentUpload, pasteImageFromClipboard]
    );

    const handleSubmit = useCallback(
      (e?: FormEvent) => {
        if (e) {
          e.preventDefault();
        }
        const messageText = input.trim();
        if (!messageText || isLoading || submitDisabled) return;
        const pinnedSkills = buildPinnedSkills(messageText);
        sendMessage(
          messageText,
          agent.supportsDocumentUpload ? selectedDocument : undefined,
          pinnedSkills.length > 0 ? pinnedSkills : undefined
        );
        setInput("");
        // pinned_skills 会作为持久 HumanMessage 留在当前线程中，发送后清空避免重复 Pin
        setSelectedSkills([]);
        setSkillMenuOpen(false);
      },
      [
        input,
        isLoading,
        selectedDocument,
        sendMessage,
        submitDisabled,
        agent.supportsDocumentUpload,
        buildPinnedSkills,
      ]
    );

    const handleQuickPrompt = useCallback(
      (prompt: string) => {
        if (submitDisabled) return;
        const pinnedSkills = buildPinnedSkills(prompt);
        sendMessage(
          prompt,
          agent.supportsDocumentUpload ? selectedDocument : undefined,
          pinnedSkills.length > 0 ? pinnedSkills : undefined
        );
        setInput("");
        setQuickOpen(false);
        setSelectedSkills([]);
        setSkillMenuOpen(false);
      },
      [
        buildPinnedSkills,
        selectedDocument,
        sendMessage,
        submitDisabled,
        agent.supportsDocumentUpload,
      ]
    );

    const closeSlashQuery = useCallback(() => {
      setSlashQuery(null);
      setSlashIndex(0);
    }, []);

    const handleInputChange = useCallback(
      (event: React.ChangeEvent<HTMLTextAreaElement>) => {
        const next = event.target.value;
        setInput(next);
        if (agent.id !== "agent") {
          closeSlashQuery();
          return;
        }
        const detected = detectSlashQuery(next, event.target.selectionStart ?? next.length, skills);
        setSlashQuery(detected);
        setSlashIndex(0);
      },
      [agent.id, closeSlashQuery, skills]
    );

    /** 选中联想项：移除输入中的 `/...` 词，并加入已选技能胶囊 */
    const applySlashSuggestion = useCallback(
      (skill: SkillSummary) => {
        if (!slashQuery) return;
        const caret = textareaRef.current?.selectionStart ?? input.length;
        const next =
          input.slice(0, slashQuery.start) +
          input.slice(caret).replace(/^\s?/, "");
        setInput(next);
        setSelectedSkills((current) => {
          if (current.includes(skill.name)) return current;
          if (current.length >= MAX_PINNED_SKILLS) return current;
          return [...current, skill.name];
        });
        closeSlashQuery();
        window.requestAnimationFrame(() => textareaRef.current?.focus());
      },
      [closeSlashQuery, input, slashQuery]
    );

    const handleViewSkill = useCallback(
      async (name: string) => {
        setDetailSkill(null);
        setDetailError(null);
        setDetailLoading(true);
        try {
          setDetailSkill(await fetchSkillDetail(deploymentUrl, name));
        } catch (error) {
          setDetailError(error instanceof Error ? error.message : "技能详情加载失败，请稍后重试");
        } finally {
          setDetailLoading(false);
        }
      },
      [deploymentUrl]
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (slashQuery) {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const total = slashQuery.matches.length;
            setSlashIndex((current) =>
              e.key === "ArrowDown" ? (current + 1) % total : (current - 1 + total) % total
            );
            return;
          }
          if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            const skill = slashQuery.matches[slashIndex] ?? slashQuery.matches[0];
            if (skill) applySlashSuggestion(skill);
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            closeSlashQuery();
            return;
          }
        }
        if (submitDisabled) return;
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          closeSlashQuery();
          handleSubmit();
        }
      },
      [applySlashSuggestion, closeSlashQuery, handleSubmit, slashIndex, slashQuery, submitDisabled]
    );

    const turns = useMemo(
      () => groupIntoTurns(processedMessages),
      [processedMessages]
    );

    const lastNonPinnedMessage = useMemo(() => {
      for (let index = processedMessages.length - 1; index >= 0; index--) {
        if (getPinnedSkillMeta(processedMessages[index].message) === null) {
          return processedMessages[index];
        }
      }
      return undefined;
    }, [processedMessages]);
    const showInitialWaiting = Boolean(
      isLoading &&
        lastNonPinnedMessage &&
        (lastNonPinnedMessage.message.type === "human" ||
          (lastNonPinnedMessage.message.type === "ai" &&
            lastNonPinnedMessage.toolCalls.length === 0 &&
            !messageHasText(lastNonPinnedMessage.message)))
    );
    const showEmptyState =
      !isThreadLoading && processedMessages.length === 0;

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

    const handleHeroDrop = useCallback(
      (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) void uploadController.handleFile(file);
      },
      [uploadController]
    );

    const placeholder = isUploading
      ? "正在上传文件…"
      : isLoading
        ? "正在处理，可点击“停止”中断"
        : agent.placeholder;

    return (
      <>
      <div className="relative flex flex-1 flex-col overflow-hidden bg-card">
        <div
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
          ref={scrollRef}
        >
          <div
            className="mx-auto w-full max-w-[780px] px-4 pb-44 pt-2 sm:px-6"
            ref={contentRef}
          >
            {isThreadLoading ? (
              <div className="flex items-center justify-center p-8">
                <p className="text-muted-foreground">加载中...</p>
              </div>
            ) : showEmptyState ? (
              <div className="flex flex-col items-center pb-8 pt-10 text-center sm:pt-14">
                <div className="relative mb-5">
                  <div
                    className="pointer-events-none absolute -inset-7 rounded-full"
                    style={{
                      background:
                        "radial-gradient(circle, hsl(var(--primary) / 0.18) 0%, transparent 70%)",
                    }}
                  />
                  <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-card p-2.5 shadow-sm">
                    <img
                      src="/zl-logo.svg"
                      alt="智良工作台"
                      className="h-full w-full"
                    />
                  </div>
                </div>
                <div className="mb-2.5 inline-flex items-center gap-1.5 rounded-full bg-[hsl(var(--primary)/0.1)] px-2.5 py-0.5 text-xs font-medium text-[hsl(var(--primary))]">
                  <AgentIcon size={13} />
                  <span>{agent.name}</span>
                </div>
                <h1 className="m-0 mb-2 text-2xl font-semibold tracking-tight text-foreground">
                  {agent.heroTitle}
                </h1>
                <p className="m-0 mb-7 max-w-xl text-sm leading-relaxed text-muted-foreground">
                  {agent.heroDescription}
                </p>

                {agent.supportsDocumentUpload ? (
                  <div
                    className="mb-6 w-full max-w-xl"
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleHeroDrop}
                  >
                    <button
                      type="button"
                      onClick={uploadController.pickFile}
                      disabled={isUploading}
                      className={cn(
                        "flex w-full flex-col items-center justify-between gap-4 rounded-2xl border border-dashed bg-card px-6 py-5 text-left transition sm:flex-row",
                        dragging
                          ? "border-[hsl(var(--primary))] bg-[hsl(var(--primary)/0.06)]"
                          : "border-border hover:border-[hsl(var(--primary))]"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-3.5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[hsl(var(--primary)/0.1)] text-[hsl(var(--primary))]">
                          {isUploading ? (
                            <Loader2 size={18} className="animate-spin" />
                          ) : (
                            <UploadCloud size={18} />
                          )}
                        </span>
                        <span className="block min-w-0 text-left">
                          <span className="block truncate text-sm font-medium text-foreground">
                            {effectiveDocument
                              ? `已就绪：${effectiveDocument.filename}`
                              : "拖拽或点击上传文档"}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {effectiveDocument
                              ? "点击可更换文件"
                              : DOCUMENT_TYPE_HINT}
                          </span>
                        </span>
                      </span>
                      <span className="shrink-0 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground">
                        {effectiveDocument ? "更换文件" : "选择文件"}
                      </span>
                    </button>
                    {uploadController.error && (
                      <p className="m-0 mt-1.5 text-left text-xs text-destructive">
                        {uploadController.error}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="mb-6 flex w-full max-w-xl items-center justify-center gap-2 rounded-xl border border-border bg-[hsl(var(--sidebar))] px-4 py-3 text-xs text-muted-foreground">
                    <Globe size={14} className="shrink-0 text-[hsl(var(--primary))]" />
                    <span>
                      深度研究智能体会实时联网检索公开资料，无需上传本地文档。
                    </span>
                  </div>
                )}

                <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
                  {agent.starters.map((starter) => (
                    <button
                      key={starter.title}
                      type="button"
                      disabled={submitDisabled}
                      onClick={() => handleQuickPrompt(starter.prompt)}
                      className="group flex flex-col items-start gap-1.5 rounded-xl border border-border bg-card p-4 text-left transition hover:border-[hsl(var(--primary))] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="text-[13px] font-semibold text-foreground transition-colors group-hover:text-[hsl(var(--primary))]">
                        {starter.title}
                      </span>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {starter.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {turns.map((turn) => {
                  if (turn.kind === "pinned_skill") {
                    const pinnedSkill = getPinnedSkillMeta(
                      turn.message.message
                    );
                    const skillName =
                      typeof pinnedSkill?.name === "string"
                        ? pinnedSkill.name.trim()
                        : "";
                    const displayName = skillName
                      ? getSkillDisplayName(skillName, skills)
                      : "";
                    const description =
                      typeof pinnedSkill?.description === "string"
                        ? pinnedSkill.description
                        : undefined;
                    return (
                      <div
                        key={turn.key}
                        className="flex justify-end"
                      >
                        <span
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[hsl(var(--primary)/0.25)] bg-[hsl(var(--primary)/0.08)] px-2.5 py-1 text-xs leading-5 text-foreground"
                          title={description}
                        >
                          <Sparkles
                            size={12}
                            className="shrink-0 text-[hsl(var(--primary))]"
                          />
                          <span className="truncate">
                            {displayName
                              ? `已启用技能：${displayName}`
                              : "已启用技能"}
                          </span>
                        </span>
                      </div>
                    );
                  }
                  if (turn.kind === "human") {
                    const isLast =
                      turn === turns[turns.length - 1];
                    return (
                      <ChatMessage
                        key={turn.key}
                        message={turn.message.message}
                        toolCalls={turn.message.toolCalls}
                        isLoading={isLoading}
                        actionRequestsMap={
                          isLast ? actionRequestsMap : undefined
                        }
                        reviewConfigsMap={isLast ? reviewConfigsMap : undefined}
                        ui={ui?.filter(
                          (u: any) =>
                            u.metadata?.message_id === turn.message.message.id
                        )}
                        stream={stream}
                        onResumeInterrupt={resumeInterrupt}
                        graphId={assistant?.graph_id}
                        onOpenSuite={onOpenSuite}
                        onOpenLogs={onOpenLogs}
                      />
                    );
                  }

                  const suiteArtifacts = turn.messages
                    .flatMap((entry) => entry.toolCalls)
                    .filter((toolCall) => toolCall.artifact);

                  // 交付物卡片放在轮次内最后一条「有内容」的消息之后
                  let deliveryIndex = turn.messages.length - 1;
                  for (let index = turn.messages.length - 1; index >= 0; index--) {
                    const entry = turn.messages[index];
                    if (
                      messageHasText(entry.message) ||
                      entry.toolCalls.length > 0
                    ) {
                      deliveryIndex = index;
                      break;
                    }
                  }

                  return (
                    <div
                      key={turn.key}
                      className="flex flex-col gap-4"
                    >
                      {turn.messages.map((data, index) => {
                        const messageUi = ui?.filter(
                          (u: any) => u.metadata?.message_id === data.message.id
                        );
                        const isLastMessage =
                          turn === turns[turns.length - 1] &&
                          index === turn.messages.length - 1;
                        const hasCurrentText =
                          data.message.type === "ai" && messageHasText(data.message);
                        const hasFollowingAiText = turn.messages
                          .slice(index + 1)
                          .some((following) => messageHasText(following.message));
                        const hasAnswerStarted = hasCurrentText || hasFollowingAiText;
                        return (
                          <React.Fragment key={data.message.id}>
                            <ChatMessage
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
                              onOpenLogs={onOpenLogs}
                              hideSuiteSummary
                              showAgentHeader={index === 0}
                              agentName={agent.name}
                            />
                            {index === deliveryIndex &&
                              suiteArtifacts.length > 0 && (
                                <div className="flex flex-col gap-2">
                                  {suiteArtifacts.map((toolCall) => (
                                    <SuiteSummaryBar
                                      key={toolCall.id}
                                      artifact={toolCall.artifact!}
                                      toolCallId={toolCall.id}
                                      onOpenSuite={onOpenSuite}
                                    />
                                  ))}
                                </div>
                              )}
                          </React.Fragment>
                        );
                      })}
                    </div>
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
                    {agent.supportsDocumentUpload
                      ? "正在理解你的问题并准备文档处理..."
                      : "正在联网检索并整理信息…"}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 悬浮 Dock 输入框 */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[hsl(var(--card))] via-[hsl(var(--card)/0.92)] to-transparent px-3 pb-3 pt-10 sm:px-6">
          <div className="pointer-events-auto mx-auto w-full max-w-[780px] rounded-2xl border border-border bg-card shadow-sm transition-colors focus-within:border-[hsl(var(--primary)/0.65)]">
            <form
              onSubmit={handleSubmit}
              className="flex flex-col"
            >
              {quickOpen && (
                <div className="flex flex-wrap items-center gap-1.5 px-3.5 pt-2.5">
                  <span className="mr-1 text-xs text-muted-foreground">
                    快捷指令
                  </span>
                  {agent.quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={submitDisabled}
                      onClick={() => handleQuickPrompt(prompt)}
                      className="rounded-full border border-border bg-muted/40 px-3 py-1 text-xs leading-5 text-foreground transition-colors hover:border-[hsl(var(--primary)/0.4)] hover:bg-[hsl(var(--primary)/0.06)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
              {((agent.supportsDocumentUpload && effectiveDocument) ||
                (agent.id === "agent" && selectedSkills.length > 0)) && (
                <div className="flex flex-wrap items-center gap-2 px-3.5 pt-2.5">
                  {agent.supportsDocumentUpload &&
                    effectiveDocument &&
                    (isImageFileName(effectiveDocument.filename) ? (
                      <ImageAttachmentTile
                        document={effectiveDocument}
                        previewUrl={imagePreviewUrl}
                        disabled={isLoading || isUploading}
                        onPreview={
                          imagePreviewUrl
                            ? () => setImagePreviewOpen(true)
                            : undefined
                        }
                        onRemove={() => {
                          uploadController.clearError();
                          replaceImagePreview(null);
                          setImagePreviewOpen(false);
                          setDocumentOverride({ value: null });
                        }}
                      />
                    ) : (
                      <DocumentChip
                        document={effectiveDocument}
                        disabled={isLoading || isUploading}
                        onRemove={() => {
                          uploadController.clearError();
                          replaceImagePreview(null);
                          setDocumentOverride({ value: null });
                        }}
                      />
                    ))}
                  {agent.id === "agent" &&
                    selectedSkills.map((name) => {
                      const skill = skills.find((item) => item.name === name);
                      const displayName = getSkillDisplayName(name, skills);
                      return (
                        <span
                          key={name}
                          title={skill?.description}
                          className="inline-flex items-center gap-1 rounded-full border border-[hsl(var(--primary)/0.25)] bg-[hsl(var(--primary)/0.08)] py-0.5 pl-2 pr-1 text-xs leading-5 text-foreground"
                        >
                          <Sparkles
                            size={12}
                            className="shrink-0 text-[hsl(var(--primary))]"
                          />
                          <span className="max-w-[9rem] truncate">
                            {displayName}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeSkill(name)}
                            aria-label={`移除技能 ${displayName}`}
                            title={`移除技能 ${displayName}`}
                            className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-[hsl(var(--primary)/0.12)] hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[hsl(var(--primary))]"
                          >
                            <X size={11} />
                          </button>
                        </span>
                      );
                    })}
                </div>
              )}
              {uploadController.error && !showEmptyState && (
                <p className="m-0 px-3.5 pt-2 text-xs text-destructive">
                  {uploadController.error}
                </p>
              )}
              <div className="relative px-3.5 pb-1 pt-2.5">
                {slashQuery && (
                  <div
                    role="listbox"
                    aria-label="技能联想"
                    className="absolute bottom-full left-3.5 right-3.5 z-40 mb-1 overflow-hidden rounded-xl border border-border bg-card shadow-xl"
                  >
                    <div className="border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
                      技能联想：↑↓ 切换 · Enter / Tab 选中 · Esc 关闭
                    </div>
                    <div className="max-h-64 overflow-y-auto p-1.5">
                      {slashQuery.matches.map((skill, index) => (
                        <button
                          key={skill.name}
                          type="button"
                          role="option"
                          aria-selected={index === slashIndex}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            applySlashSuggestion(skill);
                          }}
                          onMouseEnter={() => setSlashIndex(index)}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                            index === slashIndex ? "bg-accent" : "hover:bg-accent"
                          )}
                        >
                          <Sparkles
                            size={12}
                            className="shrink-0 text-[hsl(var(--primary))]"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <code className="font-mono text-[11px] text-muted-foreground">
                                /{skill.name}
                              </code>
                              <span className="truncate text-xs font-medium text-foreground">
                                {getSkillDisplayName(skill.name, skills)}
                              </span>
                            </span>
                            <span className="mt-0.5 line-clamp-1 block text-[11px] leading-relaxed text-muted-foreground">
                              {skill.description}
                            </span>
                          </span>
                          {selectedSkills.includes(skill.name) && (
                            <Check size={12} className="shrink-0 text-[hsl(var(--primary))]" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={handleInputChange}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  onBlur={() => window.setTimeout(closeSlashQuery, 120)}
                  placeholder={placeholder}
                  rows={1}
                  className="field-sizing-content max-h-36 w-full resize-none bg-transparent text-sm leading-relaxed text-foreground outline-none placeholder:text-placeholder"
                />
              </div>
              <div className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-1">
                <div className="flex min-w-0 items-center gap-1">
                  {agent.supportsDocumentUpload ? (
                    <DocumentUploadButton
                      controller={uploadController}
                      document={effectiveDocument}
                      disabled={isLoading || !assistant}
                    />
                  ) : (
                    <span
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[hsl(var(--primary)/0.1)] px-2.5 text-xs font-medium text-[hsl(var(--primary))]"
                      title="该智能体通过联网检索获取资料，不支持上传文档"
                    >
                      <Globe size={13} />
                      联网检索
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuickOpen((value) => !value)}
                    aria-pressed={quickOpen}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors hover:bg-accent hover:text-foreground",
                      quickOpen
                        ? "bg-accent text-foreground"
                        : "text-muted-foreground"
                    )}
                    title="展开或收起快捷指令"
                  >
                    <Zap size={14} />
                    <span className="hidden sm:inline">快捷指令</span>
                  </button>
                  {agent.id === "agent" && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setSkillMenuOpen((value) => !value)}
                        aria-expanded={skillMenuOpen}
                        aria-haspopup="dialog"
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs transition-colors hover:bg-accent hover:text-foreground",
                          skillMenuOpen || selectedSkills.length > 0
                            ? "bg-accent text-foreground"
                            : "text-muted-foreground"
                        )}
                        title="选择 QA 技能（可选，最多 3 个）"
                      >
                        <Sparkles
                          size={14}
                          className={cn(
                            selectedSkills.length > 0 &&
                              "text-[hsl(var(--primary))]"
                          )}
                        />
                        <span className="hidden sm:inline">技能</span>
                        {selectedSkills.length > 0 && (
                          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[hsl(var(--primary)/0.12)] px-1 text-[10px] font-medium leading-none text-[hsl(var(--primary))]">
                            {selectedSkills.length}
                          </span>
                        )}
                      </button>
                      {skillMenuOpen && (
                        <>
                          <div
                            className="fixed inset-0 z-30"
                            onClick={() => setSkillMenuOpen(false)}
                            aria-hidden="true"
                          />
                          <div
                            className="absolute bottom-full left-0 z-40 mb-2 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-card shadow-xl"
                            role="dialog"
                            aria-label="选择 QA 技能"
                          >
                            <div className="border-b border-border px-3 py-2.5">
                              <p className="m-0 text-xs font-medium text-foreground">
                                选择 QA 技能
                              </p>
                              <p className="m-0 mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                                默认自动匹配；手动勾选可强制启用（最多 3 个）
                              </p>
                            </div>
                            <div className="max-h-80 overflow-y-auto p-2">
                              {skills.length === 0 ? (
                                <p className="m-0 px-2 py-3 text-xs leading-relaxed text-muted-foreground">
                                  暂无可选技能，将由智能体根据文档自动匹配。
                                </p>
                              ) : (
                                groupedSkills.map((group) => (
                                  <div
                                    key={group.label}
                                    className="mb-1 last:mb-0"
                                  >
                                    <p className="m-0 px-2 pb-1 pt-1.5 text-[11px] font-medium text-muted-foreground">
                                      {group.label}
                                    </p>
                                    <div className="flex flex-col gap-0.5">
                                      {group.skills.map((skill) => {
                                        const active =
                                          selectedSkills.includes(skill.name);
                                        const atLimit =
                                          selectedSkills.length >=
                                          MAX_PINNED_SKILLS;
                                        const disabled = !active && atLimit;
                                        return (
                                          <div
                                            key={skill.name}
                                            className="group/item flex items-start rounded-lg transition-colors hover:bg-accent"
                                          >
                                          <button
                                            type="button"
                                            disabled={disabled}
                                            aria-pressed={active}
                                            onClick={() =>
                                              toggleSkill(skill.name)
                                            }
                                            title={skill.description}
                                            className={cn(
                                              "flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                                              active
                                                ? "bg-[hsl(var(--primary)/0.08)]"
                                                : "hover:bg-transparent",
                                              disabled &&
                                                "cursor-not-allowed opacity-50"
                                            )}
                                          >
                                            <span
                                              className={cn(
                                                "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                                                active
                                                  ? "border-[hsl(var(--primary))] bg-[hsl(var(--primary))] text-primary-foreground"
                                                  : "border-border"
                                              )}
                                            >
                                              {active && (
                                                <Check size={11} />
                                              )}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                              <span className="flex items-center gap-1.5">
                                                <span className="truncate text-xs font-medium text-foreground">
                                                  {skill.display_name}
                                                </span>
                                                {skill.writable && (
                                                  <span className="shrink-0 rounded bg-[hsl(var(--primary)/0.1)] px-1 py-0.5 text-[10px] leading-none text-[hsl(var(--primary))]">
                                                    可写
                                                  </span>
                                                )}
                                              </span>
                                              <span className="mt-0.5 line-clamp-2 block text-[11px] leading-relaxed text-muted-foreground">
                                                {skill.description}
                                              </span>
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => void handleViewSkill(skill.name)}
                                            aria-label={`查看技能 ${skill.display_name} 详情`}
                                            title="查看 SKILL.md 与参考文档"
                                            className="mr-1.5 mt-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[hsl(var(--primary)/0.12)] hover:text-[hsl(var(--primary))] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[hsl(var(--primary))]"
                                          >
                                            <Eye size={13} />
                                          </button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))
                              )}
                            </div>
                            {selectedSkills.length >= MAX_PINNED_SKILLS && (
                              <p className="m-0 border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
                                已选满 {MAX_PINNED_SKILLS}{" "}
                                个，取消已选技能后可更换。
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    Enter 发送
                  </span>
                  <button
                    type={isLoading ? "button" : "submit"}
                    onClick={isLoading ? stopStream : undefined}
                    disabled={!isLoading && (submitDisabled || !input.trim())}
                    aria-label={isLoading ? "停止" : "发送"}
                    title={isLoading ? "停止" : "发送"}
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35",
                      isLoading
                        ? "bg-destructive text-destructive-foreground"
                        : "bg-primary text-primary-foreground"
                    )}
                  >
                    {isLoading ? (
                      <Square size={14} />
                    ) : (
                      <ArrowUp size={16} />
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
      <Dialog
        open={imagePreviewOpen && Boolean(imagePreviewUrl)}
        onOpenChange={setImagePreviewOpen}
      >
        <DialogContent className="max-w-[min(92vw,860px)] gap-0 overflow-hidden p-0 sm:max-w-[860px]">
          <DialogHeader className="border-b border-border px-5 py-3 pr-12 text-left">
            <DialogTitle className="truncate text-sm font-medium">
              {effectiveDocument?.filename ?? "图片预览"}
            </DialogTitle>
            {effectiveDocument && (
              <DialogDescription className="text-xs">
                粘贴的图片 · {formatBytes(effectiveDocument.size)}
              </DialogDescription>
            )}
          </DialogHeader>
          {imagePreviewUrl && (
            <div className="flex max-h-[72vh] items-center justify-center overflow-auto bg-[hsl(var(--muted))] p-4">
              <img
                src={imagePreviewUrl}
                alt={effectiveDocument?.filename ?? "粘贴的图片"}
                className="max-h-[66vh] max-w-full rounded-lg object-contain shadow-sm"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={detailLoading || detailSkill !== null || detailError !== null}
        onOpenChange={(open) => {
          if (open) return;
          setDetailSkill(null);
          setDetailError(null);
        }}
      >
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          {detailLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 size={16} className="animate-spin" />
              正在加载技能详情…
            </div>
          ) : detailError ? (
            <div className="p-6 text-sm text-destructive">{detailError}</div>
          ) : detailSkill ? (
            <>
              <DialogHeader className="border-b border-border px-5 py-4 text-left">
                <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
                  <Sparkles size={16} className="text-[hsl(var(--primary))]" />
                  {getSkillDisplayName(detailSkill.name, skills)}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                    {detailSkill.name}
                  </code>
                </DialogTitle>
                <DialogDescription className="text-xs leading-relaxed">
                  {detailSkill.metadata.description}
                  {detailSkill.references.length > 0 &&
                    ` · 参考文档 ${detailSkill.references.length} 篇`}
                </DialogDescription>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">
                <MarkdownContent content={detailSkill.content} />
                {detailSkill.references.map((reference) => (
                  <details
                    key={reference.name}
                    className="group/ref mt-4 rounded-lg border border-border"
                  >
                    <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent">
                      参考文档：{reference.name}
                    </summary>
                    <div className="border-t border-border px-3 py-3">
                      <MarkdownContent content={reference.content} />
                    </div>
                  </details>
                ))}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
      </>
    );
  }
);

ChatInterface.displayName = "ChatInterface";
