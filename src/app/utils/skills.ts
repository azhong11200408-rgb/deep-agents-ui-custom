import type { Message } from "@langchain/langgraph-sdk";
import type { SkillSummary } from "@/app/types/types";

export const MAX_PINNED_SKILLS = 3;

/** 与 generate_test_cases 同等对待的主工具集合：增量补漏也拥有完整时间线、结果套件与交付物卡片 */
export const PRIMARY_SUITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  "generate_test_cases",
  "supplement_test_cases",
]);

export function isSuiteToolCall(toolCall: { name: string }): boolean {
  return PRIMARY_SUITE_TOOL_NAMES.has(toolCall.name);
}

/** 与后端 SKILL.md `metadata.display_name` 保持一致的内置展示名，用于无技能列表上下文时兜底。 */
export const SKILL_DISPLAY_NAMES: Record<string, string> = {
  "qa-test-design-core": "测试设计核心",
  "qa-mobile-app": "移动端交互专精",
  "qa-commerce-transaction": "交易与状态机专精",
  "qa-security-auth": "权限与安全风控专精",
  "qa-change-regression": "变更影响与回归专精",
  "qa-suite-review": "用例质量门禁评审",
  "qa-test-report": "测试报告专家",
  "qa-defect-patterns": "团队避坑进化库",
};

export function getSkillDisplayName(
  name: string,
  skills?: SkillSummary[]
): string {
  const matched = skills?.find((skill) => skill.name === name);
  return matched?.display_name || SKILL_DISPLAY_NAMES[name] || name;
}

export interface PinnedSkillMeta {
  name?: string;
  path?: string;
  description?: string;
}

/** 识别 SkillsMiddleware 注入的 pinned_skill 通知消息。 */
export function isPinnedSkillMessage(message: Message | null | undefined): boolean {
  if (!message || message.type !== "human") return false;
  const additional = message.additional_kwargs as
    | Record<string, unknown>
    | undefined;
  return additional?.lc_source === "pinned_skill";
}

export function getPinnedSkillMeta(
  message: Message | null | undefined
): PinnedSkillMeta | null {
  if (!message || !isPinnedSkillMessage(message)) return null;
  const additional = (message.additional_kwargs ?? {}) as Record<
    string,
    unknown
  >;
  const skill = additional.skill;
  if (skill && typeof skill === "object") {
    return skill as PinnedSkillMeta;
  }
  return {};
}