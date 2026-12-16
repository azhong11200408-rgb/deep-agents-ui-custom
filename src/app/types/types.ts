export interface ActiveDocument {
  document_id: string;
  filename: string;
  size: number;
  created_at?: string;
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

export type DocumentProgress = TestCaseProgress | DocumentQuestionProgress;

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

export interface TestCaseSuiteArtifact {
  type: "test_case_suite";
  suite_id: string;
  title: string;
  point_count: number;
  case_count: number;
  question_count: number;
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
}

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: string;
  status: "pending" | "completed" | "error" | "interrupted";
  artifact?: TestCaseSuiteArtifact;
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
