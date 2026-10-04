import { z } from "zod";

const reservedUsernames = new Set(["admin", "root", "support", "api"]);
const usernamePattern = /^[a-z][a-z0-9_]{2,29}$/;
const unicodeLength = (value: string) => Array.from(value).length;

export const signUpFormSchema = z
  .object({
    username: z
      .string()
      .transform((value) => value.toLowerCase())
      .pipe(
        z
          .string()
          .regex(
            usernamePattern,
            "ชื่อผู้ใช้ต้องมี 3–30 ตัว เริ่มด้วยตัวอักษร และใช้ a-z, 0-9 หรือ _ เท่านั้น",
          )
          .refine(
            (value) => !reservedUsernames.has(value),
            "ชื่อผู้ใช้นี้ไม่สามารถใช้ได้",
          ),
      ),
    email: z
      .string()
      .transform((value) => value.trim().normalize("NFC"))
      .pipe(
        z
          .string()
          .regex(/^[^\s@]+@[^\s@]+$/u, "กรุณากรอกอีเมลให้ถูกต้อง"),
      ),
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
    confirmPassword: z.string(),
  })
  .superRefine((value, context) => {
    if (value.password !== value.confirmPassword) {
      context.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "รหัสผ่านทั้งสองช่องไม่ตรงกัน",
      });
    }
  });

export type SignUpFormValues = z.infer<typeof signUpFormSchema>;

export type SignUpFormInput = z.input<typeof signUpFormSchema>;
