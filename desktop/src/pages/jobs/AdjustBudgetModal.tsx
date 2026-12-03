import { useEffect, useState, type FormEvent } from "react";
import { ModalDialog } from "../../components/ModalDialog";

interface AdjustBudgetModalProps {
  open: boolean;
  currentCalls: number;
  currentMaxCalls: number;
  onClose: () => void;
  onSave: (total: number) => Promise<void>;
}

export function AdjustBudgetModal({
  open,
  currentCalls,
  currentMaxCalls,
  onClose,
  onSave,
}: AdjustBudgetModalProps) {
  const [value, setValue] = useState(String(currentMaxCalls));

  useEffect(() => {
    if (open) {
      setValue(String(currentMaxCalls));
    }
  }, [open, currentMaxCalls]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSave(Number(value));
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="调整任务总预算"
      subtitle="新上限不能低于已消耗的模型调用次数，调整后不清零已用量。"
      size="sm"
    >
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="budget-input">
            新总预算单位（当前已用 {currentCalls}）
          </label>
          <input
            id="budget-input"
            type="number"
            required
            min={Math.max(1, currentCalls)}
            className="input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            保存预算
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
