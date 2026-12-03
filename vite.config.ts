import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function localApiPlugin(): Plugin {
  return {
    name: "hangarflow-local-api",
    async configureServer(server) {
      const { createDevApiMiddleware } = await import("./server/dev-api.ts");
      server.middlewares.use(createDevApiMiddleware());
    },
  };
}

export default defineConfig({
  plugins: [react(), localApiPlugin()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: false,
  },
});
