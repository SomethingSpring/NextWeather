// shadcn-style primitives, hand-rolled (no CLI) to keep the build lean.
// Same visual language as the approved mockup: zinc surfaces, hairline
// borders, 10-16px radii, compact type.
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';

export function Card({ className = '', ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={`card ${className}`} {...props} />;
}

export function CardLabel({ children }: { children: ReactNode }) {
  return <div className="label">{children}</div>;
}

export function Button({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`btn ${className}`} {...props} />;
}

export function Badge({ children, tone }: { children: ReactNode; tone?: 'warn' | 'stale' }) {
  return <span className={`badge ${tone ? `badge-${tone}` : ''}`}>{children}</span>;
}

export function Skeleton({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden="true" />;
}
