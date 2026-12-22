import type {
  ActiveDocument,
  GeneratedTestCase,
  GeneratedTestPoint,
  RunLogDetail,
  RunLogEntry,
  RunLogSummary,
  SkillDetail,
  SkillSummary,
  SuiteAuditSummary,
  TestSuite,
} from "@/app/types/types";

function apiBase(deploymentUrl: string): string {
  return deploymentUrl.replace(/\/+$/, "");
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      error?: { message?: string };
      detail?: string;
    };
    return data.error?.message || data.detail || `请求失败（${response.status}）`;
  } catch {
    return `请求失败（${response.status}）`;
  }
}

export async function uploadDocument(
  deploymentUrl: string,
  file: File
): Promise<ActiveDocument> {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(`${apiBase(deploymentUrl)}/documents/upload`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  const data = (await response.json()) as ActiveDocument;
  if (!data.document_id || !data.filename || !data.size) {
    throw new Error("上传接口返回了无效文档信息");
  }
  return data;
}

export async function fetchSkills(
  deploymentUrl: string
): Promise<SkillSummary[]> {
  try {
    const response = await fetch(`${apiBase(deploymentUrl)}/skills`, {
      cache: "no-store",
    });
    if (!response.ok) return [];
    const data = (await response.json()) as { skills?: SkillSummary[] };
    return Array.isArray(data.skills) ? data.skills : [];
  } catch {
    // 技能列表不可用时优雅降级，不阻断聊天
    return [];
  }
}

const SUITE_CACHE_LIMIT = 24;
const suiteCache = new Map<string, TestSuite>();
const suiteInflight = new Map<string, Promise<TestSuite>>();

function suiteCacheKey(deploymentUrl: string, suiteId: string): string {
  return `${apiBase(deploymentUrl)}::${suiteId}`;
}

export function getCachedTestSuite(
  deploymentUrl: string,
  suiteId: string
): TestSuite | null {
  const key = suiteCacheKey(deploymentUrl, suiteId);
  const hit = suiteCache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  suiteCache.delete(key);
  suiteCache.set(key, hit);
  return hit;
}

export async function fetchTestSuite(
  deploymentUrl: string,
  suiteId: string,
  options?: { force?: boolean }
): Promise<TestSuite> {
  const key = suiteCacheKey(deploymentUrl, suiteId);
  if (!options?.force) {
    const cached = getCachedTestSuite(deploymentUrl, suiteId);
    if (cached) return cached;
    const inflight = suiteInflight.get(key);
    if (inflight) return inflight;
  }

  const request = (async () => {
    const response = await fetch(
      `${apiBase(deploymentUrl)}/test-suites/${encodeURIComponent(suiteId)}`,
      { cache: "no-store" }
    );
    if (!response.ok) {
      throw new Error(await errorMessage(response));
    }
    const data = (await response.json()) as TestSuite;
    suiteCache.delete(key);
    suiteCache.set(key, data);
    if (suiteCache.size > SUITE_CACHE_LIMIT) {
      const oldest = suiteCache.keys().next().value;
      if (oldest) suiteCache.delete(oldest);
    }
    return data;
  })();

  suiteInflight.set(key, request);
  try {
    return await request;
  } finally {
    if (suiteInflight.get(key) === request) {
      suiteInflight.delete(key);
    }
  }
}

export interface UpdateTestSuitePayload {
  title?: string;
  points: GeneratedTestPoint[];
  cases: GeneratedTestCase[];
  open_questions: string[];
}

export interface UpdateTestSuiteResponse {
  suite: TestSuite;
  audit_summary: SuiteAuditSummary;
}

export function setCachedTestSuite(
  deploymentUrl: string,
  suite: TestSuite
): void {
  const key = suiteCacheKey(deploymentUrl, suite.suite_id);
  suiteCache.delete(key);
  suiteCache.set(key, suite);
  if (suiteCache.size > SUITE_CACHE_LIMIT) {
    const oldest = suiteCache.keys().next().value;
    if (oldest) suiteCache.delete(oldest);
  }
}

export async function updateTestSuite(
  deploymentUrl: string,
  suiteId: string,
  payload: UpdateTestSuitePayload
): Promise<UpdateTestSuiteResponse> {
  const response = await fetch(
    `${apiBase(deploymentUrl)}/test-suites/${encodeURIComponent(suiteId)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  const data = (await response.json()) as UpdateTestSuiteResponse;
  if (data?.suite?.suite_id) {
    setCachedTestSuite(deploymentUrl, data.suite);
  }
  return data;
}

export function testSuiteDownloadUrl(
  deploymentUrl: string,
  suiteId: string,
  format: "xmind" | "xlsx" | "json" | "md"
): string {
  return `${apiBase(deploymentUrl)}/test-suites/${encodeURIComponent(
    suiteId
  )}/download?format=${format}`;
}

/* ---------- PRD 清洗任务 ---------- */

export interface PrdIssuesResponse {
  job_id: string;
  markdown: string;
}

export async function fetchPrdIssues(
  deploymentUrl: string,
  jobId: string
): Promise<PrdIssuesResponse> {
  const response = await fetch(
    `${apiBase(deploymentUrl)}/prd-jobs/${encodeURIComponent(jobId)}/issues`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  const data = (await response.json()) as PrdIssuesResponse;
  if (typeof data.markdown !== "string") {
    throw new Error("疑点清单接口返回了无效内容");
  }
  return data;
}

export function prdCleanDownloadUrl(
  deploymentUrl: string,
  jobId: string,
  format: "json" | "md" = "md"
): string {
  return `${apiBase(deploymentUrl)}/prd-jobs/${encodeURIComponent(
    jobId
  )}/clean-prd?format=${format}&download=1`;
}

export function prdIssuesDownloadUrl(
  deploymentUrl: string,
  jobId: string
): string {
  return `${apiBase(deploymentUrl)}/prd-jobs/${encodeURIComponent(
    jobId
  )}/issues?download=1`;
}

/** 把清洗成稿渲染为 Markdown 并存为当前会话可用文档（结构与 /documents/upload 一致）。 */
export async function promotePrdJobToDocument(
  deploymentUrl: string,
  jobId: string
): Promise<ActiveDocument> {
  const response = await fetch(
    `${apiBase(deploymentUrl)}/prd-jobs/${encodeURIComponent(
      jobId
    )}/promote-to-document`,
    { method: "POST" }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  const data = (await response.json()) as ActiveDocument & { success?: boolean };
  if (!data.document_id || !data.filename) {
    throw new Error("一键送去生成返回了无效文档信息");
  }
  return data;
}

export async function fetchSkillDetail(
  deploymentUrl: string,
  name: string
): Promise<SkillDetail> {
  const response = await fetch(
    `${apiBase(deploymentUrl)}/skills/${encodeURIComponent(name)}`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  return (await response.json()) as SkillDetail;
}

/* ---------- 运行与服务端诊断日志 ---------- */

export async function fetchRunLogs(
  deploymentUrl: string,
  options?: { status?: string; limit?: number }
): Promise<RunLogSummary[]> {
  const params = new URLSearchParams();
  if (options?.status) params.set("status", options.status);
  if (options?.limit) params.set("limit", String(options.limit));
  const qs = params.toString();
  const response = await fetch(
    `${apiBase(deploymentUrl)}/logs/runs${qs ? `?${qs}` : ""}`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  const data = (await response.json()) as { runs?: RunLogSummary[] };
  return Array.isArray(data.runs) ? data.runs : [];
}

export async function fetchRunLogDetail(
  deploymentUrl: string,
  runId: string,
  options?: { level?: string; query?: string }
): Promise<RunLogDetail> {
  const params = new URLSearchParams();
  if (options?.level) params.set("level", options.level);
  if (options?.query) params.set("q", options.query);
  const qs = params.toString();
  const response = await fetch(
    `${apiBase(deploymentUrl)}/logs/runs/${encodeURIComponent(runId)}${qs ? `?${qs}` : ""}`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  return (await response.json()) as RunLogDetail;
}

export function runLogDownloadUrl(deploymentUrl: string, runId: string): string {
  return `${apiBase(deploymentUrl)}/logs/runs/${encodeURIComponent(runId)}?download=1`;
}

export async function fetchServerLogs(
  deploymentUrl: string,
  options?: { level?: string; query?: string; limit?: number }
): Promise<RunLogEntry[]> {
  const params = new URLSearchParams();
  if (options?.level) params.set("level", options.level);
  if (options?.query) params.set("q", options.query);
  if (options?.limit) params.set("limit", String(options.limit));
  const qs = params.toString();
  const response = await fetch(
    `${apiBase(deploymentUrl)}/logs/server${qs ? `?${qs}` : ""}`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  const data = (await response.json()) as { entries?: RunLogEntry[] };
  return Array.isArray(data.entries) ? data.entries : [];
}

export function serverLogDownloadUrl(deploymentUrl: string): string {
  return `${apiBase(deploymentUrl)}/logs/server?download=1`;
}
