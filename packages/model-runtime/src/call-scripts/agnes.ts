import type { CallScript } from "@infinite-canvas/shared/models";
import { createCallScriptSource } from "./template.js";

export const agnesScripts: CallScript[] = [
    {
        id: "agnes-image",
        name: "Agnes 协议生图",
        description: "生图 / 参考图：POST /v1/images/generations",
        logo: "/icons/agnes.png",
        capability: "image",
        source: createCallScriptSource("image", String.raw`const { model, prompt, images, options, utils } = params;
const rawSize = (typeof options.size === "string" ? options.size : "").trim();
const rawResolution = (typeof options.resolution === "string" ? options.resolution : "").trim().toUpperCase();
const isScale = ["1K", "2K", "3K", "4K"].includes(rawSize) || ["1K", "2K", "3K", "4K"].includes(rawResolution);
// Agnes 文生图队列对请求体做字段白名单校验，size 只接受 1K/2K/3K/4K 档位；
// 精确像素（如 1024x1024）必须换算为档位再传，比例走 ratio 字段。
const size = isScale ? (["1K", "2K", "3K", "4K"].includes(rawSize) ? rawSize : rawResolution) : (rawSize.includes("x") ? "2K" : rawSize);
if (!size) throw new Error("SCRIPT_IMAGE_SIZE_REQUIRED");
const rawRatio = (typeof options.ratio === "string" ? options.ratio : "").trim();
const normalizedRatio = rawRatio && rawRatio.toLowerCase() !== "auto" ? rawRatio : "";
const refImages = images.length
    ? await Promise.all(images.map((image) => (image.startsWith("blob:") ? utils.toDataUrl(image) : image)))
    : [];
// Agnes 没有 /images/edits，参考图改图也走 /images/generations + extra_body.image；
// 文生图队列对字段做白名单校验，只接受 model/prompt/size/ratio/n/response_format，
// return_base64 / output_format 均不支持，结果靠 response_format: b64_json 取回
const body = {
    model,
    prompt,
    size,
    ...(normalizedRatio ? { ratio: normalizedRatio } : {}),
    ...(refImages.length ? { extra_body: { image: refImages } } : {}),
    response_format: "b64_json",
};
const results = [];
const count = Math.max(1, Math.floor(options.count || 1));
for (let i = 0; i < count; i += 1) {
    const result = await utils.http.post("/images/generations", body);
    if (result.error) throw new Error(String(result.error.message || "image request failed"));
    const items = result.data;
    if (Array.isArray(items)) results.push(...items);
    else if (items) results.push(items);
}
return results;`),
    },
    {
        id: "agnes-text",
        name: "Agnes 协议文本",
        description: "POST /v1/chat/completions",
        logo: "/icons/agnes.png",
        capability: "text",
        source: createCallScriptSource("text", String.raw`if (params.tools) {
    return params.utils.runTextAgent("chat-completions", {
        providerOptions: {
            openai: {
                store: false,
                ...(params.reasoningEffort !== "auto" ? { reasoningEffort: params.reasoningEffort } : {}),
            },
        },
    });
}
const { model, messages, baseUrl, apiKey, utils } = params;
const root = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
let text = "";
await utils.stream(
    {
        url: root + "/v1/chat/completions",
        headers: { Authorization: "Bearer " + apiKey },
        data: {
            model,
            messages,
            stream: true,
        },
    },
    (event) => {
        if (event.error) {
            throw new Error("text request failed");
        }
        const choice = event.choices?.[0];
        if (choice?.delta?.content) {
            text += choice.delta.content;
        }
        if (choice?.message?.content) {
            text = choice.message.content;
        }
        if (text) {
            utils.onDelta(text);
        }
    },
);
return text;`),
    },
    {
        id: "agnes-video",
        name: "Agnes 协议视频",
        description: "创建：POST /v1/videos\n查询：GET /agnesapi?video_id={id}&model_name={model}\n参考素材需公开链接。",
        logo: "/icons/agnes.png",
        capability: "video",
        source: createCallScriptSource("video", String.raw`const { model, prompt, images: sourceImages, videos: sourceVideos, audios: sourceAudios, baseUrl, apiKey, taskId, options, utils } =
    params;
if (taskId) {
    const root = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
    let state;
    try {
        state = await utils.request({
            method: "get",
            url: root + "/agnesapi",
            headers: { Authorization: "Bearer " + apiKey },
            params: {
                video_id: taskId,
                model_name: model,
            },
        });
    } catch (error) {
        // 任务尚未被轮询服务识别（404）或免费额度限流（429），均视为 pending 继续轮询
        const status = error && (error.status || error.response?.status);
        if (status === 404 || status === 429 || String(status).startsWith("4")) {
            return { status: "pending" };
        }
        throw error;
    }
    if (state.status === "completed") {
        return {
            status: "completed",
            result: { url: state.url },
        };
    }
    if (state.status === "failed") {
        return { status: "failed" };
    }
    if (state.status === "queued" || state.status === "in_progress") {
        return { status: "pending" };
    }
    return { status: "pending" };
}
// 参考素材转公开链接；全部解析失败时降级为 text 模式，避免 Agnes 报「素材 URL 无法下载」
const images = [];
const videos = [];
const audios = [];
for (const [sources, destination] of [[sourceImages, images], [sourceVideos, videos], [sourceAudios, audios]]) {
    for (const source of sources) {
        try {
            destination.push(await utils.toPublicUrl(source));
        } catch {
            // 单个素材解析失败跳过，全部失败则降级 text 模式
        }
    }
}
// keyframe 模式要求首尾帧齐备；单张参考图降级为 reference 模式
const mode =
    !images.length && !videos.length && !audios.length
        ? "text"
        : videos.length || audios.length || options.mode === "reference"
          ? "reference"
          : images.length >= 2
            ? "keyframe"
            : "reference";
const body = {
    model,
    prompt,
    mode,
    seconds: String(options.seconds),
    size: options.resolution.toUpperCase(),
    aspect_ratio: options.ratio,
    n: 1,
};
if (mode === "keyframe") {
    body.first_frame = images[0];
    if (images[1]) {
        body.last_frame = images[1];
    }
}
if (mode === "reference") {
    if (images.length) body.images = images.slice(0, 5);
    body.videos = videos.map((url) => ({ url }));
    if (audios.length) body.audios = audios;
}
// 免费额度同一时间只能有 1 个视频在途；队列满（video_queue_full）时
// 等待 10s 自动排队重试，最多 30 次（约 5 分钟），其余错误直接上抛
let created;
for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
        created = await utils.http.post("/videos", body);
        break;
    } catch (error) {
        const status = error && (error.response?.status ?? error.status);
        const message = String(error && error.message || "");
        const queueFull = /video_queue_full|队列已满|queue.*full/i.test(message + " " + JSON.stringify((error.response && error.response.data) || {}));
        if (status === 429 || queueFull) {
            if (attempt === 29) throw new Error("Agnes 视频队列繁忙，已等待 5 分钟仍未排上。请稍后再试，或等待当前视频生成完成。");
            await utils.sleep(10000);
            continue;
        }
        throw error;
    }
}
const id = created.video_id || created.id;
if (!id) throw new Error("video task id missing");
return { id };`),
    },
];
