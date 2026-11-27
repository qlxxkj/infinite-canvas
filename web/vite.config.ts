import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

import { parseChangelog } from "./src/lib/release";

const webDir = dirname(fileURLToPath(import.meta.url));
const localVersion = readFileSync(resolve(webDir, "../VERSION"), "utf8").trim() || "dev";
const localChangelog = readFileSync(resolve(webDir, "../CHANGELOG.md"), "utf8");

// Expose /plugins/index.json with local plugin files from public/plugins.
// The frontend can discover and list them when enabled; development reads the directory live, while builds emit a static registry.
function localPluginsManifest(): Plugin {
    const pluginsDir = resolve(webDir, "public/plugins");
    const listLocalPlugins = () => {
        try {
            return readdirSync(pluginsDir)
                .filter((file) => file.endsWith(".js"))
                .sort()
                .map((file) => `/plugins/${file}`);
        } catch {
            return [];
        }
    };
    return {
        name: "local-plugins-manifest",
        configureServer(server) {
            server.middlewares.use("/plugins/index.json", (_req, res) => {
                res.setHeader("Content-Type", "application/json");
                res.end(JSON.stringify(listLocalPlugins()));
            });
        },
        generateBundle() {
            this.emitFile({ type: "asset", fileName: "plugins/index.json", source: JSON.stringify(listLocalPlugins()) });
        },
    };
}

export default defineConfig({
    base: process.env.VITE_BASE || "/",
    plugins: [react(), localPluginsManifest()],
    resolve: {
        alias: {
            "@": resolve(webDir, "src"),
        },
    },
    define: {
        __APP_VERSION__: JSON.stringify(localVersion),
        __APP_RELEASES__: JSON.stringify(parseChangelog(localChangelog)),
    },
    build: {
        // Split heavyweight vendors out of the entry chunk so first paint no longer
        // ships the whole antd + pro-components + CodeMirror bundle. Each vendor
        // is cached separately (content-hashed) and only its actual routes pull it in.
        rollupOptions: {
            output: {
                // Split only third-party vendors into their own cached chunks so the
                // app's lazy route imports (React.lazy on /image /video /canvas ...) still
                // produce per-route dynamic chunks instead of being folded into one blob.
                manualChunks: (id) => {
                    if (!id.includes("node_modules")) return undefined;
                    if (id.includes("antd") || id.includes("@ant-design")) return "antd";
                    if (id.includes("@codemirror") || id.includes("@uiw/react-codemirror")) return "codemirror";
                    if (id.includes("/react/") || id.includes("react-dom") || id.includes("react-router") || id.includes("@tanstack")) return "react-vendor";
                    if (id.includes("i18next") || id.includes("react-i18next")) return "i18n";
                    // motion (framer-motion) is intentionally NOT split: it is imported by
                    // both the antd chunk and the app entry, so a separate chunk would create
                    // a motion -> antd -> motion circular import. Let it ride the entry.
                    return undefined;
                },
            },
        },
        // Cap how many vendor chunks the browser preloads; only the ones the
        // entry actually uses get `<link rel="modulepreload">` injected.
        modulePreload: { polyfill: false },
    },
});
