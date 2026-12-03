/**
 * 供应商管理、运行时下载安装与系统提示词编辑菜单。
 */
import * as p from "@clack/prompts";
import pc from "picocolors";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import {
  loadConfig,
  saveModels,
  savePrompt,
  type AppConfig,
} from "../core/config.js";
import {
  builtinProviders,
  explicitAgents,
  hasKey,
  protocolLabels,
  protocols,
  providers,
  resolveAgent,
  runtimeNames,
  saveEnvKey,
  type Protocol,
  type Provider,
  type RuntimeName,
} from "../agents/models.js";
import {
  agents,
  agentLabels,
  defaultPrompts,
  isCustomPrompt,
  promptOf,
} from "../agents/prompts.js";
import {
  installRuntime,
  isInstalled,
  removeRuntime,
  runtimeReady,
  runtimeStateText,
  runtimeStatus,
  runtimes,
} from "../agents/runtimes.js";
import { cancelled, httpUrl, nonEmpty } from "./shared.js";

export const runtimeState = (name: RuntimeName) => {
  const text = runtimeStateText(name);
  return runtimeReady(name) ? pc.green(text) : pc.yellow(text);
};

export const providerHint = (x: Provider) =>
  `${protocolLabels[x.protocol]} | ${x.apiKeyEnv ? `${x.apiKeyEnv} ${hasKey(x) ? "已配置" : "未配置"}` : "无需密钥"}`;

export async function askKey(provider: Provider) {
  if (!provider.apiKeyEnv) return;
  const key = await p.password({
    message: `输入 ${provider.apiKeyEnv}（保存到项目 .env，不写入配置文件）`,
    validate: nonEmpty,
  });
  if (cancelled(key)) return;
  saveEnvKey(provider.apiKeyEnv, key.trim());
  p.log.success(`${provider.apiKeyEnv} 已保存到 .env`);
}

export async function installWithSpinner(name: RuntimeName, sdkOnly = false) {
  const r = runtimes[name];
  const spin = p.spinner();
  spin.start(
    `正在下载 ${r.label}${sdkOnly ? ` SDK（${r.sdkSize}）` : `（${r.size}）`}`,
  );
  try {
    await installRuntime(
      name,
      (line) => spin.message(`下载 ${r.label}：${line.slice(0, 60)}`),
      { sdkOnly },
    );
    spin.stop(`${r.label}：${runtimeStateText(name)}`);
  } catch (e) {
    spin.stop(`${r.label} 下载失败`);
    throw e;
  }
}

/** 本机已装 CLI 时只下载 SDK；否则下载完整版。 */
export async function offerInstall(name: RuntimeName) {
  const s = runtimeStatus(name),
    r = runtimes[name];
  if (s.ready) return;
  const sdkOnly = s.mode === "needs-sdk";
  const ok = await p.confirm({
    message: sdkOnly
      ? `已找到本机 ${r.label} ${s.version ?? ""}，还需下载 SDK（${r.sdkSize}），现在下载？`
      : `${r.label} 未下载（${r.size}），现在下载？`,
    initialValue: true,
  });
  if (!cancelled(ok) && ok) await installWithSpinner(name, sdkOnly);
}

export async function providerForm(
  existing: Provider | undefined,
  list: Provider[],
  allowedProtocols: readonly Protocol[] = protocols,
): Promise<Provider | null> {
  const id = existing
    ? existing.id
    : await p.text({
        message: "供应商 ID（小写字母、数字、- 和 _）",
        placeholder: "例如 siliconflow",
        validate: (v) =>
          !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(v || "")
            ? "格式不正确"
            : list.some((x) => x.id === v)
              ? "ID 已存在"
              : undefined,
      });
  if (cancelled(id)) return null;
  const label = await p.text({
    message: "显示名称",
    initialValue: existing?.label || "",
    validate: nonEmpty,
  });
  if (cancelled(label)) return null;
  const protocol = await p.select({
    message: "接口协议",
    initialValue: allowedProtocols.includes(
      existing?.protocol || ("openai" as Protocol),
    )
      ? existing?.protocol || allowedProtocols[0]!
      : allowedProtocols[0]!,
    options: allowedProtocols.map((x) => ({
      value: x,
      label: protocolLabels[x],
    })),
  });
  if (cancelled(protocol)) return null;
  const baseURL = await p.text({
    message: "Base URL（留空使用该协议官方地址）",
    initialValue: existing?.baseURL || "",
    defaultValue: "",
    placeholder:
      protocol === "openai"
        ? "https://api.example.com/v1"
        : protocol === "anthropic"
          ? "https://api.example.com/anthropic"
          : "",
    validate: (v) => (!v ? undefined : httpUrl(v)),
  });
  if (cancelled(baseURL)) return null;
  const apiKeyEnv = await p.text({
    message: "密钥环境变量名（留空表示无需密钥）",
    initialValue:
      existing?.apiKeyEnv ?? `${id.toUpperCase().replace(/-/g, "_")}_API_KEY`,
    defaultValue: "",
    validate: (v) =>
      !v || /^[A-Z][A-Z0-9_]*$/.test(v)
        ? undefined
        : "只能用大写字母、数字和 _",
  });
  if (cancelled(apiKeyEnv)) return null;
  return {
    id,
    label: label.trim(),
    protocol,
    ...(baseURL.trim() ? { baseURL: baseURL.trim() } : {}),
    ...(apiKeyEnv.trim() ? { apiKeyEnv: apiKeyEnv.trim() } : {}),
  };
}

