import { useAuth } from '../auth';
import { levelOf } from '../shared/levels.js';
import type { UserDoc } from '../lib/types';

export default function IntensityBadge({ user }: { user: UserDoc }) {
  const { config } = useAuth();
  const n = user.intensity?.level ?? 3;
  const lv = levelOf((config as any).levels, n);
  return (
    <div className={`intensity lv${n}`}>
      <span className="lv-bars">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
      <span><b>暗記モード Lv{n}「{lv.label}」</b><br /><span className="small">{user.intensity?.reason || lv.note}</span></span>
    </div>
  );
}
