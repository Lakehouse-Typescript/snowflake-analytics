import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const projectDirectory = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: resolve(projectDirectory, "web"),
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3010"
      }
    }
  },
  build: {
    outDir: resolve(projectDirectory, "dist/web"),
    emptyOutDir: true
  }
});
