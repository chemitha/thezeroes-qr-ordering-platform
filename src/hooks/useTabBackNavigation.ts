import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Manages tab state where a designated `homeTab` acts as the anchor for browser/mobile Back:
 * switching away from `homeTab` pushes at most one history entry (replacing between secondary tabs),
 * and pressing Back returns to `homeTab` first before leaving the page.
 */
export function useTabBackNavigation<T extends string>(
  homeTab: T,
  historyKey = '__appTab',
) {
  const [activeTab, setActiveTab] = useState<T>(homeTab);
  const pushedRef = useRef(false);

  const selectTab = useCallback(
    (nextTab: T) => {
      if (nextTab === activeTab) return;
      if (typeof window !== 'undefined') {
        if (nextTab === homeTab) {
          if (pushedRef.current) {
            pushedRef.current = false;
            setActiveTab(homeTab);
            window.history.back();
            return;
          }
        } else if (!pushedRef.current) {
          window.history.pushState(
            { ...(window.history.state ?? {}), [historyKey]: nextTab },
            '',
          );
          pushedRef.current = true;
        } else {
          window.history.replaceState(
            { ...(window.history.state ?? {}), [historyKey]: nextTab },
            '',
          );
        }
      }
      setActiveTab(nextTab);
    },
    [activeTab, homeTab, historyKey],
  );

  useEffect(() => {
    const onPopState = () => {
      const state = window.history.state as Record<string, unknown> | null;
      if (state?.[historyKey]) {
        return;
      }
      if (pushedRef.current) {
        pushedRef.current = false;
        setActiveTab(homeTab);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [homeTab, historyKey]);

  return { activeTab, selectTab, setActiveTab } as const;
}
