export interface ActiveDocument {
  document_id: string;
  filename: string;
  size: number;
  created_at?: string;
}

export type SkillCategory = "core" | "domain" | "review" | "report" | "team" | string;
export type SkillStage = "both" | "review" | "report" | string;
export type SkillSource = "builtin" | "team" | string;

export interface SkillSummary {
  name: string;
  display_name: string;
  description: string;
  category: SkillCategory;
  stage: SkillStage;
  source: SkillSource;
  writable: boolean;
  include_tools?: string[];
}

export interface SkillsResponse {
  skills: SkillSummary[];
}

/** 单个技能的只读详情：SKILL.md 正文与 references 参考文档 */
export interface SkillReference {
  name: string;
  content: string;
}

export interface SkillDetail {
  name: string;
  metadata: {
    display_name?: string;
    description?: string;
    category?: string;
    stage?: string;
    [key: string]: unknown;
  };
  content: string;
  references: SkillReference[];
}

export type TestCaseStage =
  | "preparing"
  | "parsing"
  | "analyzing"
  | "generating"
  | "saving"
  | "complete"
  | "failed";

export interface TestCaseProgress {
  type: "test_case_progress";
  tool_call_id: string;
  stage: TestCaseStage;
  current?: number;
  total?: number;
  cached?: boolean;
  cache_source?: "document" | "shared";
  waiting?: boolean;
  detail?: string;
  elapsed_seconds?: number;
  failed_stage?: TestCaseStage;
}

export type DocumentQuestionStage =
  | "preparing"
  | "parsing"
  | "understanding"
  | "answering"
  | "complete"
  | "failed";

export interface DocumentQuestionProgress {
  type: "document_qa_progress";
  tool_call_id: string;
  stage: DocumentQuestionStage;
  cached?: boolean;
  cache_source?: "document" | "shared";
  waiting?: boolean;
  detail?: string;
  elapsed_seconds?: number;
  failed_stage?: DocumentQuestionStage;
}

export type PrdCleanStage =
  | "preparing"
  | "converting"
  | "cleaning"
  | "parsed"
  | "extracting"
  | "auditing"
  | "complete"
  | "failed";

export interface PrdPageProgress {
  page_no: number;
  status: "pending" | "running" | "done" | "error";
  route?: "vision" | "text" | "cache" | string;
  page_kind?: string | null;
  title?: string | null;
  anomaly_count?: number;
  elapsed_ms?: number;
  error?: string;
}

export interface PrdCleanProgress {
  type: "prd_clean_progress";
  tool_call_id: string;
  stage: PrdCleanStage;
  job_id?: string;
  filename?: string;
  converter?: string;
  cached?: boolean;
  page_count?: number;
  kept_count?: number;
  dropped_count?: number;
  completed?: number;
  total?: number;
  vision_count?: number;
  text_count?: number;
  cached_count?: number;
  failed_count?: number;
  item_count?: number;
  tag_counts?: Record<string, number>;
  detail?: string;
  elapsed_ms?: number;
  failed_stage?: string;
  pages?: PrdPageProgress[];
}

export interface PrdCleanArtifact {
  type: "prd_clean_result";
  job_id: string;
  filename: string;
  converter?: string;
  page_count: number;
  kept_count: number;
  dropped_count: number;
  item_count: number;
  section_count?: number;
  glossary_count?: number;
  tag_counts?: Record<string, number>;
  vision_count?: number;
  text_count?: number;
  cached_count?: number;
  failed_pages?: number[];
  reused_full_cache?: boolean;
  pages?: PrdPageProgress[];
  timeline?: ActivityEvent[];
  total_elapsed_ms?: number;
}

export type DocumentProgress =
  | TestCaseProgress
  | DocumentQuestionProgress
  | PrdCleanProgress;

export type ActivityKind =
  | "thinking"
  | "parse"
  | "analyze"
  | "generate"
  | "save"
  | "tool_group";

export type ActivityStatus = "running" | "done" | "error";

export interface ActivityBadge {
  text: string;
  tone: "added" | "warn" | "neutral" | string;
}

export interface ActivityEvent {
  type: "activity_event";
  tool_call_id: string;
  item_id: string;
  kind: ActivityKind;
  title: string;
  detail?: string;
  status: ActivityStatus;
  badge?: ActivityBadge;
  elapsed_ms: number;
}

export type TaskStageStatus = "pending" | "running" | "done" | "error";

export interface TaskStage {
  id: string;
  name: string;
  status: TaskStageStatus;
  current: number;
  total: number;
  elapsed_ms: number;
}

