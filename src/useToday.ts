import { useEffect, useState } from 'react';
import { msUntilNextDay } from './weeks.ts';

export const localISODate = (d: Date) =>
  `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Today's local date (`YYYY-MM-DD`), updated at local midnight and whenever
 *  the tab becomes visible again (timers can be throttled or paused while a
 *  tab is hidden or the computer sleeps). */
export function useToday(): string {
  const [today, setToday] = useState(() => localISODate(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const now = new Date();
      setToday(localISODate(now));
      clearTimeout(timer);
      timer = setTimeout(refresh, msUntilNextDay(now));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
  return today;
}
