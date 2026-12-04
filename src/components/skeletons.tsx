export function SectionSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton h-28 rounded-3xl" />
      ))}
    </div>
  );
}

export function LineSkeleton({ className = "h-5 w-40" }: { className?: string }) {
  return <div className={`skeleton rounded-lg ${className}`} />;
}
