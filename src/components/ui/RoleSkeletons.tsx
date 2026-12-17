/**
 * Unified skeleton pre-loading screens for Guest, KDS, Waiter, Admin, and Super Admin.
 */

export function GuestMenuSkeleton({ isDark = false }: { isDark?: boolean }) {
  const bg = isDark ? 'bg-black' : 'bg-[#F2F2F7]';
  const card = isDark ? 'bg-[#1C1C1E] border-white/10' : 'bg-white border-black/6';
  const bar = isDark ? 'bg-white/10' : 'bg-black/8';
  const barSoft = isDark ? 'bg-white/6' : 'bg-black/5';

  return (
    <div className={`min-h-screen ${bg} pb-24 tz-skeleton-shimmer`}>
      {/* Top sticky header */}
      <div className={`h-14 border-b px-4 flex items-center justify-between ${card}`}>
        <div className="flex items-center gap-2.5">
          <div className={`w-8 h-8 rounded-full ${bar}`} />
          <div className={`h-4 w-32 rounded-full ${bar}`} />
        </div>
        <div className="flex items-center gap-2">
          <div className={`w-9 h-9 rounded-full ${bar}`} />
          <div className={`w-20 h-9 rounded-full ${bar}`} />
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 pt-4 space-y-5">
        {/* Hero banner */}
        <div className={`h-44 sm:h-52 rounded-[26px] border p-5 flex flex-col justify-end gap-2 ${card}`}>
          <div className={`h-3 w-24 rounded-full ${barSoft}`} />
          <div className={`h-6 w-52 rounded-lg ${bar}`} />
          <div className={`h-3 w-64 rounded-full ${barSoft}`} />
        </div>

        {/* Category pills */}
        <div className="flex items-center gap-2 overflow-hidden">
          {[72, 92, 84, 78, 96].map((w, idx) => (
            <div
              key={idx}
              style={{ width: w }}
              className={`h-9 rounded-full shrink-0 ${idx === 0 ? bar : barSoft}`}
            />
          ))}
        </div>

        {/* Dish cards */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className={`rounded-[22px] border p-3.5 space-y-3 ${card}`}>
              <div className={`h-36 rounded-2xl ${barSoft}`} />
              <div className="space-y-2">
                <div className={`h-4 w-3/4 rounded-full ${bar}`} />
                <div className={`h-3 w-full rounded-full ${barSoft}`} />
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className={`h-4 w-20 rounded-full ${bar}`} />
                <div className={`h-8 w-20 rounded-full ${bar}`} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function KitchenBoardSkeleton({ isLight = false }: { isLight?: boolean }) {
  const card = isLight ? 'bg-white border-black/8' : 'bg-[#1C1C1E] border-white/10';
  const bar = isLight ? 'bg-black/10' : 'bg-white/12';
  const barSoft = isLight ? 'bg-black/6' : 'bg-white/6';

  return (
    <div className="grid lg:grid-cols-3 gap-4 tz-skeleton-shimmer">
      {[0, 1, 2].map((col) => (
        <div key={col} className={`rounded-[24px] border p-4 space-y-3.5 ${card}`}>
          <div className="flex items-center justify-between pb-1">
            <div className={`h-5 w-28 rounded-full ${bar}`} />
            <div className={`h-7 w-10 rounded-full ${barSoft}`} />
          </div>
          {[0, 1].map((ticket) => (
            <div key={ticket} className={`rounded-[18px] p-4 space-y-3 ${barSoft}`}>
              <div className="flex items-center justify-between">
                <div className={`h-5 w-24 rounded-full ${bar}`} />
                <div className={`h-4 w-14 rounded-full ${bar}`} />
              </div>
              <div className="space-y-2">
                <div className={`h-3.5 w-4/5 rounded-full ${bar}`} />
                <div className={`h-3.5 w-3/5 rounded-full ${bar}`} />
              </div>
              <div className={`h-10 w-full rounded-full ${bar}`} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function WaiterBoardSkeleton() {
  return (
    <div className="grid sm:grid-cols-2 gap-4 tz-skeleton-shimmer">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="bg-white rounded-[22px] ios-shadow-card p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <div className="h-5 w-24 rounded-full bg-black/10" />
            <div className="h-6 w-16 rounded-full bg-[#34C759]/20" />
          </div>
          <div className="space-y-2">
            <div className="h-3.5 w-3/4 rounded-full bg-black/6" />
            <div className="h-3.5 w-1/2 rounded-full bg-black/6" />
          </div>
          <div className="h-10 w-full rounded-full bg-black/8" />
        </div>
      ))}
    </div>
  );
}

export function AdminWorkspaceSkeleton() {
  return (
    <div className="min-h-screen bg-[#F2F2F7] tz-skeleton-shimmer">
      <div className="h-14 bg-white border-b border-black/8 px-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-black/8" />
          <div className="h-4 w-36 rounded-full bg-black/10" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-24 rounded-full bg-black/8" />
          <div className="w-9 h-9 rounded-full bg-black/8" />
        </div>
      </div>
      <div className="max-w-7xl mx-auto p-5 space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-white rounded-[22px] border border-black/8 p-5 space-y-3">
              <div className="h-3 w-24 rounded-full bg-black/8" />
              <div className="h-7 w-16 rounded-lg bg-black/10" />
              <div className="h-2.5 w-20 rounded-full bg-black/5" />
            </div>
          ))}
        </div>
        <div className="h-10 w-80 max-w-full rounded-full bg-black/8" />
        <div className="bg-white rounded-[22px] border border-black/8 p-5 space-y-3">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="h-12 rounded-xl bg-black/5" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function SuperAdminTableSkeleton() {
  return (
    <div className="p-5 space-y-3 tz-skeleton-shimmer">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="flex items-center justify-between gap-4 py-2">
          <div className="space-y-1.5 flex-1">
            <div className="h-4 w-40 rounded-full bg-black/10" />
            <div className="h-3 w-28 rounded-full bg-black/6" />
          </div>
          <div className="h-6 w-20 rounded-full bg-black/8" />
          <div className="h-6 w-16 rounded-full bg-black/6 hidden sm:block" />
          <div className="h-8 w-24 rounded-full bg-black/8" />
        </div>
      ))}
    </div>
  );
}

export function CashierBoardSkeleton() {
  return (
    <div className="grid lg:grid-cols-12 gap-6 items-start tz-skeleton-shimmer">
      <div className="lg:col-span-7 bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
        <div className="space-y-1.5">
          <div className="h-5 w-44 rounded-full bg-black/10" />
          <div className="h-3.5 w-64 rounded-full bg-black/6" />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-black/8 bg-[#F2F2F7]/70 p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="h-4 w-24 rounded-full bg-black/10" />
                <div className="h-5 w-16 rounded-full bg-black/8" />
              </div>
              <div className="h-3 w-3/4 rounded-full bg-black/6" />
              <div className="h-6 w-28 rounded-full bg-black/10" />
              <div className="flex gap-2">
                <div className="h-9 w-20 rounded-full bg-black/8" />
                <div className="h-9 flex-1 rounded-full bg-black/10" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="lg:col-span-5 space-y-5">
        <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-3">
          <div className="h-5 w-36 rounded-full bg-black/10" />
          <div className="h-4 w-full rounded-full bg-black/6" />
          <div className="h-10 w-full rounded-xl bg-black/8" />
          <div className="h-11 w-full rounded-full bg-black/10" />
        </div>
      </div>
    </div>
  );
}
