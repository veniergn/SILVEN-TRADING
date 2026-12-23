import React from 'react';

interface SilvenLogoProps {
  variant?: 'hero' | 'header' | 'compact';
  animated?: boolean;
  className?: string;
}

export const SilvenLogo: React.FC<SilvenLogoProps> = ({
  variant = 'header',
  animated = false,
  className = '',
}) => {
  if (variant === 'hero') {
    return (
      <svg
        width="180"
        height="82"
        viewBox="0 0 180 82"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="SILVEN TRADING — Capital con visión"
        className={`text-light-on-surface dark:text-dark-on-surface ${className}`}
      >
        <g className={animated ? 'candle-1' : undefined}>
          <line x1="74" y1="8" x2="74" y2="38" stroke="#00C477" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="69" y="15" width="10" height="17" rx="1" fill="#00C477" />
        </g>
        <g className={animated ? 'candle-2' : undefined}>
          <line x1="90" y1="3" x2="90" y2="35" stroke="#F52235" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="85" y="10" width="10" height="19" rx="1" fill="#F52235" />
        </g>
        <g className={animated ? 'candle-3' : undefined}>
          <line x1="106" y1="2" x2="106" y2="31" stroke="#00C477" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="101" y="7" width="10" height="18" rx="1" fill="#00C477" />
        </g>
        <text
          x="90"
          y="57"
          textAnchor="middle"
          fontFamily="Plus Jakarta Sans, sans-serif"
          fontWeight="800"
          fontSize="18"
          letterSpacing="0.4"
          fill="currentColor"
        >
          SILVEN TRADING
        </text>
        <text
          x="90"
          y="72"
          textAnchor="middle"
          fontFamily="Plus Jakarta Sans, sans-serif"
          fontWeight="500"
          fontSize="8.2"
          letterSpacing="2.4"
          className="fill-light-on-surface-variant dark:fill-dark-on-surface-variant"
        >
          CAPITAL CON VISIÓN
        </text>
      </svg>
    );
  }

  const width = variant === 'compact' ? 132 : 144;
  const height = variant === 'compact' ? 48 : 54;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 180 68"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="SILVEN TRADING — Capital con visión"
      className={`text-light-on-surface dark:text-dark-on-surface ${className}`}
    >
      <line x1="74" y1="5" x2="74" y2="30" stroke="#00C477" strokeWidth="2" strokeLinecap="round" />
      <rect x="70" y="10" width="8" height="14" rx="1" fill="#00C477" />
      <line x1="90" y1="2" x2="90" y2="28" stroke="#F52235" strokeWidth="2" strokeLinecap="round" />
      <rect x="86" y="7" width="8" height="16" rx="1" fill="#F52235" />
      <line x1="106" y1="1" x2="106" y2="25" stroke="#00C477" strokeWidth="2" strokeLinecap="round" />
      <rect x="102" y="5" width="8" height="15" rx="1" fill="#00C477" />
      <text
        x="90"
        y="45"
        textAnchor="middle"
        fontFamily="Plus Jakarta Sans, sans-serif"
        fontWeight="800"
        fontSize="15.5"
        letterSpacing="0.4"
        fill="currentColor"
      >
        SILVEN TRADING
      </text>
      <text
        x="90"
        y="57"
        textAnchor="middle"
        fontFamily="Plus Jakarta Sans, sans-serif"
        fontWeight="500"
        fontSize="7.2"
        letterSpacing="2.2"
        className="fill-light-on-surface-variant dark:fill-dark-on-surface-variant"
      >
        CAPITAL CON VISIÓN
      </text>
    </svg>
  );
};
