import { useState, type FormEvent } from "react";
import { pickFiles } from "../../api/tauri";
import { ModalDialog } from "../../components/ModalDialog";

interface ProduceModalProps {
  open: boolean;
  competitionId: string | null;
  onClose: () => void;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function ProduceModal({
  open,
  competitionId,
  onClose,
  onLaunchCli,
  onNotify,
}: ProduceModalProps) {
  const [produceType, setProduceType] = useState<
    "auto" | "report" | "translation"
  >("auto");
  const [produceSource, setProduceSource] = useState("");
  const [produceFormat, setProduceFormat] = useState<"docx" | "md" | "txt">(
    "docx",
  );
  const [produceTargetLang, setProduceTargetLang] = useState("");
  const [produceInstructions, setProduceInstructions] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!competitionId || !produceSource.trim()) return;
    const args = [
      "produce",
      competitionId,
      "--source",
      produceSource.trim(),
      "--format",
      produceFormat,
    ];
    if (produceType !== "auto") args.push("--type", produceType);
    if (produceTargetLang.trim()) {
      args.push("--target", produceTargetLang.trim());
    }
    if (produceInstructions.trim()) {
      args.push("--instructions", produceInstructions.trim());
    }
    onClose();
    try {
      await onLaunchCli("手动制作作品 (produce)", args);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="手动制作翻译或报告作品 (produce)"
      subtitle="基于指定原文或素材文件运行手动制作图。"
      size="sm"
    >
      <form onSubmit={handleSubmit}>
        <div className="form-grid">
          <div className="field field-full">
            <label htmlFor="prod-source">原文 / 素材文件路径</label>
            <div className="btn-group" style={{ width: "100%" }}>
              <input
                id="prod-source"
                required
                className="input"
                style={{ flex: 1 }}
                value={produceSource}
                onChange={(e) => setProduceSource(e.target.value)}
                placeholder="选择本地文件…"
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  const files = await pickFiles({ multiple: false });
                  if (files[0]) setProduceSource(files[0]);
                }}
              >
                浏览
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="prod-type">作品类型</label>
            <select
              id="prod-type"
              className="select"
              value={produceType}
              onChange={(e) =>
                setProduceType(
                  e.target.value as "auto" | "report" | "translation",
                )
              }
            >
              <option value="auto">自动识别</option>
              <option value="report">报告 (report)</option>
              <option value="translation">翻译 (translation)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="prod-format">输出格式</label>
            <select
              id="prod-format"
              className="select"
              value={produceFormat}
              onChange={(e) =>
                setProduceFormat(e.target.value as "docx" | "md" | "txt")
              }
            >
              <option value="docx">DOCX</option>
              <option value="md">Markdown (.md)</option>
              <option value="txt">纯文本 (.txt)</option>
            </select>
          </div>
          <div className="field field-full">
            <label htmlFor="prod-target">翻译目标语言（仅翻译需要）</label>
            <input
              id="prod-target"
              className="input"
              value={produceTargetLang}
              onChange={(e) => setProduceTargetLang(e.target.value)}
              placeholder="例如：English / 简体中文"
            />
          </div>
          <div className="field field-full">
            <label htmlFor="prod-inst">撰写补充要求（可选）</label>
            <textarea
              id="prod-inst"
              className="textarea"
              value={produceInstructions}
              onChange={(e) => setProduceInstructions(e.target.value)}
            />
          </div>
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
            开始制作
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