/** 管理供应商：内置供应商可修改地址和密钥变量，自定义供应商可增删。 */
export async function providerMenu(
  cfg: AppConfig,
  configPath?: string,
): Promise<AppConfig> {
  while (true) {
    const list = providers(cfg);
    const choice = await p.select({
      message: "供应商",
      options: [
        ...list.map((x) => ({
          value: x.id,
          label: `${x.label} (${x.id})`,
          hint: `${x.baseURL || "官方地址"} | ${providerHint(x)}`,
        })),
        { value: "__add", label: "添加供应商" },
        { value: "__back", label: "返回" },
      ],
    });
    if (cancelled(choice) || choice === "__back") return cfg;
    try {
      const existing = list.find((x) => x.id === choice);
      const builtin = builtinProviders.some((x) => x.id === choice);
      if (existing) {
        const action = await p.select({
          message: existing.label,
          options: [
            { value: "key", label: "设置密钥" },
            { value: "edit", label: "修改协议和地址" },
            ...(builtin
              ? [{ value: "reset", label: "恢复内置设置" }]
              : [{ value: "delete", label: "删除" }]),
            { value: "back", label: "返回" },
          ],
        });
        if (cancelled(action) || action === "back") continue;
        if (action === "key") {
          await askKey(existing);
          continue;
        }
        const used = agents.filter((a) => {
          try {
            return resolveAgent(cfg, a).provider.id === existing.id;
          } catch {
            return false;
          }
        });
        if (action === "delete" || action === "reset") {
          if (action === "delete" && used.length) {
            p.log.warn(
              `仍有 Agent 在使用：${used.map((a) => agentLabels[a]).join("、")}`,
            );
            continue;
          }
          const ok = await p.confirm({
            message:
              action === "delete"
                ? `删除供应商 ${existing.label}？`
                : `恢复 ${existing.label} 的内置设置？`,
            initialValue: false,
          });
          if (cancelled(ok) || !ok) continue;
          saveModels(
            configPath,
            cfg.providers.filter((x) => x.id !== existing.id),
            explicitAgents(cfg),
          );
          cfg = loadConfig(configPath);
          p.log.success("已保存");
          continue;
        }
      }
      const next = await providerForm(existing, list);
      if (!next) continue;
      saveModels(
        configPath,
        [...cfg.providers.filter((x) => x.id !== next.id), next],
        explicitAgents(cfg),
      );
      cfg = loadConfig(configPath);
      p.log.success(`${next.label} 已保存`);
      if (!hasKey(next)) {
        const ok = await p.confirm({
          message: `现在输入 ${next.apiKeyEnv}？`,
          initialValue: true,
        });
        if (!cancelled(ok) && ok) await askKey(next);
      }
    } catch (e) {
      p.log.error(e instanceof Error ? e.message : String(e));
    }
  }
}

/** 运行时按需下载；列表中标注下载状态和使用它的 Agent。 */
export async function runtimeMenu(cfg: AppConfig) {
  while (true) {
    const used = (r: RuntimeName) =>
      agents
        .filter((a) => {
          try {
            const x = resolveAgent(cfg, a);
            return x.runtime === r && x.enabled;
          } catch {
            return false;
          }
        })
        .map((a) => agentLabels[a]);
    const choice = await p.select({
      message: "Agent 运行时",
      options: [
        ...runtimeNames.map((r) => ({
          value: r,
          label: `${runtimes[r].label}  ${runtimeState(r)}`,
          hint: used(r).length ? `使用者：${used(r).join("、")}` : "未被使用",
        })),
        { value: "back", label: "返回" },
      ],
    });
    if (cancelled(choice) || choice === "back") return;
    try {
      const s = runtimeStatus(choice),
        r = runtimes[choice];
      const local = s.path ? `本机 ${s.version ?? ""}：${s.path}` : "";
      const actions = [
        ...(s.mode === "needs-sdk"
          ? [
              {
                value: "sdk",
                label: `下载 SDK，使用本机版本`,
                hint: r.sdkSize!,
              },
            ]
          : []),
        ...(s.mode !== "bundled"
          ? [
              {
                value: "full",
                label: "下载完整版",
                hint: `${r.size}，不依赖本机安装`,
              },
            ]
          : []),
        ...(isInstalled(choice)
          ? [
              {
                value: "remove",
                label:
                  s.mode === "bundled"
                    ? "删除已下载的完整版"
                    : "删除已下载的 SDK",
              },
            ]
          : []),
        { value: "back", label: "返回" },
      ];
      if (local) p.log.info(local);
      const action = await p.select({
        message: `${r.label}：${runtimeStateText(choice)}`,
        options: actions,
      });
      if (cancelled(action) || action === "back") continue;
      if (action === "sdk" || action === "full") {
        await installWithSpinner(choice, action === "sdk");
        continue;
      }
      const users = used(choice);
      const ok = await p.confirm({
        message: `删除 ${r.label} 的下载内容？${users.length ? `${users.join("、")}可能无法运行，` : ""}可以重新下载。`,
        initialValue: false,
      });
      if (!cancelled(ok) && ok) {
        removeRuntime(choice);
        p.log.success(`${r.label}：${runtimeStateText(choice)}`);
      }
    } catch (e) {
      p.log.error(e instanceof Error ? e.message : String(e));
    }
  }
}

