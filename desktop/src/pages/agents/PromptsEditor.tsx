import { RotateCcw } from "lucide-react";
import { StatusBadge } from "../../components/StatusBadge";
import { Panel } from "../../components/ui";
import type { PromptInfo } from "../../types";

interface PromptsEditorProps {
  prompts: PromptInfo[];
  selectedAgent: string;
  draft: string;
  onSelectAgent: (agent: string) => void;
  onDraftChange: (text: string) => void;
  onSave: (reset?: boolean) => Promise<void>;
}

export function PromptsEditor({
  prompts,
  selectedAgent,
  draft,
  onSelectAgent,
  onDraftChange,
  onSave,
}: PromptsEditorProps) {
  const activePromptInfo = prompts.find((p) => p.agent === selectedAgent);

  return (
    <div className="split-pane">
      <aside className="list-stack">
        {prompts.map((p) => (
          <button
            key={p.agent}
            type="button"
            className={`list-card ${
              selectedAgent === p.agent ? "is-selected" : ""
            }`}
            onClick={() => onSelectAgent(p.agent)}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <strong>{p.label}</strong>
              <StatusBadge
                value={p.custom ? "valid" : "pending"}
                label={p.custom ? "已自定义" : "内置默认"}
              />
            </div>
            <span className="cell-sub mono">{p.agent}</span>
          </button>
        ))}
      </aside>

      <Panel
        flushBottom
        title={`${activePromptInfo?.label || ""} 系统提示词`}
        subtitle="防注入约束由系统代码强制附加，不会被这里的自定义提示词覆盖。"
        actions={
          <div className="btn-group">
            {activePromptInfo?.custom && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onSave(true)}
              >
                <RotateCcw size={14} />
                恢复默认
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onSave(false)}
            >
              保存提示词
            </button>
          </div>
        }
      >
        <textarea
          className="textarea mono"
          style={{ minHeight: 380 }}
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
        />
      </Panel>
    </div>
  );
}
