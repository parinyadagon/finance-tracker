import { readFileSync, existsSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.dirname(fileURLToPath(import.meta.url));
const nodeModules = new Set(builtinModules.map((name) => name.replace(/^node:/, "")));
const productionRoots = /^(?:app|features|components|providers|lib)\//;
const assets = /\.(?:css|scss|sass|png|jpe?g|gif|webp|avif|ico|svg|woff2?|ttf)$/;
const existingViews = new Set([
  "features/accounts/account-form-dialog.tsx", "features/auth/settings/change-password-dialog.tsx",
  "features/reporting/dashboard/dashboard.tsx", "features/transactions/recent/recent-transactions.tsx",
  "features/transactions/components/transaction-type-navigation.tsx",
]);

function relative(filename) {
  return path.relative(root, filename).split(path.sep).join("/");
}

function thirdParty(filename) {
  return filename.replaceAll("\\", "/").split("/").some((segment) => segment === "node_modules");
}

function graphModule(filename) {
  return production(filename) || /^lib\/api\/generated\/.*\.[cm]?[jt]sx?$/.test(relative(filename));
}

function production(filename) {
  const name = relative(filename);
  return productionRoots.test(name) && /\.[cm]?[jt]sx?$/.test(name) &&
    !/\.d\.[cm]?ts$|\.(?:test|spec|test-support)\.[cm]?[jt]sx?$/.test(name) &&
    !/(?:^|\/)(?:__tests__|__fixtures__|test|fixtures)\//.test(name) &&
    !name.startsWith("lib/api/generated/");
}

function directive(source, value) {
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === value) return true;
  }
  return false;
}

function lexicalChecker(source) {
  const options = { noLib: true, noResolve: true, allowJs: true };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (filename) => path.resolve(filename) === path.resolve(source.fileName) ? source : undefined;
  return ts.createProgram([source.fileName], options, host).getTypeChecker();
}

function imports(source) {
  const edges = [];
  const issues = [];
  const checker = lexicalChecker(source);
  const commonJsNames = ["require", "exports", "module"];
  const globalObjects = ["globalThis", "window", "self"];
  const unbound = (node) => ts.isIdentifier(node) && !(ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node))?.declarations?.length;
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        let typeOnly = Boolean(node.isTypeOnly || node.importClause?.isTypeOnly);
        const bindings = node.importClause?.namedBindings ?? node.exportClause;
        if (!node.importClause?.name && bindings && (ts.isNamedImports(bindings) || ts.isNamedExports(bindings)) && bindings.elements.length > 0) {
          typeOnly ||= bindings.elements.every((element) => element.isTypeOnly);
        }
        edges.push({ specifier: node.moduleSpecifier.text, typeOnly });
        if (!typeOnly && ["module", "node:module"].includes(node.moduleSpecifier.text)) issues.push("Production modules must not import the Node CommonJS loader package at runtime.");
      }
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      edges.push({ specifier: node.argument.literal.text, typeOnly: true });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const argument = node.arguments[0];
      if (argument && (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument))) {
        edges.push({ specifier: argument.text, typeOnly: false });
        if (["module", "node:module"].includes(argument.text)) issues.push("Production modules must not import the Node CommonJS loader package at runtime.");
      } else {
        issues.push("Computed imports cannot be checked statically; use a literal import.");
      }
    } else if (ts.isImportEqualsDeclaration(node) ||
      (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer &&
        unbound(node.initializer) && globalObjects.includes(node.initializer.text) && node.name.elements.some((element) => {
          let key = element.propertyName ?? element.name;
          if (ts.isComputedPropertyName(key)) key = key.expression;
          return (ts.isIdentifier(key) || ts.isStringLiteral(key)) && commonJsNames.includes(key.text);
        })) ||
      (ts.isIdentifier(node) && commonJsNames.includes(node.text) && unbound(node) &&
        !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
        !(node.text === "module" && ts.isBindingElement(node.parent) && node.parent.propertyName === node)) ||
      (ts.isPropertyAccessExpression(node) &&
        unbound(node.expression) && (node.expression.text === "exports" ||
          (globalObjects.includes(node.expression.text) && commonJsNames.includes(node.name.text)))) ||
      (ts.isElementAccessExpression(node) &&
        unbound(node.expression) && (node.expression.text === "exports" ||
          (globalObjects.includes(node.expression.text) && ts.isStringLiteral(node.argumentExpression) && commonJsNames.includes(node.argumentExpression.text))))) {
      issues.push("CommonJS is not supported in production frontend modules; use ESM imports and exports.");
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { edges, issues };
}

