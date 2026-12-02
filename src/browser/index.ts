import type { ModelGateway } from "../core/types.js";
import type { AgentName } from "../agents/prompts.js";
import type { BrowserModelAdapter } from "./types.js";

export * from "./types.js";
export * from "./session-store.js";
export * from "./playwright-driver.js";
export * from "./agent.js";
export * from "./adb-sms.js";

/**
 * 轻量适配器：将项目内现有的 ModelGateway 桥接为解耦的 BrowserModelAdapter。
 * 有视觉能力时优先携带截图决策，否则退回纯文本 @eN DOM 引用决策，兼容轻量与旗舰模型。
 */
export function createGatewayBrowserAdapter(
  gateway: ModelGateway,
  options: { agent?: AgentName; preferVision?: boolean } = {},
): BrowserModelAdapter {
  const agent = options.agent ?? "reviewer";
  let visionEnabled = Boolean(
    (options.preferVision ?? true) && gateway.inspectImage,
  );
  return {
    get supportsVision() {
      return visionEnabled;
    },
    async decide(prompt, screenshot) {
      if (screenshot && visionEnabled && gateway.inspectImage) {
        try {
          return await gateway.inspectImage(prompt, screenshot, agent);
        } catch {
          // 视觉接口不受支持或中转站拒绝大图时，自动降级为纯文本 @eN DOM 决策。
          visionEnabled = false;
        }
      }
      return gateway.generate("reviewer", prompt, agent);
    },
  };
}
