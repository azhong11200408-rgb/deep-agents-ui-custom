import type {
  CaseCategory,
  GeneratedTestCase,
  Priority,
  TestSuite,
} from "@/app/types/types";

export type XmindGroupBy = "point" | "priority" | "category";
export type XmindExpandLevel = 1 | 2 | 3 | 4;

export interface XmindNodeMeta {
  nodeType: "root" | "point" | "group" | "case" | "step" | "expected" | "questions";
  caseId?: string;
  pointId?: string;
  stepIndex?: number;
  questionIndex?: number;
  groupKind?: "priority" | "category";
  groupValue?: string;
}

export interface XmindTag {
  text: string;
  style: {
    fill: string;
    color: string;
  };
}

export interface XmindTreeNode {
  id: string;
  data: {
    text: string;
    expand: boolean;
    tag?: XmindTag[];
    meta: XmindNodeMeta;
  };
  children: XmindTreeNode[];
}

export const CATEGORY_LABELS: Record<CaseCategory, string> = {
  positive: "正向",
  negative: "反向",
  boundary: "边界",
  permission: "权限",
  exception: "异常",
  state_transition: "状态转换",
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  P0: "P0 阻断",
  P1: "P1 高",
  P2: "P2 中",
  P3: "P3 低",
};

const PRIORITY_TAG_STYLE: Record<Priority, { fill: string; color: string }> = {
  P0: { fill: "#dc2626", color: "#ffffff" },
  P1: { fill: "#d97706", color: "#ffffff" },
  P2: { fill: "#0284c7", color: "#ffffff" },
  P3: { fill: "#64748b", color: "#ffffff" },
};

const CATEGORY_TAG_STYLE: Record<CaseCategory, { fill: string; color: string }> = {
  positive: { fill: "#059669", color: "#ffffff" },
  negative: { fill: "#e11d48", color: "#ffffff" },
  boundary: { fill: "#2563eb", color: "#ffffff" },
  permission: { fill: "#7c3aed", color: "#ffffff" },
  exception: { fill: "#c2410c", color: "#ffffff" },
  state_transition: { fill: "#0891b2", color: "#ffffff" },
};

function categoryOf(testCase: GeneratedTestCase): CaseCategory {
  return testCase.category in CATEGORY_LABELS
    ? (testCase.category as CaseCategory)
    : "positive";
}

function node(
  id: string,
  text: string,
  depth: number,
  expandLevel: XmindExpandLevel,
  meta: XmindNodeMeta,
  children: XmindTreeNode[] = [],
  extra: { tag?: XmindTag[] } = {}
): XmindTreeNode {
  return {
    id,
    data: {
      text,
      expand: depth < expandLevel,
      meta,
      ...extra,
    },
    children,
  };
}

function caseNode(
  testCase: GeneratedTestCase,
  depth: number,
  expandLevel: XmindExpandLevel
): XmindTreeNode {
  const category = categoryOf(testCase);
  const steps = testCase.steps.map((step, index) =>
    node(
      `step:${testCase.id}:${index}`,
      `步骤 ${index + 1}：${step.action}`,
      depth + 1,
      expandLevel,
      {
        nodeType: "step",
        caseId: testCase.id,
        pointId: testCase.point_id,
        stepIndex: index,
      },
      [
        node(
          `exp:${testCase.id}:${index}`,
          `预期：${step.expected_result}`,
          depth + 2,
          expandLevel,
          {
            nodeType: "expected",
            caseId: testCase.id,
            pointId: testCase.point_id,
            stepIndex: index,
          }
        ),
      ]
    )
  );
  return node(
    `case:${testCase.id}`,
    `${testCase.id} ${testCase.title}`,
    depth,
    expandLevel,
    {
      nodeType: "case",
      caseId: testCase.id,
      pointId: testCase.point_id,
    },
    steps,
    {
      tag: [
        { text: testCase.priority, style: PRIORITY_TAG_STYLE[testCase.priority] },
        { text: CATEGORY_LABELS[category], style: CATEGORY_TAG_STYLE[category] },
      ],
    }
  );
}

