import type {
  CaseCategory,
  GeneratedTestCase,
  GeneratedTestPoint,
  Priority,
  TestStep,
  TestSuite,
} from "@/app/types/types";
import type { XmindNodeMeta } from "@/app/utils/xmindTransform";

function nextSequentialId(prefix: string, existingIds: Iterable<string>): string {
  const used = new Set<string>();
  let maxNum = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, "i");
  for (const id of existingIds) {
    used.add(id);
    const match = pattern.exec(id.trim());
    if (match) {
      const value = Number.parseInt(match[1], 10);
      if (Number.isFinite(value) && value > maxNum) {
        maxNum = value;
      }
    }
  }
  let candidateNum = maxNum + 1;
  let candidate = `${prefix}-${String(candidateNum).padStart(3, "0")}`;
  while (used.has(candidate)) {
    candidateNum += 1;
    candidate = `${prefix}-${String(candidateNum).padStart(3, "0")}`;
  }
  return candidate;
}

export function nextPointId(points: GeneratedTestPoint[]): string {
  return nextSequentialId(
    "TP",
    points.map((point) => point.id)
  );
}

export function nextCaseId(cases: GeneratedTestCase[]): string {
  return nextSequentialId(
    "TC",
    cases.map((item) => item.id)
  );
}

function normalizeStringList(items: string[], fallback?: string[]): string[] {
  const cleaned = items
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (cleaned.length === 0 && fallback) {
    return [...fallback];
  }
  return cleaned;
}

function normalizeSteps(steps: TestStep[]): TestStep[] {
  const cleaned = steps
    .map((step) => ({
      action: step.action.trim(),
      expected_result: step.expected_result.trim(),
    }))
    .filter((step) => step.action.length > 0 || step.expected_result.length > 0)
    .map((step) => ({
      action: step.action || "执行测试操作",
      expected_result: step.expected_result || "验证预期结果",
    }));
  if (cleaned.length === 0) {
    return [{ action: "执行测试操作", expected_result: "验证预期结果" }];
  }
  return cleaned;
}

export function addTestPoint(
  suite: TestSuite,
  options?: {
    afterPointId?: string;
    title?: string;
    business_rule?: string;
    scenario?: string;
    source_excerpt?: string;
  }
): { suite: TestSuite; point: GeneratedTestPoint } {
  const id = nextPointId(suite.points);
  const point: GeneratedTestPoint = {
    id,
    title: options?.title?.trim() || "新建测试点",
    business_rule: options?.business_rule?.trim() || "手动补充测试规则",
    scenario: options?.scenario?.trim() || "手动补充测试场景",
    source_excerpt: options?.source_excerpt?.trim() || "手动补充",
    source_chunk: 1,
  };
  const points = [...suite.points];
  if (options?.afterPointId) {
    const idx = points.findIndex((item) => item.id === options.afterPointId);
    if (idx >= 0) {
      points.splice(idx + 1, 0, point);
    } else {
      points.push(point);
    }
  } else {
    points.push(point);
  }
  return {
    suite: { ...suite, points },
    point,
  };
}

export function updateTestPoint(
  suite: TestSuite,
  pointId: string,
  patch: Partial<
    Pick<
      GeneratedTestPoint,
      "title" | "business_rule" | "scenario" | "source_excerpt"
    >
  >
): TestSuite {
  let changed = false;
  const points = suite.points.map((point) => {
    if (point.id !== pointId) return point;
    const next: GeneratedTestPoint = {
      ...point,
      title: patch.title !== undefined ? patch.title.trim() || point.title : point.title,
      business_rule:
        patch.business_rule !== undefined
          ? patch.business_rule.trim() || point.business_rule
          : point.business_rule,
      scenario:
        patch.scenario !== undefined
          ? patch.scenario.trim() || point.scenario
          : point.scenario,
      source_excerpt:
        patch.source_excerpt !== undefined
          ? patch.source_excerpt.trim() || point.source_excerpt
          : point.source_excerpt,
    };
    if (
      next.title !== point.title ||
      next.business_rule !== point.business_rule ||
      next.scenario !== point.scenario ||
      next.source_excerpt !== point.source_excerpt
    ) {
      changed = true;
    }
    return next;
  });
  return changed ? { ...suite, points } : suite;
}

export function deleteTestPoint(suite: TestSuite, pointId: string): TestSuite {
  const points = suite.points.filter((point) => point.id !== pointId);
  if (points.length === suite.points.length) return suite;
  const cases = suite.cases.filter((item) => item.point_id !== pointId);
  return { ...suite, points, cases };
}

