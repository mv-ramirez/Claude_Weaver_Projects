import { useEffect, useState } from 'react'
import { RefreshCw, UserCheck, UserX, Clock, Star, AlertTriangle, Users, BarChart2 } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { StatusBadge } from '../components/StatusBadge'
import { StatCard } from '../components/StatCard'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import { DonutChart } from '../components/charts/DonutChart'
import { BarChart } from '../components/charts/BarChart'

interface Shift {
  id: string; employee_id?: string; employee_name: string; department: string
  date: string; start_time: string; end_time: string; status: string
  clock_in: string | null; clock_out: string | null
  clock_in_status?: 'On Time' | 'Late'
  premium_shift?: boolean; assigned_floor?: number; on_call?: boolean
  shift_type?: string; role_focus?: string; role?: string
  current_activity?: string | null
}

function shiftStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (status) {
    case 'On Shift':        return 'success'
    case 'Late':            return 'warning'
    case 'Taking Overtime': return 'warning'
    case 'Scheduled':       return 'info'
    case 'Absent':          return 'error'
    case 'Called in Sick':  return 'error'
    case 'Out of Shift':    return 'neutral'
    case 'On-Call':         return 'purple'
    default:                return 'neutral'
  }
}

const DEPT_ORDER = ['Front Desk', 'Housekeeping', 'Maintenance', 'Food & Beverage', 'Concierge']

const DEPT_ACCENT: Record<string, string> = {
  'Front Desk':     'border-blue-500/30 bg-blue-500/5',
  'Housekeeping':   'border-emerald-500/30 bg-emerald-500/5',
  'Maintenance':    'border-orange-500/30 bg-orange-500/5',
  'Food & Beverage':'border-purple-500/30 bg-purple-500/5',
  'Concierge':      'border-amber-500/30 bg-amber-500/5',
}

const DEPT_LABEL: Record<string, string> = {
  'Front Desk':     'text-blue-500',
  'Housekeeping':   'text-emerald-500',
  'Maintenance':    'text-orange-500',
  'Food & Beverage':'text-purple-500',
  'Concierge':      'text-amber-500',
}

const DEPT_BAR_COLOR: Record<string, string> = {
  'Front Desk':     '#3b82f6',
  'Housekeeping':   '#10b981',
  'Maintenance':    '#f97316',
  'Food & Beverage':'#a78bfa',
  'Concierge':      '#f59e0b',
}

const STATUS_TIMELINE_COLOR: Record<string, string> = {
  'On Shift':        '#10b981',
  'Late':            '#f59e0b',
  'Taking Overtime': '#f59e0b',
  'Scheduled':       '#3b82f6',
  'Absent':          '#ef4444',
  'Called in Sick':  '#ef4444',
  'Out of Shift':    '#475569',
  'On-Call':         '#a78bfa',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseHour(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number)
  return h + (m || 0) / 60
}

// Timeline spans 06:00–24:00 (18 hours)
const TL_START = 6
const TL_END   = 24
const TL_SPAN  = TL_END - TL_START

function timeToPercent(timeStr: string): number {
  return Math.max(0, Math.min(100, (parseHour(timeStr) - TL_START) / TL_SPAN * 100))
}

function widthPercent(start: string, end: string): number {
  const s = Math.max(parseHour(start), TL_START)
  const e = Math.min(parseHour(end),   TL_END)
  return Math.max(0, (e - s) / TL_SPAN * 100)
}

// ─── ClockInCell ──────────────────────────────────────────────────────────────

function ClockInCell({ shift }: { shift: Shift }) {
  if (!shift.clock_in) {
    if (shift.status === 'Absent') {
      return <span className="text-xs font-medium text-ui-error">Not clocked in</span>
    }
    return <span className="text-sm text-ui-text-2">—</span>
  }
  const isLate = shift.clock_in_status === 'Late'
  return (
    <div className="flex items-center gap-1.5">
      <span className={`text-sm tabular-nums ${isLate ? 'text-amber-400' : 'text-emerald-500'}`}>
        {shift.clock_in}
      </span>
      {isLate ? (
        <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[9px] font-semibold bg-amber-400/15 text-amber-400 border border-amber-400/30">
          <AlertTriangle className="w-2 h-2" />Late
        </span>
      ) : (
        <span className="inline-flex px-1 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
          On Time
        </span>
      )}
    </div>
  )
}

