import { FileUp } from "lucide-react";
import { ModalDialog } from "../../components/ModalDialog";
import { StatusBadge } from "../../components/StatusBadge";
import { EmptyState, TabBar } from "../../components/ui";
import type { CompetitionDetailData } from "../../types";
import { DetailBriefTab } from "./DetailBriefTab";
import {
  DetailEvidenceTab,
  DetailHistoryTab,
} from "./DetailEvidenceHistoryTab";
import { DetailOverviewTab } from "./DetailOverviewTab";

export type DetailTab = "overview" | "brief" | "evidence" | "history";

interface CompetitionDetailModalProps {
  open: boolean;
  detail: CompetitionDetailData | null;
  loading: boolean;
  activeTab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onClose: () => void;
  onImportMaterials: () => void;
  onLaunchResearch: (competitionId: string, title: string) => void;
  onOpenProduce: () => void;
  onReEnqueue: (competitionId: string, redo: boolean) => void;
  onSaveDecision: (
    decision: "valid" | "needs_review" | "invalid",
    reason: string,
  ) => Promise<void>;
  onSaveEdit: (title: string, url: string) => Promise<void>;
  onOpenJob: (jobId: string) => void;
}

export function CompetitionDetailModal({
  open,
  detail,
  loading,
  activeTab,
  onTabChange,
  onClose,
  onImportMaterials,
  onLaunchResearch,
  onOpenProduce,
  onReEnqueue,
  onSaveDecision,
  onSaveEdit,
  onOpenJob,
}: CompetitionDetailModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={detail?.competition.title || "赛事详情"}
      subtitle={detail?.competition.url}
      size="xl"
    >
      {loading && !detail && (
        <EmptyState>正在读取赛事档案与证据…</EmptyState>
      )}
      {detail && (
        <>
          <div className="toolbar" style={{ marginBlockEnd: 10 }}>
            <div className="btn-group">
              {detail.queueItem && (
                <>
                  <StatusBadge value={detail.queueItem.state} />
                  <StatusBadge value={detail.queueItem.reviewStatus} />
                </>
              )}
            </div>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onImportMaterials}
              >
                <FileUp size={14} />
                导入补充资料 (materials)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  onLaunchResearch(
                    detail.competition.id,
                    detail.competition.title,
                  )
                }
              >
                单独研究 (research)
              </button>
              {detail.competition.brief && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onOpenProduce}
                >
                  手动制作 (produce)
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onReEnqueue(detail.competition.id, true)}
              >
                重新入队 (--redo)
              </button>
            </div>
          </div>

          <div style={{ marginBlockEnd: 16 }}>
            <TabBar
              ariaLabel="赛事详情视图"
              value={activeTab}
              onChange={onTabChange}
              items={[
                { id: "overview", label: "审核与编辑" },
                { id: "brief", label: "规则档案" },
                {
                  id: "evidence",
                  label: "已存证据",
                  count: detail.evidence.length,
                },
                {
                  id: "history",
                  label: "历史与任务",
                  count: detail.jobs.length,
                },
              ]}
            />
          </div>

          {activeTab === "overview" && (
            <DetailOverviewTab
              detail={detail}
              onSaveDecision={onSaveDecision}
              onSaveEdit={onSaveEdit}
            />
          )}

          {activeTab === "brief" && (
            <DetailBriefTab brief={detail.competition.brief} />
          )}

          {activeTab === "evidence" && (
            <DetailEvidenceTab evidence={detail.evidence} />
          )}

          {activeTab === "history" && (
            <DetailHistoryTab
              detail={detail}
              onOpenJob={(jobId) => {
                onClose();
                onOpenJob(jobId);
              }}
            />
          )}
        </>
      )}
    </ModalDialog>
  );
}
