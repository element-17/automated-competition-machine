import { EmptyState, KvItem } from "../../components/ui";
import type { CompetitionDetailData } from "../../types";

interface DetailBriefTabProps {
  brief: CompetitionDetailData["competition"]["brief"];
}

export function DetailBriefTab({ brief }: DetailBriefTabProps) {
  if (!brief) {
    return (
      <EmptyState>
        尚未完成赛事规则提取。可点击上方「单独研究 (research)」或在队列审核通过后启动制作。
      </EmptyState>
    );
  }

  return (
    <div>
      <div className="panel">
        <div className="kv-grid">
          <KvItem label="届次" value={brief.edition || "未注明"} />
          <KvItem label="截止时间" value={brief.deadline || "未注明"} />
          <KvItem
            label="是否需自主选题"
            value={
              brief.requires_idea === null || brief.requires_idea === undefined
                ? "待确认"
                : brief.requires_idea
                  ? "需要自主选题"
                  : "官方指定赛题/材料"
            }
          />
          <KvItem label="参赛资格" value={brief.eligibility || "—"} />
          <KvItem
            label="AI 使用规定"
            value={brief.ai_rules || "公告未明确提及"}
          />
          <KvItem label="评分要点" value={brief.scoring || "—"} />
        </div>
      </div>

      {brief.deliverables && brief.deliverables.length > 0 && (
        <div className="panel">
          <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
            官方交付物要求
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>交付物类型</th>
                  <th>格式</th>
                  <th>数量 / 限制</th>
                  <th>命名与提交方式</th>
                </tr>
              </thead>
              <tbody>
                {brief.deliverables.map((d, idx) => (
                  <tr key={idx}>
                    <td className="cell-title">{d.type}</td>
                    <td>{(d.formats || []).join(" / ") || "未明确"}</td>
                    <td>
                      <div>{d.quantity || "—"}</div>
                      <div className="cell-sub">
                        {(d.limits || []).join("；")}
                      </div>
                    </td>
                    <td>
                      <div>{d.naming || "—"}</div>
                      <div className="cell-sub">{d.submission || ""}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {brief.research?.benchmark && (
        <div className="panel">
          <h3 className="panel-title" style={{ marginBlockEnd: 10 }}>
            往届标杆解构与评委偏好
          </h3>
          <div className="grid-2">
            <div>
              <div className="kv-label">获奖共性模式</div>
              <ul>
                {(brief.research.benchmark.winning_patterns || []).map(
                  (x, i) => (
                    <li key={i}>{x}</li>
                  ),
                )}
              </ul>
            </div>
            <div>
              <div className="kv-label">饱和雷同题材（规避）</div>
              <ul>
                {(brief.research.benchmark.overused_topics || []).map(
                  (x, i) => (
                    <li key={i}>{x}</li>
                  ),
                )}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
