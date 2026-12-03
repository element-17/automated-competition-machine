import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { ModalDialog } from "../../components/ModalDialog";

interface RunPipelineModalProps {
  open: boolean;
  mode: "work" | "auto";
  defaultBudget: number;
  defaultInteractiveGates: boolean;
  onClose: () => void;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function RunPipelineModal({
  open,
  mode,
  defaultBudget,
  defaultInteractiveGates,
  onClose,
  onLaunchCli,
  onNotify,
}: RunPipelineModalProps) {
  const [workLimit, setWorkLimit] = useState("3");
  const [workBudget, setWorkBudget] = useState(String(defaultBudget));
  const [workQuery, setWorkQuery] = useState("");
  const [interactiveGates, setInteractiveGates] = useState(defaultInteractiveGates);

  useEffect(() => {
    if (open) {
      setWorkBudget(String(defaultBudget));
      setInteractiveGates(defaultInteractiveGates);
    }
  }, [open, defaultBudget, defaultInteractiveGates]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const limit = Math.max(1, Number(workLimit) || 3);
    const budget = Math.max(1, Number(workBudget) || defaultBudget || 80);
    const args =
      mode === "work"
        ? ["work", "--limit", String(limit), "--budget", String(budget)]
        : ["auto", "--limit", String(limit), "--budget", String(budget)];
    if (mode === "auto" && workQuery.trim()) {
      args.push("--query", workQuery.trim());
    }
    if (interactiveGates) args.push("--interactive-gates");
    onClose();
    try {
      await onLaunchCli(
        mode === "work"
          ? `处理队列 (${limit} 场)`
          : `全自动流水线 (${limit} 场)`,
        args,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={mode === "work" ? "启动队列制作 (work)" : "全自动流水线 (auto)"}
      size="sm"
    >
      <form onSubmit={handleSubmit}>
        <div className="form-grid">
          {mode === "auto" && (
            <div className="field field-full">
              <label htmlFor="auto-query">搜索方向（留空自动轮换）</label>
              <input
                id="auto-query"
                className="input"
                value={workQuery}
                onChange={(e) => setWorkQuery(e.target.value)}
                placeholder="大学生 人工智能 创新大赛"
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="work-limit">最多处理赛事数</label>
            <input
              id="work-limit"
              type="number"
              min={1}
              max={30}
              required
              className="input"
              value={workLimit}
              onChange={(e) => setWorkLimit(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="work-budget">单场预算单位</label>
            <input
              id="work-budget"
              type="number"
              min={1}
              max={500}
              required
              className="input"
              value={workBudget}
              onChange={(e) => setWorkBudget(e.target.value)}
            />
          </div>
          <div className="field field-full">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={interactiveGates}
                onChange={(e) => setInteractiveGates(e.target.checked)}
              />
              <span>启用人机协同卡点 (--interactive-gates)</span>
            </label>
          </div>
        </div>
        <div className="modal-actions-row" style={{ marginBlockStart: 18 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            <Play size={14} strokeWidth={1.5} />
            立即启动
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
