import { useEffect, useState } from 'react'
import { Calendar, Clock, RefreshCw, Star, TrendingUp, Users } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { PremiumConciergeTab } from './PremiumConciergeTab'
import { DonutChart } from '../components/charts/DonutChart'
import { BarChart } from '../components/charts/BarChart'
import { StatCard } from '../components/StatCard'
import { StatusBadge } from '../components/StatusBadge'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'

// ─── Shared types / constants ──────────────────────────────────────────────────

interface Activity {
  id: string
  room_number: string
  guest_name: string
  concierge_name: string
  activity_type: string
  date: string
  time: string
  details: string
  status: string
  notes: string
  completed_by?: string
  activity_price?: number
  payment_method?: string
  downpayment_paid?: boolean
  cancellation_reason?: string
  cancelled_by?: string
  refund_amount?: number
}

const ROOM_COLORS: Record<string, string> = {
  '501': 'bg-pink-500/10 text-pink-400 border-pink-500/30',
  '502': 'bg-pink-500/10 text-pink-400 border-pink-500/30',
  '503': 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
  '504': 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
  '505': 'bg-violet-500/10 text-violet-400 border-violet-500/30',
  '506': 'bg-violet-500/10 text-violet-400 border-violet-500/30',
  '507': 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
}

const ROOM_TYPE: Record<string, string> = {
  '501': 'Honeymoon Suite',
  '502': 'Honeymoon Suite',
  '503': 'Seaside Suite',
  '504': 'Seaside Suite',
  '505': 'Moonlight Suite',
  '506': 'Moonlight Suite',
  '507': 'Nature View Suite',
}

const STATUS_COLORS: Record<string, string> = {
  Pending:     '#94a3b8',
  Upcoming:    '#a78bfa',
  Confirmed:   '#60a5fa',
  'In Progress': '#fb923c',
  Completed:   '#34d399',
  Cancelled:   '#f87171',
}

function activityStatusVariant(s: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (s) {
    case 'Completed':   return 'success'
    case 'In Progress': return 'warning'
    case 'Confirmed':   return 'info'
    case 'Upcoming':    return 'purple'
    case 'Pending':     return 'neutral'
    case 'Cancelled':   return 'error'
    default:            return 'neutral'
  }
}

function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

function formatTime(timeStr: string): string {
  const [h, m] = timeStr.split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${h12}:${m.toString().padStart(2, '0')} ${ampm}`
}

function hotelToday(): string {
  const anchor = new Date('2026-07-21T00:00:00Z').getTime()
  const nowHotel = anchor + (Date.now() - anchor) * 12
  return new Date(nowHotel).toISOString().split('T')[0]
}

// ─── Timeline card ─────────────────────────────────────────────────────────────

function ActivityTimelineCard({ activity, isPast }: { activity: Activity; isPast: boolean }) {
  const roomCls = ROOM_COLORS[activity.room_number] ?? 'bg-ui-surface text-ui-text border-ui-border'
  const isCompleted = activity.status === 'Completed'

  return (
    <div className={`flex gap-3 p-3 rounded-lg border transition-colors ${
      isPast || isCompleted
        ? 'border-ui-border opacity-60'
        : 'border-amber-400/30 bg-amber-500/5 hover:bg-amber-500/10'
    }`}>
      {/* Time */}
      <div className="w-14 flex-shrink-0 text-right pt-0.5">
        <span className="text-xs font-mono font-semibold text-ui-text-2 whitespace-nowrap">
          {formatTime(activity.time)}
        </span>
      </div>

      {/* Vertical rule */}
      <div className="flex flex-col items-center gap-1 flex-shrink-0">
        <div className={`w-2 h-2 rounded-full flex-shrink-0 mt-1 ${isCompleted ? 'bg-emerald-400' : isPast ? 'bg-ui-border' : 'bg-amber-400'}`} />
        <div className="w-px flex-1 bg-ui-border" />
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0 pb-1">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs font-bold px-2 py-0.5 rounded-md border ${roomCls}`}>
              Rm {activity.room_number}
            </span>
            <span className="text-sm font-semibold text-ui-text">{activity.activity_type}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {activity.activity_price && activity.activity_price > 0 && (
              <span className="text-xs font-bold text-amber-400">${activity.activity_price}</span>
            )}
            <StatusBadge label={activity.status} variant={activityStatusVariant(activity.status)} />
          </div>
        </div>

        <div className="flex items-center gap-1.5 mt-1 text-xs text-ui-text-2">
          <Users className="w-3 h-3 flex-shrink-0" />
          <span className="truncate">{activity.guest_name}</span>
          <span className="text-ui-border">·</span>
          <span className="truncate">{activity.concierge_name}</span>
        </div>

        {activity.details && (
          <p className="text-xs text-ui-text-2/70 mt-0.5 line-clamp-1 italic">{activity.details}</p>
        )}
      </div>
    </div>
  )
}

