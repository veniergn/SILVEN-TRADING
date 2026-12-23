import React, { useCallback, useRef, useState } from 'react';

interface PullToRefreshProps {
  onRefresh: () => Promise<void>;
  children: React.ReactNode;
}

const PULL_THRESHOLD = 64;
const MAX_PULL_DISTANCE = 104;

export const PullToRefresh: React.FC<PullToRefreshProps> = ({ onRefresh, children }) => {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const pullingRef = useRef(false);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (isRefreshing || e.touches.length !== 1) return;
      // Only start pull gesture when scrolled to the very top
      if (window.scrollY > 1) return;
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      pullingRef.current = false;
    },
    [isRefreshing]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (isRefreshing || startYRef.current === null || startXRef.current === null) return;
      if (window.scrollY > 1) {
        startYRef.current = null;
        setPullDistance(0);
        return;
      }

      const deltaY = e.touches[0].clientY - startYRef.current;
      const deltaX = Math.abs(e.touches[0].clientX - startXRef.current);

      // Ignore upward swipes or horizontal gestures (carousels/filters)
      if (!pullingRef.current) {
        if (deltaY <= 8 || deltaX > deltaY) {
          if (deltaY < -6 || deltaX > 16) {
            startYRef.current = null;
          }
          return;
        }
        pullingRef.current = true;
      }

      if (deltaY > 0) {
        // Rubber-band resistance for fluid native feel
        const damped = Math.min(MAX_PULL_DISTANCE, Math.round(deltaY * 0.48));
        setPullDistance(damped);
      } else {
        setPullDistance(0);
      }
    },
    [isRefreshing]
  );

  const handleTouchEnd = useCallback(async () => {
    if (startYRef.current === null) return;
    startYRef.current = null;
    startXRef.current = null;

    if (!pullingRef.current) {
      setPullDistance(0);
      return;
    }
    pullingRef.current = false;

    if (pullDistance >= PULL_THRESHOLD && !isRefreshing) {
      setIsRefreshing(true);
      setPullDistance(54);
      try {
        await onRefresh();
      } finally {
        window.setTimeout(() => {
          setIsRefreshing(false);
          setPullDistance(0);
        }, 280);
      }
    } else {
      setPullDistance(0);
    }
  }, [pullDistance, isRefreshing, onRefresh]);

  const progress = Math.min(1, pullDistance / PULL_THRESHOLD);
  const showIndicator = pullDistance > 6 || isRefreshing;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void handleTouchEnd()}
      onTouchCancel={() => {
        startYRef.current = null;
        pullingRef.current = false;
        if (!isRefreshing) setPullDistance(0);
      }}
      className="relative flex-1 flex flex-col"
    >
      {/* Floating Circular Pull-to-Refresh Indicator */}
      <div
        aria-hidden={!showIndicator}
        style={{
          height: showIndicator ? `${Math.max(pullDistance, isRefreshing ? 54 : 0)}px` : '0px',
          opacity: showIndicator ? Math.max(0.25, progress) : 0,
        }}
        className="w-full overflow-hidden flex items-center justify-center transition-[height,opacity] duration-200 ease-out pointer-events-none"
      >
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-light-surface dark:bg-dark-surface-container border border-light-outline dark:border-dark-outline shadow-md">
          <span
            style={
              isRefreshing
                ? undefined
                : { transform: `rotate(${Math.round(progress * 270)}deg)` }
            }
            className={`inline-flex items-center justify-center w-5 h-5 rounded-full border-2 border-brand-green/25 border-t-brand-green ${
              isRefreshing ? 'animate-spin' : 'transition-transform duration-75'
            }`}
          />
          <span className="text-[11px] font-semibold text-light-on-surface dark:text-dark-on-surface">
            {isRefreshing
              ? 'Actualizando...'
              : progress >= 1
              ? 'Soltá para actualizar'
              : 'Deslizá para actualizar'}
          </span>
        </div>
      </div>

      {children}
    </div>
  );
};
