import {
  BarChart3,
  BookOpen,
  FlaskConical,
  ChartNoAxesCombined,
  ListOrdered,
  Radio,
  Trophy,
  Tv,
  Medal,
  UsersRound,
  Zap,
} from 'lucide-react';

export const PAGE_ITEMS = [
  { id: 'games', label: 'Scores', icon: Radio },
  { id: 'watch', label: 'Watch', icon: Tv },
  { id: 'daily', label: 'Daily Leaders', compactLabel: 'Leaders', icon: Zap },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'standings', label: 'Standings', icon: ListOrdered },
  { id: 'cup', label: 'NBA Cup', compactLabel: 'Cup', icon: Medal },
  { id: 'history', label: 'NBA History', compactLabel: 'History', icon: BookOpen },
  { id: 'records', label: 'Records', icon: Trophy },
  { id: 'compare', label: 'Compare Players', compactLabel: 'Compare', icon: UsersRound },
  { id: 'outliers', label: 'Statistical Outliers', compactLabel: 'Outliers', icon: ChartNoAxesCombined },
  { id: 'era', label: 'Era Lab', icon: FlaskConical },
];

export default function TopNav({ page, onNavigate, liveCount = 0 }) {
  return (
    <nav className="topnav" aria-label="FullCourt sections">
      <div className="topnav-inner" role="tablist" aria-label="Sections">
        {PAGE_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button
              type="button"
              key={item.id}
              role="tab"
              aria-label={item.label}
              aria-selected={active}
              className={`topnav-item ${active ? 'topnav-item--active' : ''}`}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={14} aria-hidden="true" />
              <span data-compact-label={item.compactLabel}>{item.label}</span>
            </button>
          );
        })}
      </div>
      <div className="topnav-status">
        <span className={`topnav-status-dot ${liveCount ? 'is-live' : ''}`} />
        <span>{liveCount ? `${liveCount} games live` : 'NBA data feed'}</span>
      </div>
    </nav>
  );
}
