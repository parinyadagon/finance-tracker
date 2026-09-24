import "server-only";

import { requestServerJSON, type ServerTransport } from "@/lib/api/server";

import { isAccountList } from "./account";

export function readAccounts(transport: Pick<ServerTransport, "requestJSON"> = { requestJSON: requestServerJSON }) {
  return transport.requestJSON("/api/accounts", { validate: isAccountList });
}
