import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main
      aria-label="กำลังโหลด"
      className="mx-auto flex min-h-dvh w-full min-w-0 max-w-5xl flex-col gap-[18px] px-[17px] py-5 md:gap-6 md:px-7 md:py-[27px]"
    >
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-40 w-full rounded-lg" />
      <Skeleton className="h-64 w-full rounded-lg" />
      <span className="sr-only">กำลังโหลดข้อมูล</span>
    </main>
  );
}
