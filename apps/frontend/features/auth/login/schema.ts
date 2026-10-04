import { z } from "zod";

export const loginFormSchema = z.object({
  identifier: z
    .string()
    .transform((value) => value.trim().normalize("NFC"))
    .pipe(z.string().min(1, "กรุณากรอกอีเมลหรือชื่อผู้ใช้")),
  password: z.string().min(1, "กรุณากรอกรหัสผ่าน"),
});

export type LoginFormValues = z.infer<typeof loginFormSchema>;

export type LoginFormInput = z.input<typeof loginFormSchema>;
