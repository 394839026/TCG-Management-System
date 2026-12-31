import type { MotifKey } from '../domain/types';

/** 主题小图标：星图带环行星与卫星 / 潮汐双波 / 橙子切片与叶 */
export function MotifIcon({ motif, size = 16, className = '' }: { motif: MotifKey; size?: number; className?: string }) {
  if (motif === 'tide') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className={className} aria-hidden="true">
        <path d="M1.5 6c2-2 3.5-2 5.5 0s3.5 2 5.5 0" />
        <path d="M1.5 11c2-2 3.5-2 5.5 0s3.5 2 5.5 0" />
      </svg>
    );
  }
  if (motif === 'orange') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
        <circle cx="8" cy="9.6" r="5.1" />
        <path d="M8 4.5V2.4" />
        <path d="M8 4.5c.2-1.6 1.4-2.5 3.1-2.5-.1 1.6-1.1 2.6-3.1 2.5z" fill="currentColor" stroke="none" />
        <path d="M8 9.6v4.7M8 9.6l3.3-3.3M8 9.6l-3.3-3.3" strokeWidth="1" opacity="0.6" />
      </svg>
    );
  }
  // 星图：带环行星 + 一颗卫星（与菜单栏图标同形）：前半环压在行星上，用遮罩留一道缝
  const id = `sg-ring-gap-${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className={className} aria-hidden="true">
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16">
          <rect width="16" height="16" fill="white" />
          <path d="M0.54 11.66 A7 2.1 -18 0 0 13.86 7.34" stroke="black" strokeWidth="2.5" fill="none" />
        </mask>
      </defs>
      <path d="M13.86 7.34 A7 2.1 -18 0 0 0.54 11.66" />
      <circle cx="7.2" cy="9" r="3.6" fill="currentColor" stroke="none" mask={`url(#${id})`} />
      <path d="M0.54 11.66 A7 2.1 -18 0 0 13.86 7.34" />
      <circle cx="13.6" cy="2.6" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}
