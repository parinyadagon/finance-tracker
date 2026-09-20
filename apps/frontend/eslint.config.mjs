import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const parentRelativeImport = {
  regex: "^\\.\\./",
  message: "Use the @/ alias when importing across directories.",
};

const sharedLayerImports = {
  regex: "^@/(?:app|features)(?:/|$)",
  message: "Shared frontend layers must not depend on app or feature modules.",
};

const appFeatureInternals = {
  regex: "^@/features/[^/]+(?:$|/(?!server$|client$).+)",
  message: "App composition must use a feature's server or client entrypoint.",
};

const authFeatureImports = {
  regex: "^@/(?:app(?:/|$)|features/(?!auth(?:/|$)))",
  message: "Auth must not depend on app or another feature's internals.",
};

const generatedImports = {
  regex: "^@/(?!lib/api/generated(?:/|$))",
  message: "Generated contracts must not depend on handwritten frontend code.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{ts,tsx,mts}"],
    ignores: ["lib/api/generated/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [parentRelativeImport] },
      ],
    },
  },
  {
    files: [
      "components/**/*.{ts,tsx}",
      "lib/**/*.{ts,tsx}",
      "providers/**/*.{ts,tsx}",
    ],
    ignores: ["lib/api/generated/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [parentRelativeImport, sharedLayerImports] },
      ],
    },
  },
  {
    files: ["features/auth/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [parentRelativeImport, authFeatureImports] },
      ],
    },
  },
  {
    files: ["app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [parentRelativeImport, appFeatureInternals] },
      ],
    },
  },
  {
    files: ["lib/api/generated/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [parentRelativeImport, generatedImports] },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
