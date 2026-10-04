import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { readdirSync } from "node:fs";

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

// Check the actual directive, including client modules whose names do not follow a convention.
const clientRuntimeRule = {
  meta: { type: "problem", schema: [], messages: { server: "Client modules must not import server runtime dependencies." } },
  create(context) {
    let client = false;
    function check(node) {
      if (!client || !node.source || node.importKind === "type" || node.exportKind === "type") return;
      if (node.specifiers?.length && node.specifiers.every((item) => item.importKind === "type" || item.exportKind === "type")) return;
      const source = node.source.value?.replace(/\.(?:[cm]?[jt]sx?)$/, "");
      if (typeof source === "string" && /^(?:server-only|next\/headers|@\/lib\/api\/server|(?:@\/features\/|\.\/).*\bserver)$/.test(source)) {
        context.report({ node: node.source, messageId: "server" });
      }
    }
    return {
      Program(node) { client = node.body.some((item) => item.directive === "use client"); },
      ImportDeclaration: check, ExportNamedDeclaration: check, ExportAllDeclaration: check, ImportExpression: check,
    };
  },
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
  {
    plugins: { "finance-boundaries": { rules: { "client-runtime": clientRuntimeRule, "dynamic-imports": dynamicImportsRule } } },
  },
  {
    files: ["**/*.{ts,tsx,mts}"],
    ignores: ["lib/api/generated/**"],
    rules: {
      "finance-boundaries/client-runtime": "error",
      ...importRules([parentRelativeImport]),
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
      ...importRules([parentRelativeImport, sharedLayerImports]),
    },
  },
  ...features.map((feature) => ({
    files: [`features/${feature}/**/*.{ts,tsx}`],
    rules: {
      ...importRules([parentRelativeImport, featureImports(feature)]),
    },
  })),
  ...features.map((feature) => ({
    files: [`features/${feature}/**/*-view.tsx`, ...(existingViews[feature] ?? [])],
    rules: {
      ...importRules([parentRelativeImport, featureImports(feature), viewLogicImports]),
      "no-restricted-globals": ["error", { name: "fetch", message: "Views must receive data through props." }],
      "no-restricted-syntax": ["error", {
        selector: "CallExpression[callee.type='MemberExpression'][callee.property.name='fetch']",
        message: "Views must receive data through props instead of calling a transport.",
      }],
    },
  })),
  {
    files: ["app/**/*.{ts,tsx}"],
    rules: {
      ...importRules([parentRelativeImport, appFeatureInternals]),
    },
  },
  {
    files: ["lib/api/generated/**/*.{ts,tsx}"],
    rules: {
      ...importRules([parentRelativeImport, generatedImports]),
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
