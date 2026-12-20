import { defineConfig } from "vite";
import dyadComponentTagger from "@dyad-sh/react-vite-component-tagger";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig(() => ({
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true as const,
    hmr: process.env.DISABLE_HMR !== "true",
    watch: {
      ignored: ["**/.git/**", "**/e2e-tests/**", "**/docs/**", "**/supabase/**", "**/dist/**"],
    },
  },
  plugins: [dyadComponentTagger(), react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom"],
  },
  optimizeDeps: {
    include: ["react", "react-dom", "react-dom/client", "next-themes", "sonner"],
  },
}));
