import { useState, useEffect, useMemo } from 'react'
import { Search, RefreshCw, ChevronDown, ChevronUp, ChevronsUpDown, Plus, X, AlertCircle, CheckCircle2, ChevronRight, Mail } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { StatusBadge } from '../components/StatusBadge'
import { GaugeChart } from '../components/charts/GaugeChart'
import { DonutChart } from '../components/charts/DonutChart'
import { BarChart } from '../components/charts/BarChart'
import { Clock } from 'lucide-react'

interface Reservation {
  id: string
  guest_id: string
  guest_name: string
  guest_email: string
  room_number: string
  check_in: string
  check_out: string
  status: 'Confirmed' | 'Checked In' | 'Checked Out'
  source: string
  rate: number
  adults: number
  nights: number
  loyalty_tier: string
  advance_booking: boolean
  down_payment_pct: number
}

interface Room {
  number: string
  floor: number
  type: string
  status: string
}

interface WorkOrder {
  id: string
  room_number: string | null
  scheduled_for: string | null
  estimated_end_date: string | null
  estimated_duration_days: number
  status: string
  category: string
  approval_status: string | null
}

type SortKey = 'check_in' | 'check_out' | 'guest_name' | 'room_number' | 'rate' | 'status'
type SortDir = 'asc' | 'desc'

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple'> = {
  'Confirmed':   'warning',
  'Checked In':  'success',
  'Checked Out': 'neutral',
}
const SOURCE_COLORS: Record<string, string> = {
  'Direct':    'text-blue-400',
  'OTA':       'text-purple-400',
  'Corporate': 'text-emerald-400',
  'Walk-In':   'text-amber-400',
  'Phone':     'text-ui-text-2',
}

// Hotel world time helpers
const _HW_ANCHOR_MS = new Date('2026-07-21T00:00:00Z').getTime()
function hotelWorldNowMs() { return _HW_ANCHOR_MS + (Date.now() - _HW_ANCHOR_MS) * 12 }
function hwTodayStr() {
  const d = new Date(hotelWorldNowMs())
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`
}

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']

function fmtDate(d: string) {
  if (!d) return '—'
  const [, m, day] = d.split('-')
  return `${MONTHS[+m - 1]} ${+day}`
}

// Build ISO date string from UTC Date
function toDateStr(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`
}

// Calendar cell info for a room+day
type CellInfo = {
  res: Reservation
  isFirst: boolean   // first visible day of this stay
  isLast: boolean    // last visible day of this stay
} | null

const ALL_STATUSES = ['All', 'Confirmed', 'Checked In', 'Checked Out']
const ALL_SOURCES  = ['All', 'Direct', 'OTA', 'Corporate', 'Walk-In', 'Phone']
const PAGE_SIZE    = 50

interface EmailThread {
  thread_id: string
  reservation_id: string | null
  status: string
  created_at: string
  updated_at: string
  guest_email: string
  subject: string
  message_count: number
  last_message_at: string
}

