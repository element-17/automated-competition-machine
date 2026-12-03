import { useCallback, useEffect, useState } from "react";
import {
  Coins,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  Send,
  Square,
} from "lucide-react";
import { bridgeCall, openPathInShell } from "../api/tauri";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import type { JobDetailData, RecentJob } from "../types";
import { JobInspectorTabs, type InspectorTab } from "./jobs/JobInspectorTabs";

interface JobsPageProps {
  initialJobId?: string | null;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onPreviewFile: (path: string) => void;
  onDeliverJob: (jobId: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

export function JobsPage({
  initialJobId,
  onLaunchCli,
  onPreviewFile,
  onDeliverJob,
  onNotify,
  refreshSignal,
}: JobsPageProps) {
  const [jobs, setJobs] = useState<RecentJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(
    initialJobId || null,
  );
  const [detail, setDetail] = useState<JobDetailData | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [tab, setTab] = useState<InspectorTab>("deliverables");

  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetValue, setBudgetValue] = useState("");

  useEffect(() => {
    if (initialJobId) {
      setSelectedJobId(initialJobId);
    }
  }, [initialJobId]);

  const loadJobs = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await bridgeCall<{ jobs: RecentJob[] }>("jobs_list", {
        limit: 80,
      });
      setJobs(res.jobs || []);
      if (!selectedJobId && res.jobs?.length) {
        setSelectedJobId(res.jobs[0]!.id);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoadingList(false);
    }
  }, [onNotify, selectedJobId]);

  const loadDetail = useCallback(
    async (id: string) => {
      setLoadingDetail(true);
      try {
        const res = await bridgeCall<JobDetailData>("job_detail", { id });
        setDetail(res);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : String(err), "error");
      } finally {
        setLoadingDetail(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    loadJobs();
  }, [loadJobs, refreshSignal]);

  useEffect(() => {
    if (selectedJobId) {
      loadDetail(selectedJobId);
    }
  }, [selectedJobId, loadDetail, refreshSignal]);

  const handleControl = async (action: "job_pause" | "job_stop") => {
    if (!selectedJobId) return;
    try {
      await bridgeCall(action, { id: selectedJobId });
      onNotify(
        action === "job_pause"
          ? "已提交暂停请求，将在当前调用保存后的安全边界生效"
          : "已提交停止请求，已有产物将保留",
        "success",
      );
      await Promise.all([loadJobs(), loadDetail(selectedJobId)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJobId) return;
    try {
      await bridgeCall("job_budget", {
        id: selectedJobId,
        total: Number(budgetValue),
      });
      setBudgetOpen(false);
      onNotify("任务预算上限已更新", "success");
      await Promise.all([loadJobs(), loadDetail(selectedJobId)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleResume = async () => {
    if (!selectedJobId) return;
    try {
      await onLaunchCli(`恢复任务 ${selectedJobId.slice(0, 8)}`, [
        "resume",
        selectedJobId,
      ]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="muted-text">
          流程结束不等于作品满足全部赛事要求，请在交付前逐项复核实测验收与人工待核实清单。
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            loadJobs();
            if (selectedJobId) loadDetail(selectedJobId);
          }}
          disabled={loadingList || loadingDetail}
        >
          <RefreshCw size={14} />
          刷新任务视图
        </button>
      </div>

      <div className="split-pane">
        <aside
          className="list-stack scroller"
          style={{ maxHeight: "calc(100vh - 200px)", overflowY: "auto" }}
        >
          {jobs.length === 0 ? (
            <div className="empty-state">暂无任务记录。</div>
          ) : (
            jobs.map((job) => {
              const pct = Math.min(
                100,
                Math.round((job.calls / Math.max(1, job.maxCalls)) * 100),
              );
              return (
                <button
                  key={job.id}
                  type="button"
                  className={`list-card ${
                    selectedJobId === job.id ? "is-selected" : ""
                  }`}
                  onClick={() => setSelectedJobId(job.id)}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                      alignItems: "center",
                    }}
                  >
                    <StatusBadge value={job.state} />
                    <span className="muted-text tabular" style={{ fontSize: 11.5 }}>
                      {job.updatedAt.slice(5, 16).replace("T", " ")}
                    </span>
                  </div>
                  <div className="cell-title">{job.competitionTitle}</div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 11.5,
                      color: "var(--text-muted)",
                    }}
                  >
                    <span>
                      {job.kind} · {job.id.slice(0, 8)}
                    </span>
                    <span className="tabular">
                      预算 {job.calls}/{job.maxCalls}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                </button>
              );
            })
          )}
        </aside>

        <div style={{ minWidth: 0 }}>
          {!selectedJobId && (
            <div className="empty-state">请从左侧选择一个任务查看验收报告与产物。</div>
          )}
          {selectedJobId && loadingDetail && !detail && (
            <div className="empty-state">正在读取任务验收清单与每轮产物…</div>
          )}
          {detail && (
            <>
              <div className="panel">
                <div className="panel-header">
                  <div style={{ minWidth: 0 }}>
                    <div className="btn-group" style={{ marginBlockEnd: 4 }}>
                      <StatusBadge value={detail.job.state} />
                      <span className="chip mono">{detail.job.id}</span>
                      <span className="chip">{detail.job.kind}</span>
                    </div>
                    <h2 className="panel-title">{detail.competition.title}</h2>
                  </div>

                  <div className="btn-group">
                    {!["completed", "stopped"].includes(detail.job.state) && (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleControl("job_pause")}
                        >
                          <Pause size={14} />
                          暂停
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleControl("job_stop")}
                        >
                          <Square size={14} />
                          停止
                        </button>
                      </>
                    )}
                    {["paused", "failed", "pending"].includes(detail.job.state) && (
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        onClick={handleResume}
                      >
                        <Play size={14} />
                        恢复继续
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setBudgetValue(String(detail.job.maxCalls));
                        setBudgetOpen(true);
                      }}
                    >
                      <Coins size={14} />
                      调整预算
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onDeliverJob(detail.job.id)}
                    >
                      <Send size={14} />
                      交付作品
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        openPathInShell(detail.view.folder).catch((e) =>
                          onNotify(
                            e instanceof Error ? e.message : String(e),
                            "error",
                          ),
                        )
                      }
                    >
                      <FolderOpen size={14} />
                      打开目录
                    </button>
                  </div>
                </div>

                {detail.control && (
                  <div className="alert alert-warn">
                    待生效控制指令：<strong>{detail.control.action}</strong>（提交于{" "}
                    {detail.control.requestedAt.slice(0, 19).replace("T", " ")}）
                  </div>
                )}

                {detail.job.error && (
                  <div className="alert alert-danger">
                    <strong>任务中断原因：</strong>
                    {detail.job.error}
                  </div>
                )}

                {detail.view.progress && (
                  <div className="alert alert-info">
                    <strong>最近进度记录：</strong>
                    {detail.view.progress.stage} · {detail.view.progress.action}
                    {detail.view.progress.round !== undefined
                      ? ` | 第 ${detail.view.progress.round}/${detail.view.progress.maxRounds ?? "?"} 轮`
                      : ""}
                    {detail.view.progress.elapsedSeconds !== undefined
                      ? ` | 已耗时 ${detail.view.progress.elapsedSeconds}s`
                      : ""}
                    <span className="muted-text" style={{ marginInlineStart: 8 }}>
                      ({detail.view.progress.at.slice(0, 19).replace("T", " ")})
                    </span>
                  </div>
                )}

                <div className="kpi-grid" style={{ marginBlockEnd: 0 }}>
                  <div className="kpi-card">
                    <span className="kpi-label">预算消耗</span>
                    <span className="kpi-value tabular" style={{ fontSize: 20 }}>
                      {detail.job.calls} / {detail.job.maxCalls}
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">投稿候选 / 交付物</span>
                    <span className="kpi-value tabular" style={{ fontSize: 20 }}>
                      {detail.view.quality.passed} / {detail.view.quality.deliverables}
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">规则检查</span>
                    <span className="kpi-value tabular" style={{ fontSize: 20 }}>
                      <span style={{ color: "var(--emerald)" }}>
                        {detail.view.quality.passedChecks}
                      </span>{" "}
                      /{" "}
                      <span style={{ color: "var(--rose)" }}>
                        {detail.view.quality.failedChecks}
                      </span>{" "}
                      /{" "}
                      <span style={{ color: "var(--amber)" }}>
                        {detail.view.quality.unverifiedChecks}
                      </span>
                    </span>
                    <span className="kpi-meta">通过 / 失败 / 待人工核实</span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">逐轮返工</span>
                    <span className="kpi-value tabular" style={{ fontSize: 20 }}>
                      {detail.view.quality.savedAttempts} 轮
                    </span>
                    <span className="kpi-meta">
                      其中返工 {detail.view.quality.reworkAttempts} 次
                    </span>
                  </div>
                  <div className="kpi-card">
                    <span className="kpi-label">模型调用统计</span>
                    <span className="kpi-value tabular" style={{ fontSize: 20 }}>
                      {detail.view.modelMetrics
                        ? `${detail.view.modelMetrics.calls} 次`
                        : "未知"}
                    </span>
                    <span className="kpi-meta">
                      {detail.view.modelMetrics
                        ? `耗时 ${(detail.view.modelMetrics.durationMs / 1000).toFixed(1)}s`
                        : "尚无 model-calls.jsonl"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="tablist" role="tablist" aria-label="任务验收维度">
                <button
                  type="button"
                  role="tab"
                  className="tab-btn"
                  aria-selected={tab === "deliverables"}
                  onClick={() => setTab("deliverables")}
                >
                  交付物与文件 ({detail.view.deliverables.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  className="tab-btn"
                  aria-selected={tab === "requirements"}
                  onClick={() => setTab("requirements")}
                >
                  规则实测检查 ({detail.view.requirements.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  className="tab-btn"
                  aria-selected={tab === "rounds"}
                  onClick={() => setTab("rounds")}
                >
                  每轮产物与视觉/浏览器报告 ({detail.view.rounds.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  className="tab-btn"
                  aria-selected={tab === "evidence"}
                  onClick={() => setTab("evidence")}
                >
                  选题 / 查重 / 恢复记录
                </button>
              </div>

              <JobInspectorTabs
                tab={tab}
                detail={detail}
                onPreviewFile={onPreviewFile}
                onNotify={onNotify}
              />
            </>
          )}
        </div>
      </div>

      <ModalDialog
        open={budgetOpen}
        onClose={() => setBudgetOpen(false)}
        title="调整任务总预算"
        subtitle="新上限不能低于已消耗的模型调用次数，调整后不清零已用量。"
        size="sm"
      >
        <form onSubmit={handleSaveBudget}>
          <div className="field">
            <label htmlFor="budget-input">
              新总预算单位（当前已用 {detail?.job.calls ?? 0}）
            </label>
            <input
              id="budget-input"
              type="number"
              required
              min={Math.max(1, detail?.job.calls ?? 1)}
              className="input"
              value={budgetValue}
              onChange={(e) => setBudgetValue(e.target.value)}
            />
          </div>
          <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setBudgetOpen(false)}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              保存预算
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
