import { BookOpen, CheckSquare, Copy, Download, FolderPlus, History, LoaderCircle, Plus, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { App, Button, Checkbox, Drawer, Empty, Input, Modal, Select, Tag, Typography } from "antd";
import localforage from "localforage";
import { nanoid } from "nanoid";
import { saveAs } from "file-saver";
import { useTranslation } from "react-i18next";

import { AssetPickerModal, type InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { ModelPicker } from "@/components/model-picker";
import { PromptSelectDialog } from "@/components/prompts/prompt-select-dialog";
import { useAssetStore } from "@/stores/use-asset-store";
import { useWorkbenchDraft } from "@/hooks/use-workbench-draft";
import { modelOptionLabel, useConfigStore, useEffectiveConfig, type AiConfig, type ReasoningEffort } from "@/stores/use-config-store";
import { requestImageQuestion, type AiTextMessage } from "@/services/api/image";
import { formatDuration } from "@/lib/image-utils";
import i18n from "@/i18n";

type NovelResult = {
    id: string;
    status: "pending" | "streaming" | "success" | "failed";
    text: string;
    error?: string;
};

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

type NovelLogConfig = Pick<AiConfig, "model" | "textModel" | "reasoningEffort">;

const LOG_STORE_KEY = "infinite-canvas:novel_generation_logs";
const logStore = localforage.createInstance({ name: "infinite-canvas", storeName: "novel_generation_logs" });

const STYLES: Array<{ value: string; labelKey: string }> = [
    { value: "wuxia", labelKey: "novelWorkbench.style.wuxia" },
    { value: "xianxia", labelKey: "novelWorkbench.style.xianxia" },
    { value: "sci-fi", labelKey: "novelWorkbench.style.scifi" },
    { value: "mystery", labelKey: "novelWorkbench.style.mystery" },
    { value: "romance", labelKey: "novelWorkbench.style.romance" },
    { value: "fantasy", labelKey: "novelWorkbench.style.fantasy" },
    { value: "historical", labelKey: "novelWorkbench.style.historical" },
    { value: "urban", labelKey: "novelWorkbench.style.urban" },
    { value: "suspense", labelKey: "novelWorkbench.style.suspense" },
    { value: "slice-of-life", labelKey: "novelWorkbench.style.sliceOfLife" },
];

const LENGTHS: Array<{ value: string; labelKey: string }> = [
    { value: "short", labelKey: "novelWorkbench.length.short" },
    { value: "medium", labelKey: "novelWorkbench.length.medium" },
    { value: "long", labelKey: "novelWorkbench.length.long" },
    { value: "chapter", labelKey: "novelWorkbench.length.chapter" },
];

const REASONING_EFFORTS: Array<{ value: ReasoningEffort; labelKey: string }> = [
    { value: "auto", labelKey: "settingsPanels.common.auto" },
    { value: "low", labelKey: "settingsPanels.common.low" },
    { value: "medium", labelKey: "settingsPanels.common.medium" },
    { value: "high", labelKey: "settingsPanels.common.high" },
    { value: "xhigh", labelKey: "settingsPanels.common.xhigh" },
];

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

export default function NovelPage() {
    const { message, modal } = App.useApp();
    const { t } = useTranslation();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const startedAtRef = useRef(0);

    const effectiveConfig = useEffectiveConfig();
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const addAsset = useAssetStore((state) => state.addAsset);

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
    const [selectedLogIds, setSelectedLogIds] = useState<string[]>([]);
    const [previewLog, setPreviewLog] = useState<NovelLog | null>(null);
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

    const model = effectiveConfig.textModel || effectiveConfig.model;
    const canGenerate = Boolean(prompt.trim());

    useEffect(() => {
        if (!running || !startedAtRef.current) return;
        const timer = window.setInterval(() => setElapsedMs(performance.now() - startedAtRef.current), 1000);
        return () => window.clearInterval(timer);
    }, [running]);

    useEffect(() => {
        void refreshLogs();
    }, []);

    // Cleanup on unmount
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
                const errMsg = t("apiErrors.noContent");
                setResults((prev) => prev.map((r) => (r.id === resultId ? { ...r, status: "failed" as const, error: errMsg } : r)));
                await saveLog(buildLog(snapshot, model, errMsg, "failed", 0));
                message.error(errMsg);
            } else {
                setResults((prev) => prev.map((r) => (r.id === resultId ? { ...r, status: "success" as const, text: collectedText } : r)));
                const durationMs = performance.now() - startedAtRef.current;
                await saveLog(buildLog(snapshot, model, collectedText, "success", durationMs));
                message.success(t("novelWorkbench.generated"));
            }
        } catch (error) {
            const errMsg = error instanceof Error ? error.message : t("workbench.generationFailed");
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
                message.error(errMsg);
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
            message.error(t("novelWorkbench.promptRequired"));
            return null;
        }
        if (!isAiConfigReady(effectiveConfig, model)) {
            message.warning(t("workbench.configFirst"));
            openConfigDialog(true);
            return null;
        }
        return { prompt: text, style, length, count };
    };

    const copyResult = (text: string) => {
        void navigator.clipboard.writeText(text).then(() => message.success(t("common.copied")));
    };

    const downloadResult = (text: string) => {
        const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
        const title = prompt.slice(0, 20).replace(/[/\\:*?"<>|]/g, " ") || t("workbench.untitled");
        saveAs(blob, `${title}.md`);
    };

    const saveResultToAssets = (text: string) => {
        addAsset({
            kind: "text",
            title: prompt.slice(0, 40) || t("workbench.untitled"),
            coverUrl: "",
            tags: [style],
            source: t("novelWorkbench.source"),
            data: { content: text },
            metadata: { source: "novel-page", prompt, style, length },
        });
        message.success(t("common.addedToAssets"));
    };

    const insertPickedAsset = (payload: InsertAssetPayload) => {
        if (payload.kind === "text") {
            setPrompt(payload.content);
        }
        setAssetPickerOpen(false);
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

    const buildLog = (snapshot: { prompt: string; style: string; length: string }, model: string, text: string, status: "success" | "failed", durationMs: number, error?: string): NovelLog => {
        return {
            id: nanoid(),
            createdAt: Date.now(),
            title: snapshot.prompt.slice(0, 20) || i18n.t("workbench.untitled"),
            prompt: snapshot.prompt,
            time: new Date().toLocaleString(i18n.resolvedLanguage, { hour12: false }),
            model,
            config: {
                model: effectiveConfig.model,
                textModel: effectiveConfig.textModel,
                reasoningEffort: reasoningEffort,
            },
            style: snapshot.style,
            length: snapshot.length,
            count,
            durationMs,
            status,
            text: status === "success" ? text : undefined,
            error,
        };
    };

    return (
        <div className="flex h-full flex-col overflow-hidden bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
            <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[300px_minmax(0,1fr)] lg:overflow-hidden xl:grid-cols-[320px_minmax(0,1fr)]">
                {/* Left: Logs */}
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

                {/* Center: Prompt + Settings | Right: Results */}
                <section className="grid gap-3 lg:min-h-0 lg:overflow-hidden xl:grid-cols-[420px_minmax(0,1fr)]">
                    <div className="thin-scrollbar flex flex-col rounded-lg border border-stone-200 bg-card p-4 shadow-sm dark:border-stone-800 lg:min-h-0 lg:overflow-y-auto">
                        <div className="flex items-start justify-between gap-3">
                            <h1 className="text-2xl font-semibold text-stone-950 dark:text-stone-100">{t("novelWorkbench.title")}</h1>
                            <div className="flex shrink-0 gap-2 lg:hidden">
                                <Button size="small" icon={<History className="size-4" />} onClick={() => setLogsOpen(true)}>
                                    {t("workbench.logs")}
                                </Button>
                                <Button size="small" icon={<SlidersHorizontal className="size-4" />} onClick={() => setSettingsOpen(true)}>
                                    {t("workbench.settings")}
                                </Button>
                            </div>
                        </div>

                        <div className="mt-6 space-y-5">
                            {/* Prompt */}
                            <div>
                                <div className="mb-2 flex items-center justify-between gap-3">
                                    <span className="text-base font-semibold">{t("workbench.prompt")}</span>
                                    <div className="flex gap-2">
                                        <Button size="small" icon={<BookOpen className="size-3.5" />} onClick={() => setPromptDialogOpen(true)}>
                                            {t("workbench.viewPrompts")}
                                        </Button>
                                        <Button size="small" icon={<FolderPlus className="size-3.5" />} onClick={() => setAssetPickerOpen(true)}>
                                            {t("workbench.viewAssets")}
                                        </Button>
                                    </div>
                                </div>
                                <Input.TextArea
                                    value={prompt}
                                    onChange={(event) => setPrompt(event.target.value)}
                                    rows={8}
                                    placeholder={t("novelWorkbench.promptPlaceholder")}
                                />
                            </div>

                            {/* Style */}
                            <div>
                                <span className="mb-1.5 block text-base font-semibold">{t("novelWorkbench.style")}</span>
                                <Select
                                    value={style}
                                    onChange={setStyle}
                                    className="w-full"
                                    options={STYLES.map((s) => ({ value: s.value, label: t(s.labelKey) }))}
                                />
                            </div>

                            {/* Length */}
                            <div>
                                <span className="mb-1.5 block text-base font-semibold">{t("novelWorkbench.length")}</span>
                                <Select
                                    value={length}
                                    onChange={setLength}
                                    className="w-full"
                                    options={LENGTHS.map((l) => ({ value: l.value, label: t(l.labelKey) }))}
                                />
                            </div>

                            {/* Count */}
                            <div>
                                <span className="mb-1.5 block text-base font-semibold">{t("novelWorkbench.count")}</span>
                                <Input
                                    type="number"
                                    min={1}
                                    max={5}
                                    value={count}
                                    onChange={(e) => setCount(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                                />
                            </div>

                            {/* Model */}
                            <div>
                                <span className="mb-1.5 block text-base font-semibold">{t("workbench.model")}</span>
                                <ModelPicker
                                    config={effectiveConfig}
                                    value={model}
                                    onChange={(value) => updateConfig("textModel", value)}
                                    capability="text"
                                    fullWidth
                                    onMissingConfig={() => openConfigDialog(false)}
                                />
                            </div>

                            {/* Reasoning Effort */}
                            <div>
                                <span className="mb-1.5 block text-base font-semibold">{t("settingsPanels.text.reasoning")}</span>
                                <Select
                                    value={reasoningEffort}
                                    onChange={(value) => setReasoningEffort(value)}
                                    className="w-full"
                                    options={REASONING_EFFORTS.map((r) => ({ value: r.value, label: t(r.labelKey) }))}
                                />
                            </div>

                            {/* Model summary (mobile) */}
                            <div className="flex items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm dark:border-stone-800 dark:bg-stone-900 sm:hidden">
                                <span className="truncate text-stone-500 dark:text-stone-400">{modelOptionLabel(effectiveConfig, model)}</span>
                                <Button size="small" type="text" icon={<SlidersHorizontal className="size-4" />} onClick={() => setSettingsOpen(true)}>
                                    {t("workbench.adjust")}
                                </Button>
                            </div>
                        </div>

                        <div className="mt-auto pt-6">
                            {running ? (
                                <Button danger block icon={<Trash2 className="size-4" />} onClick={stopGeneration}>
                                    {t("novelWorkbench.stop")}
                                </Button>
                            ) : (
                                <Button type="primary" size="large" block icon={<Sparkles className="size-4" />} disabled={!canGenerate} onClick={() => void generate()}>
                                    {t("workbench.generate")}
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Results panel */}
                    <div className="thin-scrollbar rounded-lg border border-stone-200 bg-card p-4 shadow-sm dark:border-stone-800 lg:min-h-0 lg:overflow-y-auto lg:p-5">
                        <div className="mb-4 flex items-center justify-between gap-3">
                            <h2 className="text-xl font-semibold">{t("workbench.results")}</h2>
                            {running ? (
                                <Tag className="m-0 px-2 py-1">{t("workbench.waiting", { time: formatDuration(elapsedMs) })}</Tag>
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
                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("novelWorkbench.empty")} />
                            </div>
                        )}
                    </div>
                </section>
            </main>

            {/* Mobile drawers */}
            <Drawer title={t("workbench.logs")} placement="bottom" size="large" open={logsOpen} onClose={() => setLogsOpen(false)}>
                <NovelLogPanel
                    logs={logs}
                    selectedLogIds={selectedLogIds}
                    activeLogId={previewLog?.id}
                    onSelectedLogIdsChange={setSelectedLogIds}
                    onCreateSession={createSession}
                    onDeleteSelected={() => setDeleteConfirmOpen(true)}
                    onPreviewLog={previewGenerationLog}
                />
            </Drawer>
            <Drawer title={t("workbench.settings")} placement="bottom" height="82vh" open={settingsOpen} onClose={() => setSettingsOpen(false)}>
                <div className="grid grid-cols-2 gap-3 pb-4">
                    <div>
                        <span className="mb-1.5 block text-sm font-semibold">{t("workbench.model")}</span>
                        <ModelPicker
                            config={effectiveConfig}
                            value={model}
                            onChange={(value) => updateConfig("textModel", value)}
                            capability="text"
                            fullWidth
                            onMissingConfig={() => openConfigDialog(false)}
                        />
                    </div>
                </div>
            </Drawer>
            <PromptSelectDialog open={promptDialogOpen} onOpenChange={setPromptDialogOpen} onSelect={setPrompt} />
            <AssetPickerModal open={assetPickerOpen} defaultTab="my-assets" onInsert={insertPickedAsset} onClose={() => setAssetPickerOpen(false)} />
            <Modal
                title={t("workbench.deleteLogs")}
                open={deleteConfirmOpen}
                onCancel={() => setDeleteConfirmOpen(false)}
                onOk={deleteSelectedLogs}
                okText={t("common.delete")}
                okButtonProps={{ danger: true }}
                cancelText={t("common.cancel")}
            >
                {t("workbench.deleteLogsConfirm", { count: selectedLogIds.length })}
            </Modal>
        </div>
    );
}

/* ── Result Card ─────────────────────────────────────────────── */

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
    const { t } = useTranslation();

    if (result.status === "pending") {
        return (
            <div className="relative overflow-hidden rounded-lg border border-dashed border-stone-300 bg-stone-50 dark:border-stone-700 dark:bg-stone-900">
                <div className="flex aspect-video flex-col items-center justify-center gap-2 p-8 text-sm text-stone-500 dark:text-stone-400">
                    <LoaderCircle className="size-6 animate-spin" />
                    <span>{t("workbench.generating")}</span>
                </div>
            </div>
        );
    }

    if (result.status === "failed") {
        return (
            <div className="overflow-hidden rounded-lg border border-red-200 bg-red-50 dark:border-red-950 dark:bg-red-950/20">
                <div className="flex flex-col items-center justify-center gap-3 p-5 text-center">
                    <div className="text-sm font-medium text-red-600 dark:text-red-300">{t("workbench.failed")}</div>
                    <Typography.Paragraph ellipsis={{ rows: 4 }} className="!mb-0 !text-xs !text-red-500 dark:!text-red-300">
                        {result.error || t("workbench.generationFailed")}
                    </Typography.Paragraph>
                </div>
                <div className="flex justify-end border-t border-red-200 p-3 dark:border-red-950">
                    <Button size="small" danger onClick={onRetry}>
                        {t("workbench.retry")}
                    </Button>
                </div>
            </div>
        );
    }

    // streaming or success
    const wordCount = result.text ? result.text.length : 0;
    return (
        <div className="overflow-hidden rounded-lg border border-stone-200 bg-background dark:border-stone-800">
            <div className="max-h-96 overflow-y-auto p-4 font-serif text-sm leading-relaxed text-stone-800 dark:text-stone-200">
                {result.text ? (
                    <div className="whitespace-pre-wrap">{result.text}</div>
                ) : (
                    <div className="flex items-center gap-2 text-stone-400">
                        <LoaderCircle className="size-4 animate-spin" />
                        {t("workbench.generating")}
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
                        <Button size="small" danger icon={<Trash2 className="size-3.5" />} onClick={onStop}>
                            {t("novelWorkbench.stop")}
                        </Button>
                    ) : (
                        <>
                            <Button size="small" icon={<FolderPlus className="size-3.5" />} onClick={() => onSaveAsset(result.text)}>
                                {t("common.addToAssets")}
                            </Button>
                            <Button size="small" icon={<Copy className="size-3.5" />} onClick={() => onCopy(result.text)}>
                                {t("common.copy")}
                            </Button>
                            <Button size="small" icon={<Download className="size-3.5" />} onClick={() => onDownload(result.text)}>
                                {t("common.download")}
                            </Button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

/* ── Log Panel ───────────────────────────────────────────────── */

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
    const { t } = useTranslation();
    const allSelected = Boolean(logs.length) && selectedLogIds.length === logs.length;
    const toggleAll = () => onSelectedLogIdsChange(allSelected ? [] : logs.map((log) => log.id));

    return (
        <>
            <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold">{t("workbench.logs")}</h2>
                <Tag className="m-0">{logs.length}</Tag>
            </div>
            <div className="mb-4 flex flex-wrap gap-2">
                <Button size="small" icon={<Plus className="size-3.5" />} onClick={onCreateSession}>
                    {t("workbench.new")}
                </Button>
                <Button size="small" icon={<CheckSquare className="size-3.5" />} disabled={!logs.length} onClick={toggleAll}>
                    {allSelected ? t("common.cancel") : t("workbench.selectAll")}
                </Button>
                <Button size="small" danger icon={<Trash2 className="size-3.5" />} disabled={!selectedLogIds.length} onClick={onDeleteSelected}>
                    {t("common.delete")}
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
                        {t("workbench.noLogs")}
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
    const { t } = useTranslation();
    return (
        <button
            type="button"
            className={`block w-full rounded-lg border p-2 text-left transition ${
                active
                    ? "border-stone-900 bg-blue-50 dark:border-stone-100 dark:bg-blue-950/20"
                    : "border-stone-200 bg-background hover:bg-stone-50 dark:border-stone-800 dark:hover:bg-stone-900"
            }`}
            onClick={onClick}
        >
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2">
                <Checkbox className="mt-0.5" checked={selected} onClick={(event) => event.stopPropagation()} onChange={(event) => onSelectedChange(event.target.checked)} />
                <div className="min-w-0">
                    <div className="truncate text-sm font-semibold leading-5">{log.title}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                        <Tag className="m-0 flex h-5 items-center rounded px-1.5 text-[10px] leading-none">{t(`novelWorkbench.style.${log.style}`)}</Tag>
                        <Tag className="m-0 flex h-5 items-center rounded px-1.5 text-[10px] leading-none">{t(`novelWorkbench.length.${log.length}`)}</Tag>
                    </div>
                </div>
                <div className="grid justify-items-end gap-1">
                    <Tag
                        className="m-0 flex h-5 items-center rounded px-1.5 text-[10px] leading-none"
                        color={log.status === "success" ? "blue" : "red"}
                    >
                        {t(`workbench.${log.status === "success" ? "success" : "failed"}`)}
                    </Tag>
                    <Tag className="m-0 flex h-5 items-center rounded px-1.5 text-[10px] leading-none" color="green">
                        {formatDuration(log.durationMs)}
                    </Tag>
                </div>
            </div>
        </button>
    );
}
