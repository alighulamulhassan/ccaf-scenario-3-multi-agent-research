import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: "web",
  server: {
    port: 5173,
    // Proxy API calls to the agent server so the browser talks to one origin.
    proxy: {
      "/research": "http://localhost:8787",
      "/health": "http://localhost:8787",
    },
  },
});
