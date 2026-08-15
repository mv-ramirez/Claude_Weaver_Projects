import { useState, useEffect, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Bell, User, Clock, Shield, LogOut } from 'lucide-react'
import { ThemeSwitcher } from './ui/ThemeSwitcher'
import { StaffSidebar } from './StaffSidebar'
import { ActivityFeedButton } from './ActivityFeedButton'
import clsx from 'clsx'

interface SubNavItem { id: string; label: string; icon?: ReactNode }
interface NavItem { label: string; icon: ReactNode; id: string; children?: string[]; subItems?: SubNavItem[] }
interface BreadcrumbItem { label: string; onClick?: () => void }
interface Props {
  navItems: NavItem[]; activePage: string; onNavigate: (id: string) => void
  appName: string; appIcon?: ReactNode; children: ReactNode
  breadcrumbs?: BreadcrumbItem[]; userDisplayName?: string; collapsible?: boolean
  onAdminClick?: () => void
  adminUser?: { username: string } | null
  onAdminLogout?: () => void
}

const _HW_ANCHOR_MS = new Date('2026-07-21T00:00:00Z').getTime()
const _HW_MONTHS    = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

function useHotelWorldClock() {
  const getDisplay = () => {
    const elapsedHotelMs = (Date.now() - _HW_ANCHOR_MS) * 12
    const dt = new Date(_HW_ANCHOR_MS + elapsedHotelMs)
    const h  = dt.getUTCHours(), m = dt.getUTCMinutes(), s = dt.getUTCSeconds()
    const hh = String(h).padStart(2,'0'), mm = String(m).padStart(2,'0'), ss = String(s).padStart(2,'0')
    const yyyy = dt.getUTCFullYear()
    const mon  = _HW_MONTHS[dt.getUTCMonth()]
    const dd   = String(dt.getUTCDate()).padStart(2,'0')
    return `${hh}:${mm}:${ss} ${yyyy}-${mon}-${dd}`
  }
  const [display, setDisplay] = useState(getDisplay)
  useEffect(() => {
    const id = setInterval(() => setDisplay(getDisplay()), 1000)
    return () => clearInterval(id)
  }, [])
  return display
}

