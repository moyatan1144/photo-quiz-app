import { MEMORY_LEVELS, memoryLevel } from '../shared/memory.js';

/** 問題ごとの暗記の評価（1=覚えた … 5=超苦手） */
export default function MemoryBadge({ q }: { q: Parameters<typeof memoryLevel>[0] }) {
  const lv = memoryLevel(q) as 1 | 2 | 3 | 4 | 5 | null;
  if (!lv) return <span className="mem mem-none small">未</span>;
  return <span className={`mem mem-${lv} small`} title={MEMORY_LEVELS[lv].note}>{lv} {MEMORY_LEVELS[lv].label}</span>;
}

/** 評価ごとの件数の横並び */
export function MemoryCounts({ counts }: { counts: Record<string, number> }) {
  return (
    <div className="mem-counts">
      {[1, 2, 3, 4, 5].map((lv) => (
        <div key={lv} className={`mem-count mem-${lv}`}>
          <b>{counts[lv] || 0}</b>
          <span className="small">{lv} {MEMORY_LEVELS[lv as 1].label}</span>
        </div>
      ))}
    </div>
  );
}