export type Priority = "P0" | "P1" | "P2" | "P3";
export type CaseCategory =
  | "positive"
  | "negative"
  | "boundary"
  | "permission"
  | "exception"
  | "state_transition";

export type PriorityCounts = Record<Priority, number>;
export type CategoryCounts = Record<CaseCategory, number>;

export interface TaskDistribution {
  type: "task_distribution";
  tool_call_id: string;
  stages: TaskStage[];
  priority_counts: PriorityCounts;
  category_counts: CategoryCounts;
  point_count: number;
  case_count: number;
  question_count: number;
}

export type StreamCustomEvent =
  | DocumentProgress
  | ActivityEvent
  | TaskDistribution;

/** 生成完成时由后端 audit_test_suite 顺手写入的轻量质量摘要 */
export interface SuiteAuditSummary {
  quality_score: number;
  vague_expectation_case_count: number;
  duplicate_pair_count: number;
  positive_only_count: number;
  priority_status: string;
}

export interface TestCaseSuiteArtifact {
  type: "test_case_suite";
  suite_id: string;
  title: string;
  point_count: number;
  case_count: number;
  question_count: number;
  applied_skills?: string[];
  audit_summary?: SuiteAuditSummary;
  timeline?: ActivityEvent[];
  total_elapsed_ms?: number;
  distribution?: TaskDistribution;
}

export interface TestStep {
  action: string;
  expected_result: string;
}

export interface GeneratedTestCase {
  id: string;
  point_id: string;
  title: string;
  priority: "P0" | "P1" | "P2" | "P3";
  category: string;
  preconditions: string[];
  test_data: string[];
  steps: TestStep[];
  assumptions: string[];
}

export interface GeneratedTestPoint {
  id: string;
  title: string;
  business_rule: string;
  scenario: string;
  source_excerpt: string;
  source_chunk: number;
}

export interface TestSuite {
  schema_version: "1.0";
  suite_id: string;
  title: string;
  document: ActiveDocument & { created_at: string };
  model_id: string;
  locale: "zh" | "en";
  focus: string;
  generated_at: string;
  points: GeneratedTestPoint[];
  cases: GeneratedTestCase[];
  open_questions: string[];
  applied_skills?: string[];
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: string;
  status: "pending" | "completed" | "error" | "interrupted";
  artifact?: TestCaseSuiteArtifact;
  prdArtifact?: PrdCleanArtifact;
  progress?: DocumentProgress;
  timeline?: ActivityEvent[];
  distribution?: TaskDistribution;
}

export interface SubAgent {
  id: string;
  name: string;
  subAgentName: string;
  input: Record<string, unknown>;
  output?: Record<string, unknown>;
  status: "pending" | "active" | "completed" | "error";
}

export interface FileItem {
  path: string;
  content: string;
}

export interface TodoItem {
  id: string;
  content: string;
  status: "pending" | "in_progress" | "completed";
  updatedAt?: Date;
}

export interface Thread {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface InterruptData {
  value: any;
  ns?: string[];
  scope?: string;
}

export interface ActionRequest {
  name: string;
  args: Record<string, unknown>;
  description?: string;
}

export interface ReviewConfig {
  actionName: string;
  allowedDecisions?: string[];
}

export interface ToolApprovalInterruptData {
  action_requests: ActionRequest[];
  review_configs?: ReviewConfig[];
}

export interface RunLogErrorInfo {
  type: string;
  code?: string;
  status_code?: number;
  message: string;
  traceback?: string;
}

export interface RunLogEntry {
  ts: string;
  run_id?: string;
  level: "INFO" | "WARN" | "ERROR" | string;
  stage?: string;
  span?: string;
  logger?: string;
  event: string;
  message: string;
  duration_ms?: number;
  attributes?: Record<string, unknown>;
  error?: RunLogErrorInfo;
}

export interface RunLogSummary {
  run_id: string;
  tool: string;
  title: string;
  status: "running" | "completed" | "error" | string;
  started_at?: string;
  updated_at?: string;
  finished_at?: string | null;
  elapsed_ms?: number;
  stage?: string;
  failed_stage?: string | null;
  error_code?: string | null;
  error_summary?: string | null;
  warn_count?: number;
  error_count?: number;
  entry_count?: number;
  checkpoint_progress?: string | null;
}

export interface RunLogDetail {
  summary: RunLogSummary;
  total: number;
  entries: RunLogEntry[];
}
