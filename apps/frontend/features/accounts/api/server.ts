import "server-only";

import { isAccountList, isManagedAccounts, safeManagedAccounts } from "@/lib/api/account";
import { requestServerJSON, type ServerTransport } from "@/lib/api/server";

export function readAccounts(transport: Pick<ServerTransport, "requestJSON"> = { requestJSON: requestServerJSON }) {
  return transport.requestJSON("/api/accounts", { validate: isAccountList });
}

export async function readManagedAccounts(transport: Pick<ServerTransport, "requestJSON"> = { requestJSON: requestServerJSON }) {
  return safeManagedAccounts(await transport.requestJSON("/api/accounts/management", { validate: isManagedAccounts }));
}