const EMAIL_THREAD_COLORS: Record<string, { text: string; bg: string; border: string }> = {
  open:           { text: 'text-blue-400',    bg: 'bg-blue-500/10',    border: 'border-blue-500/20'    },
  pending_review: { text: 'text-amber-400',   bg: 'bg-amber-500/10',   border: 'border-amber-500/20'   },
  confirmed:      { text: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20' },
  escalated:      { text: 'text-red-400',     bg: 'bg-red-500/10',     border: 'border-red-500/20'     },
  closed:         { text: 'text-ui-text-2',   bg: 'bg-ui-elevated',    border: 'border-ui-border'      },
}

// Hotel-world SLA helpers (12× speed, times in hotel-world minutes)
const _HW_ANCHOR_RES = new Date('2026-07-21T00:00:00Z').getTime()
function hwMinutesElapsed(isoStr: string): number {
  return (Date.now() - new Date(isoStr).getTime()) * 12 / 60000
}
const EMAIL_SLA: Record<string, { limit: number; label: string }> = {
  open:           { limit: 4  * 60, label: 'Received'  },
  pending_review: { limit: 2  * 60, label: 'Pending'   },
  confirmed:      { limit: 24 * 60, label: 'Confirmed' },
  escalated:      { limit: 1  * 60, label: 'Escalated' },
  closed:         { limit: 0,       label: 'Closed'    },
}
function fmtHwDur(mins: number): string {
  if (mins < 60)   return `${Math.round(mins)}m`
  if (mins < 1440) return `${(mins / 60).toFixed(1)}h`
  return `${(mins / 1440).toFixed(1)}d`
}

function EmailMetrics({ threads }: { threads: EmailThread[] }) {
  const [collapsed, setCollapsed] = useState(true)
  const open      = threads.filter(t => t.status === 'open')
  const pending   = threads.filter(t => t.status === 'pending_review')
  const confirmed = threads.filter(t => t.status === 'confirmed')
  const escalated = threads.filter(t => t.status === 'escalated')
  const closed    = threads.filter(t => t.status === 'closed')

  const overdueOpen = open.filter(t => hwMinutesElapsed(t.updated_at) > EMAIL_SLA.open.limit)
  const overdueConf = confirmed.filter(t => hwMinutesElapsed(t.updated_at) > EMAIL_SLA.confirmed.limit)

  // Conversion: resolved threads (confirmed + closed) split by whether they led to a booking
  const resolved  = [...confirmed, ...closed]
  const booked    = resolved.filter(t => t.reservation_id)
  const ghost     = resolved.filter(t => !t.reservation_id)
  const convRate  = resolved.length > 0 ? Math.round(booked.length / resolved.length * 100) : 0

  const convDonut = [
    { name: 'Confirmed & Booked',   value: booked.length, color: '#10b981' },
    { name: 'Closed — No Booking',  value: ghost.length,  color: '#ef4444' },
  ].filter(s => s.value > 0)

  const SLA_ROWS = [
    { label: 'Received (open)',  count: open.length,      overdue: overdueOpen.length, color: 'text-blue-400',    border: 'border-blue-500/20'   },
    { label: 'Pending review',   count: pending.length,   overdue: 0,                  color: 'text-amber-400',   border: 'border-amber-500/20'  },
    { label: 'Confirmed',        count: confirmed.length, overdue: overdueConf.length, color: 'text-emerald-400', border: 'border-emerald-500/20' },
    { label: 'Escalated',        count: escalated.length, overdue: 0,                  color: 'text-red-400',     border: 'border-red-500/20'    },
    { label: 'Closed',           count: closed.length,    overdue: 0,                  color: 'text-ui-text-2',   border: 'border-ui-border'     },
  ]

  return (
    <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
      <button
        className="flex items-center gap-2 w-full text-left mb-1 group"
        onClick={() => setCollapsed(c => !c)}
      >
        <Clock className="w-4 h-4 text-ui-accent flex-shrink-0" />
        <h3 className="text-sm font-semibold text-ui-text">Email Reservations — SLA & Conversion</h3>
        <span className="text-xs text-ui-text-2 ml-auto">{threads.length} total threads</span>
        {collapsed
          ? <ChevronDown className="w-4 h-4 text-ui-text-2 flex-shrink-0" />
          : <ChevronUp   className="w-4 h-4 text-ui-text-2 flex-shrink-0" />
        }
      </button>

      {!collapsed && <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mt-4">

        {/* SLA status tiles */}
        <div className="lg:col-span-1 grid grid-cols-1 gap-2">
          <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide">SLA by Status (hotel-world time)</p>
          {SLA_ROWS.map(({ label, count, overdue, color, border }) => {
            const slaEntry = Object.values(EMAIL_SLA).find(s => s.label === label || label.startsWith(s.label))
            const limit = SLA_ROWS.find(r => r.label === label) ? (
              label.includes('open') ? EMAIL_SLA.open.limit :
              label.includes('Pending') ? EMAIL_SLA.pending_review.limit :
              label.includes('Confirmed') ? EMAIL_SLA.confirmed.limit :
              label.includes('Escalated') ? EMAIL_SLA.escalated.limit : 0
            ) : 0
            return (
              <div key={label} className={`flex items-center justify-between rounded-lg border ${border} bg-ui-elevated px-3 py-2`}>
                <div className="flex items-center gap-2">
                  <span className={`text-lg font-bold ${color}`}>{count}</span>
                  <span className="text-xs text-ui-text-2">{label}</span>
                  {overdue > 0 && (
                    <span className="text-[10px] font-semibold text-red-400 bg-red-500/10 border border-red-500/20 rounded px-1.5 py-0.5">
                      {overdue} overdue
                    </span>
                  )}
                </div>
                {limit > 0 && (
                  <span className="text-[10px] text-ui-text-2">SLA {fmtHwDur(limit)}</span>
                )}
              </div>
            )
          })}
        </div>

        {/* Conversion donut */}
        <div className="lg:col-span-1 flex flex-col">
          <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-3">Email → Booking Conversion</p>
          {convDonut.length > 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center">
              <DonutChart
                data={convDonut}
                height={160}
                centerLabel="Conv."
                centerValue={`${convRate}%`}
                showLegend
              />
            </div>
          ) : (
            <p className="text-sm text-ui-text-2 text-center py-8">No resolved threads yet</p>
          )}
        </div>

        {/* Ghost vs booked breakdown */}
        <div className="lg:col-span-1 flex flex-col gap-3">
          <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide">Resolved Breakdown</p>
          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
              <p className="text-[10px] text-emerald-400 uppercase tracking-wider mb-1">Confirmed & Booked</p>
              <p className="text-3xl font-bold text-emerald-400">{booked.length}</p>
              <p className="text-xs text-ui-text-2 mt-0.5">Email led to a confirmed reservation</p>
            </div>
            <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-3">
              <p className="text-[10px] text-red-400 uppercase tracking-wider mb-1">Ghost Confirmations</p>
              <p className="text-3xl font-bold text-red-400">{ghost.length}</p>
              <p className="text-xs text-ui-text-2 mt-0.5">Closed / confirmed but no booking created</p>
            </div>
            <div className="rounded-lg border border-ui-border bg-ui-elevated p-3">
              <div className="flex justify-between text-xs">
                <span className="text-ui-text-2">Conversion rate</span>
                <span className="font-semibold text-ui-text">{convRate}%</span>
              </div>
              <div className="mt-1.5 h-1.5 bg-ui-border rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${convRate}%` }} />
              </div>
            </div>
          </div>
        </div>

      </div>}
    </div>
  )
}

const SOURCE_CHART_COLORS: Record<string, string> = {
  Direct:    '#3b82f6',
  OTA:       '#a855f7',
  Corporate: '#10b981',
  'Walk-In': '#f59e0b',
  Phone:     '#94a3b8',
}

