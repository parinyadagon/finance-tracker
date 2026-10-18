import type { CSRFResponse } from "@/lib/api/generated/platform";
export declare function validate(value: unknown): value is CSRFResponse;
export default validate;