export function addTestCase(
  suite: TestSuite,
  options?: {
    pointId?: string;
    afterCaseId?: string;
    title?: string;
    priority?: Priority;
    category?: CaseCategory;
  }
): { suite: TestSuite; testCase: GeneratedTestCase; createdPointId?: string } {
  let workingSuite = suite;
  let targetPointId = options?.pointId;
  let createdPointId: string | undefined;

  if (
    !targetPointId ||
    !workingSuite.points.some((point) => point.id === targetPointId)
  ) {
    if (workingSuite.points.length > 0) {
      targetPointId = workingSuite.points[0].id;
    } else {
      const created = addTestPoint(workingSuite, { title: "补充测试点" });
      workingSuite = created.suite;
      targetPointId = created.point.id;
      createdPointId = created.point.id;
    }
  }

  const id = nextCaseId(workingSuite.cases);
  const testCase: GeneratedTestCase = {
    id,
    point_id: targetPointId,
    title: options?.title?.trim() || "新建测试用例",
    priority: options?.priority ?? "P1",
    category: options?.category ?? "positive",
    preconditions: ["无"],
    test_data: [],
    steps: [
      {
        action: "输入测试步骤操作",
        expected_result: "验证明确的预期结果",
      },
    ],
    assumptions: [],
  };

  const cases = [...workingSuite.cases];
  if (options?.afterCaseId) {
    const idx = cases.findIndex((item) => item.id === options.afterCaseId);
    if (idx >= 0) {
      cases.splice(idx + 1, 0, testCase);
    } else {
      cases.push(testCase);
    }
  } else {
    // 尽量插到同一测试点最后一条用例之后，保证列表与导出顺序一致
    let lastSamePointIdx = -1;
    for (let i = cases.length - 1; i >= 0; i--) {
      if (cases[i].point_id === targetPointId) {
        lastSamePointIdx = i;
        break;
      }
    }
    if (lastSamePointIdx >= 0) {
      cases.splice(lastSamePointIdx + 1, 0, testCase);
    } else {
      cases.push(testCase);
    }
  }

  return {
    suite: { ...workingSuite, cases },
    testCase,
    createdPointId,
  };
}

export function duplicateTestCase(
  suite: TestSuite,
  sourceCaseId: string
): { suite: TestSuite; testCase: GeneratedTestCase } | null {
  const index = suite.cases.findIndex((item) => item.id === sourceCaseId);
  if (index < 0) return null;
  const source = suite.cases[index];
  const id = nextCaseId(suite.cases);
  const testCase: GeneratedTestCase = {
    ...source,
    id,
    title: `${source.title}（副本）`,
    preconditions: [...source.preconditions],
    test_data: [...source.test_data],
    steps: source.steps.map((step) => ({ ...step })),
    assumptions: [...source.assumptions],
  };
  const cases = [...suite.cases];
  cases.splice(index + 1, 0, testCase);
  return {
    suite: { ...suite, cases },
    testCase,
  };
}

export function updateTestCase(
  suite: TestSuite,
  caseId: string,
  patch: Partial<
    Pick<
      GeneratedTestCase,
      | "point_id"
      | "title"
      | "priority"
      | "category"
      | "preconditions"
      | "test_data"
      | "steps"
      | "assumptions"
    >
  >
): TestSuite {
  let changed = false;
  const cases = suite.cases.map((item) => {
    if (item.id !== caseId) return item;
    const nextPointId =
      patch.point_id && suite.points.some((p) => p.id === patch.point_id)
        ? patch.point_id
        : item.point_id;
    const next: GeneratedTestCase = {
      ...item,
      point_id: nextPointId,
      title: patch.title !== undefined ? patch.title.trim() || item.title : item.title,
      priority: patch.priority ?? item.priority,
      category: patch.category ?? item.category,
      preconditions:
        patch.preconditions !== undefined
          ? normalizeStringList(patch.preconditions, ["无"])
          : item.preconditions,
      test_data:
        patch.test_data !== undefined
          ? normalizeStringList(patch.test_data)
          : item.test_data,
      steps:
        patch.steps !== undefined ? normalizeSteps(patch.steps) : item.steps,
      assumptions:
        patch.assumptions !== undefined
          ? normalizeStringList(patch.assumptions)
          : item.assumptions,
    };
    changed = true;
    return next;
  });
  return changed ? { ...suite, cases } : suite;
}

export function deleteTestCase(suite: TestSuite, caseId: string): TestSuite {
  const cases = suite.cases.filter((item) => item.id !== caseId);
  if (cases.length === suite.cases.length) return suite;
  return { ...suite, cases };
}

export function addCaseStep(
  suite: TestSuite,
  caseId: string,
  afterStepIndex?: number
): { suite: TestSuite; stepIndex: number } | null {
  const target = suite.cases.find((item) => item.id === caseId);
  if (!target) return null;
  if (target.steps.length >= 20) return null;
  const newStep: TestStep = {
    action: "输入测试步骤操作",
    expected_result: "验证明确的预期结果",
  };
  const steps = [...target.steps];
  const insertAt =
    afterStepIndex !== undefined && afterStepIndex >= 0 && afterStepIndex < steps.length
      ? afterStepIndex + 1
      : steps.length;
  steps.splice(insertAt, 0, newStep);
  return {
    suite: updateTestCase(suite, caseId, { steps }),
    stepIndex: insertAt,
  };
}

