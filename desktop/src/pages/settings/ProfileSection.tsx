import type { FormEvent } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { EmptyState } from "../../components/ui";
import type { TeamMember, UserProfile } from "../../types";

interface ProfileSectionProps {
  profile: UserProfile;
  onChange: (next: UserProfile) => void;
  onSave: (e: FormEvent) => void;
}

const PROFILE_FIELDS = [
  ["school", "学校", "例如：东北师范大学"],
  ["college", "学院", "例如：信息科学与技术学院"],
  ["major", "专业", "例如：计算机科学与技术"],
  ["identity", "身份 / 学历", "例如：本科生"],
  ["grade", "年级（可选）", "例如：2024级"],
  ["className", "班级（可选）", "例如：计科2班"],
  ["name", "队长 / 作者姓名", ""],
  ["studentId", "学号", ""],
  ["idNumber", "身份证号（报名表必填时用，可选）", ""],
  ["phone", "联系电话", ""],
  ["email", "常用邮箱", ""],
  ["qq", "QQ（可选）", ""],
  ["teamName", "团队名称", ""],
  ["advisor", "指导教师姓名", ""],
  ["advisorPhone", "指导教师电话（可选）", ""],
  ["advisorEmail", "指导教师邮箱（可选）", ""],
  ["advisorDepartment", "指导教师院系（可选）", ""],
  ["advisorTitle", "指导教师职称（可选）", ""],
] as const;

export function ProfileSection({
  profile,
  onChange,
  onSave,
}: ProfileSectionProps) {
  const members: TeamMember[] = profile.members || [];

  const updateMember = (idx: number, patch: Partial<TeamMember>) => {
    const next = [...members];
    next[idx] = { ...next[idx], ...patch };
    onChange({ ...profile, members: next });
  };

  const addMember = () => {
    onChange({
      ...profile,
      members: [...members, { name: "", studentId: "", major: "", phone: "" }],
    });
  };

  const removeMember = (idx: number) => {
    onChange({
      ...profile,
      members: members.filter((_, i) => i !== idx),
    });
  };

  return (
    <form className="panel" onSubmit={onSave}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">参赛个人、导师与团队资料</h2>
          <p className="panel-subtitle">
            填写的资料会自动注入作品规划、正文写作、报名表模板填充及交付文件名解析，避免留下【待补充】。
          </p>
        </div>
        <button type="submit" className="btn btn-primary btn-sm">
          <Save size={14} />
          保存资料
        </button>
      </div>

      <div className="form-grid">
        {PROFILE_FIELDS.map(([key, label, placeholder]) => (
          <div key={key} className="field">
            <label htmlFor={`prof-${key}`}>{label}</label>
            <input
              id={`prof-${key}`}
              type={key.toLowerCase().includes("email") ? "email" : "text"}
              className="input"
              value={profile[key] || ""}
              placeholder={placeholder}
              onChange={(e) => onChange({ ...profile, [key]: e.target.value })}
            />
          </div>
        ))}
      </div>

      <div style={{ marginBlockStart: 22 }}>
        <div className="panel-header" style={{ marginBlockEnd: 10 }}>
          <h3 className="panel-title">队员列表 ({members.length} 人)</h3>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={addMember}
          >
            <Plus size={13} />
            添加队员
          </button>
        </div>

        {members.length === 0 ? (
          <EmptyState style={{ padding: 18 }}>
            暂无其他队员；如参加团队赛可点击上方「添加队员」。
          </EmptyState>
        ) : (
          <div className="list-stack">
            {members.map((m, idx) => (
              <div
                key={idx}
                className="panel"
                style={{ marginBlockEnd: 0, padding: "12px 14px" }}
              >
                <div className="form-grid">
                  <div className="field">
                    <label>队员 #{idx + 1} 姓名</label>
                    <input
                      className="input"
                      value={m.name || ""}
                      onChange={(e) =>
                        updateMember(idx, { name: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>学号</label>
                    <input
                      className="input"
                      value={m.studentId || ""}
                      onChange={(e) =>
                        updateMember(idx, { studentId: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>专业</label>
                    <input
                      className="input"
                      value={m.major || ""}
                      onChange={(e) =>
                        updateMember(idx, { major: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>电话</label>
                    <input
                      className="input"
                      value={m.phone || ""}
                      onChange={(e) =>
                        updateMember(idx, { phone: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>身份证号（可选）</label>
                    <input
                      className="input"
                      value={m.idNumber || ""}
                      onChange={(e) =>
                        updateMember(idx, { idNumber: e.target.value })
                      }
                    />
                  </div>
                  <div className="field" style={{ justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-xs"
                      onClick={() => removeMember(idx)}
                    >
                      <Trash2 size={13} />
                      移除队员
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </form>
  );
}
