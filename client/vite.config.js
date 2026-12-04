import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { searchForWorkspaceRoot } from "vite";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "secure-localhost-production-fallback",
      apply: "build",
      renderChunk(code) {
        const secureCode = code.replaceAll("http://localhost", "https://localhost");
        return secureCode === code ? null : { code: secureCode, map: null };
      },
    },
  ],
  server: {
    fs: {
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        path.resolve(process.cwd(), ".."),
      ],
    },
  },
});
