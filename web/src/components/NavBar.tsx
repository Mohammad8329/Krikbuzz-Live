export type ActiveTab = 'feed' | 'predict' | 'ask' | 'chat' | 'board' | 'admin';

export interface NavItem {
  key: ActiveTab;
  label: string;
}

interface NavBarProps {
  items: NavItem[];
  activeTab: ActiveTab;
  onSelect: (tab: ActiveTab) => void;
  variant: 'desktop' | 'mobile';
}

function NavIcon({ tab }: { tab: ActiveTab }) {
  switch (tab) {
    case 'feed':
      return (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'predict':
      return (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l2.6 5.3 5.9.8-4.3 4.1 1 5.8L12 16.3 6.8 19l1-5.8L3.5 9.1l5.9-.8z" />
        </svg>
      );
    case 'ask':
      return (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </svg>
      );
    case 'chat':
      return (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case 'board':
      return (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9H4a2 2 0 0 1-2-2V5h4" />
          <path d="M18 9h2a2 2 0 0 0 2-2V5h-4" />
          <path d="M6 4h12v6a6 6 0 0 1-12 0V4z" />
          <path d="M12 16v4" />
          <path d="M8 20h8" />
        </svg>
      );
    case 'admin':
      return (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2l8 4v6c0 5-3.4 9.7-8 10-4.6-.3-8-5-8-10V6l8-4z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
  }
}

export function NavBar({ items, activeTab, onSelect, variant }: NavBarProps) {
  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, current: ActiveTab) {
    const idx = items.findIndex((t) => t.key === current);
    if (idx < 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      onSelect(items[(idx + 1) % items.length]!.key);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onSelect(items[(idx - 1 + items.length) % items.length]!.key);
    }
  }

  return (
    <nav
      className={variant === 'mobile' ? 'bottom-nav' : 'desktop-nav'}
      role="tablist"
      aria-label={variant === 'mobile' ? 'Match navigation' : 'Top match navigation'}
    >
      {items.map((item) => {
        const selected = activeTab === item.key;
        const isAdminItem = item.key === 'admin';
        return (
          <button
            key={item.key}
            id={variant === 'desktop' ? `tab-${item.key}` : undefined}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`panel-${item.key}`}
            tabIndex={selected ? 0 : -1}
            className={[
              variant === 'mobile' ? 'bottom-nav-item' : 'desktop-nav-item',
              selected ? 'active' : '',
              isAdminItem ? 'nav-admin' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => onSelect(item.key)}
            onKeyDown={(e) => handleKeyDown(e, item.key)}
          >
            <span className="nav-icon-wrap">
              <NavIcon tab={item.key} />
            </span>
            <span className="nav-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
