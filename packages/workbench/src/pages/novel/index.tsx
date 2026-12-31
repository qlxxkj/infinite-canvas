import {
    BookOpen,
    CheckSquare,
    Copy,
    Download,
    FolderPlus,
    History,
    LoaderCircle,
    Plus,
    SlidersHorizontal,
    Sparkles,
    Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@infinite-canvas/plugin-sdk/ui/alert-dialog";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { toast } from "sonner";
import { saveAs } from "file-saver";
import localforage from "localforage";
import { nanoid } from "nanoid";

import { toCanvasAssetInput } from "@workbench/lib/asset-utils";
import { AssetPickerModal } from "@workbench/components/canvas/asset-picker-modal";
import { ModelPicker } from "@workbench/components/model-picker";
import { PromptSelectDialog } from "@workbench/components/prompts/prompt-select-dialog";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { useWorkbenchDraft } from "@workbench/hooks/use-workbench-draft";
import type { CanvasAssetInput } from "@infinite-canvas/plugin-sdk";
import { useAssetStore } from "@workbench/stores/use-asset-store";
import { modelOptionLabel, useConfigStore, useEffectiveConfig, type AiConfig } from "@workbench/stores/use-config-store";
import { requestImageQuestion } from "@workbench/services/api/image";
import type { AiTextMessage, ReasoningEffort } from "@infinite-canvas/shared/model-execution";

// ── 类型定义 ─────────────────────────────────────────────────────

type NovelResult = {
    id: string;
    status: "pending" | "streaming" | "success" | "failed";
    text: string;
    error?: string;
};

type NovelLogConfig = Pick<AiConfig, "model" | "textModel" | "reasoningEffort">;

type NovelLog = {
    id: string;
    createdAt: number;
    title: string;
    prompt: string;
    time: string;
    model: string;
    config: NovelLogConfig;
    style: string;
    length: string;
    count: number;
    durationMs: number;
    status: "success" | "failed";
    text?: string;
    error?: string;
};

const LOG_STORE_KEY = "infinite-canvas:novel_generation_logs";
const logStore = localforage.createInstance({ name: "infinite-canvas", storeName: "novel_generation_logs" });

// ── 文案常量 ─────────────────────────────────────────────────────

const STYLES: Array<{ value: string; label: string }> = [
    { value: "wuxia", label: "武侠" },
    { value: "xianxia", label: "仙侠" },
    { value: "sci-fi", label: "科幻" },
    { value: "mystery", label: "悬疑推理" },
    { value: "romance", label: "言情" },
    { value: "fantasy", label: "奇幻" },
    { value: "historical", label: "历史" },
    { value: "urban", label: "都市" },
    { value: "suspense", label: "惊悚" },
    { value: "slice-of-life", label: "生活流" },
];

const LENGTHS: Array<{ value: string; label: string }> = [
    { value: "short", label: "短篇（800-1200字）" },
    { value: "medium", label: "中篇（2000-3000字）" },
    { value: "long", label: "长篇（5000-8000字）" },
    { value: "chapter", label: "完整章节（3000-5000字）" },
];

const REASONING_EFFORTS: Array<{ value: ReasoningEffort; label: string }> = [
    { value: "auto", label: "自动" },
    { value: "low", label: "低" },
    { value: "medium", label: "中" },
    { value: "high", label: "高" },
    { value: "xhigh", label: "极高" },
];

function styleLabel(value: string) {
    return STYLES.find((s) => s.value === value)?.label ?? value;
}

function lengthLabel(value: string) {
    return LENGTHS.find((l) => l.value === value)?.label ?? value;
}

function formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    if (minutes > 0) return `${minutes}分${seconds % 60}秒`;
    return `${(ms / 1000).toFixed(1)}秒`;
}

