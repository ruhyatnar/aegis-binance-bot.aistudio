import {
  Activity,
  FileText,
  FlaskConical,
  LayoutDashboard,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { MarketMode, TradingEnv } from '../shared/apiTypes';

export type NavSection = 'overview' | 'execution' | 'backtest' | 'audit' | 'system';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  env: TradingEnv;
  mode: MarketMode;
  authenticated: boolean;
  onSwitchMode: (mode: MarketMode) => void;
  switchingMode: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'execution', label: 'Execution & Risk', icon: ShieldAlert },
  { id: 'backtest', label: 'Backtest Lab', icon: FlaskConical },
  { id: 'audit', label: 'Audit & Ledger', icon: FileText },
  { id: 'system', label: 'System & Go-Live', icon: Activity },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  env,
  mode,
  authenticated,
  onSwitchMode,
  switchingMode,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const content = (
    <aside className="flex h-full w-60 flex-col border-r border-[#1E2636] bg-[#0E121A]">
      <div className="flex h-14 items-center justify-between border-b border-[#1E2636] px-5">
        <span className="font-display text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          Aegis Desk
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-slate-400 hover:bg-[#171D2A] hover:text-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Market Mode Segmented Switcher */}
      <div className="border-b border-[#1E2636] px-4 py-4">
        <p className="mb-2 text-xs font-medium text-slate-400">Market Gateway</p>
        <div
          className="grid grid-cols-2 gap-1 rounded-md bg-[#0B0E14] p-1 border border-[#1E2636]"
          role="group"
          aria-label="Market mode switcher"
        >
          <button
            type="button"
            disabled={!authenticated || switchingMode}
            onClick={() => onSwitchMode('spot')}
            className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              mode === 'spot'
                ? 'bg-[#1C2433] text-amber-400'
                : 'text-slate-400 hover:text-slate-200 disabled:opacity-50'
            }`}
          >
            Spot
          </button>
          <button
            type="button"
            disabled={!authenticated || switchingMode}
            onClick={() => onSwitchMode('futures')}
            className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              mode === 'futures'
                ? 'bg-[#1C2433] text-amber-400'
                : 'text-slate-400 hover:text-slate-200 disabled:opacity-50'
            }`}
          >
            USDⓈ-M
          </button>
        </div>
        <p className="mt-2.5 text-xs text-slate-400">
          <span>Environment: </span>
          <span
            className={
              env === 'live' ? 'font-medium text-red-400' : 'font-medium text-amber-400'
            }
          >
            {env === 'live' ? 'Live Confirmed' : 'Testnet Default'}
          </span>
        </p>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary workspace navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                active
                  ? 'bg-[#171E2C] text-slate-50'
                  : 'text-slate-400 hover:bg-[#131924] hover:text-slate-200'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-amber-400' : 'text-slate-500'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[#1E2636] px-4 py-3.5 text-xs leading-relaxed text-slate-500">
        RiskGuard enforces all orders server-side. Testnet & backtest validation only — no profit
        guarantees.
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block lg:shrink-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
