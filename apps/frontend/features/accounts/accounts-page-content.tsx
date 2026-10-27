"use client";

import { AccountsPageView } from "./accounts-page-view";
import { AccountDraftConfirmation, AccountFormDialog } from "./account-form-dialog";
import { AccountLifecycleDialog } from "./account-lifecycle-dialog";
import { useAccountsWorkspace, type AccountsWorkspaceArgs } from "./use-accounts-workspace";

export function AccountsPageContent(props: AccountsWorkspaceArgs) {
  const workspace = useAccountsWorkspace(props);
  return <AccountsPageView {...workspace.view}
    formDialog={<AccountFormDialog {...workspace.editor} />}
    lifecycleDialog={<AccountLifecycleDialog {...workspace.lifecycle} />}
    draftConfirmation={<AccountDraftConfirmation {...workspace.discard} />} />;
}
