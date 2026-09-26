import "server-only";

import { isAccountList } from "@/lib/api/account";
import { requestServerJSON, type ServerTransport } from "@/lib/api/server";

export function readAccounts(transport: Pick<ServerTransport, "requestJSON"> = { requestJSON: requestServerJSON }) {
  return transport.requestJSON("/api/accounts", { validate: isAccountList });
}
