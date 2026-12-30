import React from "react";
import { createRoot } from "react-dom/client";
import "@infinite-canvas/workbench/styles/app.css";
import { RouterProvider } from "react-router-dom";

import { AppProviders } from "@infinite-canvas/workbench/components/layout/app-providers";

import { initAnalytics } from "@/lib/analytics";
import { router } from "./router";

import { NavigationContext } from "@infinite-canvas/workbench/constant/navigation-tools";
import { navigationTools } from "./navigation";
import { setSystemAgnesChannel } from "@infinite-canvas/shared/system-channel";
import { AGNES_API_KEY, AGNES_BASE_URL, AGNES_IMAGE_MODEL, AGNES_VIDEO_MODEL, AGNES_TEXT_MODEL, AGNES_CHANNEL_NAME, AGNES_CHANNEL_ENABLED } from "@/constant/runtime-config";

// 在 store hydrate 前注入系统 Agnes 渠道（部署方 env 配置时启用）
setSystemAgnesChannel({
    enabled: AGNES_CHANNEL_ENABLED,
    apiKey: AGNES_API_KEY,
    baseUrl: AGNES_BASE_URL,
    imageModel: AGNES_IMAGE_MODEL,
    videoModel: AGNES_VIDEO_MODEL,
    textModel: AGNES_TEXT_MODEL,
    channelName: AGNES_CHANNEL_NAME,
});

initAnalytics();
document.body.style.fontFamily = '"SF Pro Display","SF Pro Text","PingFang SC","Microsoft YaHei","Helvetica Neue",sans-serif';

createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
        <NavigationContext.Provider value={navigationTools}>
            <AppProviders>
                <RouterProvider router={router} />
            </AppProviders>
        </NavigationContext.Provider>
    </React.StrictMode>,
);
