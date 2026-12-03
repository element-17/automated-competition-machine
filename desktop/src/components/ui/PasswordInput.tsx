import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps {
  id: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  autoFocus?: boolean;
  mono?: boolean;
  showLabel?: string;
  hideLabel?: string;
}

export function PasswordInput({
  id,
  name,
  value,
  onChange,
  placeholder,
  required,
  autoFocus,
  mono = true,
  showLabel = "显示密钥",
  hideLabel = "隐藏密钥",
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="pw-field-wrap">
      <input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        required={required}
        autoFocus={autoFocus}
        autoComplete="new-password"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        className={mono ? "input mono" : "input"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <button
        type="button"
        className="pw-toggle-btn"
        aria-pressed={visible}
        aria-label={visible ? hideLabel : showLabel}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}
