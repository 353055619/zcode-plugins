import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "dist-preview/**", "node_modules/**", "plugins/**", "coverage/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-hooks/immutability": "error",
      "react-hooks/purity": "error",
      "react-hooks/set-state-in-render": "error",
      // 这两条为 React 编译器准备：演示动画有意在渲染期间读写 ref（固定布局帧、最新值），
      // 面板打开时也要在挂载后同步外部状态。项目不用编译器，关掉这两条。
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    files: ["scripts/**/*.mjs", "vite.config.mjs", "vite.host.config.mjs", "eslint.config.js", "tests/**/*.mjs"],
    languageOptions: {
      globals: { ...globals.node, ...globals.es2024 },
    },
  },
  {
    files: ["src/server/**/*.ts"],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
);
