import { z } from "zod";

const unicodeLength = (value: string) => Array.from(value).length;

export const changePasswordFormSchema = z.object({
  password: z
    .string()
    .refine(
      (value) => unicodeLength(value) >= 12,
      "รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร",
    )
    .refine(
      (value) => unicodeLength(value) <= 128,
      "รหัสผ่านต้องไม่เกิน 128 ตัวอักษร",
    ),
});

export type ChangePasswordFormValues = z.infer<
  typeof changePasswordFormSchema
>;
