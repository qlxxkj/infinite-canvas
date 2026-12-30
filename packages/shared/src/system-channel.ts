/**
 * 系统默认 Agnes 渠道配置注入层。
 *
 * 部署方通过环境变量（Docker env / .env / VITE_ 构建变量）配置，
 * 由 apps 入口在启动时调用 setSystemAgnesChannel() 写入；
 * 渠道 store 的 merge/hydrate 阶段读取并注入到用户配置里，
 * 实现"所有访问者开箱即用，无需各自填 Key"。
 * 用户已自配相同 baseUrl 的渠道时不重复注入、不覆盖。
 */

export type SystemAgnesConfig = {
    enabled: boolean;
    apiKey: string;
    baseUrl: string;
    imageModel: string;
    videoModel: string;
    textModel: string;
    channelName: string;
};

const disabled: SystemAgnesConfig = {
    enabled: false,
    apiKey: "",
    baseUrl: "",
    imageModel: "",
    videoModel: "",
    textModel: "",
    channelName: "Agnes 官方",
};

let current: SystemAgnesConfig = disabled;

/**
 * 写入系统 Agnes 渠道配置。应在应用启动最早期调用（store hydrate 之前）。
 * 可多次调用，后写生效。
 */
export function setSystemAgnesChannel(config: SystemAgnesConfig): void {
    current = { ...disabled, ...config };
}

export function getSystemAgnesChannel(): SystemAgnesConfig {
    return current;
}

/** 系统渠道的稳定 id，用于去重判断。 */
export const SYSTEM_AGNES_CHANNEL_ID = "agnes-system";

/** 归一化 baseUrl 用于去重比较（去尾斜杠、去 /v1 前缀、小写）。 */
export function normalizedBaseUrlKey(baseUrl: string): string {
    const trimmed = baseUrl.trim().replace(/\/+$/, "");
    return trimmed.replace(/\/v\d+(?:(?:alpha|beta)\d*)?$/i, "").toLowerCase();
}
