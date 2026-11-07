import { z } from "zod";
import contract from "@/lib/api/generated/schemas/create-category-request.json";

export const categoryColors = contract.properties.color.enum;
export const categoryIcons = contract.properties.icon.enum;
const goWhitespace = /^[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+|[\u0009-\u000D\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+$/gu;
export function normalizeCategoryName(value: string): string { return value.replace(goWhitespace, "").normalize("NFC"); }
const name = z.string().refine((value) => !/[\uD800-\uDFFF]/u.test(value) && !value.includes("\0"), "ชื่อมีอักขระที่ไม่รองรับ")
  .transform(normalizeCategoryName).refine((value) => [...value].length >= 1 && [...value].length <= 50, "ชื่อหมวดต้องมี 1–50 ตัวอักษร");
export const categoryFormSchema = z.object({ name,
  color: z.string().refine((value) => categoryColors.includes(value), "กรุณาเลือกสีที่ระบบรองรับ"),
  icon: z.string().refine((value) => categoryIcons.includes(value), "กรุณาเลือกไอคอนที่ระบบรองรับ"),
});
export type CategoryFormInput = z.input<typeof categoryFormSchema>;
export type CategoryMetadata = z.output<typeof categoryFormSchema>;
