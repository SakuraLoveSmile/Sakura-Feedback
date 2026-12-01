import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

export default defineConfig({
  base: "/admin/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  define: {
    // 管理端自身版本（反馈组件的 app-version 上报值）：构建期常量，与 package.json 同步。
    __ADMIN_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // 独立缓存基础 UI 库和宿主反馈组件，管理页业务代码改动只更新较小的主包。
          if (
            id.includes("/node_modules/radix-ui/") ||
            id.includes("/node_modules/@radix-ui/") ||
            id.includes("/node_modules/lucide-react/") ||
            id.includes("/node_modules/cmdk/") ||
            id.includes("/node_modules/sonner/") ||
            id.includes("/node_modules/react-resizable-panels/")
          ) {
            return "admin-ui";
          }
          if (id.endsWith("/packages/web/dist/feedback-web.js")) return "feedback-widget";
          return undefined;
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": "http://localhost:8787",
      "/login": "http://localhost:8787",
    },
  },
});
