import "server-only";
import { requestServerJSON, type ServerTransport } from "@/lib/api/server";
import { isManagedCategories, safeCategories } from "@/lib/api/category";
export async function readManagedCategories(client: Pick<ServerTransport, "requestJSON"> = { requestJSON: requestServerJSON }) {
  return safeCategories(await client.requestJSON("/api/categories/management", { validate: isManagedCategories }));
}
