const STATUS_META: Record<string, { label: string; tone: string }> = {
  // Queue & job states
  candidate: { label: "待审核", tone: "amber" },
  queued: { label: "等待处理", tone: "blue" },
  pending: { label: "等待执行", tone: "slate" },
  running: { label: "正在执行", tone: "cyan" },
  processing: { label: "处理中", tone: "cyan" },
  completed: { label: "流程结束", tone: "emerald" },
  failed: { label: "执行中断", tone: "rose" },
  paused: { label: "已暂停", tone: "amber" },
  stopped: { label: "已停止", tone: "slate" },

  // Review statuses
  unreviewed: { label: "未审核", tone: "slate" },
  valid: { label: "审核通过", tone: "emerald" },
  invalid: { label: "无效", tone: "rose" },
  needs_review: { label: "待人工确认", tone: "amber" },

  // Checks & deliverables
  passed: { label: "通过", tone: "emerald" },
  unverified: { label: "待人工核实", tone: "amber" },
  submission: { label: "投稿候选", tone: "emerald" },
  draft: { label: "历史草稿", tone: "slate" },
  supporting_material: { label: "参考材料", tone: "blue" },
  blocked: { label: "受阻", tone: "rose" },

  // Delivery statuses
  sent: { label: "已发送", tone: "emerald" },
  submitted: { label: "已提交", tone: "emerald" },
  preview: { label: "演练预览", tone: "blue" },
  dry_run: { label: "演练预览", tone: "blue" },
  ready_to_submit: { label: "已填表待确认", tone: "amber" },
  filled: { label: "已填表待确认", tone: "amber" },
  success: { label: "成功", tone: "emerald" },

  // Runtime modes
  bundled: { label: "已下载", tone: "emerald" },
  system: { label: "使用本机", tone: "emerald" },
  "needs-sdk": { label: "缺 SDK", tone: "amber" },
  missing: { label: "未下载", tone: "slate" },
};

export function StatusBadge({
  value,
  label,
}: {
  value: string;
  label?: string;
}) {
  const meta = STATUS_META[value] || { label: value, tone: "slate" };
  return (
    <span className={`badge badge-${meta.tone}`}>
      <span className="badge-dot" aria-hidden="true" />
      {label ?? meta.label}
    </span>
  );
}