function buildSystemPrompt(style: string, length: string, prompt: string): string {
    const styleMap: Record<string, string> = {
        wuxia: "你是一名武侠/仙侠小说家，擅长写江湖恩怨、武林高手、剑气纵横的故事。语言风格：古典、凝练，善用四字短句，场景描写有古意。",
        xianxia: "你是一名修仙/玄幻小说家，擅长写修仙体系、天劫、法宝、宗门争斗。语言风格：大气磅礴，善用意象。",
        "sci-fi": "你是一名硬科幻作家，擅长写星际探索、人工智能、赛博朋克。语言风格：冷峻、逻辑严密，注重科学细节。",
        mystery: "你是一名悬疑/推理作家，擅长布局设陷、线索埋伏、反转揭示。语言风格：紧张、节奏紧凑，善用第一人称或限制性视角。",
        romance: "你是一名言情/爱情作家，擅长写人物情感、细腻心理、甜蜜或虐心桥段。语言风格：温柔、细腻，善用内心独白。",
        fantasy: "你是一名奇幻/魔幻作家，擅长写魔法体系、龙与地下城、异世界冒险。语言风格：史诗感、宏大叙事。",
        historical: "你是一名历史小说家，擅长写朝堂权谋、战争史诗、民间疾苦。语言风格：考究、有时代质感，善用引经据典。",
        urban: "你是一名都市/现实主义作家，擅长写职场、家庭、都市情感。语言风格：现代、接地气、有烟火气。",
        suspense: "你是一名惊悚/悬疑作家，擅长写恐怖氛围、心理压迫、超自然现象。语言风格：阴冷、节奏快，善用短句和留白。",
        "slice-of-life": "你是一名生活流/治愈系作家，擅长写日常琐碎、人情温暖、成长故事。语言风格：温暖、细腻、有生活质感。",
    };
    const lengthMap: Record<string, string> = {
        short: "请写一篇 800-1200 字的短篇。",
        medium: "请写一篇 2000-3000 字的中篇。",
        long: "请写一篇 5000-8000 字的长篇片段。",
        chapter: "请写一篇完整的章节（约 3000-5000 字），包含标题。",
    };
    const stylePrompt = styleMap[style] || "";
    const lengthPrompt = lengthMap[length] || lengthMap.medium;
    return `${stylePrompt}\n\n${lengthPrompt}\n\n用户的故事提示：\n${prompt}\n\n请直接输出小说正文，不要输出解释或说明。`;
}

// ── 主组件 ───────────────────────────────────────────────────────

