import React, { useEffect, useMemo, useRef, useState } from 'react';

interface VirtualListProps<T> {
  items: T[];
  rowHeight: number;
  height: number;
  overscan?: number;
  emptyMessage?: string;
  renderRow: (item: T, index: number) => React.ReactNode;
  getKey: (item: T, index: number) => string;
}

/** Lightweight, dependency-free virtualized scroller for 4,600+ listening history events. */
export function VirtualList<T>({
  items,
  rowHeight,
  height,
  overscan = 6,
  emptyMessage = 'No matching events.',
  renderRow,
  getKey,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  // Clamp/reset scroll position whenever the list shrinks (e.g., search/filter applied after scrolling down)
  useEffect(() => {
    const maxScroll = Math.max(0, items.length * rowHeight - height);
    if (scrollTop > maxScroll) {
      setScrollTop(0);
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
      }
    }
  }, [items.length, rowHeight, height, scrollTop]);

  const { startIndex, visibleItems, totalHeight, offsetY } = useMemo(() => {
    const totalH = items.length * rowHeight;
    const clampedTop = Math.min(scrollTop, Math.max(0, totalH - height));
    const start = Math.max(0, Math.floor(clampedTop / rowHeight) - overscan);
    const visibleCount = Math.ceil(height / rowHeight) + overscan * 2;
    const end = Math.min(items.length, start + visibleCount);
    return {
      startIndex: start,
      visibleItems: items.slice(start, end),
      totalHeight: totalH,
      offsetY: start * rowHeight,
    };
  }, [items, rowHeight, height, overscan, scrollTop]);

  if (items.length === 0) {
    return (
      <div
        className="callout"
        role="region"
        aria-label="Virtualized listening log"
        style={{ justifyContent: 'center', padding: '28px 16px' }}
      >
        <span className="text-sm muted">{emptyMessage}</span>
      </div>
    );
  }

  return (
    <div
      tabIndex={0}
      ref={containerRef}
      style={{ height, overflowY: 'auto', position: 'relative' }}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      role="region"
      aria-label="Virtualized listening log"
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div style={{ transform: `translateY(${offsetY}px)` }}>
          {visibleItems.map((item, idx) => {
            const actualIndex = startIndex + idx;
            return (
              <div key={getKey(item, actualIndex)} style={{ height: rowHeight }}>
                {renderRow(item, actualIndex)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
