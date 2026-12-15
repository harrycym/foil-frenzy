import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  base: "./",
  resolve: {
    // the chain library lives in ../contracts/lib and imports "ethers": use this package's single copy
    alias: { ethers: here("./node_modules/ethers") },
    dedupe: ["ethers"],
  },
  server: { fs: { allow: [here("..")] } },
  build: { target: "es2020", sourcemap: false, chunkSizeWarningLimit: 900 },
});