// ── Metrics panel ─────────────────────────────────────────────────────────────
function ReservationMetrics({ reservations, rooms }: { reservations: Reservation[]; rooms: Room[] }) {
  const today = useMemo(() => hwTodayStr(), [])
  const [arrDepOpen, setArrDepOpen] = useState(false)

  const active = useMemo(() => reservations.filter(r => r.status !== 'Checked Out'), [reservations])

  // Occupancy = physically occupied rooms only (Checked In status)
  const occupiedToday = useMemo(
    () => reservations.filter(r => r.status === 'Checked In'),
    [reservations]
  )

  const occupancyPct = rooms.length > 0 ? (occupiedToday.length / rooms.length) * 100 : 0
  const adr          = occupiedToday.length > 0 ? occupiedToday.reduce((s, r) => s + r.rate, 0) / occupiedToday.length : 0
  const revpar       = adr * (occupancyPct / 100)
  const avgNights    = active.length > 0 ? active.reduce((s, r) => s + r.nights, 0) / active.length : 0

  const sourceSlices = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const r of active) counts[r.source] = (counts[r.source] ?? 0) + 1
    return Object.entries(counts).map(([name, value]) => ({ name, value, color: SOURCE_CHART_COLORS[name] }))
  }, [active])

  const arrDepData = useMemo(() => {
    const todayMs = new Date(today + 'T00:00:00Z').getTime()
    return Array.from({ length: 7 }, (_, i) => {
      const d  = new Date(todayMs + i * 86400000)
      const ds = toDateStr(d)
      return {
        label:      i === 0 ? 'Today' : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`,
        arrivals:   reservations.filter(r => r.check_in  === ds && r.status !== 'Checked Out').length,
        departures: reservations.filter(r => r.check_out === ds && r.status === 'Checked In').length,
      }
    })
  }, [reservations, today])

  const NIGHT_BANDS = [
    { label: '1–2 nights',  min: 1,  max: 2,        color: 'bg-blue-400'   },
    { label: '3–5 nights',  min: 3,  max: 5,        color: 'bg-emerald-400'},
    { label: '6–9 nights',  min: 6,  max: 9,        color: 'bg-amber-400'  },
    { label: '10+ nights',  min: 10, max: Infinity,  color: 'bg-purple-400' },
  ]

  const LOYALTY = [
    { tier: 'Platinum', color: 'text-purple-400' },
    { tier: 'Gold',     color: 'text-amber-400'  },
    { tier: 'Silver',   color: 'text-slate-400'  },
    { tier: 'Standard', color: 'text-ui-text-2'  },
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        {/* ── Occupancy + KPIs ── */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 flex flex-col items-center">
          <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-2 self-start">Occupancy Rate</p>
          <GaugeChart
            value={occupancyPct}
            max={100}
            label={`${Math.round(occupancyPct)}%`}
            sublabel={`${occupiedToday.length} of ${rooms.length} rooms`}
            size={140}
          />
          <div className="mt-4 grid grid-cols-2 gap-3 w-full">
            <div className="rounded-lg bg-ui-elevated border border-ui-border p-3 text-center">
              <p className="text-[10px] text-ui-text-2 uppercase tracking-wider mb-1">ADR</p>
              <p className="text-xl font-bold text-ui-text">${Math.round(adr)}</p>
              <p className="text-[10px] text-ui-text-2 mt-0.5">avg daily rate</p>
            </div>
            <div className="rounded-lg bg-ui-elevated border border-ui-border p-3 text-center">
              <p className="text-[10px] text-ui-text-2 uppercase tracking-wider mb-1">RevPAR</p>
              <p className="text-xl font-bold text-emerald-400">${Math.round(revpar)}</p>
              <p className="text-[10px] text-ui-text-2 mt-0.5">rev / avail. room</p>
            </div>
          </div>
        </div>

        {/* ── Booking sources ── */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <p className="text-sm font-semibold text-ui-text mb-0.5">Booking Sources</p>
          <p className="text-xs text-ui-text-2 mb-3">Active & confirmed reservations</p>
          {sourceSlices.length > 0 ? (
            <DonutChart
              data={sourceSlices}
              height={200}
              centerLabel="Bookings"
              centerValue={active.length}
              showLegend
            />
          ) : (
            <p className="text-sm text-ui-text-2 text-center py-12">No active reservations</p>
          )}
        </div>

        {/* ── Stay duration + Loyalty ── */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 space-y-5">
          <div>
            <p className="text-sm font-semibold text-ui-text mb-0.5">Stay Duration</p>
            <p className="text-xs text-ui-text-2 mb-3">Active reservations</p>
            <div className="flex items-end gap-2 mb-3">
              <p className="text-3xl font-bold text-ui-text">{avgNights.toFixed(1)}</p>
              <p className="text-xs text-ui-text-2 mb-1">avg nights</p>
            </div>
            <div className="space-y-2">
              {NIGHT_BANDS.map(({ label, min, max, color }) => {
                const cnt = active.filter(r => r.nights >= min && r.nights <= max).length
                const pct = active.length > 0 ? (cnt / active.length) * 100 : 0
                return (
                  <div key={label} className="flex items-center gap-2 text-xs">
                    <span className="w-20 text-ui-text-2 shrink-0">{label}</span>
                    <div className="flex-1 h-1.5 bg-ui-border rounded-full overflow-hidden">
                      <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-5 text-right text-ui-text-2">{cnt}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-2">Loyalty Tiers</p>
            <div className="grid grid-cols-4 gap-2">
              {LOYALTY.map(({ tier, color }) => {
                const cnt = active.filter(r => r.loyalty_tier === tier).length
                return (
                  <div key={tier} className="text-center rounded-lg bg-ui-elevated border border-ui-border p-2">
                    <p className={`text-xl font-bold ${color}`}>{cnt}</p>
                    <p className="text-[10px] text-ui-text-2 mt-0.5">{tier}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ── 7-day arrivals vs departures ── */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card overflow-hidden">
        <button
          onClick={() => setArrDepOpen(o => !o)}
          className="w-full flex items-center justify-between px-5 py-4 hover:bg-ui-hover transition-colors"
        >
          <div className="text-left">
            <p className="text-sm font-semibold text-ui-text">Arrivals & Departures — Next 7 Days</p>
            {!arrDepOpen && <p className="text-xs text-ui-text-2 mt-0.5">Expected check-ins and check-outs from today</p>}
          </div>
          <ChevronDown className={`w-4 h-4 text-ui-text-2 transition-transform ${arrDepOpen ? 'rotate-180' : ''}`} />
        </button>
        {arrDepOpen && (
          <div className="px-5 pb-5">
            <p className="text-xs text-ui-text-2 mb-4">Expected check-ins and check-outs from today</p>
            <BarChart
              data={arrDepData}
              series={[
                { key: 'arrivals',   label: 'Arrivals',   color: '#10b981' },
                { key: 'departures', label: 'Departures', color: '#6366f1' },
              ]}
              xKey="label"
              height={180}
            />
          </div>
        )}
      </div>
    </div>
  )
}

// ── Calendar sub-component ───────────────────────────────────────────────────
function ReservationCalendar({ reservations, rooms, workOrders }: { reservations: Reservation[], rooms: Room[], workOrders: WorkOrder[] }) {
  const today = useMemo(() => hwTodayStr(), [])

  // 9 months: start from current month when day > 15, otherwise start from previous month
  const { calDays, monthGroups } = useMemo(() => {
    const hw = new Date(hotelWorldNowMs())
    const dayOfMonth = hw.getUTCDate()
    const startMonth = dayOfMonth > 15
      ? hw.getUTCMonth()
      : (hw.getUTCMonth() === 0 ? 11 : hw.getUTCMonth() - 1)
    const startYear = dayOfMonth > 15
      ? hw.getUTCFullYear()
      : (hw.getUTCMonth() === 0 ? hw.getUTCFullYear() - 1 : hw.getUTCFullYear())
    const start = new Date(Date.UTC(startYear, startMonth, 1))

    const days: Date[] = []
    for (let m = 0; m < 9; m++) {
      const month = (startMonth + m) % 12
      const year  = startYear + Math.floor((startMonth + m) / 12)
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
      for (let d = 1; d <= daysInMonth; d++) {
        days.push(new Date(Date.UTC(year, month, d)))
      }
    }

    // Group by month for header spans
    const groups: { label: string; count: number; isToday: boolean }[] = []
    let lastKey = ''
    for (const d of days) {
      const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}`
      const label = `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
      if (key !== lastKey) {
        groups.push({ label, count: 0, isToday: d.getUTCMonth() === hw.getUTCMonth() && d.getUTCFullYear() === hw.getUTCFullYear() })
        lastKey = key
      }
      groups[groups.length - 1].count++
    }

    return { calDays: days, monthGroups: groups }
  }, [])

  const calStartStr = toDateStr(calDays[0])
  const calEndStr   = toDateStr(calDays[calDays.length - 1])

  // Build lookup: roomNumber → dateStr → CellInfo
  const lookup = useMemo(() => {
    const map = new Map<string, Map<string, CellInfo>>()
    for (const res of reservations) {
      if (res.status === 'Checked Out') continue
      // Only include if overlaps calendar window
      if (res.check_in > calEndStr || res.check_out <= calStartStr) continue

      if (!map.has(res.room_number)) map.set(res.room_number, new Map())
      const rm = map.get(res.room_number)!

      const ci = new Date(res.check_in + 'T00:00:00Z')
      const co = new Date(res.check_out + 'T00:00:00Z')

      calDays.forEach(day => {
        if (day >= co) return
        if (day < ci) return
        const ds      = toDateStr(day)
        const nextDay = new Date(day); nextDay.setUTCDate(day.getUTCDate() + 1)
        const isFirst = day.getTime() === ci.getTime() || (toDateStr(calDays[0]) === ds && ci < calDays[0])
        const isLast  = nextDay >= co
        rm.set(ds, { res, isFirst, isLast })
      })
    }
    return map
  }, [reservations, calDays, calStartStr, calEndStr])

  type MaintInfo = { woId: string; category: string; duration: number; isFirst: boolean; isLast: boolean }
  const maintLookup = useMemo(() => {
    const map = new Map<string, Map<string, MaintInfo>>()
    for (const wo of workOrders) {
      if (!wo.scheduled_for || !wo.room_number) continue
      if (wo.status !== 'Scheduled' && wo.status !== 'In Progress') continue
      if (wo.approval_status !== 'Approved') continue
      const duration = wo.estimated_duration_days ?? 2
      const start = new Date(wo.scheduled_for.slice(0, 10) + 'T00:00:00Z')
      if (!map.has(wo.room_number)) map.set(wo.room_number, new Map())
      const rm = map.get(wo.room_number)!
      for (let i = 0; i < duration; i++) {
        const day = new Date(start)
        day.setUTCDate(start.getUTCDate() + i)
        const ds = toDateStr(day)
        if (ds < calStartStr || ds > calEndStr) continue
        rm.set(ds, { woId: wo.id, category: wo.category, duration: duration, isFirst: i === 0, isLast: i === duration - 1 })
      }
    }
    return map
  }, [workOrders, calStartStr, calEndStr])

  const visibleDays = calDays

  const sortedRooms = useMemo(() =>
    [...rooms].sort((a, b) => parseInt(a.number) - parseInt(b.number)),
    [rooms]
  )

  const BAR_COLORS: Record<string, { bg: string; text: string; col: string }> = {
    'Checked In': { bg: 'bg-emerald-500',  text: 'text-white', col: 'bg-emerald-500/8' },
    'Confirmed':  { bg: 'bg-blue-500',     text: 'text-white', col: 'bg-blue-500/8'    },
  }
  const barColor = (status: string) => BAR_COLORS[status] ?? { bg: 'bg-ui-text-2/40', text: 'text-white', col: '' }

  return (
    <div className="rounded-xl border border-ui-border bg-ui-surface overflow-hidden shadow-sm">
      {/* Panel header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-ui-border bg-ui-elevated/60">
        <h3 className="text-sm font-semibold text-ui-text tracking-tight">Room Availability</h3>
        <div className="flex items-center gap-5 text-[11px] text-ui-text-2">
          <span className="flex items-center gap-2">
            <span className="w-4 h-2 rounded-full bg-emerald-500 inline-block" />
            Checked In
          </span>
          <span className="flex items-center gap-2">
            <span className="w-4 h-2 rounded-full bg-blue-500 inline-block" />
            Confirmed
          </span>
          <span className="flex items-center gap-2">
            <span className="w-4 h-2 rounded-full bg-red-500 inline-block" />
            Maintenance
          </span>
          <span className="flex items-center gap-2">
            <span className="w-4 h-2 rounded-full bg-ui-border inline-block" />
            Available
          </span>
        </div>
      </div>

      {/* Scrollable grid — horizontal scroll, ~14 days visible */}
      <div className="overflow-auto max-h-[380px]" style={{ scrollbarWidth: 'thin' }}>
        <table className="border-separate border-spacing-0">
          <thead className="sticky top-0 z-20">
            {/* Single day-header row — month name shown on 1st of each month */}
            <tr>
              <th className="sticky left-0 z-30 bg-ui-elevated border-b border-r border-ui-border w-[68px] min-w-[68px] px-3 py-1 text-left">
                <span className="text-[10px] font-semibold text-ui-text-2 uppercase tracking-wider">Room</span>
              </th>
              {visibleDays.map(d => {
                const ds      = toDateStr(d)
                const isToday = ds === today
                const isSun   = d.getUTCDay() === 0
                const isSat   = d.getUTCDay() === 6
                const isFirst = d.getUTCDate() === 1
                return (
                  <th key={ds}
                    style={{ width: 36, minWidth: 36 }}
                    className={`border-b border-ui-border text-center py-1.5 px-0 select-none
                      ${isFirst ? 'border-l-2 border-l-ui-border' : ''}
                      ${isToday ? 'bg-blue-900' : (isSun || isSat) ? 'bg-ui-bg' : 'bg-ui-elevated'}`}>
                    {isFirst && (
                      <div className="text-[8px] font-bold uppercase tracking-widest leading-none text-ui-text-2 mb-0.5">
                        {MONTHS[d.getUTCMonth()]}
                      </div>
                    )}
                    <div className={`text-[8px] font-semibold uppercase tracking-widest leading-none
                      ${isFirst ? '' : isToday ? 'text-blue-400' : 'text-ui-text-2/50'}`}>
                      {isFirst ? '' : DAY_NAMES[d.getUTCDay()][0]}
                    </div>
                    <div className={`text-[11px] font-bold leading-tight
                      ${isToday ? 'text-blue-400' : (isSun || isSat) ? 'text-ui-text-2' : 'text-ui-text'}`}>
                      {d.getUTCDate()}
                    </div>
                    {isToday && <div className="w-1 h-1 rounded-full bg-blue-400 mx-auto" />}
                  </th>
                )
              })}
            </tr>
          </thead>

          <tbody>
            {sortedRooms.map(room => {
              const rmMap = lookup.get(room.number)
              return (
                <tr key={room.number} className="group hover:brightness-110 transition-all">
                  {/* Sticky room label */}
                  <td className="sticky left-0 z-10 bg-ui-elevated group-hover:bg-ui-hover transition-colors border-b border-r border-ui-border px-3 py-0 h-8 w-[68px] min-w-[68px]">
                    <div className="flex items-baseline gap-1">
                      <span className="text-xs font-bold text-ui-text">{room.number}</span>
                      <span className="text-[9px] text-ui-text-2">{room.floor}F</span>
                    </div>
                  </td>

                  {visibleDays.map(d => {
                    const ds      = toDateStr(d)
                    const cell    = rmMap?.get(ds) ?? null
                    const maint   = maintLookup.get(room.number)?.get(ds) ?? null
                    const isToday = ds === today
                    const isSun   = d.getUTCDay() === 0
                    const isSat   = d.getUTCDay() === 6
                    const isFirst = d.getUTCDate() === 1

                    const colBg = isToday
                      ? 'bg-blue-950'
                      : (isSun || isSat) ? 'bg-ui-bg' : 'bg-ui-surface'

                    if (maint) return (
                      <td key={ds}
                        style={{ width: 34, minWidth: 34 }}
                        title={`${maint.woId} · ${maint.category} maintenance scheduled`}
                        className={`border-b border-ui-border h-8 p-0 relative cursor-default
                          ${isFirst ? 'border-l-2 border-l-ui-border' : ''}
                          ${colBg}`}>
                        <div className={`absolute inset-y-[4px]
                          ${maint.isFirst && maint.isLast ? 'inset-x-[3px] rounded-full'
                            : maint.isFirst               ? 'left-[3px] right-0 rounded-l-full'
                            : maint.isLast                ? 'left-0 right-[3px] rounded-r-full'
                            :                               'left-0 right-0'}
                          bg-red-500 flex items-center overflow-hidden opacity-90`}>
                          {maint.isFirst && (
                            <span className="pl-2 text-[10px] font-semibold truncate leading-none text-white">
                              Maint.
                            </span>
                          )}
                        </div>
                      </td>
                    )

                    if (!cell) return (
                      <td key={ds}
                        style={{ width: 34, minWidth: 34 }}
                        className={`border-b border-ui-border h-8 p-0
                          ${isFirst ? 'border-l-2 border-l-ui-border' : ''}
                          ${colBg}`} />
                    )

                    const c = barColor(cell.res.status)
                    const guestFirst = cell.res.guest_name.split(' ')[0]

                    return (
                      <td key={ds}
                        style={{ width: 34, minWidth: 34 }}
                        title={`${cell.res.guest_name}  ·  ${cell.res.check_in} → ${cell.res.check_out}  ·  ${cell.res.status}  ·  ${cell.res.nights}n`}
                        className={`border-b border-ui-border h-8 p-0 relative cursor-default
                          ${isFirst ? 'border-l-2 border-l-ui-border' : ''}
                          ${colBg}`}>
                        <div className={`absolute inset-y-[4px]
                          ${cell.isFirst && cell.isLast ? 'inset-x-[3px] rounded-full'
                            : cell.isFirst              ? 'left-[3px] right-0 rounded-l-full'
                            : cell.isLast               ? 'left-0 right-[3px] rounded-r-full'
                            :                             'left-0 right-0'}
                          ${c.bg} flex items-center overflow-hidden opacity-90`}>
                          {cell.isFirst && (
                            <span className={`pl-2 text-[10px] font-semibold truncate leading-none ${c.text}`}>
                              {guestFirst}
                            </span>
                          )}
                        </div>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Booking modal ────────────────────────────────────────────────────────────
const RATE_DEFAULTS: Record<string, number> = {
  'Standard': 169, 'Deluxe': 219, 'Premium': 289, 'Junior Suite': 389,
  'Suite': 499, 'Penthouse Suite': 749, 'Ocean View Suite': 619,
  'Nature View Suite': 569, 'Family Room': 269,
}

function BookingModal({ rooms, onClose, onSaved }: {
  rooms: Room[]
  onClose: () => void
  onSaved: () => void
}) {
  const todayStr = hwTodayStr()

  const [firstName, setFirstName]   = useState('')
  const [lastName,  setLastName]    = useState('')
  const [email,     setEmail]       = useState('')
  const [roomNum,   setRoomNum]     = useState('')
  const [checkIn,   setCheckIn]     = useState('')
  const [checkOut,  setCheckOut]    = useState('')
  const [adults,    setAdults]      = useState(1)
  const [source,    setSource]      = useState('Direct')
  const [loyalty,   setLoyalty]     = useState('')
  const [rate,      setRate]        = useState(0)
  const [notes,     setNotes]       = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error,     setError]       = useState('')
  const [success,   setSuccess]     = useState(false)

  const nights = useMemo(() => {
    if (!checkIn || !checkOut) return 0
    const diff = (new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000
    return diff > 0 ? diff : 0
  }, [checkIn, checkOut])

  const selectedRoom = rooms.find(r => r.number === roomNum)

  // Auto-fill rate when room changes
  useEffect(() => {
    if (selectedRoom) setRate(RATE_DEFAULTS[selectedRoom.type] ?? 199)
  }, [roomNum])

  const checkOutMin = useMemo(() => {
    if (!checkIn) return todayStr
    const d = new Date(checkIn + 'T00:00:00Z')
    d.setUTCDate(d.getUTCDate() + 1)
    return toDateStr(d)
  }, [checkIn, todayStr])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!firstName.trim() && !lastName.trim()) { setError('Guest name is required'); return }
    if (!roomNum) { setError('Please select a room'); return }
    if (!checkIn)  { setError('Check-in date is required'); return }
    if (!checkOut) { setError('Check-out date is required'); return }
    setError('')
    setSubmitting(true)
    try {
      const res = await fetch('/api/reservations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ first_name: firstName, last_name: lastName, email, room_number: roomNum, check_in: checkIn, check_out: checkOut, adults, source, loyalty_tier: loyalty || null, rate, notes }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.detail ?? 'Failed to create booking'); return }
      setSuccess(true)
      setTimeout(() => { onSaved(); onClose() }, 1200)
    } catch { setError('Network error — please try again') }
    finally { setSubmitting(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Panel */}
      <div className="relative z-10 w-full max-w-lg bg-ui-surface rounded-2xl border border-ui-border shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-ui-border bg-ui-elevated shrink-0">
          <div>
            <h2 className="text-base font-semibold text-ui-text">New Reservation</h2>
            <p className="text-xs text-ui-text-2 mt-0.5">Create a confirmed booking</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-ui-text-2 hover:text-ui-text hover:bg-ui-hover transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1">
          <div className="p-6 space-y-5">

            {/* Guest */}
            <div>
              <p className="text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-2">Guest</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-ui-text-2 mb-1 block">First name <span className="text-red-400">*</span></label>
                  <input value={firstName} onChange={e => setFirstName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text placeholder-ui-text-2/50 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                    placeholder="First" />
                </div>
                <div>
                  <label className="text-xs text-ui-text-2 mb-1 block">Last name <span className="text-red-400">*</span></label>
                  <input value={lastName} onChange={e => setLastName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text placeholder-ui-text-2/50 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                    placeholder="Last" />
                </div>
              </div>
              <div className="mt-3">
                <label className="text-xs text-ui-text-2 mb-1 block">Email</label>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text placeholder-ui-text-2/50 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                  placeholder="guest@email.com" />
              </div>
            </div>

            {/* Stay */}
            <div>
              <p className="text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-2">Stay Details</p>
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-ui-text-2 mb-1 block">Room <span className="text-red-400">*</span></label>
                  <select value={roomNum} onChange={e => setRoomNum(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-blue-500/50 appearance-none">
                    <option value="">Select a room…</option>
                    {[...rooms].sort((a,b) => parseInt(a.number)-parseInt(b.number)).map(r => (
                      <option key={r.number} value={r.number}>
                        Room {r.number} — {r.type} (Floor {r.floor})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-ui-text-2 mb-1 block">Check-in <span className="text-red-400">*</span></label>
                    <input type="date" value={checkIn} min={todayStr}
                      onChange={e => { setCheckIn(e.target.value); if (checkOut && e.target.value >= checkOut) setCheckOut('') }}
                      className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-blue-500/50" />
                  </div>
                  <div>
                    <label className="text-xs text-ui-text-2 mb-1 block">Check-out <span className="text-red-400">*</span></label>
                    <input type="date" value={checkOut} min={checkOutMin}
                      onChange={e => setCheckOut(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-blue-500/50" />
                  </div>
                </div>
                {nights > 0 && (
                  <p className="text-xs text-ui-text-2">
                    <span className="font-semibold text-ui-text">{nights}</span> night{nights !== 1 ? 's' : ''}
                    {rate > 0 && <> · <span className="font-semibold text-emerald-400">${(rate * nights).toFixed(0)}</span> total</>}
                  </p>
                )}
              </div>
            </div>

            {/* Booking info */}
            <div>
              <p className="text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-2">Booking Info</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-ui-text-2 mb-1 block">Source</label>
                  <select value={source} onChange={e => setSource(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-blue-500/50 appearance-none">
                    {['Direct','OTA','Corporate','Walk-In','Phone'].map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-ui-text-2 mb-1 block">Adults</label>
                  <select value={adults} onChange={e => setAdults(+e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-blue-500/50 appearance-none">
                    {[1,2,3,4,5,6].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-ui-text-2 mb-1 block">Rate / night ($)</label>
                  <input type="number" value={rate} min={0} onChange={e => setRate(+e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-blue-500/50" />
                </div>
                <div>
                  <label className="text-xs text-ui-text-2 mb-1 block">Loyalty tier</label>
                  <select value={loyalty} onChange={e => setLoyalty(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-blue-500/50 appearance-none">
                    <option value="">None</option>
                    {['Standard','Silver','Gold','Platinum'].map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
              </div>
              <div className="mt-3">
                <label className="text-xs text-ui-text-2 mb-1 block">Notes</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
                  className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text placeholder-ui-text-2/50 focus:outline-none focus:ring-1 focus:ring-blue-500/50 resize-none"
                  placeholder="Special requests, preferences…" />
              </div>
            </div>

            {/* Feedback */}
            {error && (
              <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {error}
              </div>
            )}
            {success && (
              <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Reservation created successfully!
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-ui-border bg-ui-elevated flex items-center justify-end gap-3 shrink-0">
            <button type="button" onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm text-ui-text-2 hover:text-ui-text hover:bg-ui-hover transition-colors">
              Cancel
            </button>
            <button type="submit" disabled={submitting || success}
              className="px-5 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors disabled:opacity-50 flex items-center gap-2">
              {submitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {submitting ? 'Creating…' : 'Create Reservation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Main page ────────────────────────────────────────────────────────────────
export function ReservationsPage() {
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [rooms, setRooms] = useState<Room[]>([])
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([])
  const [emailThreads, setEmailThreads] = useState<EmailThread[]>([])
  const [loading, setLoading] = useState(true)
  const [showBooking, setShowBooking] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [sourceFilter, setSourceFilter] = useState('All')
  const [sortKey, setSortKey] = useState<SortKey>('check_in')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [page, setPage] = useState(1)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    Promise.all([
      fetch('/api/reservations').then(r => r.json()),
      fetch('/api/rooms').then(r => r.json()),
      fetch('/api/work-orders?status=Scheduled,In Progress').then(r => r.json()),
      fetch('/api/email/threads').then(r => r.json()).catch(() => ({ threads: [] })),
    ]).then(([rd, rmd, wod, etd]) => {
      setReservations(rd.reservations ?? [])
      setRooms(rmd.rooms ?? [])
      setWorkOrders(wod.work_orders ?? [])
      setEmailThreads(etd.threads ?? [])
      setLoading(false)
    }).catch(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  const counts = useMemo(() => ({
    total:      reservations.length,
    confirmed:  reservations.filter(r => r.status === 'Confirmed').length,
    checkedIn:  reservations.filter(r => r.status === 'Checked In').length,
    checkedOut: reservations.filter(r => r.status === 'Checked Out').length,
  }), [reservations])

  const filtered = useMemo(() => {
    let rows = reservations
    if (statusFilter !== 'All') rows = rows.filter(r => r.status === statusFilter)
    if (sourceFilter !== 'All') rows = rows.filter(r => r.source === sourceFilter)
    if (search.trim()) {
      const q = search.toLowerCase()
      rows = rows.filter(r =>
        r.guest_name.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.room_number.includes(q) ||
        r.guest_email?.toLowerCase().includes(q)
      )
    }
    return [...rows].sort((a, b) => {
      const av = a[sortKey] ?? ''
      const bv = b[sortKey] ?? ''
      const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true })
      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [reservations, statusFilter, sourceFilter, search, sortKey, sortDir])

  useEffect(() => { setPage(1) }, [statusFilter, sourceFilter, search, sortKey, sortDir])

  const paginated   = useMemo(() => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [filtered, page])
  const totalPages  = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const startIndex  = (page - 1) * PAGE_SIZE + 1
  const endIndex    = Math.min(page * PAGE_SIZE, filtered.length)

  const threadByResId = useMemo(() => {
    const map = new Map<string, EmailThread>()
    emailThreads.forEach(t => { if (t.reservation_id) map.set(t.reservation_id, t) })
    return map
  }, [emailThreads])

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir('desc') }
  }

  const SortIcon = ({ k }: { k: SortKey }) => {
    if (sortKey !== k) return <ChevronsUpDown className="w-3 h-3 text-ui-text-2 opacity-50" />
    return sortDir === 'asc'
      ? <ChevronUp className="w-3 h-3 text-blue-400" />
      : <ChevronDown className="w-3 h-3 text-blue-400" />
  }

  return (
    <>
    {showBooking && (
      <BookingModal
        rooms={rooms}
        onClose={() => setShowBooking(false)}
        onSaved={load}
      />
    )}
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Reservations"
        subtitle={`${counts.total} total · ${counts.checkedIn} checked in · ${counts.confirmed} confirmed`}
        actions={
          <div className="flex items-center gap-2">
            <button onClick={load} className="p-1.5 rounded-lg border border-ui-border bg-ui-elevated text-ui-text-2 hover:text-ui-text hover:bg-ui-hover transition-colors">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={() => setShowBooking(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors">
              <Plus className="w-3.5 h-3.5" />
              New Booking
            </button>
          </div>
        }
      />

      <div className="p-6 space-y-5">
        {/* Summary cards */}
        <div className="grid grid-cols-4 gap-3">
          {[
            { label: 'Total',       value: counts.total,      color: 'text-ui-text',     border: 'border-ui-border' },
            { label: 'Confirmed',   value: counts.confirmed,  color: 'text-amber-400',   border: 'border-amber-500/20' },
            { label: 'Checked In',  value: counts.checkedIn,  color: 'text-emerald-400', border: 'border-emerald-500/20' },
            { label: 'Checked Out', value: counts.checkedOut, color: 'text-ui-text-2',   border: 'border-ui-border' },
          ].map(c => (
            <div key={c.label} className={`rounded-xl border ${c.border} bg-ui-surface p-4`}>
              <p className="text-xs text-ui-text-2">{c.label}</p>
              <p className={`text-2xl font-bold mt-1 ${c.color}`}>{c.value}</p>
            </div>
          ))}
        </div>

        {/* Metrics visualizations */}
        {!loading && (
          <ReservationMetrics reservations={reservations} rooms={rooms} />
        )}

        {/* Email SLA & conversion metrics */}
        {!loading && emailThreads.length > 0 && (
          <EmailMetrics threads={emailThreads} />
        )}

        {/* 9-month room availability calendar */}
        {!loading && rooms.length > 0 && (
          <ReservationCalendar reservations={reservations} rooms={rooms} workOrders={workOrders} />
        )}

        {/* Filters */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ui-text-2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search guest, room or booking ID…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-ui-border bg-ui-elevated text-sm text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-1 focus:ring-blue-500/40 transition-colors"
            />
          </div>
          <div className="flex border border-ui-border rounded-lg overflow-hidden shrink-0">
            {ALL_STATUSES.map((s, i) => (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`px-3 py-2 text-xs font-medium transition-colors ${i < ALL_STATUSES.length - 1 ? 'border-r border-ui-border' : ''} ${statusFilter === s ? 'bg-ui-elevated text-ui-text' : 'text-ui-text-2 hover:text-ui-text hover:bg-ui-hover'}`}>
                {s}
                {s !== 'All' && (
                  <span className="ml-1.5 text-[10px] text-ui-text-2">{reservations.filter(r => r.status === s).length}</span>
                )}
              </button>
            ))}
          </div>
          <div className="relative shrink-0">
            <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)}
              className="appearance-none pl-3 pr-7 py-2 rounded-lg border border-ui-border bg-ui-elevated text-xs text-ui-text font-medium cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-500/40 transition-colors">
              {ALL_SOURCES.map(s => <option key={s} value={s}>{s === 'All' ? 'All Sources' : s}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-ui-text-2" />
          </div>
        </div>

        {/* Table */}
        <div className="rounded-xl border border-ui-border bg-ui-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-ui-border bg-ui-elevated">
                  <th className="w-8 px-3 py-3" />
                  {([
                    { key: 'id',           label: 'Booking',    sortable: false },
                    { key: 'guest_name',   label: 'Guest',      sortable: true  },
                    { key: 'room_number',  label: 'Room',       sortable: true  },
                    { key: 'check_in',     label: 'Check-in',   sortable: true  },
                    { key: 'check_out',    label: 'Check-out',  sortable: true  },
                    { key: 'nights',       label: 'Nights',     sortable: false },
                    { key: 'status',       label: 'Status',     sortable: true  },
                    { key: 'source',       label: 'Source',     sortable: false },
                    { key: 'rate',         label: 'Rate/night', sortable: true  },
                    { key: 'adults',       label: 'Adults',     sortable: false },
                    { key: 'loyalty_tier', label: 'Loyalty',    sortable: false },
                  ] as const).map(col => (
                    <th key={col.key}
                      onClick={() => col.sortable && toggleSort(col.key as SortKey)}
                      className={`px-4 py-3 text-left text-[11px] font-semibold text-ui-text-2 uppercase tracking-wide whitespace-nowrap ${col.sortable ? 'cursor-pointer hover:text-ui-text select-none' : ''}`}>
                      <span className="flex items-center gap-1">
                        {col.label}
                        {col.sortable && <SortIcon k={col.key as SortKey} />}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-border">
                {loading && (
                  <tr><td colSpan={12} className="px-4 py-8 text-center text-sm text-ui-text-2">Loading…</td></tr>
                )}
                {!loading && filtered.length === 0 && (
                  <tr><td colSpan={12} className="px-4 py-8 text-center text-sm text-ui-text-2">No reservations found.</td></tr>
                )}
                {paginated.map(r => {
                  const isExpanded = expandedId === r.id
                  const thread = threadByResId.get(r.id)
                  return (
                    <>
                    <tr key={r.id}
                      onClick={() => setExpandedId(isExpanded ? null : r.id)}
                      className={`cursor-pointer transition-colors ${isExpanded ? 'bg-ui-hover' : 'hover:bg-ui-hover'}`}>
                      <td className="px-3 py-3 text-center">
                        {isExpanded
                          ? <ChevronDown className="w-3.5 h-3.5 text-ui-text-2 inline" />
                          : <ChevronRight className="w-3.5 h-3.5 text-ui-text-2 inline" />}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ui-text-2 whitespace-nowrap">{r.id}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-ui-text">{r.guest_name || '—'}</div>
                        {r.guest_email && <div className="text-[11px] text-ui-text-2">{r.guest_email}</div>}
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-ui-text">{r.room_number}</td>
                      <td className="px-4 py-3 text-ui-text-2 whitespace-nowrap">{fmtDate(r.check_in)}</td>
                      <td className="px-4 py-3 text-ui-text-2 whitespace-nowrap">{fmtDate(r.check_out)}</td>
                      <td className="px-4 py-3 text-center text-ui-text-2">{r.nights}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge label={r.status} variant={STATUS_VARIANT[r.status] ?? 'neutral'} />
                      </td>
                      <td className={`px-4 py-3 text-xs font-medium whitespace-nowrap ${SOURCE_COLORS[r.source] ?? 'text-ui-text-2'}`}>{r.source}</td>
                      <td className="px-4 py-3 text-ui-text font-medium whitespace-nowrap">${r.rate.toFixed(0)}</td>
                      <td className="px-4 py-3 text-center text-ui-text-2">{r.adults}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {r.loyalty_tier
                          ? <span className={`text-xs font-medium ${r.loyalty_tier === 'Platinum' ? 'text-purple-400' : r.loyalty_tier === 'Gold' ? 'text-amber-400' : r.loyalty_tier === 'Silver' ? 'text-slate-400' : 'text-ui-text-2'}`}>{r.loyalty_tier}</span>
                          : <span className="text-ui-text-2">—</span>}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr key={r.id + '_detail'} className="bg-ui-elevated border-b border-ui-border">
                        <td colSpan={12} className="px-6 py-4">
                          <div className="flex items-start gap-3">
                            <Mail className="w-4 h-4 text-ui-text-2 mt-0.5 shrink-0" />
                            {thread ? (() => {
                              const clr = EMAIL_THREAD_COLORS[thread.status] ?? EMAIL_THREAD_COLORS.closed
                              const sla = EMAIL_SLA[thread.status]
                              const elapsed = hwMinutesElapsed(thread.updated_at)
                              const remaining = sla && sla.limit > 0 ? sla.limit - elapsed : null
                              return (
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap mb-1.5">
                                    <span className="text-sm font-medium text-ui-text truncate">{thread.subject || '(no subject)'}</span>
                                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${clr.text} ${clr.bg} ${clr.border} capitalize whitespace-nowrap`}>
                                      {thread.status.replace('_', ' ')}
                                    </span>
                                    {remaining !== null && (
                                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${
                                        remaining <= 0                   ? 'text-red-400 bg-red-500/10 border-red-500/20' :
                                        remaining <= sla!.limit * 0.25  ? 'text-red-400 bg-red-500/10 border-red-500/20' :
                                        remaining <= sla!.limit * 0.5   ? 'text-amber-400 bg-amber-500/10 border-amber-500/20' :
                                                                          'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                                      }`}>
                                        {remaining <= 0 ? 'SLA Breached' : `${fmtHwDur(remaining)} left`}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-4 text-[11px] text-ui-text-2">
                                    <span>{thread.guest_email}</span>
                                    <span>{thread.message_count ?? 0} message{(thread.message_count ?? 0) !== 1 ? 's' : ''}</span>
                                    {thread.last_message_at && (
                                      <span>Last activity: {new Date(thread.last_message_at).toLocaleString()}</span>
                                    )}
                                    <span className="font-mono text-[10px]">{thread.thread_id}</span>
                                  </div>
                                </div>
                              )
                            })() : (
                              <span className="text-sm text-ui-text-2 italic">No email thread linked to this reservation</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                    </>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-ui-border bg-ui-elevated flex items-center justify-between gap-4 flex-wrap">
            <span className="text-xs text-ui-text-2">
              {filtered.length > 0
                ? `Showing ${startIndex}–${endIndex} of ${filtered.length} reservations`
                : `0 of ${reservations.length} reservations`}
            </span>
            <div className="flex items-center gap-2">
              {(statusFilter !== 'All' || sourceFilter !== 'All' || search) && (
                <button onClick={() => { setStatusFilter('All'); setSourceFilter('All'); setSearch('') }}
                  className="text-xs text-blue-400 hover:text-blue-300 transition-colors mr-2">
                  Clear filters
                </button>
              )}
              {totalPages > 1 && (
                <>
                  <button
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="px-2.5 py-1 rounded-lg border border-ui-border bg-ui-surface text-xs text-ui-text disabled:opacity-30 hover:bg-ui-hover transition-colors disabled:cursor-not-allowed">
                    ← Prev
                  </button>
                  <span className="text-xs text-ui-text-2 whitespace-nowrap">Page {page} of {totalPages}</span>
                  <button
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="px-2.5 py-1 rounded-lg border border-ui-border bg-ui-surface text-xs text-ui-text disabled:opacity-30 hover:bg-ui-hover transition-colors disabled:cursor-not-allowed">
                    Next →
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
    </>
  )
}
