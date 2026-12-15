import React from 'react';

/**
 * Handles mousewheel / trackpad scroll pass-through on nested scrollable containers.
 * When the container is at its top and the user scrolls up, or when the container is
 * at its bottom and the user scrolls down, this forwards the scroll delta directly to
 * the page window so the user seamlessly transitions into the next tab/area details
 * rather than getting stuck inside a single scrollable container.
 */
export function handleScrollChaining(
  e: React.WheelEvent<HTMLElement>,
  targetElement?: HTMLElement | null
): void {
  const el = targetElement || e.currentTarget;
  if (!el) return;

  const isAtBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1.5;
  const isAtTop = el.scrollTop <= 1.5;

  if (e.deltaY > 0 && isAtBottom) {
    if (typeof window !== 'undefined') {
      window.scrollBy({ top: e.deltaY, behavior: 'auto' });
    }
  } else if (e.deltaY < 0 && isAtTop) {
    if (typeof window !== 'undefined') {
      window.scrollBy({ top: e.deltaY, behavior: 'auto' });
    }
  }
}

/**
 * Tailwind class string for modern, unobtrusive custom scrollbars that work across
 * Chrome, Safari, Firefox, Edge, and iOS/macOS WebKit.
 */
export const SUB_SCROLLER_CLASS =
  'overflow-y-auto pr-1.5 focus:outline-none [scrollbar-width:thin] [scrollbar-color:#CBD5E1_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-slate-100/60 [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-slate-400';