// ─── Activity type breakdown ───────────────────────────────────────────────────

function ActivityTypeBreakdown({ activities }: { activities: Activity[] }) {
  const counts: Record<string, { total: number; active: number; completed: number }> = {}
  activities.forEach(a => {
    if (!counts[a.activity_type]) counts[a.activity_type] = { total: 0, active: 0, completed: 0 }
    counts[a.activity_type].total++
    if (a.status === 'Completed') counts[a.activity_type].completed++
    else if (a.status !== 'Cancelled') counts[a.activity_type].active++
  })

  const sorted = Object.entries(counts).sort((a, b) => b[1].total - a[1].total)
  const maxCount = sorted[0]?.[1].total ?? 1

  return (
    <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
      <h2 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2">
        <Star className="w-4 h-4 text-amber-400" />
        Activity Type Breakdown
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-3">
        {sorted.map(([type, c]) => (
          <div key={type}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-ui-text truncate pr-2">{type}</span>
              <div className="flex items-center gap-2 text-xs flex-shrink-0">
                <span className="text-amber-400 font-semibold">{c.active} active</span>
                <span className="text-emerald-400">{c.completed} done</span>
              </div>
            </div>
            <div className="h-2 bg-ui-border rounded-full overflow-hidden flex">
              <div
                className="h-full bg-emerald-400 transition-all"
                style={{ width: `${(c.completed / maxCount) * 100}%` }}
              />
              <div
                className="h-full bg-amber-400 transition-all"
                style={{ width: `${(c.active / maxCount) * 100}%` }}
              />
            </div>
          </div>
        ))}
        {sorted.length === 0 && (
          <p className="text-sm text-ui-text-2 col-span-3 py-2 text-center">No activities.</p>
        )}
      </div>
      {/* Legend */}
      <div className="flex items-center gap-4 mt-4 text-xs text-ui-text-2">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />Completed</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />Active</span>
      </div>
    </div>
  )
}

// ─── Room Overview strip ───────────────────────────────────────────────────────

