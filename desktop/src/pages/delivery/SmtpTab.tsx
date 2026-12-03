import { useState } from "react";
import { bridgeCall } from "../../api/tauri";
import { StatusBadge } from "../../components/StatusBadge";
import type { DeliverySettings } from "../../types";

interface SmtpTabProps {
  deliveryCfg: DeliverySettings;
  setDeliveryCfg: (next: DeliverySettings) => void;
  hasSmtpPass: boolean;
  onReload: () => Promise<void>;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
}

export function SmtpTab({
  deliveryCfg,
  setDeliveryCfg,
  hasSmtpPass,
  onReload,
  onNotify,
}: SmtpTabProps) {
  const [smtpPassword, setSmtpPassword] = useState("");

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await bridgeCall("save_delivery", {
        delivery: deliveryCfg,
        smtpPassword: smtpPassword.trim() || undefined,
      });
      setSmtpPassword("");
      onNotify("邮箱 SMTP 与交付设置已保存（授权码已安全写入 .env）", "success");
      await onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <form className="panel" style={{ maxWidth: 760 }} onSubmit={handleSaveSmtp}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">发件邮箱 (SMTP) 与默认交付策略</h2>
          <p className="panel-subtitle">
            授权码/密码只会安全写入核心项目的 .env 文件，绝不会明文写入 config.json。
          </p>
        </div>
        <StatusBadge
          value={hasSmtpPass ? "passed" : "unverified"}
          label={
            hasSmtpPass
              ? `已配置 ${deliveryCfg.email.passwordEnv}`
              : `未设置 ${deliveryCfg.email.passwordEnv}`
          }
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
              setDeliveryCfg({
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
              setDeliveryCfg({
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
              setDeliveryCfg({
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
              setDeliveryCfg({
                ...deliveryCfg,
                email: { ...deliveryCfg.email, from: e.target.value },
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="smtp-env">密码环境变量名</label>
          <input
            id="smtp-env"
            className="input mono"
            value={deliveryCfg.email.passwordEnv}
            onChange={(e) =>
              setDeliveryCfg({
                ...deliveryCfg,
                email: { ...deliveryCfg.email, passwordEnv: e.target.value },
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="smtp-pass">
            SMTP 授权码 / 密码（留空保持现有值不变）
          </label>
          <input
            id="smtp-pass"
            type="password"
            className="input"
            value={smtpPassword}
            onChange={(e) => setSmtpPassword(e.target.value)}
            placeholder={
              hasSmtpPass ? "••••••••（已配置，留空不修改）" : "输入授权码"
            }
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
              setDeliveryCfg({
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
              setDeliveryCfg({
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
                setDeliveryCfg({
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
                setDeliveryCfg({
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
