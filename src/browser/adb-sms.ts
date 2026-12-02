import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface AdbDevice {
  serial: string;
  state: string;
}

export interface SmsMessage {
  id: string;
  address: string;
  dateMs: number;
  body: string;
}

export interface SmsOtpResult {
  code: string;
  sender: string;
  receivedAt: string;
  matchedKeyword: boolean;
  maskedPreview: string;
}

export type AdbRunner = (
  adbPath: string,
  args: string[],
  timeoutMs?: number,
) => Promise<{ stdout: string; stderr: string }>;

const defaultAdbRunner: AdbRunner = async (
  adbPath,
  args,
  timeoutMs = 15_000,
) => {
  const { stdout, stderr } = await execFileAsync(adbPath, args, {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
  return { stdout: String(stdout || ""), stderr: String(stderr || "") };
};

/** 自动定位本机 adb 可执行文件（优先显式路径、COMPETE_ADB_PATH、常见 Android SDK 路径，最后回退 PATH）。 */
export function findAdbExecutable(explicitPath?: string): string | null {
  const candidates = [
    explicitPath?.trim(),
    process.env.COMPETE_ADB_PATH?.trim(),
    process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, "Android", "Sdk", "platform-tools", "adb.exe")
      : undefined,
    "D:\\caches\\android-sdk\\platform-tools\\adb.exe",
    "D:\\Android\\Sdk\\platform-tools\\adb.exe",
    "C:\\platform-tools\\adb.exe",
    "D:\\platform-tools\\adb.exe",
    process.env.HOME
      ? join(process.env.HOME, "Android", "Sdk", "platform-tools", "adb")
      : undefined,
    process.env.HOME
      ? join(process.env.HOME, "Library", "Android", "sdk", "platform-tools", "adb")
      : undefined,
  ].filter((x): x is string => Boolean(x));

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return "adb";
}

export async function listAdbDevices(options: {
  adbPath?: string;
  runner?: AdbRunner;
} = {}): Promise<{ adbPath: string; devices: AdbDevice[] }> {
  const adbPath = findAdbExecutable(options.adbPath) || "adb";
  const runner = options.runner || defaultAdbRunner;
  const { stdout } = await runner(adbPath, ["devices"], 10_000);
  const devices: AdbDevice[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^List of devices/i.test(trimmed) || trimmed.startsWith("*"))
      continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2) {
      devices.push({ serial: parts[0]!, state: parts[1]! });
    }
  }
  return { adbPath, devices };
}

