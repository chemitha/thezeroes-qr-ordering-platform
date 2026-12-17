import { CountBubble } from './CountBubble';

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  hideZero?: boolean;
}

interface SegmentedTabsProps<T extends string> {
  tabs: readonly SegmentedTabItem<T>[];
  activeTab: T;
  onSelect: (id: T) => void;
  className?: string;
}

/**
 * Reusable iOS-style pill segmented control.
 */
export function SegmentedTabs<T extends string>({
  tabs,
  activeTab,
  onSelect,
  className = '',
}: SegmentedTabsProps<T>) {
  return (
    <div className={`inline-flex items-center p-1 bg-[#EFEFF4] border border-black/6 rounded-full ${className}`.trim()}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onSelect(tab.id)}
          className={`h-8 px-4 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
            activeTab === tab.id
              ? 'bg-white text-black shadow-xs'
              : 'text-[#545454] hover:text-black'
          }`}
        >
          <span>{tab.label}</span>
          {tab.count !== undefined && (
            <CountBubble count={tab.count} hideZero={tab.hideZero} />
          )}
        </button>
      ))}
    </div>
  );
}
