// Inline SVG icons only (no CDN icon packs, no emoji).
import type { IconKind } from '../lib/weather';

interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

function base({ size = 22, className, strokeWidth = 1.8 }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };
}

export function WeatherIcon({ kind, ...props }: { kind: IconKind } & IconProps) {
  const p = base(props);
  switch (kind) {
    case 'sun':
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...p}>
          <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" />
        </svg>
      );
    case 'partly':
      return (
        <svg {...p}>
          <circle cx="8" cy="8" r="3" />
          <path d="M8 2v1M2 8h1M4 4l.7.7M12 4l-.7.7" />
          <path d="M18.5 20a3.8 3.8 0 0 0 0-7.6 5 5 0 0 0-9.6 1.2A3.4 3.4 0 0 0 9.5 20z" />
        </svg>
      );
    case 'partly-night':
      return (
        <svg {...p}>
          <path d="M13.5 3.5a5.5 5.5 0 1 0 7 7 6.5 6.5 0 0 1-7-7z" />
          <path d="M18.5 20a3.8 3.8 0 0 0 0-7.6 5 5 0 0 0-9.6 1.2A3.4 3.4 0 0 0 9.5 20z" />
        </svg>
      );
    case 'fog':
      return (
        <svg {...p}>
          <path d="M17.5 14a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6.5 14z" />
          <path d="M5 18h14M7 21h10" />
        </svg>
      );
    case 'drizzle':
      return (
        <svg {...p}>
          <path d="M17.5 14a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6.5 14z" />
          <path d="M8 17.5h.01M12 18.5h.01M16 17.5h.01" strokeWidth={2.8} />
        </svg>
      );
    case 'rain':
      return (
        <svg {...p}>
          <path d="M17.5 14a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6.5 14z" />
          <path d="M8 17l-1 3M12.5 17l-1 3M17 17l-1 3" />
        </svg>
      );
    case 'snow':
      return (
        <svg {...p}>
          <path d="M17.5 14a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6.5 14z" />
          <path d="M8 17.5h.01M12 18.5h.01M16 17.5h.01M10 21h.01M14 21h.01" strokeWidth={2.8} />
        </svg>
      );
    case 'thunder':
      return (
        <svg {...p}>
          <path d="M17.5 13a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6.5 13z" />
          <path d="M12.5 13 9.5 18h3l-1.5 4 4.5-6h-3z" />
        </svg>
      );
    case 'cloud':
    default:
      return (
        <svg {...p}>
          <path d="M17.5 19a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6.5 19z" />
        </svg>
      );
  }
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...base({ size: 16, strokeWidth: 2.2, ...props })}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function LocateIcon(props: IconProps) {
  return (
    <svg {...base({ size: 16, strokeWidth: 2, ...props })}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
      <circle cx="12" cy="12" r="7" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base({ size: 17, strokeWidth: 2.4, ...props })}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <svg {...base({ size: 17, strokeWidth: 2.2, ...props })}>
      <path d="M12 3 2.5 20h19z" />
      <path d="M12 10v4M12 17.5h.01" strokeWidth={2.6} />
    </svg>
  );
}

export function LogoIcon(props: IconProps) {
  return (
    <svg {...base({ size: 19, strokeWidth: 2.2, ...props })}>
      <path d="M17.5 19a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.5 1.5A4 4 0 0 0 6.5 19z" />
    </svg>
  );
}

export function StarIcon({ filled, ...props }: { filled?: boolean } & IconProps) {
  return (
    <svg {...base({ size: 14, strokeWidth: 2, ...props })} fill={filled ? 'currentColor' : 'none'}>
      <path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8z" />
    </svg>
  );
}

export function ChevronIcon({ open, ...props }: { open?: boolean } & IconProps) {
  return (
    <svg
      {...base({ size: 16, strokeWidth: 2.2, ...props })}
      style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