export function DashShell({ navItems, activePage, onNavigate, appName, appIcon, children, breadcrumbs, userDisplayName, collapsible = true, onAdminClick, adminUser, onAdminLogout }: Props) {
  const [collapsed, setCollapsed] = useState(false)
  const hotelDisplay = useHotelWorldClock()
  const isActive = (item: NavItem) =>
    item.id === activePage ||
    (item.children ?? []).includes(activePage) ||
    (item.subItems ?? []).some(s => s.id === activePage)

  return (
    <div className="flex h-screen bg-ui-bg overflow-hidden">
      <StaffSidebar />
      <ActivityFeedButton />
      <aside className={clsx('flex flex-col bg-ui-surface border-r border-ui-border flex-shrink-0 transition-all duration-200', collapsed ? 'w-14' : 'w-56')}>
        <div className={clsx('h-12 flex items-center border-b border-ui-border flex-shrink-0', collapsed ? 'justify-center' : 'px-4 gap-2')}>
          {appIcon && <span className="flex-shrink-0 text-ui-accent w-5 h-5">{appIcon}</span>}
          {!collapsed && <span className="font-semibold text-ui-text text-sm truncate">{appName}</span>}
        </div>
        <nav className="flex-1 py-2 overflow-y-auto px-1 space-y-0.5">
          {navItems.map(item => {
            const active = isActive(item)
            const hasActiveChild = (item.subItems ?? []).some(s => s.id === activePage)
            const showSubs = !collapsed && (active || hasActiveChild) && (item.subItems?.length ?? 0) > 0
            return (
              <div key={item.id}>
                <button onClick={() => onNavigate(item.id)} title={collapsed ? item.label : undefined}
                  className={clsx('w-full flex items-center gap-3 px-3 h-9 text-sm font-medium transition-colors rounded-md',
                    active ? 'bg-ui-accent/10 text-ui-accent' : 'text-ui-text-2 hover:bg-ui-hover hover:text-ui-text',
                    collapsed && 'justify-center')}>
                  <span className="flex-shrink-0 w-4 h-4">{item.icon}</span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                  {!collapsed && item.id === activePage && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-ui-accent flex-shrink-0" />}
                </button>
                {showSubs && (
                  <div className="ml-3 mt-0.5 pl-3 border-l border-ui-border space-y-0.5">
                    {item.subItems!.map(sub => {
                      const subActive = activePage === sub.id
                      return (
                        <button key={sub.id} onClick={() => onNavigate(sub.id)}
                          className={clsx('w-full flex items-center gap-2 px-2 h-8 text-xs font-medium transition-colors rounded-md',
                            subActive ? 'bg-ui-accent/10 text-ui-accent' : 'text-ui-text-2 hover:bg-ui-hover hover:text-ui-text')}>
                          {sub.icon && <span className="flex-shrink-0 w-3.5 h-3.5">{sub.icon}</span>}
                          <span className="truncate">{sub.label}</span>
                          {subActive && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-ui-accent flex-shrink-0" />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
        <div className="border-t border-ui-border py-2 px-1 flex flex-col gap-1 flex-shrink-0">
          <div className={clsx('flex items-center', collapsed ? 'justify-center' : 'justify-between px-2')}>
            {!collapsed && <span className="text-xs text-ui-text-2">Theme</span>}
            <ThemeSwitcher compact />
          </div>
          {collapsible && (
            <button onClick={() => setCollapsed(v => !v)}
              className="flex items-center justify-center w-full h-7 text-ui-text-2 hover:text-ui-text hover:bg-ui-hover rounded-md text-xs gap-1">
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <><ChevronLeft className="w-3.5 h-3.5" /><span>Collapse</span></>}
            </button>
          )}
        </div>
      </aside>

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <header className="h-12 flex items-center justify-between px-4 gap-4 border-b border-ui-border bg-ui-surface flex-shrink-0">
          <nav className="flex items-center gap-1 text-sm flex-1 min-w-0">
            {(breadcrumbs ?? [{ label: appName }]).map((bc, i, arr) => (
              <span key={i} className="flex items-center gap-1 min-w-0">
                {i > 0 && <ChevronRight className="w-3.5 h-3.5 text-ui-text-2 flex-shrink-0" />}
                {bc.onClick
                  ? <button onClick={bc.onClick} className="text-ui-accent hover:underline truncate">{bc.label}</button>
                  : <span className={clsx('truncate', i === arr.length - 1 ? 'text-ui-text font-medium' : 'text-ui-text-2')}>{bc.label}</span>
                }
              </span>
            ))}
          </nav>
          <div className="flex items-center gap-2 flex-shrink-0">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-ui-hover border border-ui-border" title="Hotel World Time (12× faster than real time)">
              <Clock className="w-3.5 h-3.5 text-ui-accent flex-shrink-0" />
              <span className="font-mono text-[11px] font-medium text-ui-text tabular-nums tracking-tight whitespace-nowrap">{hotelDisplay}</span>
            </div>
            <button className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2">
              <Bell className="w-4 h-4" />
            </button>
            {onAdminClick && (
              adminUser
                ? <div className="flex items-center gap-1">
                    <button onClick={onAdminClick}
                      title={`Admin: ${adminUser.username}`}
                      className="flex items-center gap-1.5 px-2 h-7 rounded-md bg-purple-500/10 border border-purple-500/20 text-purple-400 hover:bg-purple-500/20 text-xs font-medium">
                      <Shield className="w-3 h-3" />{adminUser.username}
                    </button>
                    <button onClick={onAdminLogout} title="Sign out of admin"
                      className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2 hover:text-red-400">
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                : <button onClick={onAdminClick} title="Admin panel"
                    className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2 hover:text-ui-accent">
                    <Shield className="w-4 h-4" />
                  </button>
            )}
            <div className="w-7 h-7 rounded-full bg-ui-accent flex items-center justify-center text-ui-on-accent text-xs font-semibold">
              {userDisplayName ? userDisplayName.slice(0, 2).toUpperCase() : <User className="w-4 h-4" />}
            </div>
          </div>
        </header>
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {children}
        </div>
        <footer className="h-8 flex-shrink-0 flex items-center justify-between px-4 border-t border-ui-border bg-ui-surface">
          <span className="text-[11px] text-ui-text-2">
            <span className="font-medium text-ui-text">Hotel Ops</span>
            <span className="mx-1.5 opacity-40">·</span>
            Grand Azure Hotel
          </span>
          <span className="flex items-center gap-3 text-[11px] text-ui-text-2">
            <span className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0" />
              All systems operational
            </span>
            <span className="opacity-40">·</span>
            <span>v2.0.0</span>
            <span className="opacity-40">·</span>
            <span>© 2026 Grand Azure Hotel. All rights reserved.</span>
          </span>
        </footer>
      </div>
    </div>
  )
}
