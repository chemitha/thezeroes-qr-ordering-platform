import { useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  MessageSquareHeart,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { normalizeLocationType } from '../../shared/orderLogic';
import type { FeedbackStatus, GuestFeedback } from '../../shared/types';
import { IosSheet } from '../IosSheet';
import { SegmentedTabs } from '../ui/SegmentedTabs';
import { CountBubble } from '../ui/CountBubble';

type StatusFilter = 'unresolved' | 'acknowledged' | 'resolved' | 'all';
type SourceFilter = 'all' | 'table' | 'room';
type KindFilter = 'all' | 'review' | 'suggestion';

interface AdminSuggestionsInboxProps {
  feedbacks: GuestFeedback[];
  onUpdateStatus: (id: string, status: FeedbackStatus) => Promise<void>;
  onResolveAll: () => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const STATUS_TABS: readonly { id: StatusFilter; label: string }[] = [
  { id: 'unresolved', label: 'Unresolved' },
  { id: 'acknowledged', label: 'Acknowledged' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'all', label: 'All' },
];

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso);
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

/**
 * YouTube Studio Community-style Guest Suggestions & Honest Feedback inbox.
 */
export function AdminSuggestionsInbox({
  feedbacks,
  onUpdateStatus,
  onResolveAll,
  onDelete,
}: AdminSuggestionsInboxProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('unresolved');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resolvingAll, setResolvingAll] = useState(false);
  const [selected, setSelected] = useState<GuestFeedback | null>(null);

  const unresolvedCount = useMemo(
    () => feedbacks.filter((f) => (f.status ?? 'new') !== 'resolved').length,
    [feedbacks],
  );

  const ratingStats = useMemo(() => {
    const rated = feedbacks.filter(
      (f) => typeof f.rating === 'number' && f.rating >= 1 && f.rating <= 5,
    );
    const total = rated.length;
    const sum = rated.reduce((acc, f) => acc + (f.rating ?? 0), 0);
    const avg = total > 0 ? sum / total : 0;
    const counts = [5, 4, 3, 2, 1].map((star) => ({
      star,
      count: rated.filter((f) => f.rating === star).length,
    }));
    const suggestionsCount = feedbacks.filter(
      (f) => f.kind !== 'review' && !(typeof f.rating === 'number' && f.rating >= 1),
    ).length;
    return { total, avg, counts, suggestionsCount };
  }, [feedbacks]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return feedbacks.filter((fb) => {
      const st = fb.status ?? 'new';
      if (statusFilter === 'unresolved' && st === 'resolved') return false;
      if (statusFilter === 'acknowledged' && st !== 'acknowledged') return false;
      if (statusFilter === 'resolved' && st !== 'resolved') return false;

      const isReview = fb.kind === 'review' || (typeof fb.rating === 'number' && fb.rating >= 1);
      if (kindFilter === 'review' && !isReview) return false;
      if (kindFilter === 'suggestion' && isReview) return false;

      const locType = normalizeLocationType(undefined, fb.tableNumber);
      if (sourceFilter === 'table' && locType !== 'table') return false;
      if (sourceFilter === 'room' && locType !== 'room') return false;

      if (q) {
        const hay = `${fb.tableNumber} ${fb.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [feedbacks, statusFilter, sourceFilter, kindFilter, query]);

  const handleAction = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveAllClick = async () => {
    setResolvingAll(true);
    try {
      await onResolveAll();
    } finally {
      setResolvingAll(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Bulk Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-[-0.02em] text-black flex items-center gap-2">
            <MessageSquareHeart className="w-5 h-5 text-[#007AFF]" />
            <span>Reviews &amp; Feedback</span>
            {unresolvedCount > 0 && <CountBubble count={unresolvedCount} tone="blue" />}
          </h2>
          <p className="text-xs text-[#3C3C43]/70 mt-0.5">
            Post-payment 5-star guest reviews and anonymous feedback from Table &amp; Room Hub
          </p>
        </div>

        {unresolvedCount > 0 && (
          <button
            type="button"
            disabled={resolvingAll}
            onClick={() => void handleResolveAllClick()}
            className="h-9 px-3.5 rounded-full bg-black hover:bg-black/85 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer ios-press"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>{resolvingAll ? 'Resolving...' : 'Mark All Resolved'}</span>
          </button>
        )}
      </div>

      {/* Star Rating Summary Card */}
      <div className="bg-white rounded-2xl border border-black/8 p-4 grid sm:grid-cols-3 gap-4 items-center">
        <div className="flex items-center gap-3.5">
          <div className="text-3xl font-extrabold text-black tabular-nums leading-none">
            {ratingStats.total > 0 ? ratingStats.avg.toFixed(1) : '-'}
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-0.5">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star
                  key={s}
                  className={`w-4 h-4 ${
                    ratingStats.total > 0 && s <= Math.round(ratingStats.avg)
                      ? 'text-[#FF9500] fill-[#FF9500]'
                      : 'text-black/15'
                  }`}
                />
              ))}
            </div>
            <div className="text-[11px] text-[#3C3C43]/70 tabular-nums">
              {ratingStats.total} {ratingStats.total === 1 ? 'star review' : 'star reviews'} &middot;{' '}
              {ratingStats.suggestionsCount} suggestions
            </div>
          </div>
        </div>
        <div className="sm:col-span-2 space-y-1">
          {ratingStats.counts.map(({ star, count }) => {
            const pct = ratingStats.total > 0 ? Math.round((count / ratingStats.total) * 100) : 0;
            return (
              <div key={star} className="flex items-center gap-2 text-[11px]">
                <span className="w-7 font-semibold text-[#3C3C43] tabular-nums">{star}★</span>
                <div className="flex-1 h-2 rounded-full bg-[#F2F2F7] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#FF9500] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-7 text-right text-[#3C3C43]/70 tabular-nums">{count}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-black/8 p-3.5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <SegmentedTabs
              tabs={STATUS_TABS}
              activeTab={statusFilter}
              onSelect={setStatusFilter}
            />
          </div>

          <div className="relative flex-1 md:max-w-xs">
            <Search className="w-4 h-4 text-[#3C3C43]/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search feedback or table..."
              className="w-full h-9 pl-9 pr-3 rounded-full bg-[#F2F2F7] text-[13px] text-black placeholder:text-[#3C3C43]/50 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'All Types', count: feedbacks.length },
                { id: 'review', label: 'Star Reviews', count: ratingStats.total },
                { id: 'suggestion', label: 'Suggestions', count: ratingStats.suggestionsCount },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setKindFilter(chip.id)}
                className={`h-7 px-3 rounded-full text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                  kindFilter === chip.id
                    ? 'bg-[#007AFF] text-white'
                    : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                }`}
              >
                <span>{chip.label}</span>
                <CountBubble count={chip.count} tone={kindFilter === chip.id ? 'neutral' : 'neutral'} />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'All Channels' },
                { id: 'table', label: 'Dining Tables' },
                { id: 'room', label: 'Hotel Rooms' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setSourceFilter(chip.id)}
                className={`h-7 px-3 rounded-full text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  sourceFilter === chip.id
                    ? 'bg-black text-white'
                    : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Suggestions List */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/8 p-10 text-center space-y-2">
          <Sparkles className="w-7 h-7 text-[#007AFF]/60 mx-auto" />
          <p className="text-sm font-semibold text-black">
            {feedbacks.length === 0
              ? 'No guest suggestions yet'
              : 'No suggestions match these filters'}
          </p>
          <p className="text-xs text-[#3C3C43]/65">
            {feedbacks.length === 0
              ? 'When guests submit Honest Feedback from the menu, it will appear here in real time.'
              : 'Try switching tabs or clearing the search filter.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((fb) => {
            const st = fb.status ?? 'new';
            const isRoom = normalizeLocationType(undefined, fb.tableNumber) === 'room';
            const busy = busyId === fb.id;
            return (
              <div
                key={fb.id}
                onClick={() => setSelected(fb)}
                className="bg-white rounded-2xl border border-black/8 p-4 hover:border-black/15 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        isRoom
                          ? 'bg-[#9333EA]/12 text-[#9333EA]'
                          : 'bg-[#007AFF]/12 text-[#007AFF]'
                      }`}
                    >
                      {isRoom ? `Room ${fb.tableNumber}` : `Table ${fb.tableNumber}`}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        st === 'resolved'
                          ? 'bg-[#34C759]/15 text-[#15803D]'
                          : st === 'acknowledged'
                            ? 'bg-[#FF9500]/15 text-[#B45309]'
                            : 'bg-black text-white'
                      }`}
                    >
                      {st === 'new' ? 'New' : st === 'acknowledged' ? 'Acknowledged' : 'Resolved'}
                    </span>
                    <span className="text-[11px] text-[#3C3C43]/60 tabular-nums">
                      {formatRelativeTime(fb.createdAt)}
                    </span>
                  </div>

                  <div
                    className="flex items-center gap-1.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {st === 'new' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleAction(fb.id, () => onUpdateStatus(fb.id, 'acknowledged'))
                        }
                        className="h-8 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press"
                      >
                        Acknowledge
                      </button>
                    )}
                    {st !== 'resolved' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleAction(fb.id, () => onUpdateStatus(fb.id, 'resolved'))
                        }
                        className="h-8 px-3 rounded-full bg-[#34C759]/15 hover:bg-[#34C759]/25 text-xs font-semibold text-[#15803D] inline-flex items-center gap-1 cursor-pointer ios-press"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Resolve</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleAction(fb.id, () => onUpdateStatus(fb.id, 'new'))
                        }
                        className="h-8 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[#3C3C43] cursor-pointer ios-press"
                      >
                        Reopen
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      aria-label="Delete suggestion"
                      onClick={() => void handleAction(fb.id, () => onDelete(fb.id))}
                      className="w-8 h-8 rounded-full hover:bg-[#FF3B30]/10 text-[#3C3C43]/60 hover:text-[#FF3B30] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {typeof fb.rating === 'number' && fb.rating >= 1 && (
                  <div className="flex items-center gap-1 mt-2">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`w-3.5 h-3.5 ${
                          s <= fb.rating!
                            ? 'text-[#FF9500] fill-[#FF9500]'
                            : 'text-black/15'
                        }`}
                      />
                    ))}
                    <span className="text-[11px] font-bold text-[#B45309] ml-1 tabular-nums">
                      {fb.rating}/5
                    </span>
                  </div>
                )}

                {fb.message && (
                  <p className="text-[14px] text-black leading-relaxed mt-2 whitespace-pre-wrap">
                    {fb.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Mobile/Detail Sheet */}
      <IosSheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        ariaLabel="Suggestion Details"
        maxWidthClass="sm:max-w-md"
      >
        {selected && (
          <div className="p-5 safe-bottom space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#007AFF]">
                {normalizeLocationType(undefined, selected.tableNumber) === 'room'
                  ? `Room ${selected.tableNumber}`
                  : `Table ${selected.tableNumber}`}
              </span>
              <span className="text-xs text-[#3C3C43]/65">
                {new Date(selected.createdAt).toLocaleString()}
              </span>
            </div>
            <p className="text-[15px] text-black leading-relaxed whitespace-pre-wrap bg-[#F2F2F7] rounded-2xl p-4">
              {selected.message}
            </p>
            <div className="flex items-center gap-2">
              {(selected.status ?? 'new') !== 'resolved' && (
                <button
                  type="button"
                  onClick={() => {
                    const id = selected.id;
                    setSelected(null);
                    void handleAction(id, () => onUpdateStatus(id, 'resolved'));
                  }}
                  className="flex-1 h-11 rounded-full bg-[#34C759] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press"
                >
                  <Check className="w-4 h-4" />
                  <span>Mark Resolved</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const id = selected.id;
                  setSelected(null);
                  void handleAction(id, () => onDelete(id));
                }}
                className="h-11 px-4 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] text-sm font-semibold cursor-pointer ios-press"
              >
                Delete
              </button>
            </div>
          </div>
        )}
      </IosSheet>
    </div>
  );
}
