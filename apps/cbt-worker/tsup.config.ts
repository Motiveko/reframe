import { defineConfig, type Options } from "tsup";

export default defineConfig((options: Options) => ({
  entryPoints: ["src/index.ts"],
  clean: true,
  format: ["cjs"],
  bundle: true,
  noExternal: [/.*/],
  target: "node18",
  platform: "node",
  sourcemap: true,
  ...options,
}));
