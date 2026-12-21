"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  CaseCategory,
  GeneratedTestCase,
  GeneratedTestPoint,
  Priority,
  TestStep,
} from "@/app/types/types";
import { CATEGORY_LABELS, type XmindNodeMeta } from "@/app/utils/xmindTransform";
import { cn } from "@/lib/utils";

const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];
const CATEGORIES = Object.keys(CATEGORY_LABELS) as CaseCategory[];

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function DetailList({ items, empty = "无" }: { items: string[]; empty?: string }) {
  if (items.length === 0) {
    return <p className="text-xs text-muted-foreground">{empty}</p>;
  }
  return (
    <ul className="list-inside list-disc space-y-1 text-xs leading-5 text-muted-foreground">
      {items.map((item, index) => (
        <li key={`${item}-${index}`}>{item}</li>
      ))}
    </ul>
  );
}

interface CaseFormState {
  title: string;
  point_id: string;
  priority: Priority;
  category: CaseCategory;
  preconditionsText: string;
  testDataText: string;
  assumptionsText: string;
  steps: TestStep[];
}

interface PointFormState {
  title: string;
  business_rule: string;
  scenario: string;
  source_excerpt: string;
}

function buildCaseForm(testCase: GeneratedTestCase): CaseFormState {
  const category = (
    testCase.category in CATEGORY_LABELS ? testCase.category : "positive"
  ) as CaseCategory;
  return {
    title: testCase.title,
    point_id: testCase.point_id,
    priority: testCase.priority,
    category,
    preconditionsText: testCase.preconditions.join("\n"),
    testDataText: testCase.test_data.join("\n"),
    assumptionsText: testCase.assumptions.join("\n"),
    steps:
      testCase.steps.length > 0
        ? testCase.steps.map((step) => ({ ...step }))
        : [{ action: "", expected_result: "" }],
  };
}

function buildPointForm(point: GeneratedTestPoint): PointFormState {
  return {
    title: point.title,
    business_rule: point.business_rule,
    scenario: point.scenario,
    source_excerpt: point.source_excerpt,
  };
}

export interface TestCaseDetailDrawerProps {
  selection: XmindNodeMeta;
  points: GeneratedTestPoint[];
  caseById: Map<string, GeneratedTestCase>;
  pointById: Map<string, GeneratedTestPoint>;
  caseCountByPoint: Map<string, number>;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onClose: () => void;
  onSaveCase: (
    caseId: string,
    patch: {
      point_id: string;
      title: string;
      priority: Priority;
      category: CaseCategory;
      preconditions: string[];
      test_data: string[];
      steps: TestStep[];
      assumptions: string[];
    }
  ) => void;
  onSavePoint: (
    pointId: string,
    patch: {
      title: string;
      business_rule: string;
      scenario: string;
      source_excerpt: string;
    }
  ) => void;
  onAddCaseUnderPoint: (pointId: string) => void;
  onDuplicateCase: (caseId: string) => void;
  onDeleteCase: (caseId: string) => void;
  onDeletePoint: (pointId: string) => void;
}

