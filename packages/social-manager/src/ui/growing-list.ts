import { useEffect, useRef, useState } from 'react';

/**
 * Draws a long list a part at a time. It starts with `step` rows and adds
 * more each time the marker at its end comes near the screen, so a list of
 * hundreds costs no more to open than a short one.
 */
export function useGrowingList(total: number, resetKey: string, step = 60) {
  const [state, setState] = useState({ key: resetKey, shown: step });
  const marker = useRef<HTMLDivElement>(null);
  const shown = state.key === resetKey ? state.shown : step;
  const more = shown < total;
  useEffect(() => {
    const element = marker.current;
    if (!element || !more || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setState((now) => ({ key: resetKey, shown: (now.key === resetKey ? now.shown : step) + step }));
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [more, resetKey, step, shown]);
  return { shown: Math.min(shown, total), marker };
}
