import { useState, type FormEvent } from "react";
import { Save } from "lucide-react";
import { PasswordInput } from "../../components/ui";
import type { SearchSettings } from "../../types";

interface SearchSectionProps {
  search: SearchSettings;
  hasBraveKey: boolean;
  queriesText: string;
  sourcesText: string;
  onChangeSearch: (next: SearchSettings) => void;
  onChangeQueriesText: (value: string) => void;
  onChangeSourcesText: (value: string) => void;
  onSave: (braveApiKey?: string) => Promise<void>;
}

export function SearchSection({
  search,
  hasBraveKey,
  queriesText,
  sourcesText,
  onChangeSearch,
  onChangeQueriesText,
  onChangeSourcesText,
  onSave,
}: SearchSectionProps) {
  const [braveKey, setBraveKey] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSave(braveKey.trim() || undefined);
    setBraveKey("");
  };

  return (
    <form className="panel" onSubmit={handleSubmit}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title">赛事发现搜索源与监测列表</h2>
          <p className="panel-subtitle">
            支持 Brave Search API、自建 SearXNG（需开启 JSON
            格式）或仅监测高校官方通知页。
          </p>
        </div>
        <button type="submit" className="btn btn-primary btn-sm">
          <Save size={14} />
          保存搜索设置
        </button>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="srch-provider">搜索模式</label>
          <select
            id="srch-provider"
            className="select"
            value={search.provider}
            onChange={(e) =>
              onChangeSearch({
                ...search,
                provider: e.target.value as "brave" | "searxng" | "sources",
              })
            }
          >
            <option value="brave">Brave Search API</option>
            <option value="searxng">自建 SearXNG</option>
            <option value="sources">仅监测高校来源列表（无需搜索密钥）</option>
          </select>
        </div>

        {search.provider === "brave" && (
          <div className="field">
            <label htmlFor="srch-brave-key">
              BRAVE_SEARCH_API_KEY（写入 .env，
              {hasBraveKey ? "已配置" : "未配置"}）
            </label>
            <PasswordInput
              id="srch-brave-key"
              value={braveKey}
              onChange={setBraveKey}
              placeholder={
                hasBraveKey ? "••••••••（留空不变）" : "输入 Brave API Key"
              }
            />
          </div>
        )}

        {search.provider === "searxng" && (
          <div className="field">
            <label htmlFor="srch-url">SearXNG 地址</label>
            <input
              id="srch-url"
              type="url"
              required
              className="input mono"
              value={search.url || ""}
              onChange={(e) =>
                onChangeSearch({ ...search, url: e.target.value })
              }
              placeholder="http://127.0.0.1:8080"
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="srch-range">发现时间范围</label>
          <select
            id="srch-range"
            className="select"
            value={search.timeRange}
            onChange={(e) =>
              onChangeSearch({
                ...search,
                timeRange: e.target.value as SearchSettings["timeRange"],
              })
            }
          >
            <option value="day">最近一天 (day)</option>
            <option value="week">最近一周 (week)</option>
            <option value="month">最近一月 (month)</option>
            <option value="year">最近一年 (year)</option>
            <option value="any">不限时间 (any)</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="srch-pages">每词翻页数 (1–5)</label>
          <input
            id="srch-pages"
            type="number"
            min={1}
            max={5}
            className="input"
            value={search.pages}
            onChange={(e) =>
              onChangeSearch({ ...search, pages: Number(e.target.value) || 2 })
            }
          />
        </div>

        <div className="field">
          <label htmlFor="srch-qpr">每次发现搜索词数 (1–30)</label>
          <input
            id="srch-qpr"
            type="number"
            min={1}
            max={30}
            className="input"
            value={search.queriesPerRun}
            onChange={(e) =>
              onChangeSearch({
                ...search,
                queriesPerRun: Number(e.target.value) || 8,
              })
            }
          />
        </div>

        <div className="field">
          <label htmlFor="srch-perhost">单网站每轮最多新增场数 (1–50)</label>
          <input
            id="srch-perhost"
            type="number"
            min={1}
            max={50}
            className="input"
            value={search.perHost}
            onChange={(e) =>
              onChangeSearch({
                ...search,
                perHost: Number(e.target.value) || 4,
              })
            }
          />
        </div>

        <div className="field field-full">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={search.screen}
              onChange={(e) =>
                onChangeSearch({ ...search, screen: e.target.checked })
              }
            />
            <span>
              入队前启用搜索结果初筛 Agent（剔除百科、旧闻、获奖公示等明显无关条目）
            </span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={search.socialPlatforms}
              onChange={(e) =>
                onChangeSearch({
                  ...search,
                  socialPlatforms: e.target.checked,
                })
              }
            />
            <span>
              研究阶段补充社交平台（小红书/B站/知乎）检索提示词（默认关闭避免抓登录墙）
            </span>
          </label>
        </div>

        <div className="field field-full">
          <label htmlFor="srch-queries">
            自定义搜索词（每行一条，每次发现优先使用）
          </label>
          <textarea
            id="srch-queries"
            className="textarea"
            value={queriesText}
            onChange={(e) => onChangeQueriesText(e.target.value)}
            placeholder="全国大学生 人工智能 创新大赛 通知&#10;大学生 数据可视化 大赛 征集"
          />
        </div>

        <div className="field field-full">
          <label htmlFor="srch-sources">
            固定监测高校/主办方通知列表页 URL（每行一条）
          </label>
          <textarea
            id="srch-sources"
            className="textarea mono"
            value={sourcesText}
            onChange={(e) => onChangeSourcesText(e.target.value)}
            placeholder="https://jwc.example.edu.cn/..."
          />
        </div>
      </div>
    </form>
  );
}
