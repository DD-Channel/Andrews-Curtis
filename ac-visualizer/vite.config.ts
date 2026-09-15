import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "./",
  publicDir: "data",
  test: { environment: "jsdom", include: ["tests/**/*.test.{ts,tsx}"] },
});
