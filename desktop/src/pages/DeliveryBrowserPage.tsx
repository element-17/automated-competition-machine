import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Globe, Mail, RefreshCw, Send } from "lucide-react";
import { bridgeCall } from "../api/tauri";
import { TabBar } from "../components/ui";
import type {
  BrowserSessionItem,
  BrowserSettings,
  DeliveryRecord,
  DeliverySettings,
  RecentJob,
} from "../types";
import { BrowserActionsPanel } from "./delivery/BrowserActionsPanel";
import { BrowserSessionsPanel } from "./delivery/BrowserSessionsPanel";
import { DeliveryFormCard } from "./delivery/DeliveryFormCard";
import { DeliveryReceiptsList } from "./delivery/DeliveryReceiptsList";
import { SmtpSettingsForm } from "./delivery/SmtpSettingsForm";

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
  const [selectedJobId, setSelectedJobId] = useState<string>(
    initialJobId || "",
  );

  const [browserAvail, setBrowserAvail] = useState<Record<
    string,
    unknown
  > | null>(null);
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

  const handleSaveBrowserCfg = async (e: FormEvent) => {
    e.preventDefault();
    if (!browserCfg) return;
    try {
      await bridgeCall("save_browser", { browser: browserCfg });
      onNotify("内置浏览器设置已保存", "success");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleSaveSmtp = async (smtpPassword?: string) => {
    if (!deliveryCfg) return;
    try {
      await bridgeCall("save_delivery", {
        delivery: deliveryCfg,
        smtpPassword,
      });
      onNotify("邮箱 SMTP 与交付设置已保存（授权码已安全写入 .env）", "success");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleDeleteSession = async (name: string) => {
    if (!window.confirm(`确认删除已保存的登录会话「${name}」？`)) return;
    try {
      await bridgeCall("browser_session_remove", { name });
      onNotify(`已删除登录会话 ${name}`, "success");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), "error");
    }
  };

  return (
    <div>
      <div className="toolbar">
        <TabBar
          ariaLabel="交付与浏览器分区"
          value={subTab}
          onChange={setSubTab}
          items={[
            {
              id: "deliver",
              label: "作品交付",
              icon: <Send size={14} strokeWidth={1.5} />,
            },
            {
              id: "browser",
              label: "内置浏览器",
              icon: <Globe size={14} strokeWidth={1.5} />,
              count: sessions.length,
            },
            {
              id: "smtp",
              label: "发件邮箱 SMTP",
              icon: <Mail size={14} strokeWidth={1.5} />,
            },
          ]}
        />

        <button
          type="button"
          className="icon-btn"
          onClick={loadAll}
          disabled={loading}
          aria-label="刷新"
          title="刷新"
        >
          <RefreshCw size={14} strokeWidth={1.5} />
        </button>
      </div>

      {subTab === "deliver" && (
        <div className="grid-2">
          <DeliveryFormCard
            jobs={jobs}
            sessions={sessions}
            selectedJobId={selectedJobId}
            emailReady={emailReady}
            onSelectJob={setSelectedJobId}
            onLaunchCli={onLaunchCli}
            onNotify={onNotify}
          />
          <DeliveryReceiptsList
            deliveries={deliveries}
            onPreviewFile={onPreviewFile}
            onNotify={onNotify}
          />
        </div>
      )}

      {subTab === "browser" && (
        <div className="grid-2">
          <BrowserActionsPanel onLaunchCli={onLaunchCli} />
          <BrowserSessionsPanel
            availability={browserAvail}
            sessions={sessions}
            browserCfg={browserCfg}
            onChangeBrowserCfg={setBrowserCfg}
            onSaveBrowserCfg={handleSaveBrowserCfg}
            onDeleteSession={handleDeleteSession}
            onCheckStatus={() =>
              onLaunchCli("检查浏览器环境", ["browser-status"])
            }
          />
        </div>
      )}

      {subTab === "smtp" && deliveryCfg && (
        <SmtpSettingsForm
          deliveryCfg={deliveryCfg}
          hasSmtpPass={hasSmtpPass}
          onChange={setDeliveryCfg}
          onSave={handleSaveSmtp}
        />
      )}
    </div>
  );
}
