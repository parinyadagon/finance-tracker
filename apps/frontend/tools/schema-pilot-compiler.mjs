import Ajv2020 from "ajv/dist/2020.js";
import { _ } from "ajv/dist/compile/codegen/index.js";
import { Type } from "ajv/dist/compile/util.js";
import standalone from "ajv/dist/standalone/index.js";
import addFormats from "schema-ajv-formats";

export const compilerOptions = {
  strict: true,
  allErrors: false,
  coerceTypes: false,
  useDefaults: false,
  removeAdditional: false,
  code: { source: true, esm: true },
};

export function createCompiler() {
  const ajv = new Ajv2020({ ...compilerOptions, code: { ...compilerOptions.code, formats: _`require("schema-ajv-formats/dist/formats").fullFormats` } });
  addFormats(ajv, { mode: "full" });
  ajv.addKeyword({
    keyword: "x-ecmascript-properties",
    schemaType: "object",
    code(context) {
      const { gen, data, keyword, schema } = context;
      context.fail(_`typeof ${data} !== "object" || ${data} === null`);
      for (const name of Object.keys(schema)) {
        const valid = gen.var("valid", true);
        context.subschema({ keyword, schemaProp: name, dataProp: name }, valid);
        context.ok(valid);
      }
    },
  });
  ajv.addKeyword({
    keyword: "x-ecmascript-own-values",
    type: "object",
    schemaType: "object",
    code(context) {
      const { gen, data, keyword } = context;
      const values = gen.const("values", _`Object.values(${data})`);
      const valid = gen.var("valid", true);
      gen.forRange("i", 0, _`${values}.length`, (index) => {
        context.subschema({ keyword, data: _`${values}[${index}]` }, valid);
        gen.if(_`!${valid}`, () => gen.break());
      });
      context.ok(valid);
    },
  });
  ajv.addKeyword({
    keyword: "x-ecmascript-array-every",
    type: "array",
    schemaType: "object",
    code(context) {
      const { gen, data, keyword } = context;
      const valid = gen.var("valid", true);
      const length = gen.const("len", _`${data}.length`);
      gen.forRange("i", 0, length, (index) => {
        gen.if(_`${index} in ${data}`, () => {
          context.subschema({ keyword, dataProp: index, dataPropType: Type.Num }, valid);
          gen.if(_`!${valid}`, () => gen.break());
        });
      });
      context.ok(valid);
    },
  });
  ajv.addKeyword({
    keyword: "x-ecmascript-date-parse",
    type: "string",
    schemaType: "boolean",
    code(context) {
      if (context.schema) context.fail(_`!Number.isFinite(Date.parse(${context.data}))`);
    },
  });
  return ajv;
}

export function compilePilot(schema) {
  const ajv = createCompiler();
  const source = standalone(ajv, ajv.compile(schema));
  if (/\brequire\s*\(|\bimport\s|\bnew Function\b|\beval\s*\(/.test(source)) {
    throw new Error("Standalone pilot acquired a runtime dependency or dynamic compilation");
  }
  return `${source}\n`;
}
