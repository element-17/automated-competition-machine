import { useCallback, useEffect, useState } from "react";
import { bridgeCall } from "../api/tauri";
import { EmptyState, TabBar } from "../components/ui";
import type { JobDetailData, RecentJob } from "../types";
import { AdjustBudgetModal } from "./jobs/AdjustBudgetModal";
import { JobDeliverablesTab } from "./jobs/JobDeliverablesTab";
import { JobEvidenceTab } from "./jobs/JobEvidenceTab";
import { JobHeaderPanel } from "./jobs/JobHeaderPanel";
import { JobRequirementsTab } from "./jobs/JobRequirementsTab";
import { JobRoundsTab } from "./jobs/JobRoundsTab";
import { JobsMasterList } from "./jobs/JobsMasterList";

interface JobsPageProps {
  initialJobId?: string | null;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onPreviewFile: (path: string) => void;
  onDeliverJob: (jobId: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type InspectorTab = "deliverables" | "requirements" | "rounds" | "evidence";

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

  const handleSaveBudget = async (total: number) => {
    if (!selectedJobId) return;
    try {
      await bridgeCall("job_budget", { id: selectedJobId, total });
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
      <div className="split-pane">
        <JobsMasterList
          jobs={jobs}
          selectedJobId={selectedJobId}
          loading={loadingList || loadingDetail}
          onSelect={setSelectedJobId}
          onRefresh={() => {
            loadJobs();
            if (selectedJobId) loadDetail(selectedJobId);
          }}
        />

        <div style={{ minWidth: 0 }}>
          {!selectedJobId && (
            <EmptyState>请从左侧选择一个任务查看验收报告与产物。</EmptyState>
          )}
          {selectedJobId && loadingDetail && !detail && (
            <EmptyState>正在读取任务验收清单与每轮产物…</EmptyState>
          )}
          {detail && (
            <>
              <JobHeaderPanel
                detail={detail}
                onControl={handleControl}
                onResume={handleResume}
                onOpenBudget={() => setBudgetOpen(true)}
                onDeliverJob={onDeliverJob}
                onNotify={onNotify}
              />

              <div style={{ marginBlockEnd: 14 }}>
                <TabBar
                  ariaLabel="任务验收维度"
                  value={tab}
                  onChange={setTab}
                  items={[
                    {
                      id: "deliverables",
                      label: "交付物",
                      count: detail.view.deliverables.length,
                    },
                    {
                      id: "requirements",
                      label: "规则实测",
                      count: detail.view.requirements.length,
                    },
                    {
                      id: "rounds",
                      label: "逐轮与截图",
                      count: detail.view.rounds.length,
                    },
                    { id: "evidence", label: "选题与恢复" },
                  ]}
                />
              </div>

              {tab === "deliverables" && (
                <JobDeliverablesTab
                  detail={detail}
                  onPreviewFile={onPreviewFile}
                  onNotify={onNotify}
                />
              )}
              {tab === "requirements" && (
                <JobRequirementsTab requirements={detail.view.requirements} />
              )}
              {tab === "rounds" && (
                <JobRoundsTab
                  rounds={detail.view.rounds}
                  onPreviewFile={onPreviewFile}
                />
              )}
              {tab === "evidence" && <JobEvidenceTab detail={detail} />}
            </>
          )}
        </div>
      </div>

      <AdjustBudgetModal
        open={budgetOpen}
        currentCalls={detail?.job.calls ?? 0}
        currentMaxCalls={detail?.job.maxCalls ?? 1}
        onClose={() => setBudgetOpen(false)}
        onSave={handleSaveBudget}
      />
    </div>
  );
}