export function TestCaseDetailDrawer({
  selection,
  points,
  caseById,
  pointById,
  caseCountByPoint,
  editing,
  onEditingChange,
  onClose,
  onSaveCase,
  onSavePoint,
  onAddCaseUnderPoint,
  onDuplicateCase,
  onDeleteCase,
  onDeletePoint,
}: TestCaseDetailDrawerProps) {
  const testCase = selection.caseId
    ? caseById.get(selection.caseId)
    : undefined;
  const pointId = selection.pointId ?? testCase?.point_id;
  const point = pointId ? pointById.get(pointId) : undefined;

  const [caseForm, setCaseForm] = useState<CaseFormState | null>(() =>
    testCase ? buildCaseForm(testCase) : null
  );
  const [pointForm, setPointForm] = useState<PointFormState | null>(() =>
    !testCase && point ? buildPointForm(point) : null
  );
  const [confirmDeletePoint, setConfirmDeletePoint] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const entityKey = testCase
    ? `case:${testCase.id}`
    : point
      ? `point:${point.id}`
      : "";

  // 切换选中节点或进入编辑态时同步最新表单数据
  useEffect(() => {
    setConfirmDeletePoint(false);
    if (testCase) {
      setCaseForm(buildCaseForm(testCase));
      setPointForm(null);
    } else if (point) {
      setPointForm(buildPointForm(point));
      setCaseForm(null);
    } else {
      setCaseForm(null);
      setPointForm(null);
    }
  }, [entityKey, editing, testCase, point]);

  useEffect(() => {
    if (!editing) return;
    const frame = window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editing, entityKey]);

  if (!testCase && !point) return null;

  const linkedCaseCount = point ? (caseCountByPoint.get(point.id) ?? 0) : 0;

  const handleSubmitCase = (event: React.FormEvent) => {
    event.preventDefault();
    if (!testCase || !caseForm) return;
    const title = caseForm.title.trim();
    if (!title) {
      titleInputRef.current?.focus();
      return;
    }
    onSaveCase(testCase.id, {
      point_id: caseForm.point_id,
      title,
      priority: caseForm.priority,
      category: caseForm.category,
      preconditions: splitLines(caseForm.preconditionsText),
      test_data: splitLines(caseForm.testDataText),
      steps: caseForm.steps,
      assumptions: splitLines(caseForm.assumptionsText),
    });
    onEditingChange(false);
  };

  const handleSubmitPoint = (event: React.FormEvent) => {
    event.preventDefault();
    if (!point || !pointForm) return;
    const title = pointForm.title.trim();
    if (!title) {
      titleInputRef.current?.focus();
      return;
    }
    onSavePoint(point.id, {
      title,
      business_rule: pointForm.business_rule.trim() || point.business_rule,
      scenario: pointForm.scenario.trim() || point.scenario,
      source_excerpt: pointForm.source_excerpt.trim() || point.source_excerpt,
    });
    onEditingChange(false);
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    setCaseForm((prev) => {
      if (!prev) return prev;
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= prev.steps.length) return prev;
      const steps = [...prev.steps];
      const [moved] = steps.splice(index, 1);
      steps.splice(targetIdx, 0, moved);
      return { ...prev, steps };
    });
  };

  const removeStep = (index: number) => {
    setCaseForm((prev) => {
      if (!prev || prev.steps.length <= 1) return prev;
      return { ...prev, steps: prev.steps.filter((_, i) => i !== index) };
    });
  };

  const insertStep = () => {
    setCaseForm((prev) => {
      if (!prev || prev.steps.length >= 20) return prev;
      return {
        ...prev,
        steps: [...prev.steps, { action: "", expected_result: "" }],
      };
    });
  };

  return (
    <aside className="absolute bottom-12 right-3 top-3 z-20 flex w-[min(380px,calc(100%-24px))] flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xl">
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {testCase
              ? editing
                ? "编辑测试用例"
                : "测试用例详情"
              : editing
                ? "编辑测试点"
                : "测试点详情"}
          </p>
          <h4 className="mt-0.5 break-words text-sm font-semibold leading-5 text-foreground">
            {testCase
              ? `${testCase.id} ${testCase.title}`
              : `${point?.id} ${point?.title}`}
          </h4>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {!editing && (
            <>
              {!testCase && point && (
                <button
                  type="button"
                  title="在此测试点下补充用例"
                  onClick={() => onAddCaseUnderPoint(point.id)}
                  className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-primary hover:bg-primary/10"
                >
                  <Plus size={12} />
                  补用例
                </button>
              )}
              {testCase && (
                <button
                  type="button"
                  title="复制该用例"
                  aria-label="复制用例"
                  onClick={() => onDuplicateCase(testCase.id)}
                  className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Copy size={13} />
                </button>
              )}
              <button
                type="button"
                title="编辑"
                aria-label="编辑节点详情"
                onClick={() => onEditingChange(true)}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                title={testCase ? "删除用例" : "删除测试点"}
                aria-label={testCase ? "删除用例" : "删除测试点"}
                onClick={() => {
                  if (testCase) {
                    onDeleteCase(testCase.id);
                  } else if (point) {
                    if (linkedCaseCount > 0) {
                      setConfirmDeletePoint(true);
                    } else {
                      onDeletePoint(point.id);
                    }
                  }
                }}
                className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 size={13} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              onEditingChange(false);
              onClose();
            }}
            aria-label="关闭节点详情"
            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {confirmDeletePoint && point && !testCase && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-3 py-2 text-xs">
          <span className="text-destructive">
            将同时删除该测试点下 {linkedCaseCount} 条用例（支持撤销）
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setConfirmDeletePoint(false)}
              className="rounded border border-border bg-card px-2 py-0.5 text-[11px] text-foreground hover:bg-accent"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => onDeletePoint(point.id)}
              className="rounded bg-destructive px-2 py-0.5 text-[11px] font-medium text-destructive-foreground hover:opacity-90"
            >
              确认删除
            </button>
          </div>
        </div>
      )}

      {/* 用例编辑表单 */}
      {editing && testCase && caseForm ? (
        <form
          onSubmit={handleSubmitCase}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-foreground">
                用例标题 <span className="text-destructive">*</span>
              </label>
              <input
                ref={titleInputRef}
                type="text"
                required
                value={caseForm.title}
                onChange={(event) =>
                  setCaseForm({ ...caseForm, title: event.target.value })
                }
                placeholder="输入清晰的测试用例标题"
                className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-foreground">
                所属测试点
              </label>
              <select
                value={caseForm.point_id}
                onChange={(event) =>
                  setCaseForm({ ...caseForm, point_id: event.target.value })
                }
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
              >
                {points.map((item) => (
                  <option
                    key={item.id}
                    value={item.id}
                  >
                    {item.id} {item.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium text-foreground">
                  优先级
                </label>
                <div className="grid grid-cols-4 gap-1 rounded-md border border-border bg-background p-0.5">
                  {PRIORITIES.map((priority) => (
                    <button
                      key={priority}
                      type="button"
                      onClick={() => setCaseForm({ ...caseForm, priority })}
                      className={cn(
                        "h-6 rounded text-[11px] font-medium text-muted-foreground hover:text-foreground",
                        caseForm.priority === priority &&
                          "bg-primary text-primary-foreground hover:text-primary-foreground"
                      )}
                    >
                      {priority}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-foreground">
                  测试类型
                </label>
                <select
                  value={caseForm.category}
                  onChange={(event) =>
                    setCaseForm({
                      ...caseForm,
                      category: event.target.value as CaseCategory,
                    })
                  }
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
                >
                  {CATEGORIES.map((category) => (
                    <option
                      key={category}
                      value={category}
                    >
                      {CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-foreground">
                前置条件（每行一条）
              </label>
              <textarea
                rows={2}
                value={caseForm.preconditionsText}
                onChange={(event) =>
                  setCaseForm({
                    ...caseForm,
                    preconditionsText: event.target.value,
                  })
                }
                placeholder="例如：用户已登录且账户状态正常"
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs leading-5 text-foreground outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-foreground">
                测试数据（每行一条）
              </label>
              <textarea
                rows={2}
                value={caseForm.testDataText}
                onChange={(event) =>
                  setCaseForm({ ...caseForm, testDataText: event.target.value })
                }
                placeholder="例如：金额 = 0.01 / 手机号 = 13800138000"
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs leading-5 text-foreground outline-none focus:border-primary"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-medium text-foreground">
                  步骤与预期（{caseForm.steps.length}）
                </label>
                <button
                  type="button"
                  onClick={insertStep}
                  disabled={caseForm.steps.length >= 20}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-40"
                >
                  <Plus size={12} />
                  添加步骤
                </button>
              </div>
              <div className="space-y-2">
                {caseForm.steps.map((step, index) => (
                  <div
                    key={index}
                    className="space-y-1.5 rounded-md border border-border/80 bg-muted/20 p-2"
                  >
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="font-medium text-foreground">
                        步骤 {index + 1}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          title="上移"
                          disabled={index === 0}
                          onClick={() => moveStep(index, -1)}
                          className="flex h-5 w-5 items-center justify-center rounded hover:bg-accent disabled:opacity-30"
                        >
                          <ArrowUp size={11} />
                        </button>
                        <button
                          type="button"
                          title="下移"
                          disabled={index === caseForm.steps.length - 1}
                          onClick={() => moveStep(index, 1)}
                          className="flex h-5 w-5 items-center justify-center rounded hover:bg-accent disabled:opacity-30"
                        >
                          <ArrowDown size={11} />
                        </button>
                        <button
                          type="button"
                          title="删除步骤"
                          disabled={caseForm.steps.length <= 1}
                          onClick={() => removeStep(index)}
                          className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={step.action}
                      onChange={(event) => {
                        const value = event.target.value;
                        setCaseForm((prev) =>
                          prev
                            ? {
                                ...prev,
                                steps: prev.steps.map((s, i) =>
                                  i === index ? { ...s, action: value } : s
                                ),
                              }
                            : prev
                        );
                      }}
                      placeholder="操作步骤"
                      className="w-full resize-y rounded border border-border bg-background p-1.5 text-xs leading-5 text-foreground outline-none focus:border-primary"
                    />
                    <textarea
                      rows={2}
                      value={step.expected_result}
                      onChange={(event) => {
                        const value = event.target.value;
                        setCaseForm((prev) =>
                          prev
                            ? {
                                ...prev,
                                steps: prev.steps.map((s, i) =>
                                  i === index
                                    ? { ...s, expected_result: value }
                                    : s
                                ),
                              }
                            : prev
                        );
                      }}
                      placeholder="明确可观测的预期结果"
                      className="w-full resize-y rounded border border-border bg-background p-1.5 text-xs leading-5 text-foreground outline-none focus:border-primary"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-foreground">
                假设与待确认（每行一条）
              </label>
              <textarea
                rows={2}
                value={caseForm.assumptionsText}
                onChange={(event) =>
                  setCaseForm({
                    ...caseForm,
                    assumptionsText: event.target.value,
                  })
                }
                placeholder="可选，记录边界假设或需业务确认项"
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs leading-5 text-foreground outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-card px-3 py-2">
            <button
              type="button"
              onClick={() => onEditingChange(false)}
              className="h-7 rounded-md border border-border bg-card px-3 text-xs text-foreground hover:bg-accent"
            >
              取消
            </button>
            <button
              type="submit"
              className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              <Check size={13} />
              应用修改
            </button>
          </div>
        </form>
      ) : editing && !testCase && point && pointForm ? (
        /* 测试点编辑表单 */
        <form
          onSubmit={handleSubmitPoint}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-foreground">
                测试点标题 <span className="text-destructive">*</span>
              </label>
              <input
                ref={titleInputRef}
                type="text"
                required
                value={pointForm.title}
                onChange={(event) =>
                  setPointForm({ ...pointForm, title: event.target.value })
                }
                className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-foreground">
                业务规则
              </label>
              <textarea
                rows={3}
                value={pointForm.business_rule}
                onChange={(event) =>
                  setPointForm({
                    ...pointForm,
                    business_rule: event.target.value,
                  })
                }
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs leading-5 text-foreground outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-foreground">
                测试场景
              </label>
              <textarea
                rows={3}
                value={pointForm.scenario}
                onChange={(event) =>
                  setPointForm({ ...pointForm, scenario: event.target.value })
                }
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs leading-5 text-foreground outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-foreground">
                原文依据
              </label>
              <textarea
                rows={4}
                value={pointForm.source_excerpt}
                onChange={(event) =>
                  setPointForm({
                    ...pointForm,
                    source_excerpt: event.target.value,
                  })
                }
                className="w-full resize-y rounded-md border border-border bg-background p-2 text-xs leading-5 text-foreground outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-card px-3 py-2">
            <button
              type="button"
              onClick={() => onEditingChange(false)}
              className="h-7 rounded-md border border-border bg-card px-3 text-xs text-foreground hover:bg-accent"
            >
              取消
            </button>
            <button
              type="submit"
              className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              <Check size={13} />
              应用修改
            </button>
          </div>
        </form>
      ) : (
        /* 只读详情视图 */
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
          {testCase && (
            <>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                  {testCase.priority}
                </span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">
                  {CATEGORY_LABELS[testCase.category as CaseCategory] ??
                    testCase.category}
                </span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                  {testCase.point_id}
                </span>
              </div>
              <section>
                <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                  前置条件
                </h5>
                <DetailList items={testCase.preconditions} />
              </section>
              <section>
                <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                  测试数据
                </h5>
                <DetailList items={testCase.test_data} />
              </section>
              <section>
                <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                  步骤与预期
                </h5>
                <div className="space-y-2">
                  {testCase.steps.map((step, index) => (
                    <div
                      key={`${step.action}-${index}`}
                      className="rounded-md border border-border/70 p-2 text-xs leading-5"
                    >
                      <p className="text-foreground">
                        <span className="font-medium">步骤 {index + 1}：</span>
                        {step.action}
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        <span className="font-medium text-foreground">预期：</span>
                        {step.expected_result}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                  假设与待确认
                </h5>
                <DetailList items={testCase.assumptions} />
              </section>
            </>
          )}
          {point && (
            <section>
              <h5 className="mb-1.5 text-xs font-semibold text-foreground">
                所属测试点 · {point.id}
              </h5>
              {!testCase && (
                <div className="mb-3 space-y-2 text-xs leading-5">
                  <p>
                    <span className="font-medium text-foreground">业务规则：</span>
                    <span className="text-muted-foreground">
                      {point.business_rule}
                    </span>
                  </p>
                  <p>
                    <span className="font-medium text-foreground">测试场景：</span>
                    <span className="text-muted-foreground">{point.scenario}</span>
                  </p>
                </div>
              )}
              <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-2.5 text-xs leading-5 text-muted-foreground">
                <span className="font-medium text-foreground">原文依据：</span>
                {point.source_excerpt}
              </p>
            </section>
          )}
        </div>
      )}
    </aside>
  );
}
