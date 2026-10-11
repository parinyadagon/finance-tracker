import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { readdirSync } from "node:fs";
import { architectureRule } from "./eslint-boundaries.mjs";

const parentRelativeImport = {
  regex: "^(?:\\.\\./|\\./[^/]+/)",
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

const features = readdirSync(new URL("./features/", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory()).map((entry) => entry.name);

function featureImports(feature) {
  return feature === "auth" ? authFeatureImports : {
    regex: `^@/(?:app(?:/|$)|features/(?!${feature}(?:/|$))[^/]+(?:$|/(?!server$|client$).+))`,
    message: "Cross-feature imports must use the owning feature's server or client entrypoint.",
  };
}

const viewLogicImports = {
  regex: "^(?:@/features/[^/]+/(?:.*/)?(?:api(?:/.*)?|client|server|[^/]*schema)|@/lib/api/(?:browser|server)|@/providers/authenticated-user-provider|@hookform/resolvers/.*|react-hook-form|\\./(?:api(?:/.*)?|client|server|[^/]*schema))$",
  allowTypeImports: true,
  message: "Views receive data and form bindings through props; keep API, session and form orchestration in Containers.",
};

const existingViews = {
  accounts: ["features/accounts/account-form-dialog.tsx"],
  auth: ["features/auth/settings/change-password-dialog.tsx"],
  reporting: ["features/reporting/dashboard/dashboard.tsx"],
  transactions: ["features/transactions/recent/recent-transactions.tsx", "features/transactions/components/transaction-type-navigation.tsx"],
};

const dynamicImportsRule = {
  meta: {
    type: "problem",
    schema: [{ type: "object", properties: { patterns: { type: "array", items: { type: "object" } } }, required: ["patterns"], additionalProperties: false }],
    messages: { restricted: "{{message}}" },
  },
  create(context) {
    const patterns = context.options[0].patterns.map((pattern) => ({ ...pattern, matcher: new RegExp(pattern.regex) }));
    return {
      ImportExpression(node) {
        if (typeof node.source.value !== "string") return;
        for (const pattern of patterns) {
          if (pattern.matcher.test(node.source.value)) {
            context.report({ node: node.source, messageId: "restricted", data: { message: pattern.message } });
          }
        }
      },
    };
  },
};

function importRules(patterns) {
  return {
    "no-restricted-imports": ["error", { patterns }],
    "finance-boundaries/dynamic-imports": ["error", { patterns }],
  };
}

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" } },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    ignores: ["lib/api/generated/**"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: ":matches(TSTypeLiteral, TSMappedType)[parent.type!='TSTypeAliasDeclaration']",
        message: "Name object types with a type alias or interface; extract nested shapes into named types.",
      }],
    },
  },
  {
    plugins: { "finance-boundaries": { rules: { "client-runtime": architectureRule, "dynamic-imports": dynamicImportsRule } } },
  },
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    ignores: ["lib/api/generated/**"],
    rules: {
      "finance-boundaries/client-runtime": "error",
      ...importRules([parentRelativeImport]),
    },
  },
  {
    files: [
      "components/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "lib/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "providers/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
    ],
    ignores: ["lib/api/generated/**"],
    rules: {
      ...importRules([parentRelativeImport, sharedLayerImports]),
    },
  },
  ...features.map((feature) => ({
    files: [`features/${feature}/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}`],
    rules: {
      ...importRules([parentRelativeImport, featureImports(feature)]),
    },
  })),
  ...features.map((feature) => ({
    files: [`features/${feature}/**/*-view.tsx`, ...(existingViews[feature] ?? [])],
    rules: {
      ...importRules([parentRelativeImport, featureImports(feature), viewLogicImports]),
      "no-restricted-globals": ["error", { name: "fetch", message: "Views must receive data through props." }],
    },
  })),
  {
    files: ["app/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    rules: {
      ...importRules([parentRelativeImport, appFeatureInternals]),
    },
  },
  {
    files: ["lib/api/generated/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    rules: {
      ...importRules([parentRelativeImport, generatedImports]),
    },
  },
  {
    // Pinned Ajv standalone output retains universal parameters and branch locals.
    files: ["lib/api/generated/validators/*.mjs"],
    rules: { "@typescript-eslint/no-unused-vars": "off" },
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
