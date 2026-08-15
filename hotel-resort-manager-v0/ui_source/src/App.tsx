import { useState, useEffect } from 'react'
import { Building2, ConciergeBell, Users, Brush, Bot, MapPin, Star, TrendingUp, CalendarDays, Activity, Mail, Layers } from 'lucide-react'
import { DashShell } from './components/DashShell'
import { OverviewPage } from './pages/OverviewPage'
import { FrontDeskPage } from './pages/FrontDeskPage'
import { StaffingPage } from './pages/StaffingPage'
import { HousekeepingPage } from './pages/HousekeepingPage'
import { AIAssistantPage } from './pages/AIAssistantPage'
import { GuestActivitiesPage } from './pages/GuestActivitiesPage'
import { RevenuePage } from './pages/RevenuePage'
import { ReservationsPage } from './pages/ReservationsPage'
import { ActivityPage } from './pages/ActivityPage'
import { EmailThreadsPage } from './pages/EmailThreadsPage'
import { SimulatorPage } from './pages/SimulatorPage'
import { useTheme } from './hooks/useTheme'
import { AdminLoginModal, type AdminUser } from './components/AdminLoginModal'
import { AdminPage } from './pages/AdminPage'
import { GroupsBlocksPage } from './pages/GroupsBlocksPage'

const NAV_ITEMS = [
  { id: 'overview',          label: 'Overview',          icon: <Building2 className="w-4 h-4" /> },
  { id: 'reservations',      label: 'Reservations',      icon: <CalendarDays className="w-4 h-4" /> },
  { id: 'groups-blocks',     label: 'Groups & Blocks',   icon: <Layers className="w-4 h-4" /> },
  { id: 'front-desk',        label: 'Front Desk',        icon: <ConciergeBell className="w-4 h-4" /> },
  { id: 'staffing',          label: 'Staffing',          icon: <Users className="w-4 h-4" /> },
  { id: 'housekeeping',      label: 'Housekeeping',      icon: <Brush className="w-4 h-4" /> },
  {
    id: 'guest-activities',
    label: 'Guest Activities',
    icon: <MapPin className="w-4 h-4" />,
    subItems: [
      { id: 'premium-activities', label: 'Premium Activities', icon: <Star className="w-3.5 h-3.5" /> },
    ],
  },
  { id: 'revenue',           label: 'Revenue & Business', icon: <TrendingUp className="w-4 h-4" /> },
  { id: 'activity',          label: 'Activity',           icon: <Activity className="w-4 h-4" /> },
  { id: 'email',             label: 'Email Inbox',        icon: <Mail className="w-4 h-4" /> },
  { id: 'simulator',         label: 'Email Simulator',    icon: <Bot className="w-4 h-4" /> },
  { id: 'ai-assistant',      label: 'AI Assistant',       icon: <Bot className="w-4 h-4" /> },
]

const BREADCRUMBS: Record<string, { label: string }[]> = {
  'overview':            [{ label: 'Hotel Ops' }, { label: 'Overview' }],
  'reservations':        [{ label: 'Hotel Ops' }, { label: 'Reservations' }],
  'groups-blocks':       [{ label: 'Hotel Ops' }, { label: 'Groups & Blocks' }],
  'front-desk':          [{ label: 'Hotel Ops' }, { label: 'Front Desk' }],
  'staffing':            [{ label: 'Hotel Ops' }, { label: 'Staffing' }],
  'housekeeping':        [{ label: 'Hotel Ops' }, { label: 'Housekeeping' }],
  'guest-activities':    [{ label: 'Hotel Ops' }, { label: 'Guest Activities' }],
  'premium-activities':  [{ label: 'Hotel Ops' }, { label: 'Guest Activities' }, { label: 'Premium Activities' }],
  'revenue':             [{ label: 'Hotel Ops' }, { label: 'Revenue & Business' }],
  'activity':            [{ label: 'Hotel Ops' }, { label: 'Activity Feed' }],
  'email':               [{ label: 'Hotel Ops' }, { label: 'Email Inbox' }],
  'simulator':           [{ label: 'Hotel Ops' }, { label: 'Email Simulator' }],
  'ai-assistant':        [{ label: 'Hotel Ops' }, { label: 'AI Assistant' }],
}

export default function App() {
  const [page, setPage] = useState('overview')
  useTheme()

  useEffect(() => {
    // Warm browser HTTP cache for stable endpoints so page navigations feel instant
    fetch('/api/employees').catch(() => {})
    fetch('/api/shifts').catch(() => {})
    fetch('/api/rooms').catch(() => {})
  }, [])

  const [adminToken, setAdminToken] = useState<string | null>(() => localStorage.getItem('admin-token'))
  const [adminUser, setAdminUser]   = useState<AdminUser | null>(null)
  const [showLoginModal, setShowLoginModal] = useState(false)

  useEffect(() => {
    const token = localStorage.getItem('admin-token')
    if (!token) return
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(u => { if (u) { setAdminToken(token); setAdminUser(u) } else { localStorage.removeItem('admin-token') } })
      .catch(() => {})
  }, [])

  function handleAdminClick() {
    if (adminUser) { setPage('admin') }
    else { setShowLoginModal(true) }
  }

  function handleLoginSuccess(token: string, user: AdminUser) {
    setAdminToken(token); setAdminUser(user)
    setShowLoginModal(false); setPage('admin')
  }

  function handleAdminLogout() {
    if (adminToken) fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${adminToken}` } })
    localStorage.removeItem('admin-token')
    setAdminToken(null); setAdminUser(null)
    if (page === 'admin') setPage('overview')
  }

  return (
    <>
      <DashShell
        navItems={NAV_ITEMS}
        activePage={page}
        onNavigate={setPage}
        appName="Hotel Ops"
        appIcon={<Building2 className="w-5 h-5" />}
        breadcrumbs={BREADCRUMBS[page]}
        userDisplayName="Manager"
        onAdminClick={handleAdminClick}
        adminUser={adminUser}
        onAdminLogout={handleAdminLogout}
      >
        {page === 'overview'          && <OverviewPage onNavigate={setPage} />}
        {page === 'reservations'      && <ReservationsPage />}
        {page === 'groups-blocks'     && <GroupsBlocksPage />}
        {page === 'front-desk'        && <FrontDeskPage />}
        {page === 'staffing'          && <StaffingPage />}
        {page === 'housekeeping'      && <HousekeepingPage />}
        {(page === 'guest-activities' || page === 'premium-activities') && <GuestActivitiesPage />}
        {page === 'revenue'           && <RevenuePage />}
        {page === 'activity'          && <ActivityPage onNavigate={setPage} />}
        {page === 'email'             && <EmailThreadsPage />}
        {page === 'simulator'         && <SimulatorPage onNavigate={setPage} />}
        {page === 'ai-assistant'      && <AIAssistantPage />}
        {page === 'admin' && adminUser && adminToken && (
          <AdminPage adminUser={adminUser} token={adminToken} />
        )}
      </DashShell>
      {showLoginModal && (
        <AdminLoginModal onClose={() => setShowLoginModal(false)} onSuccess={handleLoginSuccess} />
      )}
    </>
  )
}
