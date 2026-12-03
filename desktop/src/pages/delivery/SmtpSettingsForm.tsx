import { useState, type FormEvent } from "react";
import { StatusBadge } from "../../components/StatusBadge";
import { PasswordInput } from "../../components/ui";
import type { DeliverySettings } from "../../types";

interface SmtpSettingsFormProps {
  deliveryCfg: DeliverySettings;
  hasSmtpPass: boolean;
  onChange: (next: DeliverySettings) => void;
  onSave: (smtpPassword?: string) => Promise<void>;
}

export function SmtpSettingsForm({
  deliveryCfg,
  hasSmtpPass,
  onChange,
  onSave,
}: SmtpSettingsFormProps) {
  const [smtpPassword, setSmtpPassword] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSave(smtpPassword.trim() || undefined);
    setSmtpPassword("");
  };

  return (
    <form className="panel" style={{ maxWidth: 760 }} onSubmit={handleSubmit}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">发件邮箱 (SMTP) 与默认交付策略</h2>
          <p className="panel-subtitle">
            授权码/密码只会安全写入核心项目的 .env 文件，绝不会明文写入
            config.json。
          </p>
        </div>
        <StatusBadge
          value={hasSmtpPass ? "passed" : "unverified"}
          label={hasSmtpPass ? "授权码已配置" : "未配置授权码"}
        />
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="smtp-host">SMTP 服务器地址</label>
          <input
            id="smtp-host"
            className="input"
            value={deliveryCfg.email.host || ""}
            onChange={(e) =>
              onChange({
                ...deliveryCfg,
                email: { ...deliveryCfg.email, host: e.target.value },
              })
            }
            placeholder="smtp.qq.com / smtp.163.com"
          />
        </div>
        <div className="field">
          <label htmlFor="smtp-port">SMTP 端口</label>
          <input
            id="smtp-port"
            type="number"
            min={1}
            max={65535}
            className="input"
            value={deliveryCfg.email.port}
            onChange={(e) => {
              const port = Number(e.target.value) || 465;
              onChange({
                ...deliveryCfg,
                email: {
                  ...deliveryCfg.email,
                  port,
                  secure: port === 465,
                },
              });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="smtp-user">发件邮箱账号</label>
          <input
            id="smtp-user"
            type="email"
            className="input"
            value={deliveryCfg.email.user || ""}
            onChange={(e) =>
              onChange({
                ...deliveryCfg,
                email: { ...deliveryCfg.email, user: e.target.value },
              })
            }
            placeholder="you@example.com"
          />
        </div>
        <div className="field">
          <label htmlFor="smtp-from">发件人显示地址（留空同账号）</label>
          <input
            id="smtp-from"
            className="input"
            value={deliveryCfg.email.from || ""}
            onChange={(e) =>
              onChange({
                ...deliveryCfg,
                email: { ...deliveryCfg.email, from: e.target.value },
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="smtp-pass">
            SMTP 授权码 / 密码（留空保持现有值不变）
          </label>
          <PasswordInput
            id="smtp-pass"
            mono={false}
            value={smtpPassword}
            onChange={setSmtpPassword}
            placeholder={
              hasSmtpPass ? "••••••••（已配置，留空不修改）" : "输入授权码"
            }
            showLabel="显示授权码"
            hideLabel="隐藏授权码"
          />
        </div>
        <div className="field">
          <label htmlFor="smtp-maxmb">附件上限 (MB)</label>
          <input
            id="smtp-maxmb"
            type="number"
            min={1}
            max={100}
            className="input"
            value={deliveryCfg.email.maxAttachmentMb}
            onChange={(e) =>
              onChange({
                ...deliveryCfg,
                email: {
                  ...deliveryCfg.email,
                  maxAttachmentMb: Number(e.target.value) || 25,
                },
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="del-default-ch">默认交付通道</label>
          <select
            id="del-default-ch"
            className="select"
            value={deliveryCfg.defaultChannel}
            onChange={(e) =>
              onChange({
                ...deliveryCfg,
                defaultChannel: e.target.value as "auto" | "email" | "browser",
              })
            }
          >
            <option value="auto">自动识别 (auto)</option>
            <option value="email">优先邮箱 (email)</option>
            <option value="browser">优先浏览器 (browser)</option>
          </select>
        </div>
        <div className="field field-full">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={deliveryCfg.email.secure}
              onChange={(e) =>
                onChange({
                  ...deliveryCfg,
                  email: { ...deliveryCfg.email, secure: e.target.checked },
                })
              }
            />
            <span>启用 SSL/TLS 直连（465 端口勾选，587 STARTTLS 不勾选）</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={deliveryCfg.confirmBeforeSubmit}
              onChange={(e) =>
                onChange({
                  ...deliveryCfg,
                  confirmBeforeSubmit: e.target.checked,
                })
              }
            />
            <span>浏览器填表后默认在点击最终提交按钮前截图暂停确认</span>
          </label>
        </div>
      </div>

      <div style={{ marginBlockStart: 16 }}>
        <button type="submit" className="btn btn-primary">
          保存发件邮箱与交付配置
        </button>
      </div>
    </form>
  );
}