export function buildXmindTree(
  suite: TestSuite,
  filteredCases: GeneratedTestCase[],
  {
    groupBy,
    expandLevel,
    includeQuestions,
    showEmptyPoints = false,
  }: {
    groupBy: XmindGroupBy;
    expandLevel: XmindExpandLevel;
    includeQuestions: boolean;
    /** 无筛选条件时保留尚未挂用例的测试点，方便新建测试点后继续补充用例 */
    showEmptyPoints?: boolean;
  }
): XmindTreeNode {
  const branches: XmindTreeNode[] = [];

  if (groupBy === "point") {
    // O(P + C) 单趟分组索引，替代原 O(P × C) 嵌套 filter
    const casesByPoint = new Map<string, GeneratedTestCase[]>();
    for (let i = 0; i < filteredCases.length; i++) {
      const testCase = filteredCases[i];
      const bucket = casesByPoint.get(testCase.point_id);
      if (bucket) {
        bucket.push(testCase);
      } else {
        casesByPoint.set(testCase.point_id, [testCase]);
      }
    }
    for (let i = 0; i < suite.points.length; i++) {
      const point = suite.points[i];
      const cases = casesByPoint.get(point.id) ?? [];
      if (cases.length === 0 && !showEmptyPoints) continue;
      branches.push(
        node(
          `point:${point.id}`,
          `${point.id} ${point.title}`,
          1,
          expandLevel,
          { nodeType: "point", pointId: point.id },
          cases.map((testCase) => caseNode(testCase, 2, expandLevel))
        )
      );
    }
  } else if (groupBy === "priority") {
    const casesByPriority = new Map<Priority, GeneratedTestCase[]>();
    for (let i = 0; i < filteredCases.length; i++) {
      const testCase = filteredCases[i];
      const bucket = casesByPriority.get(testCase.priority);
      if (bucket) {
        bucket.push(testCase);
      } else {
        casesByPriority.set(testCase.priority, [testCase]);
      }
    }
    (["P0", "P1", "P2", "P3"] as Priority[]).forEach((priority) => {
      const cases = casesByPriority.get(priority);
      if (!cases || cases.length === 0) return;
      branches.push(
        node(
          `group:priority:${priority}`,
          `${PRIORITY_LABELS[priority]}（${cases.length}）`,
          1,
          expandLevel,
          { nodeType: "group", groupKind: "priority", groupValue: priority },
          cases.map((testCase) => caseNode(testCase, 2, expandLevel)),
          {
            tag: [
              { text: priority, style: PRIORITY_TAG_STYLE[priority] },
            ],
          }
        )
      );
    });
  } else {
    const casesByCategory = new Map<CaseCategory, GeneratedTestCase[]>();
    for (let i = 0; i < filteredCases.length; i++) {
      const testCase = filteredCases[i];
      const cat = categoryOf(testCase);
      const bucket = casesByCategory.get(cat);
      if (bucket) {
        bucket.push(testCase);
      } else {
        casesByCategory.set(cat, [testCase]);
      }
    }
    (Object.keys(CATEGORY_LABELS) as CaseCategory[]).forEach((category) => {
      const cases = casesByCategory.get(category);
      if (!cases || cases.length === 0) return;
      branches.push(
        node(
          `group:category:${category}`,
          `${CATEGORY_LABELS[category]}（${cases.length}）`,
          1,
          expandLevel,
          { nodeType: "group", groupKind: "category", groupValue: category },
          cases.map((testCase) => caseNode(testCase, 2, expandLevel)),
          {
            tag: [
              {
                text: CATEGORY_LABELS[category],
                style: CATEGORY_TAG_STYLE[category],
              },
            ],
          }
        )
      );
    });
  }

  if (includeQuestions && suite.open_questions.length > 0) {
    branches.push(
      node(
        "group:questions",
        `⚠ 待澄清问题（${suite.open_questions.length}）`,
        1,
        expandLevel,
        { nodeType: "questions" },
        suite.open_questions.map((question, index) =>
          node(`question:${index}`, question, 2, expandLevel, {
            nodeType: "questions",
            questionIndex: index,
          })
        )
      )
    );
  }

  return node(
    `root:${suite.suite_id}`,
    `${suite.title} - 测试套件`,
    0,
    expandLevel,
    { nodeType: "root" },
    branches
  );
}