function identity(filename) {
  return relative(filename).replace(/\.[cm]?[jt]sx?$/, "");
}

function ownership(from, target, typeOnly) {
  const owner = /^features\/([^/]+)\//.exec(from)?.[1];
  const targetOwner = /^features\/([^/]+)\//.exec(target)?.[1];
  const entry = /^features\/[^/]+\/(?:server|client)$/.test(target);
  if (/^(?:components|lib|providers)\//.test(from) && /^(?:app|features)\//.test(target)) {
    return "Shared frontend layers must not depend on app or feature modules.";
  }
  if (from.startsWith("app/") && targetOwner && !entry) {
    return "App composition must use a feature's server or client entrypoint.";
  }
  if (owner && (target.startsWith("app/") || (targetOwner && targetOwner !== owner && (owner === "auth" || !entry)))) {
    return "Cross-feature imports must use the owning feature's public entrypoint; Auth must not depend on other features.";
  }
  if (!typeOnly && (/-view$/.test(from) || existingViews.has(from + ".tsx")) &&
    /^(?:features\/[^/]+\/(?:.*\/)?(?:api(?:\/.*)?|client|server|[^/]*schema)|lib\/api\/(?:browser|server)|providers\/authenticated-user-provider)$/.test(target)) {
    return "Views receive data through props; keep API, session and form orchestration in Containers.";
  }
}

function view(filename) {
  return /-view$/.test(identity(filename)) || existingViews.has(relative(filename));
}

