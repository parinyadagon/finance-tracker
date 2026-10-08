import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import yaml from "js-yaml";
import { z } from "zod";

const lockSchema = z.object({
  lockfileVersion: z.union([z.string(), z.number()]),
  packages: z.record(z.string(), z.looseObject({ deprecated: z.string().optional() })),
});
const eslintReason = "This version is no longer supported. Please see https://eslint.org/version-support for other options.";
const eslintException = "ESLint 9.39.5 remains unsupported; eslint-plugin-react 7.37.5 does not support ESLint 10. Upgrade when the compatible lint stack supports it.";

export function deprecatedPackages(source) {
  const lock = lockSchema.parse(yaml.load(source));
  return Object.entries(lock.packages)
    .filter(([, metadata]) => metadata.deprecated !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, metadata]) => ({
      name,
      reason: metadata.deprecated,
      exception: name === "eslint@9.39.5" && metadata.deprecated === eslintReason ? eslintException : null,
    }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const findings = deprecatedPackages(readFileSync(new URL("../pnpm-lock.yaml", import.meta.url), "utf8"));
    for (const finding of findings) {
      console.error(`${finding.exception ? "[known exception]" : "[deprecated package]"} ${finding.name}: ${finding.reason}${finding.exception ? ` ${finding.exception}` : ""}`);
    }
    if (findings.some((finding) => !finding.exception)) process.exitCode = 1;
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
