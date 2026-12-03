import { Download, Trash2 } from "lucide-react";
import { StatusBadge } from "../../components/StatusBadge";
import { KvItem, Panel } from "../../components/ui";
import type { RuntimeInfo } from "../../types";

interface RuntimesGridProps {
  runtimes: RuntimeInfo[];
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
}

export function RuntimesGrid({ runtimes, onLaunchCli }: RuntimesGridProps) {
  return (
    <div className="grid-3">
      {runtimes.map((rt) => (
        <Panel
          key={rt.name}
          flushBottom
          compactHeader
          title={rt.label}
          actions={<StatusBadge value={rt.mode} label={rt.stateText} />}
        >
          <p className="muted-text" style={{ marginBlockStart: 0 }}>
            {rt.note}
          </p>
          <div className="kv-grid" style={{ marginBlockEnd: 14 }}>
            <KvItem label="固定包版本" value={rt.pkg} mono />
            <KvItem
              label="预计体积"
              value={
                rt.mode === "needs-sdk" && rt.sdkSize
                  ? `仅需 SDK (${rt.sdkSize})`
                  : `完整版 ${rt.size}`
              }
            />
            <KvItem label="兼容协议" value={rt.protocols.join(" / ")} />
            {rt.path && <KvItem label="本机路径" value={rt.path} mono />}
          </div>

          <div className="btn-group">
            {!rt.ready && (
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() =>
                  onLaunchCli(`安装 ${rt.label}`, ["runtime-install", rt.name])
                }
              >
                <Download size={13} />
                {rt.mode === "needs-sdk" ? "仅下载 SDK" : "安装运行时"}
              </button>
            )}
            {rt.mode !== "bundled" && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() =>
                  onLaunchCli(`完整安装 ${rt.label}`, [
                    "runtime-install",
                    rt.name,
                    "--full",
                  ])
                }
              >
                下载完整版
              </button>
            )}
            {rt.sdkDownloaded && (
              <button
                type="button"
                className="btn btn-danger btn-xs"
                onClick={() =>
                  onLaunchCli(`移除 ${rt.label}`, ["runtime-remove", rt.name])
                }
              >
                <Trash2 size={13} />
                移除
              </button>
            )}
          </div>
        </Panel>
      ))}
    </div>
  );
}
