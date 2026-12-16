import type {
  CaseCategory,
  GeneratedTestCase,
  GeneratedTestPoint,
  Priority,
  TestSuite,
} from "@/app/types/types";

export type XmindGroupBy = "point" | "priority" | "category";
export type XmindExpandLevel = 1 | 2 | 3 | 4;

export interface XmindNodeMeta {
  nodeType: "root" | "point" | "group" | "case" | "step" | "expected" | "questions";
  caseId?: string;
  pointId?: string;
}

export interface XmindTag {
  text: string;
  style: {
    fill: string;
    color: string;
  };
}

export interface XmindTreeNode {
  data: {
    text: string;
    expand: boolean;
    tag?: XmindTag[];
    meta: XmindNodeMeta;
    note?: string;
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
  text: string,
  depth: number,
  expandLevel: XmindExpandLevel,
  meta: XmindNodeMeta,
  children: XmindTreeNode[] = [],
  extra: { tag?: XmindTag[]; note?: string } = {}
): XmindTreeNode {
  return {
    data: {
      text,
      // Build collapsed nodes directly instead of rendering everything first.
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
      `步骤 ${index + 1}：${step.action}`,
      depth + 1,
      expandLevel,
      {
        nodeType: "step",
        caseId: testCase.id,
        pointId: testCase.point_id,
      },
      [
        node(
          `预期：${step.expected_result}`,
          depth + 2,
          expandLevel,
          {
            nodeType: "expected",
            caseId: testCase.id,
            pointId: testCase.point_id,
          }
        ),
      ]
    )
  );
  return node(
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
      note: [
        `前置条件：${testCase.preconditions.join("；")}`,
        `测试数据：${testCase.test_data.join("；") || "无"}`,
        `假设与待确认：${testCase.assumptions.join("；") || "无"}`,
      ].join("\n"),
    }
  );
}

function pointNote(point: GeneratedTestPoint): string {
  return [
    `业务规则：${point.business_rule}`,
    `测试场景：${point.scenario}`,
    `原文依据：${point.source_excerpt}`,
  ].join("\n");
}

export function buildXmindTree(
  suite: TestSuite,
  filteredCases: GeneratedTestCase[],
  {
    groupBy,
    expandLevel,
    includeQuestions,
  }: {
    groupBy: XmindGroupBy;
    expandLevel: XmindExpandLevel;
    includeQuestions: boolean;
  }
): XmindTreeNode {
  const branches: XmindTreeNode[] = [];

  if (groupBy === "point") {
    suite.points.forEach((point) => {
      const cases = filteredCases.filter(
        (testCase) => testCase.point_id === point.id
      );
      if (cases.length === 0) return;
      branches.push(
        node(
          `${point.id} ${point.title}`,
          1,
          expandLevel,
          { nodeType: "point", pointId: point.id },
          cases.map((testCase) => caseNode(testCase, 2, expandLevel)),
          { note: pointNote(point) }
        )
      );
    });
  } else if (groupBy === "priority") {
    (["P0", "P1", "P2", "P3"] as Priority[]).forEach((priority) => {
      const cases = filteredCases.filter(
        (testCase) => testCase.priority === priority
      );
      if (cases.length === 0) return;
      branches.push(
        node(
          `${PRIORITY_LABELS[priority]}（${cases.length}）`,
          1,
          expandLevel,
          { nodeType: "group" },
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
    (Object.keys(CATEGORY_LABELS) as CaseCategory[]).forEach((category) => {
      const cases = filteredCases.filter(
        (testCase) => categoryOf(testCase) === category
      );
      if (cases.length === 0) return;
      branches.push(
        node(
          `${CATEGORY_LABELS[category]}（${cases.length}）`,
          1,
          expandLevel,
          { nodeType: "group" },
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
        `⚠ 待澄清问题（${suite.open_questions.length}）`,
        1,
        expandLevel,
        { nodeType: "questions" },
        suite.open_questions.map((question) =>
          node(question, 2, expandLevel, { nodeType: "questions" })
        )
      )
    );
  }

  return node(
    `${suite.title} - 测试套件`,
    0,
    expandLevel,
    { nodeType: "root" },
    branches
  );
}
