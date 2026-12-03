export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] overflow-hidden">
      <div className="px-4 py-3 border-b border-[#DFDCD2] dark:border-[#2C342F] bg-[#F5F3EE] dark:bg-[#161A17] text-xs font-mono text-[#5B645E] dark:text-stone-400">
        Loading cricket attendance ledger...
      </div>
      <div className="divide-y divide-[#ECE9E0] dark:divide-[#262D29]">
        {Array.from({ length: Math.min(rows, 5) }).map((_, idx) => (
          <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-4">
            <div className="h-3.5 w-48 bg-[#EAE6DC] dark:bg-[#252B27] rounded-[2px]" />
            <div className="h-3.5 w-28 bg-[#EFECE4] dark:bg-[#212623] rounded-[2px]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function HeatmapSkeleton() {
  return (
    <div className="rounded-[4px] border border-[#D8D4CA] dark:border-[#2C342F] bg-[#FCFBF7] dark:bg-[#1B201D] p-6">
      <p className="text-xs font-mono text-[#5B645E] dark:text-stone-400">
        Loading 52-week contribution matrix...
      </p>
      <div className="mt-4 h-28 w-full border border-[#ECE9E0] dark:border-[#262D29] bg-[#F5F3EE] dark:bg-[#161A17] rounded-[3px]" />
    </div>
  );
}