export function updateCaseStep(
  suite: TestSuite,
  caseId: string,
  stepIndex: number,
  patch: Partial<TestStep>
): TestSuite {
  const target = suite.cases.find((item) => item.id === caseId);
  if (!target || stepIndex < 0 || stepIndex >= target.steps.length) {
    return suite;
  }
  const steps = target.steps.map((step, idx) =>
    idx !== stepIndex
      ? step
      : {
          action:
            patch.action !== undefined
              ? patch.action.trim() || step.action
              : step.action,
          expected_result:
            patch.expected_result !== undefined
              ? patch.expected_result.trim() || step.expected_result
              : step.expected_result,
        }
  );
  return updateTestCase(suite, caseId, { steps });
}

export function deleteCaseStep(
  suite: TestSuite,
  caseId: string,
  stepIndex: number
): TestSuite | null {
  const target = suite.cases.find((item) => item.id === caseId);
  if (!target || target.steps.length <= 1) return null;
  if (stepIndex < 0 || stepIndex >= target.steps.length) return null;
  const steps = target.steps.filter((_, idx) => idx !== stepIndex);
  return updateTestCase(suite, caseId, { steps });
}

export function addOpenQuestion(
  suite: TestSuite,
  text = "补充待澄清需求问题",
  afterIndex?: number
): { suite: TestSuite; questionIndex: number } {
  const questions = [...suite.open_questions];
  const insertAt =
    afterIndex !== undefined && afterIndex >= 0 && afterIndex < questions.length
      ? afterIndex + 1
      : questions.length;
  questions.splice(insertAt, 0, text.trim() || "补充待澄清需求问题");
  return {
    suite: { ...suite, open_questions: questions },
    questionIndex: insertAt,
  };
}

export function updateOpenQuestion(
  suite: TestSuite,
  index: number,
  text: string
): TestSuite {
  const cleaned = text.trim();
  if (!cleaned || index < 0 || index >= suite.open_questions.length) {
    return suite;
  }
  if (suite.open_questions[index] === cleaned) return suite;
  const questions = [...suite.open_questions];
  questions[index] = cleaned;
  return { ...suite, open_questions: questions };
}

export function deleteOpenQuestion(suite: TestSuite, index: number): TestSuite {
  if (index < 0 || index >= suite.open_questions.length) return suite;
  const questions = suite.open_questions.filter((_, idx) => idx !== index);
  return { ...suite, open_questions: questions };
}

/** 是否支持双击原位编辑文字 */
export function isInlineEditableNode(meta: XmindNodeMeta): boolean {
  if (meta.nodeType === "group") return false;
  if (meta.nodeType === "questions" && meta.questionIndex === undefined) {
    return false;
  }
  return true;
}

/** 获取双击行内编辑时的纯文本（自动剥离 ID / 步骤 / 预期前缀，编辑体验更自然） */
export function getEditableNodeText(
  suite: TestSuite,
  meta: XmindNodeMeta
): string | null {
  switch (meta.nodeType) {
    case "root":
      return suite.title;
    case "point": {
      const point = suite.points.find((item) => item.id === meta.pointId);
      return point ? point.title : null;
    }
    case "case": {
      const testCase = suite.cases.find((item) => item.id === meta.caseId);
      return testCase ? testCase.title : null;
    }
    case "step": {
      const testCase = suite.cases.find((item) => item.id === meta.caseId);
      if (!testCase || meta.stepIndex === undefined) return null;
      return testCase.steps[meta.stepIndex]?.action ?? null;
    }
    case "expected": {
      const testCase = suite.cases.find((item) => item.id === meta.caseId);
      if (!testCase || meta.stepIndex === undefined) return null;
      return testCase.steps[meta.stepIndex]?.expected_result ?? null;
    }
    case "questions": {
      if (meta.questionIndex === undefined) return null;
      return suite.open_questions[meta.questionIndex] ?? null;
    }
    default:
      return null;
  }
}

/** 应用行内双击编辑后的文本 */
export function applyInlineNodeEdit(
  suite: TestSuite,
  meta: XmindNodeMeta,
  rawText: string
): TestSuite {
  const value = rawText.trim();
  if (!value) return suite;
  switch (meta.nodeType) {
    case "root":
      return value === suite.title ? suite : { ...suite, title: value };
    case "point":
      if (!meta.pointId) return suite;
      return updateTestPoint(suite, meta.pointId, { title: value });
    case "case":
      if (!meta.caseId) return suite;
      return updateTestCase(suite, meta.caseId, { title: value });
    case "step":
      if (!meta.caseId || meta.stepIndex === undefined) return suite;
      return updateCaseStep(suite, meta.caseId, meta.stepIndex, {
        action: value,
      });
    case "expected":
      if (!meta.caseId || meta.stepIndex === undefined) return suite;
      return updateCaseStep(suite, meta.caseId, meta.stepIndex, {
        expected_result: value,
      });
    case "questions":
      if (meta.questionIndex === undefined) return suite;
      return updateOpenQuestion(suite, meta.questionIndex, value);
    default:
      return suite;
  }
}

export function buildUpdatePayload(suite: TestSuite) {
  return {
    title: suite.title,
    points: suite.points,
    cases: suite.cases,
    open_questions: suite.open_questions,
  };
}