function RoomOverviewStrip({ activities, today }: { activities: Activity[]; today: string }) {
  return (
    <div className="grid grid-cols-7 gap-2">
      {['501','502','503','504','505','506','507'].map(room => {
        const roomActs = activities.filter(a => a.room_number === room)
        const todayActs = roomActs.filter(a => a.date === today && a.status !== 'Cancelled')
        const nextActive = [...roomActs]
          .filter(a => !['Completed','Cancelled'].includes(a.status))
          .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))[0]
        const cls = ROOM_COLORS[room] ?? ''

        return (
          <div key={room} className={`rounded-xl border p-3 text-center ${cls}`}>
            <p className="text-xs font-bold">Rm {room}</p>
            <p className="text-[10px] opacity-70 mt-0.5 leading-tight">{ROOM_TYPE[room]?.replace(' Suite', '')}</p>
            {todayActs.length > 0 ? (
              <>
                <div className="mt-2 text-lg font-bold tabular-nums">{todayActs.length}</div>
                <p className="text-[10px] opacity-70">today</p>
              </>
            ) : (
              <p className="mt-2 text-[10px] opacity-50 leading-tight">no activities</p>
            )}
            {nextActive ? (
              <p className="text-[10px] mt-1 opacity-80 leading-tight line-clamp-1 font-medium">{nextActive.activity_type}</p>
            ) : (
              <p className="text-[10px] mt-1 opacity-40">—</p>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── Schedule visualization ────────────────────────────────────────────────────

function ActivityScheduleView() {
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [dateFilter, setDateFilter] = useState<'all' | 'upcoming' | 'today'>('all')

  const fetchData = () => {
    fetch('/api/concierge-activities')
      .then(r => r.json())
      .then(data => setActivities(data.activities ?? []))
      .catch(console.error)
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchData()
    const iv = setInterval(fetchData, 15000)
    return () => clearInterval(iv)
  }, [])

  if (loading) return (
    <div className="flex-1 flex items-center justify-center py-12">
      <Spinner size="lg" label="Loading schedule…" />
    </div>
  )

  const today = hotelToday()

  // Stats
  const upcoming  = activities.filter(a => ['Pending', 'Upcoming', 'Confirmed'].includes(a.status))
  const inProg    = activities.filter(a => a.status === 'In Progress')
  const completed = activities.filter(a => a.status === 'Completed')
  const revenue   = completed.reduce((s, a) => s + (a.activity_price ?? 0), 0)

  // Status donut
  const statusSlices = ['Pending','Upcoming','Confirmed','In Progress','Completed','Cancelled']
    .map(s => ({ name: s, value: activities.filter(a => a.status === s).length, color: STATUS_COLORS[s] }))
    .filter(s => s.value > 0)

  // Activities by room for bar chart
  const roomBarData = ['501','502','503','504','505','506','507']
    .map(r => ({
      room: `Rm ${r}`,
      active: activities.filter(a => a.room_number === r && !['Completed','Cancelled'].includes(a.status)).length,
      completed: activities.filter(a => a.room_number === r && a.status === 'Completed').length,
    }))
    .filter(r => r.active + r.completed > 0)

  // Timeline: filter and group by date
  const timelinePool = activities
    .filter(a => a.status !== 'Cancelled')
    .filter(a => {
      if (dateFilter === 'today') return a.date === today
      if (dateFilter === 'upcoming') return a.date >= today && !['Completed'].includes(a.status)
      return true
    })
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`))

  const grouped: Record<string, Activity[]> = {}
  timelinePool.forEach(a => {
    if (!grouped[a.date]) grouped[a.date] = []
    grouped[a.date].push(a)
  })
  const sortedDates = Object.keys(grouped).sort().reverse()

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard label="Total Activities"   value={activities.length} icon={<Star className="w-5 h-5" />}       color="amber" />
        <StatCard label="Upcoming"           value={upcoming.length}   icon={<Calendar className="w-5 h-5" />}   color="brand" />
        <StatCard label="In Progress"        value={inProg.length}     icon={<Clock className="w-5 h-5" />}      color="orange" />
        <StatCard label="Revenue Generated"  value={`$${revenue.toLocaleString()}`} icon={<TrendingUp className="w-5 h-5" />} color="emerald" />
      </div>

      {/* Room overview strip */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h2 className="text-sm font-semibold text-ui-text mb-3 flex items-center gap-2">
          <Users className="w-4 h-4 text-ui-text-2" />
          Room Activity Overview — Today
        </h2>
        <RoomOverviewStrip activities={activities} today={today} />
      </div>

      {/* Main section: Timeline + Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">

        {/* Timeline — 2 cols */}
        <div className="xl:col-span-2 bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
              <Calendar className="w-4 h-4 text-amber-500" />
              Activity Schedule Timeline
            </h2>
            <div className="flex items-center gap-2">
              {/* Date filter pills */}
              {(['all','upcoming','today'] as const).map(f => (
                <button
                  key={f}
                  onClick={() => setDateFilter(f)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                    dateFilter === f
                      ? 'bg-amber-500 text-white'
                      : 'border border-ui-border text-ui-text-2 hover:border-amber-400/60'
                  }`}
                >
                  {f === 'all' ? 'All' : f === 'today' ? 'Today' : 'Upcoming'}
                </button>
              ))}
              <Button variant="ghost" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchData} />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto max-h-[560px] space-y-5 pr-1">
            {sortedDates.map(date => {
              const isToday = date === today
              const isPast  = date < today
              return (
                <div key={date}>
                  {/* Date header */}
                  <div className="flex items-center gap-3 mb-2 sticky top-0 bg-ui-surface py-1 z-10">
                    <span className={`px-3 py-1 rounded-full text-xs font-bold flex-shrink-0 ${
                      isToday ? 'bg-amber-500 text-white' :
                      isPast  ? 'bg-ui-border text-ui-text-2' :
                      'bg-ui-accent/15 text-ui-accent'
                    }`}>
                      {isToday ? 'Today' : formatDateLabel(date)}
                    </span>
                    <div className="flex-1 h-px bg-ui-border" />
                    <span className="text-xs text-ui-text-2 flex-shrink-0">
                      {grouped[date].length} {grouped[date].length === 1 ? 'activity' : 'activities'}
                    </span>
                  </div>
                  {/* Activity cards */}
                  <div className="space-y-2 pl-1">
                    {grouped[date].map(a => (
                      <ActivityTimelineCard key={a.id} activity={a} isPast={isPast && a.status !== 'In Progress'} />
                    ))}
                  </div>
                </div>
              )
            })}
            {sortedDates.length === 0 && (
              <div className="py-12 text-center">
                <Calendar className="w-10 h-10 text-ui-border mx-auto mb-3" />
                <p className="text-sm text-ui-text-2">No activities match this filter.</p>
              </div>
            )}
          </div>
        </div>

        {/* Right column — charts */}
        <div className="space-y-4">
          {/* Status donut */}
          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <h3 className="text-sm font-semibold text-ui-text mb-1">Status Distribution</h3>
            <DonutChart
              data={statusSlices}
              height={210}
              centerLabel="Activities"
              centerValue={activities.length}
              showLegend
            />
          </div>

          {/* Activities by room */}
          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <h3 className="text-sm font-semibold text-ui-text mb-3">Activities by Room</h3>
            <BarChart
              data={roomBarData}
              series={[
                { key: 'active',    label: 'Active',    color: '#f59e0b' },
                { key: 'completed', label: 'Completed', color: '#34d399' },
              ]}
              xKey="room"
              height={210}
              horizontal
              stacked
            />
          </div>
        </div>
      </div>

      {/* Activity type breakdown */}
      <ActivityTypeBreakdown activities={activities} />
    </div>
  )
}

// ─── Page ──────────────────────────────────────────────────────────────────────

type PageView = 'schedule' | 'log'

export function GuestActivitiesPage() {
  const [view, setView] = useState<PageView>('schedule')

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Guest Activities"
        subtitle="Premium Floor 5 — Planned activities, excursions & guest experiences"
      />

      {/* Top-level view tabs */}
      <div className="px-6 border-b border-ui-border bg-ui-surface">
        <div className="flex gap-0.5">
          <button
            onClick={() => setView('schedule')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              view === 'schedule'
                ? 'border-amber-500 text-amber-500'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Schedule View
          </button>
          <button
            onClick={() => setView('log')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              view === 'log'
                ? 'border-ui-accent text-ui-accent'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
          >
            Activity Log
          </button>
        </div>
      </div>

      <div className="px-6 pt-5 pb-6">
        {view === 'schedule' ? <ActivityScheduleView /> : <PremiumConciergeTab />}
      </div>
    </div>
  )
}