/** 只展示短预览；完整提示词只在编辑器文件中读写，避免终端一次重绘大文本。 */
function promptPreview(text: string) {
  const max = 800;
  const preview =
    text.length > max
      ? `${text.slice(0, max)}\n…（已省略 ${text.length - max} 个字符）`
      : text;
  return `${preview}\n\n提示词长度：${text.length} 个字符`;
}

/** 用系统编辑器编辑多行文本；关闭编辑器后读取结果，临时文件随即删除。 */
async function editInEditor(initial: string): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "compete-prompt-")),
    file = join(dir, "prompt.txt");
  try {
    writeFileSync(file, initial, "utf8");
    const editor =
      process.env.VISUAL ||
      process.env.EDITOR ||
      (process.platform === "win32" ? "notepad" : "vi");
    p.log.info(`已打开 ${editor}，关闭编辑器后继续。`);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(editor, [file], {
        stdio: "inherit",
        shell:
          process.platform === "win32" &&
          !!(process.env.VISUAL || process.env.EDITOR),
      });
      child.once("error", reject);
      child.once("close", (code) =>
        code === 0
          ? resolve()
          : reject(Error(`编辑器 ${editor} 退出码 ${code}`)),
      );
    });
    return readFileSync(file, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function promptMenu(
  cfg: AppConfig,
  configPath?: string,
): Promise<AppConfig> {
  while (true) {
    const agent = await p.select({
      message: "选择要修改系统提示词的 Agent",
      options: [
        ...agents.map((a) => ({
          value: a,
          label: agentLabels[a],
          hint: isCustomPrompt(cfg, a) ? "自定义" : "默认",
        })),
        { value: "back", label: "返回" },
      ],
    });
    if (cancelled(agent) || agent === "back") return cfg;
    const current = promptOf(cfg, agent);
    p.note(
      promptPreview(current),
      `${agentLabels[agent]}（${isCustomPrompt(cfg, agent) ? "自定义" : "默认"}）`,
    );
    const action = await p.select({
      message: "操作",
      options: [
        {
          value: "editor",
          label: "在编辑器中修改",
          hint: "完整内容写入临时文件",
        },
        {
          value: "line",
          label: "直接输入",
          hint:
            current.length > 2000 ? "提示词过长，请使用编辑器" : "适合短提示词",
          disabled: current.length > 2000,
        },
        ...(isCustomPrompt(cfg, agent)
          ? [{ value: "reset", label: "恢复默认" }]
          : []),
        { value: "back", label: "返回" },
      ],
    });
    if (cancelled(action) || action === "back") continue;
    try {
      let text: string;
      if (action === "reset") {
        const ok = await p.confirm({
          message: "恢复为内置默认提示词？",
          initialValue: false,
        });
        if (cancelled(ok) || !ok) continue;
        text = "";
      } else if (action === "editor") {
        text = await editInEditor(current);
        if (!text.trim()) {
          p.log.warn("内容为空，未保存；如需恢复默认请选择“恢复默认”。");
          continue;
        }
      } else {
        const v = await p.text({
          message: "输入新的系统提示词",
          initialValue: current.length <= 2000 ? current : "",
          validate: (x) => (x?.trim() ? undefined : "不能为空"),
        });
        if (cancelled(v)) continue;
        text = v;
      }
      if (text.trim() === defaultPrompts[agent]) text = "";
      savePrompt(configPath, agent, text);
      cfg = loadConfig(configPath);
      p.log.success(
        text ? "已保存，下次调用该 Agent 时生效。" : "已恢复默认。",
      );
    } catch (e) {
      p.log.error(e instanceof Error ? e.message : String(e));
    }
  }
}
