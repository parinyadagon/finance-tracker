import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main
      aria-label="กำลังโหลด"
      className="mx-auto flex min-h-dvh w-full min-w-0 max-w-4xl flex-col gap-4 px-4 py-4 md:px-5 md:py-5"
    >
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-28 w-full rounded-lg" />
      <Skeleton className="h-52 w-full rounded-lg" />
      <span className="sr-only">กำลังโหลดข้อมูล</span>
    </main>
  );
}