export default function NovelPage() {
    const effectiveConfig = useEffectiveConfig();
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);

    const { prompt, setPrompt } = useWorkbenchDraft("novel");
    const [style, setStyle] = useState("wuxia");
    const [length, setLength] = useState("medium");
    const [count, setCount] = useState(1);
    const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>("auto");

    const [results, setResults] = useState<NovelResult[]>([]);
    const [logs, setLogs] = useState<NovelLog[]>([]);
    const [running, setRunning] = useState(false);
    const [elapsedMs, setElapsedMs] = useState(0);
    const [logsOpen, setLogsOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [promptDialogOpen, setPromptDialogOpen] = useState(false);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const [assetPickerSignal, setAssetPickerSignal] = useState<AbortSignal | null>(null);
    const [selectedLogIds, setSelectedLogIds] = useState<string[]>([]);
    const [previewLog, setPreviewLog] = useState<NovelLog | null>(null);
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

    const abortRef = useRef<AbortController | null>(null);
    const startedAtRef = useRef(0);

    const model = effectiveConfig.textModel || effectiveConfig.model;
    const canGenerate = Boolean(prompt.trim());

    // 计时器
    useEffect(() => {
        if (!running || !startedAtRef.current) return;
        const timer = window.setInterval(() => setElapsedMs(performance.now() - startedAtRef.current), 1000);
        return () => window.clearInterval(timer);
    }, [running]);

    // 初始化日志
    useEffect(() => {
        void refreshLogs();
    }, []);

    // 卸载时中止
    useEffect(() => {
        return () => {
            abortRef.current?.abort();
        };
    }, []);

    const generate = async () => {
        const snapshot = buildRequestSnapshot();
        if (!snapshot) return;

        setElapsedMs(0);
        startedAtRef.current = performance.now();
        setRunning(true);
        setPreviewLog(null);

        const resultId = nanoid();
        setResults([{ id: resultId, status: "pending", text: "" }]);

        const abortController = new AbortController();
        abortRef.current = abortController;

        const systemPrompt = buildSystemPrompt(style, length, snapshot.prompt);
        const messages: AiTextMessage[] = [
            { role: "system", content: systemPrompt },
            { role: "user", content: snapshot.prompt },
        ];

        let collectedText = "";
        try {
            await requestImageQuestion(
                { ...effectiveConfig, model, textModel: model, reasoningEffort },
                messages,
                (delta) => {
                    collectedText = delta;
                    setResults((prev) =>
                        prev.map((r) => (r.id === resultId ? { ...r, status: "streaming" as const, text: delta } : r)),
                    );
                },
                { signal: abortController.signal },
            );

            if (!collectedText) {
                const errMsg = "生成内容为空，请重试。";
                setResults((prev) => prev.map((r) => (r.id === resultId ? { ...r, status: "failed" as const, error: errMsg } : r)));
                await saveLog(buildLog(snapshot, model, errMsg, "failed", 0));
                toast.error(errMsg, workbenchMessageOptions.error);
            } else {
                setResults((prev) => prev.map((r) => (r.id === resultId ? { ...r, status: "success" as const, text: collectedText } : r)));
                const durationMs = performance.now() - startedAtRef.current;
                await saveLog(buildLog(snapshot, model, collectedText, "success", durationMs));
                toast.success("小说已生成", workbenchMessageOptions.success);
            }
        } catch (error) {
            const errMsg = error instanceof Error ? error.message : "生成失败，请稍后重试。";
            if (abortController.signal.aborted) {
                if (collectedText) {
                    setResults((prev) => prev.map((r) => (r.id === resultId ? { ...r, status: "success" as const, text: collectedText } : r)));
                    await saveLog(buildLog(snapshot, model, collectedText, "success", performance.now() - startedAtRef.current));
                } else {
                    setResults([]);
                }
            } else {
                setResults((prev) => prev.map((r) => (r.id === resultId ? { ...r, status: "failed" as const, error: errMsg } : r)));
                await saveLog(buildLog(snapshot, model, errMsg, "failed", performance.now() - startedAtRef.current));
                toast.error(errMsg, workbenchMessageOptions.error);
            }
        } finally {
            abortRef.current = null;
            setRunning(false);
        }
    };

    const stopGeneration = () => {
        abortRef.current?.abort();
    };

    const buildRequestSnapshot = () => {
        const text = prompt.trim();
        if (!text) {
            toast.warning("请输入小说提示词", workbenchMessageOptions.info);
            return null;
        }
        if (!isAiConfigReady(effectiveConfig, model)) {
            toast.info("请先完成模型配置", workbenchMessageOptions.info);
            openConfigDialog(true);
            return null;
        }
        return { prompt: text, style, length, count };
    };

    const copyResult = (text: string) => {
        void navigator.clipboard.writeText(text).then(() =>
            toast.success("已复制", workbenchMessageOptions.success),
        );
    };

    const downloadResult = (text: string) => {
        const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
        const title = prompt.slice(0, 20).replace(/[/\\:*?"<>|]/g, " ") || "未命名";
        saveAs(blob, `${title}.md`);
    };

    const saveResultToAssets = (text: string) => {
        useAssetStore.getState().addAsset({
            kind: "text",
            title: prompt.slice(0, 40) || "未命名",
            coverUrl: "",
            source: "AI 小说工作台",
            note: style,
            data: { content: text },
        });
        toast.success("已加入我的资产", workbenchMessageOptions.success);
    };

    const createSession = () => {
        setPrompt("");
        setResults([]);
        setElapsedMs(0);
        setSelectedLogIds([]);
        setPreviewLog(null);
    };

    const deleteSelectedLogs = () => {
        void Promise.all(selectedLogIds.map((id) => logStore.removeItem(id))).then(() => {
            void refreshLogs();
            if (previewLog && selectedLogIds.includes(previewLog.id)) {
                setPreviewLog(null);
                setResults([]);
            }
            setSelectedLogIds([]);
            setDeleteConfirmOpen(false);
        });
    };

    const saveLog = async (log: NovelLog) => {
        await logStore.setItem(log.id, log);
        await refreshLogs();
    };

    const refreshLogs = async () => {
        try {
            const all: NovelLog[] = [];
            await logStore.iterate<NovelLog, void>((value) => {
                all.push(value);
            });
            setLogs(all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
        } catch {
            setLogs([]);
        }
    };

    const previewGenerationLog = (log: NovelLog) => {
        setPreviewLog(log);
        setLogsOpen(false);
        setPrompt(log.prompt);
        setStyle(log.style || "wuxia");
        setLength(log.length || "medium");
        if (log.config.textModel) updateConfig("textModel", log.config.textModel);
        setResults(
            log.status === "failed"
                ? [{ id: log.id, status: "failed", text: "", error: log.error }]
                : [{ id: log.id, status: "success", text: log.text || "" }],
        );
    };

    const buildLog = (
        snapshot: { prompt: string; style: string; length: string },
        model: string,
        text: string,
        status: "success" | "failed",
        durationMs: number,
        error?: string,
    ): NovelLog => ({
        id: nanoid(),
        createdAt: Date.now(),
        title: snapshot.prompt.slice(0, 20) || "未命名",
        prompt: snapshot.prompt,
        time: new Date().toLocaleString("zh-CN", { hour12: false }),
        model,
        config: {
            model: effectiveConfig.model,
            textModel: effectiveConfig.textModel,
            reasoningEffort,
        },
        style: snapshot.style,
        length: snapshot.length,
        count,
        durationMs,
        status,
        text: status === "success" ? text : undefined,
        error,
    });

    const handleAssetInsert = async (payload: CanvasAssetInput, _signal: AbortSignal) => {
        if (payload.kind === "text") {
            setPrompt(payload.content);
        }
        setAssetPickerOpen(false);
    };

    return (
        <div className="flex h-full flex-col overflow-hidden bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
            <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[300px_minmax(0,1fr)] lg:overflow-hidden xl:grid-cols-[320px_minmax(0,1fr)]">
                {/* 左侧：日志 */}
                <aside className="thin-scrollbar hidden min-h-0 overflow-y-auto rounded-lg border border-stone-200 bg-card p-4 shadow-sm dark:border-stone-800 lg:block">
                    <NovelLogPanel
                        logs={logs}
                        selectedLogIds={selectedLogIds}
                        activeLogId={previewLog?.id}
                        onSelectedLogIdsChange={setSelectedLogIds}
                        onCreateSession={createSession}
                        onDeleteSelected={() => setDeleteConfirmOpen(true)}
                        onPreviewLog={previewGenerationLog}
                    />
                </aside>

                {/* 中间 + 右侧 */}
                <section className="grid gap-3 lg:min-h-0 lg:overflow-hidden xl:grid-cols-[420px_minmax(0,1fr)]">
                    {/* 输入 + 设置 */}
                    <div className="thin-scrollbar flex flex-col rounded-lg border border-stone-200 bg-card p-4 shadow-sm dark:border-stone-800 lg:min-h-0 lg:overflow-y-auto">
                        <div className="flex items-start justify-between gap-3">
                            <h1 className="text-2xl font-semibold text-stone-950 dark:text-stone-100">AI 小说工作台</h1>
                            <div className="flex shrink-0 gap-2 lg:hidden">
                                <Button size="sm" variant="outline" onClick={() => setLogsOpen(true)}>
                                    <History className="size-3.5" />
                                    日志
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => setSettingsOpen(true)}>
                                    <SlidersHorizontal className="size-3.5" />
                                    设置
                                </Button>
                            </div>
                        </div>

                        <div className="mt-6 space-y-5">
                            {/* 提示词 */}
                            <div>
                                <div className="mb-2 flex items-center justify-between gap-3">
                                    <span className="text-base font-semibold">提示词</span>
                                    <div className="flex gap-2">
                                        <Button size="sm" variant="ghost" onClick={() => setPromptDialogOpen(true)}>
                                            <BookOpen className="size-3.5" />
                                            素材库
                                        </Button>
                                        <Button size="sm" variant="ghost" onClick={() => setAssetPickerOpen(true)}>
                                            <FolderPlus className="size-3.5" />
                                            资产
                                        </Button>
                                    </div>
                                </div>
                                <Textarea
                                    value={prompt}
                                    onChange={(e) => setPrompt(e.target.value)}
                                    rows={8}
                                    placeholder="描述故事设定、人物、冲突或主题，AI 将为你创作完整小说片段"
                                />
                            </div>

                            {/* 风格 */}
                            <div>
                                <Label className="mb-1.5 block text-base font-semibold">风格</Label>
                                <Select value={style} onValueChange={setStyle}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {STYLES.map((s) => (
                                            <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            {/* 篇幅 */}
                            <div>
                                <Label className="mb-1.5 block text-base font-semibold">篇幅</Label>
                                <Select value={length} onValueChange={setLength}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {LENGTHS.map((l) => (
                                            <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            {/* 模型 */}
                            <div>
                                <Label className="mb-1.5 block text-base font-semibold">模型</Label>
                                <ModelPicker
                                    config={effectiveConfig}
                                    value={model}
                                    onChange={(value) => updateConfig("textModel", value)}
                                    capability="text"
                                    fullWidth
                                    onMissingConfig={() => openConfigDialog(false)}
                                />
                            </div>

                            {/* 推理深度 */}
                            <div>
                                <Label className="mb-1.5 block text-base font-semibold">推理深度</Label>
                                <Select value={reasoningEffort} onValueChange={(v) => setReasoningEffort(v as ReasoningEffort)}>
                                    <SelectTrigger className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {REASONING_EFFORTS.map((r) => (
                                            <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className="mt-auto pt-6">
                            {running ? (
                                <Button variant="destructive" size="lg" className="w-full" onClick={stopGeneration}>
                                    <Trash2 className="size-4" />
                                    停止生成
                                </Button>
                            ) : (
                                <Button size="lg" className="w-full" disabled={!canGenerate} onClick={() => void generate()}>
                                    <Sparkles className="size-4" />
                                    生成小说
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* 结果面板 */}
                    <div className="thin-scrollbar rounded-lg border border-stone-200 bg-card p-4 shadow-sm dark:border-stone-800 lg:min-h-0 lg:overflow-y-auto lg:p-5">
                        <div className="mb-4 flex items-center justify-between gap-3">
                            <h2 className="text-xl font-semibold">生成小说</h2>
                            {running ? (
                                <span className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-500 dark:bg-stone-800 dark:text-stone-400">
                                    等待中 · {formatDuration(elapsedMs)}
                                </span>
                            ) : null}
                        </div>
                        {results.length ? (
                            <div className="grid gap-4">
                                {results.map((result) => (
                                    <NovelResultCard
                                        key={result.id}
                                        result={result}
                                        running={running}
                                        onStop={stopGeneration}
                                        onCopy={copyResult}
                                        onDownload={downloadResult}
                                        onSaveAsset={saveResultToAssets}
                                        onRetry={() => void generate()}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className="flex min-h-[320px] flex-col items-center justify-center rounded-lg border border-dashed border-stone-300 text-center dark:border-stone-700 lg:min-h-[560px]">
                                <BookOpen className="mb-4 size-11 text-stone-400" />
                                <p className="text-sm text-stone-500 dark:text-stone-400">还没有生成小说</p>
                            </div>
                        )}
                    </div>
                </section>
            </main>

            {/* 移动端日志抽屉（简版：直接 inline 展示） */}
            {logsOpen && (
                <div className="fixed inset-x-0 bottom-0 z-50 max-h-[70vh] overflow-y-auto rounded-t-xl border-t bg-card p-4 shadow-lg dark:bg-stone-950 lg:hidden">
                    <div className="mb-3 flex items-center justify-between">
                        <h2 className="text-base font-semibold">生成日志</h2>
                        <Button size="sm" variant="ghost" onClick={() => setLogsOpen(false)}>关闭</Button>
                    </div>
                    <NovelLogPanel
                        logs={logs}
                        selectedLogIds={selectedLogIds}
                        activeLogId={previewLog?.id}
                        onSelectedLogIdsChange={setSelectedLogIds}
                        onCreateSession={createSession}
                        onDeleteSelected={() => setDeleteConfirmOpen(true)}
                        onPreviewLog={previewGenerationLog}
                    />
                </div>
            )}

            {/* 素材库 */}
            <PromptSelectDialog open={promptDialogOpen} onOpenChange={setPromptDialogOpen} onSelect={setPrompt} />

            {/* 资产选择器 */}
            <AssetPickerModal
                open={assetPickerOpen}
                kinds={["text"]}
                onInsert={handleAssetInsert}
                onClose={() => setAssetPickerOpen(false)}
            />

            {/* 删除确认 */}
            <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>删除日志</AlertDialogTitle>
                        <AlertDialogDescription>
                            确定删除选中的 {selectedLogIds.length} 条日志？此操作不可恢复。
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>取消</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setDeleteConfirmOpen(false);
                                deleteSelectedLogs();
                            }}
                        >
                            删除
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

// ── 结果卡片 ─────────────────────────────────────────────────────

function NovelResultCard({
    result,
    running,
    onStop,
    onCopy,
    onDownload,
    onSaveAsset,
    onRetry,
}: {
    result: NovelResult;
    running: boolean;
    onStop: () => void;
    onCopy: (text: string) => void;
    onDownload: (text: string) => void;
    onSaveAsset: (text: string) => void;
    onRetry: () => void;
}) {
    if (result.status === "pending") {
        return (
            <div className="relative overflow-hidden rounded-lg border border-dashed border-stone-300 bg-stone-50 dark:border-stone-700 dark:bg-stone-900">
                <div className="flex aspect-video flex-col items-center justify-center gap-2 p-8 text-sm text-stone-500 dark:text-stone-400">
                    <LoaderCircle className="size-6 animate-spin" />
                    <span>正在生成…</span>
                </div>
            </div>
        );
    }

    if (result.status === "failed") {
        return (
            <div className="overflow-hidden rounded-lg border border-red-200 bg-red-50 dark:border-red-950 dark:bg-red-950/20">
                <div className="flex flex-col items-center justify-center gap-3 p-5 text-center">
                    <div className="text-sm font-medium text-red-600 dark:text-red-300">生成失败</div>
                    <p className="max-h-24 overflow-hidden text-xs text-red-500 dark:text-red-300">
                        {result.error || "生成失败，请稍后重试。"}
                    </p>
                </div>
                <div className="flex justify-end border-t border-red-200 p-3 dark:border-red-950">
                    <Button size="sm" variant="destructive" onClick={onRetry}>重试</Button>
                </div>
            </div>
        );
    }

    // streaming 或 success
    const wordCount = result.text ? result.text.length : 0;
    return (
        <div className="overflow-hidden rounded-lg border border-stone-200 bg-background dark:border-stone-800">
            <div className="max-h-96 overflow-y-auto p-4 font-serif text-sm leading-relaxed text-stone-800 dark:text-stone-200">
                {result.text ? (
                    <div className="whitespace-pre-wrap">{result.text}</div>
                ) : (
                    <div className="flex items-center gap-2 text-stone-400">
                        <LoaderCircle className="size-4 animate-spin" />
                        正在生成…
                    </div>
                )}
                {result.status === "streaming" && <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-stone-400" />}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-stone-200 px-3 py-2.5 dark:border-stone-800">
                <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
                    <span>{wordCount} 字</span>
                </div>
                <div className="flex shrink-0 gap-1">
                    {result.status === "streaming" ? (
                        <Button size="sm" variant="destructive" onClick={onStop}>
                            <Trash2 className="size-3.5" />
                            停止
                        </Button>
                    ) : (
                        <>
                            <Button size="sm" variant="outline" onClick={() => onSaveAsset(result.text)}>
                                <FolderPlus className="size-3.5" />
                                收藏
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => onCopy(result.text)}>
                                <Copy className="size-3.5" />
                                复制
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => onDownload(result.text)}>
                                <Download className="size-3.5" />
                                下载
                            </Button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

// ── 日志面板 ─────────────────────────────────────────────────────

function NovelLogPanel({
    logs,
    selectedLogIds,
    activeLogId,
    onSelectedLogIdsChange,
    onCreateSession,
    onDeleteSelected,
    onPreviewLog,
}: {
    logs: NovelLog[];
    selectedLogIds: string[];
    activeLogId?: string;
    onSelectedLogIdsChange: (ids: string[]) => void;
    onCreateSession: () => void;
    onDeleteSelected: () => void;
    onPreviewLog: (log: NovelLog) => void;
}) {
    const allSelected = Boolean(logs.length) && selectedLogIds.length === logs.length;
    const toggleAll = () => onSelectedLogIdsChange(allSelected ? [] : logs.map((log) => log.id));

    return (
        <>
            <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold">生成日志</h2>
                <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-500 dark:bg-stone-800 dark:text-stone-400">{logs.length}</span>
            </div>
            <div className="mb-4 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={onCreateSession}>
                    <Plus className="size-3.5" />
                    新建
                </Button>
                <Button size="sm" variant="outline" disabled={!logs.length} onClick={toggleAll}>
                    <CheckSquare className="size-3.5" />
                    {allSelected ? "取消全选" : "全选"}
                </Button>
                <Button size="sm" variant="destructive" disabled={!selectedLogIds.length} onClick={onDeleteSelected}>
                    <Trash2 className="size-3.5" />
                    删除
                </Button>
            </div>
            <div className="space-y-3">
                {logs.map((log) => (
                    <NovelLogCard
                        key={log.id}
                        log={log}
                        selected={selectedLogIds.includes(log.id)}
                        active={activeLogId === log.id}
                        onSelectedChange={(checked) =>
                            onSelectedLogIdsChange(checked ? [...selectedLogIds, log.id] : selectedLogIds.filter((id) => id !== log.id))
                        }
                        onClick={() => onPreviewLog(log)}
                    />
                ))}
                {!logs.length ? (
                    <div className="flex min-h-48 items-center justify-center rounded-lg border border-dashed border-stone-300 text-center text-sm text-stone-500 dark:border-stone-700">
                        还没有生成日志
                    </div>
                ) : null}
            </div>
        </>
    );
}

function NovelLogCard({
    log,
    selected,
    active,
    onSelectedChange,
    onClick,
}: {
    log: NovelLog;
    selected: boolean;
    active: boolean;
    onSelectedChange: (checked: boolean) => void;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            className={cn(
                "block w-full rounded-lg border p-2 text-left transition",
                active
                    ? "border-stone-900 bg-blue-50 dark:border-stone-100 dark:bg-blue-950/20"
                    : "border-stone-200 bg-background hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-900",
            )}
            onClick={onClick}
        >
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2">
                <input
                    type="checkbox"
                    checked={selected}
                    onChange={(e) => onSelectedChange(e.target.checked)}
                    onClick={(e) => e.stopPropagation()}
                    className="mt-0.5 size-4 accent-stone-800 dark:accent-stone-200"
                />
                <div className="min-w-0">
                    <div className="truncate text-sm font-semibold leading-5">{log.title}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                        <span className="rounded bg-stone-100 px-1.5 text-[10px] leading-none text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                            {styleLabel(log.style)}
                        </span>
                        <span className="rounded bg-stone-100 px-1.5 text-[10px] leading-none text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                            {lengthLabel(log.length)}
                        </span>
                    </div>
                </div>
                <div className="grid justify-items-end gap-1">
                    <span
                        className={cn(
                            "rounded px-1.5 text-[10px] leading-none",
                            log.status === "success"
                                ? "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                                : "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300",
                        )}
                    >
                        {log.status === "success" ? "成功" : "失败"}
                    </span>
                    <span className="rounded bg-green-100 px-1.5 text-[10px] leading-none text-green-700 dark:bg-green-950/40 dark:text-green-300">
                        {formatDuration(log.durationMs)}
                    </span>
                </div>
            </div>
        </button>
    );
}
