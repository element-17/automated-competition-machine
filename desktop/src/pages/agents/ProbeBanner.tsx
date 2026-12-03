import type { CSSProperties } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import type { ModelTestResult } from "../../types";

interface ProbeBannerProps {
  result: ModelTestResult;
  includeModelPrefix?: boolean;
  style?: CSSProperties;
}

export function ProbeBanner({
  result,
  includeModelPrefix = true,
  style,
}: ProbeBannerProps) {
  const Icon = result.reachable ? CheckCircle2 : XCircle;
  return (
    <div
      className={`probe-banner ${result.reachable ? "is-ok" : "is-fail"}`}
      role="status"
      aria-live="polite"
      style={style}
    >
      <Icon size={15} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>
        <strong>
          {includeModelPrefix ? `${result.model}：` : ""}
          {result.reachable
            ? `可用（${result.latencyMs}ms）`
            : includeModelPrefix
              ? "不可用"
              : "模型不可用"}
        </strong>
        <div className="probe-banner-detail">
          {result.reachable
            ? `返回预览：${result.replyPreview || "OK"}`
            : result.error}
        </div>
      </div>
    </div>
  );
}

interface ProbeErrorBannerProps {
  title: string;
  detail: string;
}

export function ProbeErrorBanner({ title, detail }: ProbeErrorBannerProps) {
  return (
    <div className="probe-banner is-fail" role="status" aria-live="polite">
      <XCircle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>
        <strong>{title}</strong>
        <div className="probe-banner-detail">{detail}</div>
      </div>
    </div>
  );
}
