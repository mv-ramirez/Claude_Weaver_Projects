import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

interface FDShift {
  id: string; employee_id: string; employee_name: string; department: string
  start_time: string; end_time: string; status: string; date: string
  role?: string; role_focus?: string
}

const _HW_ANCHOR_MS = new Date('2026-07-21T00:00:00Z').getTime()

function hotelWorldDateISO(): string {
  const elapsedHotelMs = (Date.now() - _HW_ANCHOR_MS) * 12
  const dt = new Date(_HW_ANCHOR_MS + elapsedHotelMs)
  const yyyy = dt.getUTCFullYear()
  const mm   = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd   = String(dt.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function hotelWorldMinutes(): number {
  const elapsedHotelMs = (Date.now() - _HW_ANCHOR_MS) * 12
  const dt = new Date(_HW_ANCHOR_MS + elapsedHotelMs)
  return dt.getUTCHours() * 60 + dt.getUTCMinutes()
}

function parseTimeMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}

const DEPT_ORDER = ['Front Desk', 'Housekeeping', 'Maintenance', 'Food & Beverage', 'Concierge']

const DEPT_SHORT: Record<string, string> = {
  'Front Desk':      'Front Desk',
  'Housekeeping':    'Housekeeping',
  'Maintenance':     'Maintenance',
  'Food & Beverage': 'F & B',
  'Concierge':       'Concierge',
}

const DEPT_COLOR: Record<string, string> = {
  'Front Desk':      'bg-blue-400',
  'Housekeeping':    'bg-emerald-400',
  'Maintenance':     'bg-orange-400',
  'Food & Beverage': 'bg-purple-400',
  'Concierge':       'bg-amber-400',
}

function groupByDept(list: FDShift[]) {
  const groups: Record<string, FDShift[]> = {}
  DEPT_ORDER.forEach(d => { groups[d] = [] })
  list.forEach(s => { if (groups[s.department]) groups[s.department].push(s) })
  return DEPT_ORDER.filter(d => groups[d].length > 0).map(d => ({ dept: d, shifts: groups[d] }))
}

export function StaffSidebar() {
  const [shifts, setShifts] = useState<FDShift[]>([])
  const [collapsed, setCollapsed] = useState(true)

  useEffect(() => {
    const load = () =>
      fetch('/api/shifts')
        .then(r => r.json())
        .then(data => {
          const today = hotelWorldDateISO()
          setShifts((data.shifts ?? []).filter((s: FDShift) => s.date === today))
        })
        .catch(() => {})
    load()
    const iv = setInterval(load, 10000)
    return () => clearInterval(iv)
  }, [])

  const onShift  = shifts.filter(s => ['On Shift', 'Late', 'Taking Overtime'].includes(s.status))
  const nowMin    = hotelWorldMinutes()
  const cutoffMin = nowMin + 4 * 60
  const upcoming  = shifts
    .filter(s => {
      if (s.status !== 'Scheduled') return false
      const startMin = parseTimeMinutes(s.start_time)
      return startMin >= nowMin && startMin <= cutoffMin
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time))

  const onShiftGroups  = groupByDept(onShift)
  const upcomingGroups = groupByDept(upcoming)

  const Section = ({ label, count, dotClass, groups, showTime }: {
    label: string; count: number; dotClass: string
    groups: { dept: string; shifts: FDShift[] }[]
    showTime?: boolean
  }) => (
    <div className="px-3 pt-3">
      <div className="flex items-center gap-1.5 mb-2">
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dotClass}`} />
        <span className={`text-[9px] font-bold uppercase tracking-wider ${dotClass.includes('emerald') ? 'text-emerald-400' : 'text-blue-400'}`}>
          {label}
        </span>
        <span className="ml-auto text-[9px] font-semibold text-ui-text-2 bg-ui-elevated px-1 rounded">{count}</span>
      </div>
      {groups.length === 0 ? (
        <p className="text-[9px] text-ui-text-2 italic mb-2">None</p>
      ) : groups.map(({ dept, shifts: ds }) => (
        <div key={dept} className="mb-2">
          <div className="flex items-center gap-1 mb-1">
            <span className={`w-1 h-1 rounded-full flex-shrink-0 ${DEPT_COLOR[dept]}`} />
            <span className="text-[8px] font-semibold text-ui-text-2 uppercase tracking-wider truncate">
              {DEPT_SHORT[dept]}
            </span>
          </div>
          {ds.map(s => {
            const isLate = s.status === 'Late'
            const firstName = s.employee_name.split(' ')[0]
            const roleLine = s.role_focus ?? s.role
            return (
              <div key={s.id} className="flex items-start gap-1.5 py-0.5 pl-2">
                <span className={`w-1 h-1 rounded-full flex-shrink-0 mt-1 ${isLate ? 'bg-amber-400' : dotClass}`} />
                <div className="min-w-0">
                  <p className="text-[10px] font-medium text-ui-text leading-tight truncate" title={s.employee_name}>
                    {firstName}
                  </p>
                  {roleLine && (
                    <p className="text-[8px] text-ui-text-2 leading-tight truncate" title={roleLine}>{roleLine}</p>
                  )}
                  {showTime && (
                    <p className="text-[8px] text-blue-400 leading-tight tabular-nums">{s.start_time}</p>
                  )}
                  {isLate && (
                    <p className="text-[8px] text-amber-400 leading-tight">Late</p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )

  return (
    <aside
      className={`fixed top-12 right-0 z-30 flex flex-col overflow-hidden transition-all duration-300 ${
        collapsed
          ? 'w-8 h-[200px] bg-transparent'
          : 'bottom-8 w-[160px] border-l border-ui-border bg-ui-surface shadow-[-6px_0_20px_rgba(0,0,0,0.12)]'
      }`}
    >
      <div className={`flex-shrink-0 flex items-center gap-2 ${collapsed ? 'justify-center py-2.5 px-1' : 'border-b border-ui-border px-3 py-2.5'}`}>
        {!collapsed && (
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-bold text-ui-text">Staff on Duty</p>
            <p className="text-[9px] text-ui-text-2 mt-0.5">{shifts.length} scheduled today</p>
          </div>
        )}
        <button
          onClick={() => setCollapsed(v => !v)}
          className="p-1 rounded-md hover:bg-ui-hover text-ui-text-2 hover:text-ui-text transition-colors flex-shrink-0"
          title={collapsed ? 'Expand staff panel' : 'Collapse staff panel'}
        >
          {collapsed ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </button>
      </div>

      {collapsed && (
        <div className="flex-1 flex flex-col items-center pt-3 gap-3 overflow-hidden">
          <span
            className="text-[8px] font-bold uppercase tracking-wider text-ui-text-2 select-none"
            style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
          >
            Staff
          </span>
          <div className="flex flex-col items-center gap-0.5" title={`${onShift.length} on shift`}>
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span className="text-[9px] font-semibold text-emerald-400">{onShift.length}</span>
          </div>
          <div className="flex flex-col items-center gap-0.5" title={`${upcoming.length} upcoming`}>
            <span className="w-2 h-2 rounded-full bg-blue-400" />
            <span className="text-[9px] font-semibold text-blue-400">{upcoming.length}</span>
          </div>
        </div>
      )}

      {!collapsed && (
        <div className="flex-1 overflow-y-auto">
          <Section label="On Shift" count={onShift.length} dotClass="bg-emerald-400" groups={onShiftGroups} />
          <div className="mx-3 my-2 border-t border-ui-border" />
          <Section label="Upcoming" count={upcoming.length} dotClass="bg-blue-400" groups={upcomingGroups} showTime />
          <div className="h-4" />
        </div>
      )}
    </aside>
  )
}
