import js from "@eslint/js";
import globals from "globals";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";

// Main-process / preload code is CommonJS running in Node; the renderer is
// ESM running in Chromium. They get different globals so a `window` reference
// in main-process code (or `require` in the renderer) is caught.
// Preloads run in the renderer but with Node available, so they get both.
const PRELOAD_FILES = ["preload.js", "popout-preload.js"];
const MAIN_PROCESS_FILES = [
  "index.js",
  "preload.js",
  "popout-preload.js",
  "src/ipc/**/*.js",
  "src/sync/**/*.js",
  "src/db/**/*.js",
  "src/registry/**/*.js",
  "scripts/**/*.cjs",
];

export default [
  { ignores: ["dist/**", "node_modules/**", "screenshots/**"] },
  js.configs.recommended,
  {
    files: MAIN_PROCESS_FILES,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "commonjs",
      globals: { ...globals.node },
    },
  },
  {
    files: PRELOAD_FILES,
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ["src/**/*.{js,jsx}"],
    ignores: MAIN_PROCESS_FILES,
    plugins: { react, "react-hooks": reactHooks },
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, gc: "readonly" },
    },
    settings: { react: { version: "18" } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      "react/prop-types": "off",
      "react/no-unknown-property": [
        "error",
        {
          ignore: [
            "allowpopups",
            "useragent",
            "partition",
            "webpreferences",
            "disablewebsecurity",
          ],
        },
      ],
      "react-hooks/rules-of-hooks": "error",
      // The codebase has deliberate dependency omissions (documented inline
      // with eslint-disable comments). Surface them, don't fail the build.
      "react-hooks/exhaustive-deps": "warn",
      "react/no-unescaped-entities": "warn",
    },
  },
  {
    files: [
      "**/*.test.{js,jsx}",
      "vitest.config.js",
      "eslint.config.mjs",
      "vite.config.js",
    ],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  {
    rules: {
      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "none",
        },
      ],
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Stylistic; the injected-script template strings trip it constantly.
      "no-useless-escape": "warn",
    },
  },
];