export async function adbStatus(options: {
  adbPath?: string;
  serial?: string;
  runner?: AdbRunner;
} = {}): Promise<{
  available: boolean;
  adbPath: string;
  devices: AdbDevice[];
  ready: boolean;
  smsReadable: boolean;
  note: string;
}> {
  const runner = options.runner || defaultAdbRunner;
  try {
    const { adbPath, devices } = await listAdbDevices({
      adbPath: options.adbPath,
      runner,
    });
    const online = devices.filter((d) => d.state === "device");
    const target = options.serial
      ? online.find((d) => d.serial === options.serial)
      : online[0];
    if (!target) {
      return {
        available: true,
        adbPath,
        devices,
        ready: false,
        smsReadable: false,
        note: devices.length
          ? "已发现设备但未授权或离线，请在手机端允许 USB 调试"
          : "未检测到已连接的 Android 设备",
      };
    }
    try {
      await runner(
        adbPath,
        [
          "-s",
          target.serial,
          "shell",
          "content query --uri content://sms/inbox --projection _id,date --where '_id < 0'",
        ],
        10_000,
      );
      return {
        available: true,
        adbPath,
        devices,
        ready: true,
        smsReadable: true,
        note: `设备 ${target.serial} 已连接且支持通过 ADB 读取短信验证码`,
      };
    } catch (e) {
      return {
        available: true,
        adbPath,
        devices,
        ready: false,
        smsReadable: false,
        note: `设备 ${target.serial} 已连接，但无权读取短信收件箱：${e instanceof Error ? e.message : String(e)}`,
      };
    }
  } catch (e) {
    return {
      available: false,
      adbPath: findAdbExecutable(options.adbPath) || "adb",
      devices: [],
      ready: false,
      smsReadable: false,
      note: `无法执行 adb：${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/** 解析 `adb shell content query --uri content://sms/inbox` 的输出（兼容多行短信正文）。 */
export function parseContentQuerySms(stdout: string): SmsMessage[] {
  const messages: SmsMessage[] = [];
  const blocks = stdout.split(/(?=^Row:\s+\d+\s+)/m);
  for (const rawBlock of blocks) {
    const block = rawBlock.trim();
    if (!block.startsWith("Row:")) continue;
    const idMatch = block.match(/\b_id=([^,\n]+)/);
    const addrMatch = block.match(/\baddress=([^,\n]*)/);
    const dateMatch = block.match(/\bdate=(\d+)/);
    const bodyIdx = block.indexOf("body=");
    if (!dateMatch || bodyIdx === -1) continue;
    const body = block.slice(bodyIdx + 5).trim();
    messages.push({
      id: idMatch?.[1]?.trim() || "",
      address: addrMatch?.[1]?.trim() || "",
      dateMs: Number(dateMatch[1]),
      body,
    });
  }
  return messages.sort((a, b) => b.dateMs - a.dateMs);
}

/** 从短信正文中提取 4–8 位数字验证码，规避手机号、年份和有效分钟数误匹配。 */
export function extractOtpCode(body: string): string | null {
  if (!body) return null;
  const text = body.replace(/\s+/g, " ").trim();
  const hasOtpContext =
    /验证码|校验码|动态码|动态密码|确认码|安全码|短信码|注册码|登录码|verification\s*code|passcode|otp|one-time/i.test(
      text,
    );
  if (!hasOtpContext) return null;

  // 1. 关键词后紧跟 4-8 位数字（如“验证码：123456”、“验证码为 4829”）
  const afterKeyword = text.match(
    /(?:验证码|校验码|动态码|动态密码|确认码|安全码|短信码|注册码|登录码|verification\s*code|passcode|otp|code)[^0-9]{0,12}(?<![0-9])(\d{4,8})(?![0-9])/i,
  );
  if (afterKeyword?.[1]) return afterKeyword[1];

  // 2. 4-8 位数字后紧跟“为您的验证码”等句式
  const beforeKeyword = text.match(
    /(?<![0-9])(\d{4,8})(?![0-9])[^0-9]{0,12}(?:为您的|是您的|是)?(?:验证码|校验码|动态码|verification\s*code|otp)/i,
  );
  if (beforeKeyword?.[1]) return beforeKeyword[1];

  // 3. 回退：挑出正文中排除年份和分钟数后的 4-6 位独立数字
  const all = [...text.matchAll(/(?<![0-9])(\d{4,6})(?![0-9])/g)].map(
    (m) => m[1]!,
  );
  const filtered = all.filter((n) => !/^20[2-3]\d$/.test(n));
  return filtered[0] || null;
}

function maskOtpInBody(body: string, code: string): string {
  const masked = body.replace(code, "*".repeat(code.length));
  return masked.replace(/\s+/g, " ").trim().slice(0, 90);
}

/**
 * 轮询已连接 Android 手机的短信收件箱，仅读取 `sinceMs` 之后新到达的验证码短信。
 * 绝不输出历史私人短信内容；返回结果中的预览自动对验证码脱敏。
 */
export async function waitForAdbSmsOtp(options: {
  sinceMs: number;
  keyword?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  adbPath?: string;
  serial?: string;
  runner?: AdbRunner;
}): Promise<SmsOtpResult> {
  const runner = options.runner || defaultAdbRunner;
  const { adbPath, devices } = await listAdbDevices({
    adbPath: options.adbPath,
    runner,
  });
  const online = devices.filter((d) => d.state === "device");
  const device = options.serial
    ? online.find((d) => d.serial === options.serial)
    : online[0];
  if (!device) {
    throw Error("未检测到可用的在线 ADB 手机设备，请确认已开启 USB 调试并授权");
  }

  const timeoutMs = Math.max(5_000, Math.min(options.timeoutMs ?? 90_000, 180_000));
  const pollMs = Math.max(500, options.pollIntervalMs ?? 2_000);
  const deadline = Date.now() + timeoutMs;
  const keyword = options.keyword?.trim() || "";
  const keywordGraceUntil = Date.now() + Math.min(15_000, Math.floor(timeoutMs / 3));

  let lastFallback: SmsOtpResult | null = null;
  const sinceFloor = Math.max(0, Math.floor(options.sinceMs));

  while (Date.now() <= deadline) {
    const { stdout } = await runner(
      adbPath,
      [
        "-s",
        device.serial,
        "shell",
        `content query --uri content://sms/inbox --projection _id,address,date,body --where "date > ${sinceFloor}" --sort "date DESC"`,
      ],
      12_000,
    );
    const messages = parseContentQuerySms(stdout).filter(
      (m) => m.dateMs > sinceFloor,
    );

    for (const msg of messages) {
      const code = extractOtpCode(msg.body);
      if (!code) continue;
      const hitKeyword =
        !keyword ||
        msg.body.toLowerCase().includes(keyword.toLowerCase()) ||
        msg.address.toLowerCase().includes(keyword.toLowerCase());
      const result: SmsOtpResult = {
        code,
        sender: msg.address || "unknown",
        receivedAt: new Date(msg.dateMs).toISOString(),
        matchedKeyword: hitKeyword,
        maskedPreview: maskOtpInBody(msg.body, code),
      };
      if (hitKeyword) return result;
      if (!lastFallback) lastFallback = result;
    }

    if (lastFallback && Date.now() >= keywordGraceUntil) {
      return lastFallback;
    }
    if (Date.now() + pollMs > deadline) break;
    await new Promise((r) => setTimeout(r, pollMs));
  }

  if (lastFallback) return lastFallback;
  throw Error(
    `在 ${Math.round(timeoutMs / 1000)} 秒内未在手机(${device.serial})收到新的验证码短信（起始时间戳 ${new Date(sinceFloor).toISOString()}）`,
  );
}
