import type { LucideIcon } from "lucide-react";
import { Bot, ClipboardCheck, Compass, Sparkles } from "lucide-react";

export type KnownAgentId = "agent" | "research" | "prd_clean";

export interface AgentTab {
  id: string;
  label: string;
}

export interface AgentStarter {
  title: string;
  description: string;
  prompt: string;
}

/**
 * 声明式智能体元数据：与 `langgraph.json` 中的图一一对应，
 * 驱动左侧栏切换、空态欢迎页、输入框与右侧工作台的差异化展示。
 */
export interface AgentMeta {
  id: string;
  name: string;
  shortTag: string;
  icon: LucideIcon;
  /** 是否支持 `active_document` 文档上传（research 图没有该字段） */
  supportsDocumentUpload: boolean;
  heroTitle: string;
  heroDescription: string;
  placeholder: string;
  starters: AgentStarter[];
  quickPrompts: string[];
  tabs: AgentTab[];
}

const AGENT_AGENT: AgentMeta = {
  id: "agent",
  name: "用例生成",
  shortTag: "文档",
  icon: ClipboardCheck,
  supportsDocumentUpload: true,
  heroTitle: "用例生成工作室",
  heroDescription:
    "上传 PRD 文档，自动拆解测试点、生成全量用例，并支持右侧 XMind 脑图审阅与导出。",
  placeholder: "就这份文档提问，或输入模块名生成测试用例…",
  starters: [
    {
      title: "生成全量测试用例",
      description: "按模块覆盖正向、边界、异常与权限场景",
      prompt: "请基于已上传的 PRD 文档，生成全量测试用例并按优先级分级",
    },
    {
      title: "按模块深度拆解",
      description: "聚焦某个页面或流程产出细粒度交互用例",
      prompt: "请针对文档中的核心模块深度拆解，输出细粒度的交互测试用例",
    },
    {
      title: "提取测试点与疑点",
      description: "先梳理测试点树并标出文档缺失逻辑",
      prompt: "先帮我提取核心测试点，并列出所有待澄清的需求疑点",
    },
  ],
  quickPrompts: ["解析这份文档", "总结要点", "生成测试用例", "仅提取待澄清疑点"],
  tabs: [
    { id: "distribution", label: "任务分布" },
    { id: "suite", label: "结果套件" },
    { id: "logs", label: "运行日志" },
  ],
};

const RESEARCH_AGENT: AgentMeta = {
  id: "research",
  name: "深度研究",
  shortTag: "联网",
  icon: Compass,
  supportsDocumentUpload: false,
  heroTitle: "深度研究助手",
  heroDescription:
    "基于联网检索与多源交叉验证，快速输出带引用出处的结构化研究报告。",
  placeholder: "输入想调研的技术方案、行业趋势或竞品问题…",
  starters: [
    {
      title: "对比两项技术方案",
      description: "多维度对比架构选型、性能与落地成本",
      prompt: "对比两项主流前端框架的架构设计、性能表现与落地成本，给出选型建议",
    },
    {
      title: "调研行业最新趋势",
      description: "检索近期一手资料并提炼关键演进方向",
      prompt: "调研 AI 智能体工作台的行业最新趋势，并提炼关键演进方向",
    },
    {
      title: "输出竞品分析报告",
      description: "结构化拆解代表产品的功能与差异化",
      prompt: "输出一份面向测试研发团队的 AI 用例生成工具竞品分析报告",
    },
  ],
  quickPrompts: ["对比两项框架架构", "调研行业最新趋势", "整理竞品核心差异"],
  tabs: [
    { id: "progress", label: "研究进度" },
    { id: "sources", label: "来源与报告" },
    { id: "logs", label: "运行日志" },
  ],
};

const PRD_CLEAN_AGENT: AgentMeta = {
  id: "prd_clean",
  name: "PRD 清洗",
  shortTag: "降噪",
  icon: Sparkles,
  supportsDocumentUpload: true,
  heroTitle: "PRD 降噪清洗官",
  heroDescription:
    "逐页剥离装饰元素与占位数据，用多模态还原流程图逻辑，自动审计冲突与疑点。",
  placeholder: "上传 PRD 后输入清洗重点，例如「重点审计跨页交互冲突」…",
  starters: [
    {
      title: "一键清洗并标出冲突",
      description: "执行逐页提取与跨页审计，剔除噪声数据",
      prompt: "对这份 PRD 执行完整降噪清洗，并重点标出页面之间的冲突与疑点",
    },
    {
      title: "仅生成待澄清疑点清单",
      description: "快速输出可直接发给产品经理的确认表",
      prompt: "只输出待产品经理确认的高危疑点清单，按页码排列",
    },
    {
      title: "提取页面结构树",
      description: "还原信息架构脑图与各页面跳转关系",
      prompt: "还原这份 PRD 的信息架构，并输出完整的页面结构树",
    },
  ],
  quickPrompts: ["一键全量清洗", "仅输出高危冲突", "还原页面结构树"],
  tabs: [
    { id: "pages", label: "逐页进度" },
    { id: "audit", label: "清洗与疑点" },
    { id: "logs", label: "运行日志" },
  ],
};

/** 按 `langgraph.json` 注册顺序导出：agent → research → prd_clean */
export const AGENT_REGISTRY: readonly AgentMeta[] = [
  AGENT_AGENT,
  RESEARCH_AGENT,
  PRD_CLEAN_AGENT,
];

const AGENT_MAP = new Map<string, AgentMeta>(
  AGENT_REGISTRY.map((agent) => [agent.id, agent])
);

function isKnownAgentId(id: string): id is KnownAgentId {
  return AGENT_MAP.has(id);
}

export function isKnownAgent(id?: string | null): id is KnownAgentId {
  return typeof id === "string" && isKnownAgentId(id);
}

/**
 * 根据智能体 ID（图名或 UUID）获取元数据。
 * 未知 ID / UUID 返回安全兜底配置：保留原 id，默认开启文档上传等通用能力，
 * 右侧仅展示通用的运行进度与文件面板。
 */
export function getAgentMeta(id?: string | null): AgentMeta {
  if (typeof id === "string" && isKnownAgentId(id)) {
    return AGENT_MAP.get(id)!;
  }
  const safeId = typeof id === "string" && id.trim() ? id.trim() : "agent";
  return {
    id: safeId,
    name: safeId,
    shortTag: "自定义",
    icon: Bot,
    supportsDocumentUpload: true,
    heroTitle: "智能体工作台",
    heroDescription: `当前连接到智能体「${safeId}」，可直接输入任务，运行进度与产出文件会在右侧面板展示。`,
    placeholder: "输入任务或问题，Enter 发送…",
    starters: [
      {
        title: "直接开始任务",
        description: "描述你的目标，智能体会自动规划并执行",
        prompt: "请根据我提供的材料完成任务，并总结关键结论",
      },
      {
        title: "梳理关键要点",
        description: "先理解输入，再输出结构化摘要",
        prompt: "请先梳理关键要点，再给出结构化的摘要",
      },
      {
        title: "列出待澄清问题",
        description: "找出信息缺口，输出需要确认的问题清单",
        prompt: "请列出当前任务中需要我进一步澄清的问题清单",
      },
    ],
    quickPrompts: ["总结要点", "生成结构化报告", "仅列出待澄清问题"],
    tabs: [
      { id: "progress", label: "运行进度" },
      { id: "files", label: "文件" },
      { id: "logs", label: "运行日志" },
    ],
  };
}
