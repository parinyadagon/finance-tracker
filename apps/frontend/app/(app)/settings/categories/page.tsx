import { redirect } from "next/navigation";
import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import { CategoriesPageContent, readManagedCategories } from "@/features/categories/server";
export default async function CategoriesPage() {
  let management;
  try { management = await readManagedCategories(); }
  catch (error) {
    const failure = classifyProtectedSessionFailure(error);
    if (failure.kind === "redirect-login") redirect("/login");
    if (failure.kind === "unavailable") return <RouteUnavailable requestId={failure.requestId} />;
    throw error;
  }
  return <CategoriesPageContent initialManagement={management} />;
}
