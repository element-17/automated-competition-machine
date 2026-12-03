import { useCallback, useEffect, useState } from "react";
import { Globe, Mail, RefreshCw, Send } from "lucide-react";
import { bridgeCall } from "../api/tauri";
import type {
  BrowserSessionItem,
  BrowserSettings,
  DeliveryRecord,
  DeliverySettings,
  RecentJob,
} from "../types";
import { BrowserTab } from "./delivery/BrowserTab";
import { DeliveryTab } from "./delivery/DeliveryTab";
import { SmtpTab } from "./delivery/SmtpTab";

interface DeliveryBrowserPageProps {
  initialJobId?: string | null;
  onLaunchCli: (label: string, args: string[]) => Promise<unknown>;
  onPreviewFile: (path: string) => void;
  onNotify: (msg: string, tone?: "info" | "success" | "error") => void;
  refreshSignal: number;
}

type SubTab = "deliver" | "browser" | "smtp";

export function DeliveryBrowserPage({
  initialJobId,
  onLaunchCli,
  onPreviewFile,
  onNotify,
  refreshSignal,
}: DeliveryBrowserPageProps) {
  const [subTab, setSubTab] = useState<SubTab>("deliver");
  const [loading, setLoading] = useState(false);

  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [jobs, setJobs] = useState<RecentJob[]>([]);
  const [deliveryCfg, setDeliveryCfg] = useState<DeliverySettings | null>(null);
  const [emailReady, setEmailReady] = useState(false);
  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId || "");

  const [browserAvail, setBrowserAvail] = useState<Record<string, unknown> | null>(null);
  const [browserCfg, setBrowserCfg] = useState<BrowserSettings | null>(null);
  const [sessions, setSessions] = useState<BrowserSessionItem[]>([]);

  useEffect(() => {
    if (initialJobId) {
      setSelectedJobId(initialJobId);
      setSubTab("deliver");
    }
  }, [initialJobId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [delRes, brRes] = await Promise.all([
        bridgeCall<{
          deliveries: DeliveryRecord[];
          recentJobs: RecentJob[];
          delivery: DeliverySettings;
          emailReady: boolean;
          hasSmtpPass: boolean;
        }>("deliveries_overview"),
        bridgeCall<{
          availability: Record<string, unknown>;
          settings: BrowserSettings;
          sessions: BrowserSessionItem[];
        }>("browser_overview"),
      ]);
      setDeliveries(delRes.deliveries || []);
      setJobs(delRes.recentJobs || []);
      setDeliveryCfg(delRes.delivery);
      setEmailReady(delRes.emailReady);
      setHasSmtpPass(delRes.hasSmtpPass);
      if (!selectedJobId && delRes.recentJobs?.length) {
        setSelectedJobId(delRes.recentJobs[0]!.id);
      }

      setBrowserAvail(brRes.availability || null);
      setBrowserCfg(brRes.settings);
      setSessions(brRes.sessions || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedJobId]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshSignal]);

  return (
    <div>
      <div className="toolbar">
        <div
          className="tablist"
          role="tablist"
          aria-label="交付与浏览器分区"
          style={{ marginBlockEnd: 0 }}
        >
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "deliver"}
            onClick={() => setSubTab("deliver")}
          >
            <Send size={14} />
            作品交付工作台
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "browser"}
            onClick={() => setSubTab("browser")}
          >
            <Globe size={14} />
            内置浏览器与登录态 ({sessions.length})
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={subTab === "smtp"}
            onClick={() => setSubTab("smtp")}
          >
            <Mail size={14} />
            发件邮箱 SMTP 与策略
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={loadAll}
          disabled={loading}
        >
          <RefreshCw size={14} />
          刷新
        </button>
      </div>

      {subTab === "deliver" && (
        <DeliveryTab
          selectedJobId={selectedJobId}
          onSelectJob={setSelectedJobId}
          jobs={jobs}
          deliveries={deliveries}
          sessions={sessions}
          emailReady={emailReady}
          onLaunchCli={onLaunchCli}
          onPreviewFile={onPreviewFile}
          onNotify={onNotify}
        />
      )}

      {subTab === "browser" && (
        <BrowserTab
          browserAvail={browserAvail}
          browserCfg={browserCfg}
          setBrowserCfg={setBrowserCfg}
          sessions={sessions}
          onLaunchCli={onLaunchCli}
          onReload={loadAll}
          onNotify={onNotify}
        />
      )}

      {subTab === "smtp" && deliveryCfg && (
        <SmtpTab
          deliveryCfg={deliveryCfg}
          setDeliveryCfg={setDeliveryCfg}
          hasSmtpPass={hasSmtpPass}
          onReload={loadAll}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