function usesFetch(source) {
  const checker = lexicalChecker(source);
  let found = false;
  const global = (identifier) => ts.isIdentifier(identifier) && !checker.getSymbolAtLocation(identifier)?.declarations?.length;
  function visit(node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && callee.text === "fetch" && global(callee)) found = true;
      if ((ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) && global(callee.expression) &&
        ["window", "globalThis", "self"].includes(callee.expression.text) &&
        ((ts.isPropertyAccessExpression(callee) && callee.name.text === "fetch") ||
          (ts.isElementAccessExpression(callee) && ts.isStringLiteral(callee.argumentExpression) && callee.argumentExpression.text === "fetch"))) found = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

function forbiddenServer(specifier, target) {
  return specifier === "server-only" || /^(?:next\/(?:headers|cache|server))(?:\/|$)/.test(specifier) ||
    specifier.startsWith("node:") || nodeModules.has(specifier) ||
    (target && /^(?:lib\/api\/server|features\/[^/]+\/(?:.*\/)?server)$/.test(target));
}

export const architectureRule = {
  meta: { type: "problem", schema: [], messages: { dependency: "{{message}}" } },
  create(context) {
    const filename = path.resolve(context.filename);
    if (!production(filename)) return {};
    return {
      "Program:exit"(node) {
        const config = ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile);
        if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
        const parsedConfig = ts.parseJsonConfigFileContent(config.config, { ...ts.sys, readDirectory: () => [] }, root);
        const options = parsedConfig.options;
        const graph = new Map();
        function read(file) {
          if (graph.has(file)) return graph.get(file);
          const text = file === filename ? context.sourceCode.text : readFileSync(file, "utf8");
          const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
          const entry = { source, ...imports(source) };
          for (const error of source.parseDiagnostics) {
            entry.issues.push(`Cannot parse ${relative(file)}: ${ts.flattenDiagnosticMessageText(error.messageText, "\n")}`);
          }
          if (directive(source, "use client") && directive(source, "use server")) {
            entry.issues.push("A module cannot contain both use client and use server directives.");
          }
          graph.set(file, entry);
          return entry;
        }
        function resolve(specifier, from) {
          return ts.resolveModuleName(specifier, from, options, ts.sys).resolvedModule?.resolvedFileName;
        }
        const report = (message) => context.report({ node, messageId: "dependency", data: { message } });
        const current = read(filename);
        for (const issue of new Set(current.issues)) report(issue);
        for (const edge of current.edges) {
          if (/^(?:\.\.\/|\.\/[^/]+\/)/.test(edge.specifier)) report("Use the @/ alias when importing across directories.");
          const resolved = resolve(edge.specifier, filename);
          if (resolved && !thirdParty(resolved)) {
            const issue = ownership(identity(filename), identity(resolved), edge.typeOnly);
            if (issue) report(issue);
            if (!edge.typeOnly && /\.[cm]?[jt]sx?$/.test(resolved) && !production(resolved) && !relative(resolved).startsWith("lib/api/generated/")) {
              report(`Production runtime must not import excluded test, fixture, declaration or tooling modules: ${edge.specifier}.`);
            }
          }
          if (!resolved && /^(?:@\/|\.)/.test(edge.specifier) && !edge.typeOnly) {
            const asset = edge.specifier.startsWith("@/") ? path.join(root, edge.specifier.slice(2)) : path.resolve(path.dirname(filename), edge.specifier);
            if (!assets.test(edge.specifier) || !existsSync(asset)) report(`Cannot resolve local runtime import ${edge.specifier}.`);
          }
        }
        const client = directive(current.source, "use client");
        const presenter = view(filename);
        if (!client && !presenter) return;
        const visited = new Set();
        function traverse(file, chain) {
          if (visited.has(file)) return;
          visited.add(file);
          const entry = read(file);
          if (presenter && usesFetch(entry.source)) report(`View reaches a transport call: ${chain.join(" -> ")}.`);
          // Next turns a module-level Server Function import into a callable server reference.
          if (file !== filename && directive(entry.source, "use server") && !directive(entry.source, "use client")) return;
          for (const issue of new Set(entry.issues)) report(`${chain.join(" -> ")}: ${issue}`);
          for (const edge of entry.edges) {
            if (edge.typeOnly) continue;
            const resolved = resolve(edge.specifier, file);
            const target = resolved && !thirdParty(resolved) ? identity(resolved) : undefined;
            const nextChain = [...chain, edge.specifier];
            if (resolved && !thirdParty(resolved) && /\.[cm]?[jt]sx?$/.test(resolved) && !graphModule(resolved)) {
              report(`Production runtime must not import excluded test, fixture, declaration or tooling modules: ${nextChain.join(" -> ")}.`);
            }
            if (presenter && ((target && ownership(identity(filename), target, false)) || /^(?:react-hook-form|@hookform\/resolvers(?:\/|$))/.test(edge.specifier))) {
              report(`View reaches orchestration: ${nextChain.join(" -> ")}.`);
            }
            if (resolved && production(resolved) && directive(read(resolved).source, "use server") && !directive(read(resolved).source, "use client")) {
              if (presenter) report(`View reaches a Server Function: ${nextChain.join(" -> ")}.`);
              continue;
            }
            if (client && forbiddenServer(edge.specifier, target)) {
              report(`Client runtime reaches a server dependency: ${nextChain.join(" -> ")}.`);
            } else if (resolved && !thirdParty(resolved) && graphModule(resolved)) {
              traverse(resolved, nextChain);
            } else if (!resolved && /^(?:@\/|\.)/.test(edge.specifier)) {
              const asset = edge.specifier.startsWith("@/") ? path.join(root, edge.specifier.slice(2)) : path.resolve(path.dirname(file), edge.specifier);
              if (!assets.test(edge.specifier) || !existsSync(asset)) report(`Client runtime cannot resolve ${nextChain.join(" -> ")}.`);
            }
          }
        }
        traverse(filename, [relative(filename)]);
      },
    };
  },
};
