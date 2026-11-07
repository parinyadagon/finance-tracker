"use client";
import { CategoriesPageView } from "./categories-page-view";
import { CategoryDialog, CategoryDiscardDialog } from "./category-dialogs";
import { useCategoriesWorkspace, type CategoriesWorkspaceArgs } from "./use-categories-workspace";
export function CategoriesPageContent(props: CategoriesWorkspaceArgs) {
  const workspace = useCategoriesWorkspace(props);
  return <CategoriesPageView {...workspace.view} dialogs={<><CategoryDialog {...workspace.dialog} /><CategoryDiscardDialog {...workspace.discard} /></>} />;
}
