import { SectionSkeleton } from "@/components/skeletons";

export default function AppLoading() {
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div className="skeleton h-4 w-32 rounded-lg" />
        <div className="skeleton h-10 w-64 rounded-lg" />
      </div>
      <SectionSkeleton />
    </div>
  );
}
