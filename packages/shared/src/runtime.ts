export type StorageMode = "browser" | "server";

export type RuntimeConfig = {
    /**
     * Google Analytics 4 的衡量 ID。
     */
    ANALYTICS_GA4_ID?: string;
    /**
     * 百度统计站点 ID。
     */
    ANALYTICS_BAIDU_ID?: string;
    /**
     * 系统默认 Agnes API 渠道：部署方通过环境变量注入，所有用户开箱即用。
     * 任一关键值（API_KEY + BASE_URL）留空则不启用，回退到用户自配渠道。
     */
    AGNES_API_KEY?: string;
    AGNES_BASE_URL?: string;
    AGNES_IMAGE_MODEL?: string;
    AGNES_VIDEO_MODEL?: string;
    AGNES_TEXT_MODEL?: string;
    AGNES_CHANNEL_NAME?: string;
};