// ─── Concierge & Dept blocks (unchanged) ─────────────────────────────────────

const CONCIERGE_COLS = [
  'Employee Name', 'Role / Focus', 'Shift Start', 'Shift End',
  'Log In Time', 'Log Out Time', 'Attendance Status', 'Current Activity'
]
const STD_COLS = ['Employee Name', 'Shift Start', 'Shift End', 'Log In Time', 'Log Out Time', 'Attendance Status']

function ConciergeBlock({ shifts }: { shifts: Shift[] }) {
  const premiumShifts  = shifts.filter(s => s.premium_shift || s.assigned_floor === 5 || s.role_focus?.includes('Premium'))
  const standardShifts = shifts.filter(s => !premiumShifts.includes(s))
  const numCols = CONCIERGE_COLS.length

  const renderRows = (rows: Shift[], isPremium: boolean) => rows.map(shift => (
    <tr key={shift.id} className={`hover:bg-blue-500/5 transition-colors cursor-default ${isPremium ? 'bg-amber-500/3' : ''}`}>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-ui-text whitespace-nowrap">{shift.employee_name}</span>
          {isPremium && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-400/15 text-amber-400 border border-amber-400/30 whitespace-nowrap">
              <Star className="w-2.5 h-2.5" />Premium
            </span>
          )}
          {shift.status === 'On-Call' && (
            <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold bg-violet-400/15 text-violet-400 border border-violet-400/30 whitespace-nowrap">
              On-Call
            </span>
          )}
        </div>
      </td>
      <td className="py-3 px-4">
        <span className="text-xs text-ui-text-2">
          {shift.role_focus ?? shift.role ?? (shift.shift_type ? `${shift.shift_type} Shift` : '—')}
        </span>
      </td>
      <td className="py-3 px-4"><span className="text-sm text-ui-text-2 tabular-nums">{shift.start_time}</span></td>
      <td className="py-3 px-4"><span className="text-sm text-ui-text-2 tabular-nums">{shift.end_time}</span></td>
      <td className="py-3 px-4"><ClockInCell shift={shift} /></td>
      <td className="py-3 px-4">
        {shift.clock_out ? <span className="text-sm tabular-nums text-ui-text-2">{shift.clock_out}</span> : <span className="text-sm text-ui-text-2">—</span>}
      </td>
      <td className="py-3 px-4"><StatusBadge label={shift.status} variant={shiftStatusVariant(shift.status)} /></td>
      <td className="py-3 px-4 max-w-[180px]">
        {shift.current_activity ? (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-amber-400/10 text-amber-400 border border-amber-400/20 whitespace-normal leading-tight">
            {shift.current_activity}
          </span>
        ) : (
          <span className="text-xs text-ui-text-2">On property</span>
        )}
      </td>
    </tr>
  ))

  return (
    <div className={`rounded-xl border shadow-card overflow-hidden ${DEPT_ACCENT['Concierge']}`}>
      <div className="px-5 py-3.5 border-b border-inherit flex items-center justify-between">
        <h3 className={`text-sm font-semibold ${DEPT_LABEL['Concierge']}`}>Concierge</h3>
        <div className="flex items-center gap-3">
          {premiumShifts.length > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-amber-400">
              <Star className="w-3 h-3" />{premiumShifts.length} premium floor
            </span>
          )}
          <span className="text-xs text-ui-text-2">{shifts.length} total · 07:00–17:00</span>
        </div>
      </div>
      <div className="overflow-x-auto bg-ui-surface">
        <table className="w-full">
          <thead>
            <tr className="border-b border-ui-border">
              {CONCIERGE_COLS.map(col => (
                <th key={col} className="text-left py-2.5 px-4 text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider whitespace-nowrap">{col}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-border">
            {shifts.length === 0 ? (
              <tr><td colSpan={numCols} className="py-6 text-center text-sm text-ui-text-2">No shifts scheduled today.</td></tr>
            ) : (
              <>
                {premiumShifts.length > 0 && standardShifts.length > 0 && (
                  <tr>
                    <td colSpan={numCols} className="px-4 py-2 bg-amber-500/5 border-b border-amber-500/20">
                      <span className="text-[10px] font-semibold text-amber-400 uppercase tracking-wider flex items-center gap-1">
                        <Star className="w-3 h-3" /> Premium Floor 5 — Dedicated Team
                      </span>
                    </td>
                  </tr>
                )}
                {renderRows(premiumShifts, true)}
                {standardShifts.length > 0 && premiumShifts.length > 0 && (
                  <tr>
                    <td colSpan={numCols} className="px-4 py-2 bg-ui-bg border-b border-ui-border">
                      <span className="text-[10px] font-semibold text-ui-text-2 uppercase tracking-wider">Standard Concierge</span>
                    </td>
                  </tr>
                )}
                {renderRows(standardShifts, false)}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function DeptBlock({ dept, shifts }: { dept: string; shifts: Shift[] }) {
  if (dept === 'Concierge') return <ConciergeBlock shifts={shifts} />
  return (
    <div className={`rounded-xl border shadow-card overflow-hidden ${DEPT_ACCENT[dept] ?? 'border-ui-border bg-ui-surface'}`}>
      <div className="px-5 py-3.5 border-b border-inherit flex items-center justify-between">
        <h3 className={`text-sm font-semibold ${DEPT_LABEL[dept] ?? 'text-ui-text'}`}>{dept}</h3>
        <span className="text-xs text-ui-text-2">{shifts.length} employee{shifts.length !== 1 ? 's' : ''}</span>
      </div>
      <div className="overflow-x-auto bg-ui-surface">
        <table className="w-full">
          <thead>
            <tr className="border-b border-ui-border">
              {STD_COLS.map(col => (
                <th key={col} className="text-left py-2.5 px-4 text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider whitespace-nowrap">{col}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-border">
            {shifts.length === 0 ? (
              <tr><td colSpan={STD_COLS.length} className="py-6 text-center text-sm text-ui-text-2">No shifts scheduled today.</td></tr>
            ) : shifts.map(shift => (
              <tr key={shift.id} className="hover:bg-blue-500/5 transition-colors cursor-default">
                <td className="py-3 px-4"><span className="text-sm font-medium text-ui-text whitespace-nowrap">{shift.employee_name}</span></td>
                <td className="py-3 px-4"><span className="text-sm text-ui-text-2 tabular-nums">{shift.start_time}</span></td>
                <td className="py-3 px-4"><span className="text-sm text-ui-text-2 tabular-nums">{shift.end_time}</span></td>
                <td className="py-3 px-4"><ClockInCell shift={shift} /></td>
                <td className="py-3 px-4">
                  {shift.clock_out ? <span className="text-sm tabular-nums text-ui-text-2">{shift.clock_out}</span> : <span className="text-sm text-ui-text-2">—</span>}
                </td>
                <td className="py-3 px-4"><StatusBadge label={shift.status} variant={shiftStatusVariant(shift.status)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Shift Timeline (Gantt) ───────────────────────────────────────────────────

function ShiftTimeline({ shifts }: { shifts: Shift[] }) {
  const hourTicks = Array.from({ length: TL_SPAN + 1 }, (_, i) => TL_START + i)
  const byDept: Record<string, Shift[]> = {}
  DEPT_ORDER.forEach(d => { byDept[d] = [] })
  shifts.forEach(s => { if (byDept[s.department]) byDept[s.department].push(s) })

  return (
    <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 overflow-hidden">
      <h3 className="text-sm font-semibold text-ui-text mb-1 flex items-center gap-2">
        <Clock className="w-4 h-4 text-ui-text-2" />
        Shift Timeline — Today
      </h3>
      <p className="text-xs text-ui-text-2 mb-4">All staff shifts plotted 06:00–24:00 · colour = attendance status</p>

      <div className="overflow-x-auto">
        <div style={{ minWidth: 640 }}>
          {/* Hour ruler */}
          <div className="flex mb-1 pl-36">
            {hourTicks.map(h => (
              <div key={h} className="flex-1 text-[10px] text-ui-text-2 text-center" style={{ minWidth: 0 }}>
                {h % 3 === 0 ? `${h}:00` : ''}
              </div>
            ))}
          </div>

          {/* Grid lines + rows */}
          <div className="space-y-0.5">
            {DEPT_ORDER.map(dept => {
              const deptShifts = byDept[dept] ?? []
              if (deptShifts.length === 0) return null
              return (
                <div key={dept}>
                  {/* Dept label row */}
                  <div className="flex items-center h-5 pl-0 mb-0.5">
                    <span className={`text-[10px] font-bold uppercase tracking-wider w-36 flex-shrink-0 ${DEPT_LABEL[dept] ?? 'text-ui-text-2'}`}>
                      {dept}
                    </span>
                    <div className="flex-1 h-px bg-ui-border/50" />
                  </div>

                  {/* One row per employee */}
                  {deptShifts.map(shift => {
                    const left  = timeToPercent(shift.start_time)
                    const width = widthPercent(shift.start_time, shift.end_time)
                    const color = STATUS_TIMELINE_COLOR[shift.status] ?? '#475569'
                    return (
                      <div key={shift.id} className="flex items-center h-7 mb-0.5 group">
                        {/* Name */}
                        <div className="w-36 flex-shrink-0 pr-2 text-right">
                          <span className="text-[11px] text-ui-text-2 truncate block">{shift.employee_name.split(' ')[0]}</span>
                        </div>
                        {/* Timeline bar area */}
                        <div className="flex-1 relative h-5 bg-ui-bg rounded overflow-hidden border border-ui-border/30">
                          {/* Hour grid lines */}
                          {hourTicks.filter(h => h > TL_START && h < TL_END).map(h => (
                            <div
                              key={h}
                              className="absolute top-0 bottom-0 w-px bg-ui-border/20"
                              style={{ left: `${(h - TL_START) / TL_SPAN * 100}%` }}
                            />
                          ))}
                          {/* Shift bar */}
                          <div
                            className="absolute top-0.5 bottom-0.5 rounded-sm opacity-85 group-hover:opacity-100 transition-opacity"
                            style={{ left: `${left}%`, width: `${width}%`, backgroundColor: color }}
                            title={`${shift.employee_name} · ${shift.start_time}–${shift.end_time} · ${shift.status}`}
                          />
                        </div>
                        {/* Status badge */}
                        <div className="w-24 flex-shrink-0 pl-2">
                          <StatusBadge label={shift.status} variant={shiftStatusVariant(shift.status)} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>

          {/* Legend */}
          <div className="flex items-center gap-4 mt-4 flex-wrap text-xs text-ui-text-2">
            {Object.entries(STATUS_TIMELINE_COLOR).map(([status, color]) => (
              <span key={status} className="flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-sm flex-shrink-0" style={{ backgroundColor: color }} />
                {status}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Staffing Overview (visualization) ───────────────────────────────────────

function StaffingOverview({ shifts }: { shifts: Shift[] }) {
  // Status distribution
  const statusGroups = [
    { name: 'On Shift',        color: '#10b981' },
    { name: 'Taking Overtime', color: '#f59e0b' },
    { name: 'Late',            color: '#fbbf24' },
    { name: 'Scheduled',       color: '#3b82f6' },
    { name: 'On-Call',         color: '#a78bfa' },
    { name: 'Out of Shift',    color: '#475569' },
    { name: 'Absent',          color: '#ef4444' },
    { name: 'Called in Sick',  color: '#f87171' },
  ]
  const statusSlices = statusGroups
    .map(g => ({ name: g.name, value: shifts.filter(s => s.status === g.name).length, color: g.color }))
    .filter(s => s.value > 0)

  // Staff by dept (stacked: active vs scheduled vs absent)
  const deptBarData = DEPT_ORDER.map(dept => {
    const ds = shifts.filter(s => s.department === dept)
    return {
      dept: dept.replace('Food & Beverage', 'F&B'),
      active:    ds.filter(s => ['On Shift', 'Taking Overtime', 'Late'].includes(s.status)).length,
      scheduled: ds.filter(s => s.status === 'Scheduled').length,
      absent:    ds.filter(s => ['Absent', 'Called in Sick'].includes(s.status)).length,
    }
  }).filter(d => d.active + d.scheduled + d.absent > 0)

  // Attendance breakdown (of those who should have clocked in)
  const shouldBeIn = shifts.filter(s => !['Scheduled', 'On-Call'].includes(s.status))
  const onTime   = shouldBeIn.filter(s => s.clock_in && s.clock_in_status === 'On Time').length
  const late     = shouldBeIn.filter(s => s.clock_in && s.clock_in_status === 'Late').length
  const noClockIn = shouldBeIn.filter(s => !s.clock_in && !['Out of Shift'].includes(s.status)).length
  const attTotal = Math.max(onTime + late + noClockIn, 1)

  // Dept health cards
  const deptHealth = DEPT_ORDER.map(dept => {
    const ds = shifts.filter(s => s.department === dept)
    const active  = ds.filter(s => ['On Shift', 'Taking Overtime'].includes(s.status)).length
    const lateCnt = ds.filter(s => s.status === 'Late').length
    const absent  = ds.filter(s => ['Absent', 'Called in Sick'].includes(s.status)).length
    return { dept, total: ds.length, active, lateCnt, absent }
  })

  return (
    <div className="space-y-6">
      {/* Dept health strip */}
      <div className="grid grid-cols-5 gap-3">
        {deptHealth.map(({ dept, total, active, lateCnt, absent }) => (
          <div key={dept} className={`rounded-xl border p-3 ${DEPT_ACCENT[dept] ?? 'border-ui-border bg-ui-surface'}`}>
            <p className={`text-[10px] font-bold uppercase tracking-wider mb-2 ${DEPT_LABEL[dept] ?? 'text-ui-text-2'}`}>
              {dept.replace('Food & Beverage', 'F&B')}
            </p>
            <p className="text-2xl font-bold text-ui-text mb-1">{total}</p>
            <div className="space-y-0.5 text-[10px]">
              <div className="flex justify-between">
                <span className="text-ui-text-2">Active</span>
                <span className="text-emerald-400 font-semibold">{active}</span>
              </div>
              {lateCnt > 0 && (
                <div className="flex justify-between">
                  <span className="text-ui-text-2">Late</span>
                  <span className="text-amber-400 font-semibold">{lateCnt}</span>
                </div>
              )}
              {absent > 0 && (
                <div className="flex justify-between">
                  <span className="text-ui-text-2">Absent</span>
                  <span className="text-red-400 font-semibold">{absent}</span>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Status donut */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">Attendance Status Distribution</h3>
          <p className="text-xs text-ui-text-2 mb-3">All staff · current shift status</p>
          <DonutChart
            data={statusSlices}
            height={220}
            centerLabel="Staff"
            centerValue={shifts.length}
            showLegend
          />
        </div>

        {/* Dept bar chart */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">Headcount by Department</h3>
          <p className="text-xs text-ui-text-2 mb-3">Active · Scheduled · Absent</p>
          <BarChart
            data={deptBarData}
            series={[
              { key: 'active',    label: 'Active',    color: '#10b981' },
              { key: 'scheduled', label: 'Scheduled', color: '#3b82f6' },
              { key: 'absent',    label: 'Absent',    color: '#ef4444' },
            ]}
            xKey="dept"
            height={220}
            stacked
          />
        </div>
      </div>

      {/* Attendance breakdown */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-ui-text-2" />
          Clock-In Attendance Breakdown
        </h3>
        <div className="grid grid-cols-3 gap-4 mb-4">
          {[
            { label: 'On Time',       count: onTime,    color: 'text-emerald-400', bar: 'bg-emerald-400', border: 'border-emerald-500/30 bg-emerald-500/5' },
            { label: 'Late',          count: late,      color: 'text-amber-400',   bar: 'bg-amber-400',   border: 'border-amber-500/30 bg-amber-500/5' },
            { label: 'Not Clocked In',count: noClockIn, color: 'text-red-400',     bar: 'bg-red-400',     border: 'border-red-500/30 bg-red-500/5' },
          ].map(item => (
            <div key={item.label} className={`rounded-xl border px-4 py-3 ${item.border}`}>
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-1">{item.label}</p>
              <p className={`text-3xl font-bold ${item.color}`}>{item.count}</p>
              <div className="mt-2 h-1.5 bg-ui-border rounded-full overflow-hidden">
                <div className={`h-full rounded-full ${item.bar}`} style={{ width: `${(item.count / attTotal) * 100}%` }} />
              </div>
              <p className="text-[10px] text-ui-text-2 mt-1">{Math.round(item.count / attTotal * 100)}% of active staff</p>
            </div>
          ))}
        </div>
      </div>

      {/* Shift Timeline */}
      <ShiftTimeline shifts={shifts} />
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

type StaffView = 'overview' | 'roster'

export function StaffingPage() {
  const [shifts, setShifts] = useState<Shift[]>([])
  const [hotelDate, setHotelDate] = useState('')
  const [hotelTime, setHotelTime] = useState('')
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<StaffView>('overview')

  const fetchData = () => {
    fetch('/api/shifts')
      .then(r => r.json())
      .then(data => {
        setShifts(data.shifts ?? [])
        if (data.date) setHotelDate(data.date)
        if (data.hotel_time) setHotelTime(data.hotel_time)
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchData()
    const iv = setInterval(fetchData, 15000)
    return () => clearInterval(iv)
  }, [])

  const todayShifts = hotelDate ? shifts.filter(s => s.date === hotelDate) : shifts

  const onShift    = todayShifts.filter(s => ['On Shift', 'Late', 'Taking Overtime'].includes(s.status)).length
  const scheduled  = todayShifts.filter(s => s.status === 'Scheduled').length
  const absentSick = todayShifts.filter(s => ['Absent', 'Called in Sick'].includes(s.status)).length

  const dateLabel = hotelDate
    ? `${hotelDate}${hotelTime ? ` · ${hotelTime}` : ''} — ${todayShifts.length} shifts today across ${DEPT_ORDER.length} departments`
    : `${todayShifts.length} shifts across ${DEPT_ORDER.length} departments`

  if (loading && shifts.length === 0) return (
    <div className="flex-1 flex items-center justify-center">
      <Spinner size="lg" label="Loading shift data…" />
    </div>
  )

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Staffing"
        subtitle={dateLabel}
        actions={
          <Button variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchData}>
            Refresh
          </Button>
        }
      />

      <div className="px-6 pt-5 pb-6 space-y-5">
        {/* Stats */}
        <div className="grid grid-cols-3 gap-4">
          <StatCard label="On Shift Now"    value={onShift}    icon={<UserCheck className="w-5 h-5" />} color="emerald" />
          <StatCard label="Upcoming Shifts" value={scheduled}  icon={<Clock className="w-5 h-5" />} />
          <StatCard label="Absent / Sick"   value={absentSick} icon={<UserX className="w-5 h-5" />} color="red" />
        </div>

        {/* View tabs */}
        <div className="flex items-center gap-1 border-b border-ui-border">
          <button
            onClick={() => setView('overview')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              view === 'overview'
                ? 'border-ui-accent text-ui-accent'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            Overview
          </button>
          <button
            onClick={() => setView('roster')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              view === 'roster'
                ? 'border-ui-accent text-ui-accent'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Shift Roster
          </button>
        </div>

        {view === 'overview' && <StaffingOverview shifts={todayShifts} />}

        {view === 'roster' && DEPT_ORDER.map(dept => (
          <DeptBlock
            key={dept}
            dept={dept}
            shifts={todayShifts.filter(s => s.department === dept)}
          />
        ))}
      </div>
    </div>
  )
}
