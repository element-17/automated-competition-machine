import type { FormEvent } from "react";
import { Save } from "lucide-react";
import type { ExecutionSettings, QualitySettings } from "../../types";

interface ExecutionSectionProps {
  execution: ExecutionSettings;
  maxCalls: number;
  quality: QualitySettings;
  onChangeExecution: (next: ExecutionSettings) => void;
  onChangeMaxCalls: (value: number) => void;
  onChangeQuality: (next: QualitySettings) => void;
  onSave: (e: FormEvent) => void;
}

export function ExecutionSection({
  execution,
  maxCalls,
  quality,
  onChangeExecution,
  onChangeMaxCalls,
  onChangeQuality,
  onSave,
}: ExecutionSectionProps) {
  return (
    <form className="panel" onSubmit={onSave}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">长任务预算、超时与冲奖质量控制</h2>
          <p className="panel-subtitle">
            单次模型调用总时限上限 = 单次超时 × 尝试次数（当前{" "}
            <strong>
              {execution.requestTimeoutSeconds * execution.requestAttempts} 秒
            </strong>
            ）。
          </p>
        </div>
        <button type="submit" className="btn btn-primary btn-sm">
          <Save size={14} />
          保存参数
        </button>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="ex-calls">新任务默认预算单位 (maxCalls)</label>
          <input
            id="ex-calls"
            type="number"
            min={1}
            className="input"
            value={maxCalls}
            onChange={(e) => onChangeMaxCalls(Number(e.target.value) || 80)}
          />
        </div>
        <div className="field">
          <label htmlFor="ex-prod">单项制作与验收最多轮数 (1–8)</label>
          <input
            id="ex-prod"
            type="number"
            min={1}
            max={8}
            className="input"
            value={execution.productionRounds}
            onChange={(e) =>
              onChangeExecution({
                ...execution,
                productionRounds: Number(e.target.value) || 4,
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ex-plan">规划修正最多轮数 (1–5)</label>
          <input
            id="ex-plan"
            type="number"
            min={1}
            max={5}
            className="input"
            value={execution.plannerRounds}
            onChange={(e) =>
              onChangeExecution({
                ...execution,
                plannerRounds: Number(e.target.value) || 3,
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ex-res">研究追查最多轮数 (1–6)</label>
          <input
            id="ex-res"
            type="number"
            min={1}
            max={6}
            className="input"
            value={execution.researchRounds}
            onChange={(e) =>
              onChangeExecution({
                ...execution,
                researchRounds: Number(e.target.value) || 3,
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ex-timeout">单次模型请求超时秒数 (30–1800)</label>
          <input
            id="ex-timeout"
            type="number"
            min={30}
            max={1800}
            className="input"
            value={execution.requestTimeoutSeconds}
            onChange={(e) =>
              onChangeExecution({
                ...execution,
                requestTimeoutSeconds: Number(e.target.value) || 300,
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ex-attempts">单次调用最多尝试次数 (1–5)</label>
          <input
            id="ex-attempts"
            type="number"
            min={1}
            max={5}
            className="input"
            value={execution.requestAttempts}
            onChange={(e) =>
              onChangeExecution({
                ...execution,
                requestAttempts: Number(e.target.value) || 3,
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ex-tokens">最大输出 Token 上限 (1024–200000)</label>
          <input
            id="ex-tokens"
            type="number"
            min={1024}
            max={200000}
            className="input"
            value={execution.maxOutputTokens}
            onChange={(e) =>
              onChangeExecution({
                ...execution,
                maxOutputTokens: Number(e.target.value) || 32000,
              })
            }
          />
        </div>
      </div>

      <hr
        style={{
          border: 0,
          borderTop: "1px solid var(--line)",
          margin: "20px 0",
        }}
      />

      <h3 className="panel-title" style={{ marginBlockEnd: 12 }}>
        冲奖质量体系参数 (quality)
      </h3>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="q-min">评委打分卡最低冲奖分 (50–98)</label>
          <input
            id="q-min"
            type="number"
            min={50}
            max={98}
            className="input"
            value={quality.minScore}
            onChange={(e) =>
              onChangeQuality({
                ...quality,
                minScore: Number(e.target.value) || 82,
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="q-polish">定向冲奖精修轮数 (0–3)</label>
          <input
            id="q-polish"
            type="number"
            min={0}
            max={3}
            className="input"
            value={quality.polishRounds}
            onChange={(e) =>
              onChangeQuality({
                ...quality,
                polishRounds: Number(e.target.value) || 0,
              })
            }
          />
        </div>
        <div className="field field-full">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={quality.rubricScoring}
              onChange={(e) =>
                onChangeQuality({
                  ...quality,
                  rubricScoring: e.target.checked,
                })
              }
            />
            <span>启用两级评委打分卡与低分维度定向精修</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={quality.simulation}
              onChange={(e) =>
                onChangeQuality({ ...quality, simulation: e.target.checked })
              }
            />
            <span>启用数值仿真沙箱校验定量指标</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={quality.interactiveGates}
              onChange={(e) =>
                onChangeQuality({
                  ...quality,
                  interactiveGates: e.target.checked,
                })
              }
            />
            <span>默认启用人机协同确认卡点 (interactiveGates)</span>
          </label>
        </div>
      </div>
    </form>
  );
}
