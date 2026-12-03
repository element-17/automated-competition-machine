import { useEffect, useState } from "react";
import { ModalDialog } from "../../components/ModalDialog";
import { PasswordInput } from "../../components/ui";

export interface KeyModalTarget {
  providerId: string;
  envName: string;
  label: string;
  configured: boolean;
}

interface ApiKeyModalProps {
  target: KeyModalTarget | null;
  onClose: () => void;
  onSave: (target: KeyModalTarget, value: string) => Promise<void>;
}

export function ApiKeyModal({ target, onClose, onSave }: ApiKeyModalProps) {
  const [value, setValue] = useState("");

  useEffect(() => {
    if (target) setValue("");
  }, [target]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || !value.trim()) return;
    await onSave(target, value.trim());
    setValue("");
  };

  return (
    <ModalDialog
      open={Boolean(target)}
      onClose={onClose}
      title={`配置 ${target?.label || ""} API 密钥`}
      subtitle="密钥仅安全保存于本机 .env，不会写入配置文件或上传"
      size="sm"
    >
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="api-key-input">API 密钥</label>
          <PasswordInput
            id="api-key-input"
            name="apiKey"
            required
            autoFocus
            value={value}
            onChange={setValue}
            placeholder="粘贴 API Key…"
          />
        </div>
        <div className="modal-actions-row" style={{ marginBlockStart: 16 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary">
            保存密钥
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
