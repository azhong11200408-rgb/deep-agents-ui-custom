import type { ActiveDocument, TestSuite } from "@/app/types/types";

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

export async function fetchTestSuite(
  deploymentUrl: string,
  suiteId: string
): Promise<TestSuite> {
  const response = await fetch(
    `${apiBase(deploymentUrl)}/test-suites/${encodeURIComponent(suiteId)}`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(await errorMessage(response));
  }
  return (await response.json()) as TestSuite;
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
