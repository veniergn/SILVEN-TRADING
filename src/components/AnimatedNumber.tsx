import React, { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  formatter: (val: number) => string;
  duration?: number;
  className?: string;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  formatter,
  duration = 700,
  className = '',
}) => {
  const [displayValue, setDisplayValue] = useState<number>(0);
  const previousRef = useRef<number>(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      previousRef.current = value;
      setDisplayValue(value);
      return;
    }

    const from = previousRef.current;
    const to = value;
    const diff = to - from;
    if (Math.abs(diff) < 0.001) {
      setDisplayValue(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayValue(from + diff * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        previousRef.current = to;
        setDisplayValue(to);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [value, duration]);

  return <span className={`tabular-nums ${className}`}>{formatter(displayValue)}</span>;
};
