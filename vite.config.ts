import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: "self-host-local-fonts",
    transformIndexHtml(html) {
      if (loadEnv(mode, process.cwd()).VITE_API_BASE_URL === undefined) return html;
      return html.replace(/<link[^>]+https:\/\/fonts\.[^>]+>/g, "");
    }
  }],
  envPrefix: ["VITE_", "REACT_APP_"],
  server: {
    port: 3102,
    open: true
  },
  // SQLite finds its .wasm next to its own module, which pre-bundling would move.
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  worker: { format: "es" },
  build: {
    outDir: "build",
    sourcemap: loadEnv(mode, process.cwd()).VITE_API_BASE_URL === undefined
  },
  define: {
    global: "globalThis",
    // The shared helper reads process.env in local builds. Vite does not
    // transform an import.meta.env reference introduced by another define.
    "process.env": JSON.stringify(loadEnv(mode, process.cwd(), "REACT_APP_"))
  }
}));
