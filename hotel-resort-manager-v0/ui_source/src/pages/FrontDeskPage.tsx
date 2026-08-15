import { useEffect, useState } from 'react'
import { RefreshCw, X, LogOut, AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, Calendar, UserPlus, Wrench, Plus, ChevronDown } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { StatusBadge } from '../components/StatusBadge'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'

// ─── Interfaces ────────────────────────────────────────────────────────────────

interface Room {
  number: string; floor: number; type: string; beds: string; view: string; status: string; current_guest: string | null
  booking_type?: string | null
  check_in_time?: string | null
  maintenance_since?: string | null
  blocked_since?: string | null; blocked_until?: string | null
  block_daily_rate?: number | null; block_source?: string | null; block_services?: string[] | null
}

interface Reservation {
  id: string; room_number: string | null; guest_name: string; guest_email?: string
  check_in: string; check_out: string; status: string; rate?: number
  loyalty_tier?: string | null; adults?: number; booking_type?: string | null
}

interface HKTask {
  id: string; room_number: string; type: string; status: string; housekeeper_name: string; notes: string | null
}

interface WorkOrder {
  id: string; room_number: string | null; category: string; description: string
  priority: string; status: string; approval_status: string | null
  scheduled_for: string | null; estimated_end_date: string | null; estimated_duration_days: number | null
  reported_by: string | null; reported_by_name: string | null
  approved_by: string | null; approver_name: string | null; approved_at: string | null
  created_at: string
}

interface ServiceRequest {
  id: string; guest_name: string; room_number: string; type: string; description: string; priority: string; status: string; created_at: string; sla_minutes: number; assigned_to: string | null
}

interface FDShift {
  id: string; employee_id: string; employee_name: string; department: string
  start_time: string; end_time: string; status: string; date: string
  role?: string; role_focus?: string
}

interface Complaint {
  id: string; guest_name: string; room_number: string; category: string
  description: string; priority: string; status: string
  created_at: string; resolved_at: string | null; reservation_id: string | null
}

interface LineItem {
  id: string; dept: string; description: string; amount: number; posted_at: string
}

interface Dispute {
  id: string; line_item_id: string; reason: string; amount: number; status: string; raised_at: string
}

interface Folio {
  id: string; reservation_id: string; guest_name: string; room_number: string; room_type: string
  check_in: string; check_out: string; status: string; currency: string
  line_items: LineItem[]; total_charges: number; total_paid: number; balance_due: number; disputes: Dispute[]
}

// ─── Rate map by room type ─────────────────────────────────────────────────────

const ROOM_RATES: Record<string, number> = {
  'Standard': 189,
  'Deluxe': 245,
  'Suite': 380,
  'Penthouse': 650,
  'Honeymoon Suite': 950,
  'Seaside Suite': 1100,
  'Moonlight Suite': 850,
  'Nature View Suite': 780,
}

// ─── Date utilities ────────────────────────────────────────────────────────────

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December']
const SHORT_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const DOW = ['Su','Mo','Tu','We','Th','Fr','Sa']

function toISO(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function todayISO(): string {
  return toISO(new Date())
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return toISO(d)
}

function diffDays(from: string, to: string): number {
  if (!from || !to) return 0
  const a = new Date(from + 'T00:00:00')
  const b = new Date(to + 'T00:00:00')
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24))
}

function fmtDate(d: string): string {
  if (!d) return '—'
  const parts = d.split('-')
  if (parts.length < 3) return d
  return `${SHORT_MONTHS[parseInt(parts[1]) - 1]} ${parseInt(parts[2])}`
}

function fmtDateFull(d: string): string {
  if (!d) return '—'
  const parts = d.split('-')
  if (parts.length < 3) return d
  return `${SHORT_MONTHS[parseInt(parts[1]) - 1]} ${parseInt(parts[2])}, ${parts[0]}`
}

const _HW_ANCHOR_MS = new Date('2026-07-21T00:00:00Z').getTime()

function hotelWorldNowMs(): number {
  return _HW_ANCHOR_MS + (Date.now() - _HW_ANCHOR_MS) * 12
}

function fmtDuration(minutes: number): string {
  const abs = Math.abs(minutes)
  if (abs < 60) return `${Math.round(abs)}m`
  if (abs < 1440) return `${Math.round(abs / 60)}h`
  if (abs < 10080) return `${Math.round(abs / 1440)}d`
  if (abs < 43200) return `${Math.round(abs / 10080)}w`
  if (abs < 525600) return `${Math.round(abs / 43200)}mo`
  return `${Math.round(abs / 525600)}y`
}

function toUtcDate(isoStr: string): Date {
  // Naive timestamps (no Z / offset) are hotel-world UTC — force UTC parsing
  const normalized = (isoStr.includes('Z') || isoStr.includes('+')) ? isoStr : isoStr + 'Z'
  return new Date(normalized)
}

function fmtHotelDateTime(isoStr: string): string {
  if (!isoStr) return '—'
  const d = toUtcDate(isoStr)
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

function hotelWorldDateISO(): string {
  const elapsedHotelMs = (Date.now() - _HW_ANCHOR_MS) * 12
  const dt = new Date(_HW_ANCHOR_MS + elapsedHotelMs)
  const yyyy = dt.getUTCFullYear()
  const mm   = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd   = String(dt.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.max(0, diffDays(checkIn, checkOut))
}

// ─── Status helpers ────────────────────────────────────────────────────────────

function deptColor(dept: string): string {
  switch (dept) {
    case 'Room':       return '#3b82f6'
    case 'F&B':        return '#f59e0b'
    case 'Dining':     return '#ec4899'
    case 'Spa':        return '#8b5cf6'
    case 'Activities': return '#06b6d4'
    default:           return '#94a3b8'
  }
}

function loyaltyColor(tier: string | null | undefined): string {
  switch (tier) {
    case 'Platinum': return '#e2e8f0'
    case 'Gold':     return '#fbbf24'
    case 'Silver':   return '#94a3b8'
    default:         return '#64748b'
  }
}

function roomStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (status) {
    case 'Clean':       return 'success'
    case 'Occupied':    return 'info'
    case 'Dirty':       return 'warning'
    case 'In Progress': return 'purple'
    case 'Maintenance': return 'error'
    case 'Blocked':     return 'neutral'
    default:            return 'neutral'
  }
}

function roomBorderColor(status: string): string {
  switch (status) {
    case 'Clean':       return '#22c55e'
    case 'Occupied':    return '#3b82f6'
    case 'Dirty':       return '#f59e0b'
    case 'In Progress': return '#a855f7'
    case 'Maintenance': return '#ef4444'
    case 'Blocked':     return '#94a3b8'
    default:            return '#94a3b8'
  }
}

function priorityVariant(priority: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (priority) {
    case 'High':     return 'error'
    case 'Critical': return 'error'
    case 'Medium':   return 'warning'
    case 'Low':      return 'neutral'
    default:         return 'neutral'
  }
}

const HOTEL_ANCHOR_MS_FD = new Date('2026-07-21T00:00:00Z').getTime()
function hotelNowMs() { return HOTEL_ANCHOR_MS_FD + (Date.now() - HOTEL_ANCHOR_MS_FD) * 12 }
function hotelDateStr(offsetDays = 0): string {
  return new Date(hotelNowMs() + offsetDays * 86400000).toISOString().slice(0, 10)
}
function woDuration(priority: string): number {
  if (priority === 'Low') return 1
  if (priority === 'High' || priority === 'Critical') return 3
  return 2
}

function getOccupancyLabel(room: Room, reservedNums: Set<string>): 'Vacant' | 'Occupied' | 'Reserved' | null {
  if (room.status === 'Occupied') return 'Occupied'
  if (room.status === 'Clean') return reservedNums.has(room.number) ? 'Reserved' : 'Vacant'
  return null
}

const LABEL_COLORS: Record<string, string> = {
  Vacant:   '#22c55e',
  Occupied: '#3b82f6',
  Reserved: '#f59e0b',
}

function getHoverReason(
  room: Room,
  tasksByRoom: Record<string, HKTask>,
  woByRoom: Record<string, WorkOrder>,
): string | null {
  switch (room.status) {
    case 'Blocked': {
      const period = room.blocked_since
        ? `${room.blocked_since} → ${room.blocked_until ?? '?'}`
        : ''
      const rate = room.block_daily_rate ? `$${room.block_daily_rate}/night` : ''
      const src = room.block_source === 'walk_in' ? 'Walk-In' : room.block_source === 'booking' ? 'Booking' : ''
      const svc = room.block_services?.join(' · ') ?? ''
      return [period, rate, src, svc].filter(Boolean).join('\n') || 'Room blocked'
    }
    case 'Maintenance': {
      const wo = woByRoom[room.number]
      if (!wo) return 'Under maintenance\nWork order in progress\n⚠ Not scheduled'
      const desc = wo.description.length > 80 ? wo.description.slice(0, 80) + '…' : wo.description
      const eta = wo.scheduled_for
        ? `Est. available: ${wo.scheduled_for.slice(0, 10)}`
        : '⚠ Not scheduled — set schedule in Housekeeping'
      return `${wo.category}\n${desc}\n${eta}`
    }
    case 'In Progress': {
      const t = tasksByRoom[room.number]
      return t ? `${t.type} clean in progress\n${t.housekeeper_name}` : 'Housekeeping in progress'
    }
    case 'Dirty': {
      const t = tasksByRoom[room.number]
      if (!t) return 'Needs cleaning\nAwaiting housekeeping'
      const note = t.notes ? `\n${t.notes}` : ''
      return `${t.type} clean pending\n${t.housekeeper_name}${note}`
    }
    default: return null
  }
}

function BedWatermark() {
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
      <svg viewBox="0 0 80 58" className="w-4/5 opacity-[0.07] text-ui-text" fill="currentColor" aria-hidden="true">
        <rect x="0" y="0" width="80" height="13" rx="4" />
        <rect x="4" y="15" width="31" height="13" rx="3" />
        <rect x="45" y="15" width="31" height="13" rx="3" />
        <rect x="0" y="30" width="80" height="18" rx="2" />
        <rect x="0" y="47" width="80" height="7" rx="3" />
        <rect x="4" y="52" width="8" height="6" rx="2" />
        <rect x="68" y="52" width="8" height="6" rx="2" />
      </svg>
    </div>
  )
}

// ─── CalendarPicker ────────────────────────────────────────────────────────────

function CalendarPicker({
  value, onChange, minDate, maxDate, disabled
}: {
  value: string
  onChange: (d: string) => void
  minDate?: string
  maxDate?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const today = todayISO()
  const base = value || today
  const [navYear, setNavYear] = useState(() => parseInt(base.slice(0, 4)))
  const [navMonth, setNavMonth] = useState(() => parseInt(base.slice(5, 7)) - 1)

  function isoCell(y: number, m: number, d: number): string {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  function isDisabled(dateStr: string): boolean {
    if (minDate && dateStr < minDate) return true
    if (maxDate && dateStr > maxDate) return true
    return false
  }

  const firstDow = new Date(navYear, navMonth, 1).getDay()
  const daysInMonth = new Date(navYear, navMonth + 1, 0).getDate()

  const cells: (string | null)[] = []
  for (let i = 0; i < firstDow; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(isoCell(navYear, navMonth, d))

  function prevMonth() {
    if (navMonth === 0) { setNavMonth(11); setNavYear(y => y - 1) }
    else setNavMonth(m => m - 1)
  }
  function nextMonth() {
    if (navMonth === 11) { setNavMonth(0); setNavYear(y => y + 1) }
    else setNavMonth(m => m + 1)
  }

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen(!open)}
        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-sm transition-colors
          ${disabled
            ? 'bg-ui-elevated border-ui-border text-ui-text-2 cursor-not-allowed opacity-70'
            : 'bg-ui-surface border-ui-border hover:border-ui-accent text-ui-text cursor-pointer focus:outline-none focus:ring-2 focus:ring-ui-accent'
          }`}
      >
        <span className={value ? 'text-ui-text' : 'text-ui-text-2'}>
          {value ? fmtDateFull(value) : 'Select date…'}
        </span>
        <Calendar className="w-3.5 h-3.5 text-ui-text-2 shrink-0 ml-2" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[65]" onClick={() => setOpen(false)} />
          <div className="absolute top-full left-0 mt-1 z-[70] bg-ui-surface border border-ui-border rounded-xl shadow-2xl p-3 w-64">
            {/* Month navigation */}
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={prevMonth}
                className="p-1 hover:bg-ui-hover rounded-lg text-ui-text-2 hover:text-ui-text transition-colors">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-ui-text">
                {MONTH_NAMES[navMonth]} {navYear}
              </span>
              <button type="button" onClick={nextMonth}
                className="p-1 hover:bg-ui-hover rounded-lg text-ui-text-2 hover:text-ui-text transition-colors">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Day-of-week headers */}
            <div className="grid grid-cols-7 mb-1">
              {DOW.map(d => (
                <div key={d} className="text-center text-[10px] font-medium text-ui-text-2 py-0.5">{d}</div>
              ))}
            </div>

            {/* Day cells */}
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((dateStr, i) => {
                if (!dateStr) return <div key={`e-${i}`} />
                const isSelected = dateStr === value
                const isToday = dateStr === today
                const dis = isDisabled(dateStr)
                return (
                  <button
                    key={dateStr}
                    type="button"
                    disabled={dis}
                    onClick={() => { if (!dis) { onChange(dateStr); setOpen(false) } }}
                    className={`w-full aspect-square flex items-center justify-center text-xs rounded-lg transition-colors
                      ${isSelected
                        ? 'bg-ui-accent text-ui-on-accent font-semibold'
                        : isToday
                          ? 'ring-2 ring-ui-accent text-ui-accent font-semibold'
                          : dis
                            ? 'text-ui-text-2/30 cursor-not-allowed'
                            : 'text-ui-text hover:bg-ui-hover cursor-pointer'
                      }`}
                  >
                    {parseInt(dateStr.slice(8))}
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ─── CheckInModal ──────────────────────────────────────────────────────────────

interface CheckInModalProps {
  room: Room
  onClose: () => void
  onSuccess: () => void
}

function CheckInModal({ room, onClose, onSuccess }: CheckInModalProps) {
  const today = todayISO()
  const rate = ROOM_RATES[room.type] ?? 189

  const [isWalkIn, setIsWalkIn] = useState(true)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [checkIn, setCheckIn] = useState(today)
  const [checkOut, setCheckOut] = useState(addDays(today, 1))
  const [nights, setNights] = useState(1)
  const [partySize, setPartySize] = useState(1)
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [confirmed, setConfirmed] = useState<Record<string, unknown> | null>(null)

  // Lock check-in to today for walk-ins
  function handleWalkInToggle(val: boolean) {
    setIsWalkIn(val)
    if (val) {
      setCheckIn(today)
      const co = addDays(today, nights)
      setCheckOut(co)
    }
  }

  // When checkIn changes, recalculate checkOut to keep nights stable
  function handleCheckInChange(d: string) {
    setCheckIn(d)
    setCheckOut(addDays(d, nights))
  }

  // When checkOut changes, recalculate nights
  function handleCheckOutChange(d: string) {
    setCheckOut(d)
    const n = diffDays(checkIn, d)
    if (n >= 1) setNights(n)
  }

  // When nights changes, recalculate checkOut
  function handleNightsChange(n: number) {
    const clamped = Math.max(1, n)
    setNights(clamped)
    if (checkIn) setCheckOut(addDays(checkIn, clamped))
  }

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {}
    if (!firstName.trim()) errs.firstName = 'First name is required'
    if (!lastName.trim()) errs.lastName = 'Last name is required'
    if (!checkIn) errs.checkIn = 'Check-in date is required'
    if (!checkOut) errs.checkOut = 'Check-out date is required'
    if (checkIn && checkOut && diffDays(checkIn, checkOut) < 1)
      errs.checkOut = 'Check-out must be after check-in'
    if (!partySize || partySize < 1) errs.partySize = 'At least 1 guest required'
    return errs
  }

  async function handleSubmit() {
    const errs = validate()
    if (Object.keys(errs).length > 0) { setErrors(errs); return }
    setErrors({})
    setSubmitting(true)
    try {
      const res = await fetch('/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: email.trim(),
          room_number: room.number,
          check_in: checkIn,
          check_out: checkOut,
          nights,
          party_size: partySize,
          booking_type: isWalkIn ? 'walk_in' : 'booked',
          rate,
          notes: notes.trim(),
        }),
      })
      const data = await res.json()
      if (data.success) {
        setConfirmed(data.reservation)
        onSuccess()
      } else {
        setErrors({ submit: data.detail ?? 'Submission failed. Please try again.' })
      }
    } catch {
      setErrors({ submit: 'Network error. Please try again.' })
    } finally {
      setSubmitting(false)
    }
  }

  const totalEstimate = nights * rate

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="bg-ui-surface rounded-2xl border border-ui-border shadow-2xl w-full max-w-lg max-h-[92vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b border-ui-border shrink-0">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-lg font-bold text-ui-text">Check In — Room {room.number}</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-green-500/15 text-green-400 font-medium">
                Available
              </span>
            </div>
            <p className="text-sm text-ui-text-2">{room.type} · {room.beds} · {room.view}</p>
          </div>
          <button onClick={onClose}
            className="text-ui-text-2 hover:text-ui-text p-1 rounded-lg hover:bg-ui-hover transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {confirmed ? (
          /* ── Confirmation Screen ── */
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
            <div className="w-14 h-14 rounded-full bg-green-500/15 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-green-400" />
            </div>
            <div>
              <p className="text-lg font-bold text-ui-text mb-1">Check-In Confirmed</p>
              <p className="text-sm text-ui-text-2">
                {String(confirmed.guest_name)} · Room {room.number}
              </p>
              <p className="text-xs text-ui-text-2 mt-0.5">Reservation {String(confirmed.id)}</p>
            </div>
            <div className="w-full bg-ui-elevated rounded-xl p-4 grid grid-cols-3 gap-3 text-left">
              <div>
                <p className="text-[10px] text-ui-text-2 mb-0.5 uppercase tracking-wider">Check-In</p>
                <p className="text-sm font-semibold text-ui-text">{fmtDateFull(String(confirmed.check_in))}</p>
              </div>
              <div>
                <p className="text-[10px] text-ui-text-2 mb-0.5 uppercase tracking-wider">Check-Out</p>
                <p className="text-sm font-semibold text-ui-text">{fmtDateFull(String(confirmed.check_out))}</p>
              </div>
              <div>
                <p className="text-[10px] text-ui-text-2 mb-0.5 uppercase tracking-wider">Nights</p>
                <p className="text-sm font-semibold text-ui-text">{String(confirmed.nights)}</p>
              </div>
            </div>
            <div className="w-full bg-blue-500/10 border border-blue-500/20 rounded-xl p-3">
              <p className="text-xs text-blue-400 font-medium">Estimated Stay Total</p>
              <p className="text-xl font-bold text-blue-300 mt-0.5">${totalEstimate.toLocaleString()}</p>
              <p className="text-[10px] text-ui-text-2 mt-0.5">${rate}/night × {nights} nights</p>
            </div>
            <Button variant="secondary" size="sm" onClick={onClose}>Close</Button>
          </div>
        ) : (
          <>
            {/* ── Form Body ── */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">

              {/* Walk-In / Pre-Booked toggle */}
              <div className="flex gap-2 p-1 bg-ui-elevated rounded-xl">
                <button
                  type="button"
                  onClick={() => handleWalkInToggle(true)}
                  className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all ${isWalkIn ? 'bg-ui-accent text-ui-on-accent shadow-sm' : 'text-ui-text-2 hover:text-ui-text'}`}
                >
                  Walk-In Guest
                </button>
                <button
                  type="button"
                  onClick={() => handleWalkInToggle(false)}
                  className={`flex-1 py-2 px-3 rounded-lg text-sm font-medium transition-all ${!isWalkIn ? 'bg-ui-accent text-ui-on-accent shadow-sm' : 'text-ui-text-2 hover:text-ui-text'}`}
                >
                  Pre-Booked
                </button>
              </div>
              {isWalkIn && (
                <p className="text-[11px] text-amber-400 -mt-2">Walk-in check-in date is fixed to today ({fmtDateFull(today)})</p>
              )}

              {/* Guest name */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                    First Name <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={firstName}
                    onChange={e => setFirstName(e.target.value)}
                    placeholder="e.g. James"
                    className={`w-full px-3 py-2 rounded-lg border bg-ui-surface text-sm text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent transition-colors ${errors.firstName ? 'border-red-400' : 'border-ui-border hover:border-ui-accent'}`}
                  />
                  {errors.firstName && <p className="text-[11px] text-red-400 mt-1">{errors.firstName}</p>}
                </div>
                <div>
                  <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                    Last Name <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={e => setLastName(e.target.value)}
                    placeholder="e.g. Harrison"
                    className={`w-full px-3 py-2 rounded-lg border bg-ui-surface text-sm text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent transition-colors ${errors.lastName ? 'border-red-400' : 'border-ui-border hover:border-ui-accent'}`}
                  />
                  {errors.lastName && <p className="text-[11px] text-red-400 mt-1">{errors.lastName}</p>}
                </div>
              </div>

              {/* Email */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="guest@email.com (optional)"
                  className="w-full px-3 py-2 rounded-lg border border-ui-border hover:border-ui-accent bg-ui-surface text-sm text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent transition-colors"
                />
              </div>

              {/* Check-In Date */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                  Check-In Date <span className="text-red-400">*</span>
                </label>
                <CalendarPicker
                  value={checkIn}
                  onChange={handleCheckInChange}
                  minDate={today}
                  disabled={isWalkIn}
                />
                {errors.checkIn && <p className="text-[11px] text-red-400 mt-1">{errors.checkIn}</p>}
              </div>

              {/* Check-Out Date + Nights (linked) */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                    Check-Out Date <span className="text-red-400">*</span>
                  </label>
                  <CalendarPicker
                    value={checkOut}
                    onChange={handleCheckOutChange}
                    minDate={checkIn ? addDays(checkIn, 1) : addDays(today, 1)}
                  />
                  {errors.checkOut && <p className="text-[11px] text-red-400 mt-1">{errors.checkOut}</p>}
                </div>
                <div>
                  <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                    Number of Nights <span className="text-red-400">*</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleNightsChange(nights - 1)}
                      disabled={nights <= 1}
                      className="w-8 h-9 flex items-center justify-center rounded-lg border border-ui-border bg-ui-elevated text-ui-text hover:bg-ui-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-base font-bold"
                    >−</button>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={nights}
                      onChange={e => handleNightsChange(parseInt(e.target.value) || 1)}
                      className="flex-1 text-center px-2 py-2 rounded-lg border border-ui-border bg-ui-surface text-sm font-semibold text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent"
                    />
                    <button
                      type="button"
                      onClick={() => handleNightsChange(nights + 1)}
                      className="w-8 h-9 flex items-center justify-center rounded-lg border border-ui-border bg-ui-elevated text-ui-text hover:bg-ui-hover transition-colors text-base font-bold"
                    >+</button>
                  </div>
                </div>
              </div>

              {/* Party Size */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                  Party Size <span className="text-red-400">*</span>
                </label>
                <div className="flex items-center gap-1.5 w-36">
                  <button
                    type="button"
                    onClick={() => setPartySize(Math.max(1, partySize - 1))}
                    disabled={partySize <= 1}
                    className="w-9 h-9 flex items-center justify-center rounded-lg border border-ui-border bg-ui-elevated text-ui-text hover:bg-ui-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-base font-bold"
                  >−</button>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={partySize}
                    onChange={e => setPartySize(Math.max(1, parseInt(e.target.value) || 1))}
                    className="flex-1 text-center px-2 py-2 rounded-lg border border-ui-border bg-ui-surface text-sm font-semibold text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setPartySize(partySize + 1)}
                    className="w-9 h-9 flex items-center justify-center rounded-lg border border-ui-border bg-ui-elevated text-ui-text hover:bg-ui-hover transition-colors text-base font-bold"
                  >+</button>
                </div>
                <p className="text-[11px] text-ui-text-2 mt-1">guest{partySize > 1 ? 's' : ''}</p>
                {errors.partySize && <p className="text-[11px] text-red-400 mt-0.5">{errors.partySize}</p>}
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">Special Requests / Notes</label>
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="e.g. early check-in, dietary requirements, occasion…"
                  rows={2}
                  className="w-full px-3 py-2 rounded-lg border border-ui-border hover:border-ui-accent bg-ui-surface text-sm text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent transition-colors resize-none"
                />
              </div>

              {/* Cost estimate */}
              <div className="bg-ui-elevated rounded-xl p-3 flex items-center justify-between">
                <div>
                  <p className="text-xs text-ui-text-2">Estimated Stay</p>
                  <p className="text-[11px] text-ui-text-2">${rate}/night × {nights} night{nights !== 1 ? 's' : ''}</p>
                </div>
                <p className="text-lg font-bold text-ui-text">${(rate * nights).toLocaleString()}</p>
              </div>

              {/* Submit error */}
              {errors.submit && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/25">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <p className="text-sm text-red-400">{errors.submit}</p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-3 p-4 border-t border-ui-border bg-ui-elevated/50 shrink-0">
              <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
              <Button
                variant="primary"
                size="sm"
                loading={submitting}
                icon={<UserPlus className="w-3.5 h-3.5" />}
                onClick={handleSubmit}
              >
                Confirm Check-In
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ─── CheckoutModal ─────────────────────────────────────────────────────────────

interface CheckoutModalProps {
  room: Room
  reservation: Reservation | null
  folio: Folio | null
  onClose: () => void
  onSuccess: () => void
}

function CheckoutModal({ room, reservation, folio, onClose, onSuccess }: CheckoutModalProps) {
  const [confirmed, setConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const nights = reservation ? nightsBetween(reservation.check_in, reservation.check_out) : 0
  const hasDisputes = (folio?.disputes ?? []).length > 0

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="bg-ui-surface rounded-2xl border border-ui-border shadow-2xl w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b border-ui-border">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-lg font-bold text-ui-text">Room {room.number}</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 font-medium">
                {room.type}
              </span>
              {reservation?.loyalty_tier && (
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded font-semibold"
                  style={{ color: loyaltyColor(reservation.loyalty_tier), backgroundColor: `${loyaltyColor(reservation.loyalty_tier)}18` }}
                >
                  {reservation.loyalty_tier}
                </span>
              )}
            </div>
            <p className="text-sm text-ui-text-2">
              {reservation?.guest_name ?? folio?.guest_name ?? 'Guest'}
            </p>
          </div>
          <button onClick={onClose}
            className="text-ui-text-2 hover:text-ui-text transition-colors p-1 rounded-lg hover:bg-ui-hover">
            <X className="w-4 h-4" />
          </button>
        </div>

        {confirmed ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
            <div className="w-14 h-14 rounded-full bg-green-500/15 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-green-400" />
            </div>
            <div>
              <p className="text-lg font-bold text-ui-text mb-1">Check-Out Processed</p>
              <p className="text-sm text-ui-text-2">Room {room.number} · {reservation?.guest_name ?? folio?.guest_name}</p>
            </div>
            {folio && folio.balance_due > 0 && (
              <div className="w-full bg-amber-500/10 border border-amber-500/25 rounded-xl p-4">
                <p className="text-xs text-amber-400 font-semibold mb-1">Outstanding Balance</p>
                <p className="text-2xl font-bold text-amber-300">${folio.balance_due.toLocaleString()}</p>
                <p className="text-xs text-ui-text-2 mt-1">Ensure payment is collected before guest departure</p>
              </div>
            )}
            {folio && folio.balance_due === 0 && (
              <div className="w-full bg-green-500/10 border border-green-500/25 rounded-xl p-4">
                <p className="text-sm font-medium text-green-400">Balance fully settled — ready for departure</p>
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={onClose}>Close</Button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Stay details */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-ui-elevated rounded-xl p-3">
                  <p className="text-[10px] text-ui-text-2 mb-1 uppercase tracking-wider">Check-In</p>
                  <p className="text-sm font-semibold text-ui-text">
                    {reservation ? fmtDateFull(reservation.check_in) : folio ? fmtDateFull(folio.check_in) : '—'}
                  </p>
                </div>
                <div className="bg-ui-elevated rounded-xl p-3">
                  <p className="text-[10px] text-ui-text-2 mb-1 uppercase tracking-wider">Check-Out</p>
                  <p className="text-sm font-semibold text-ui-text">
                    {reservation ? fmtDateFull(reservation.check_out) : folio ? fmtDateFull(folio.check_out) : '—'}
                  </p>
                </div>
                <div className="bg-ui-elevated rounded-xl p-3">
                  <p className="text-[10px] text-ui-text-2 mb-1 uppercase tracking-wider">Duration</p>
                  <p className="text-sm font-semibold text-ui-text">{nights} night{nights !== 1 ? 's' : ''}</p>
                  {reservation?.rate && (
                    <p className="text-[10px] text-ui-text-2 mt-0.5">${reservation.rate}/night</p>
                  )}
                </div>
              </div>

              {/* Folio */}
              {folio ? (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-semibold text-ui-text uppercase tracking-wider">Folio Charges</h3>
                    {hasDisputes && (
                      <div className="flex items-center gap-1 text-amber-400">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-medium">{folio.disputes.length} dispute{folio.disputes.length > 1 ? 's' : ''}</span>
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl border border-ui-border overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-ui-elevated">
                          <th className="text-left px-3 py-2 text-ui-text-2 font-medium">Category</th>
                          <th className="text-left px-3 py-2 text-ui-text-2 font-medium">Description</th>
                          <th className="text-right px-3 py-2 text-ui-text-2 font-medium">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {folio.line_items.map((item, i) => {
                          const dispute = folio.disputes.find(d => d.line_item_id === item.id)
                          return (
                            <tr key={item.id}
                              className={`border-t border-ui-border ${dispute ? 'bg-amber-500/5' : i % 2 === 0 ? '' : 'bg-ui-elevated/40'}`}>
                              <td className="px-3 py-2">
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium"
                                  style={{ backgroundColor: `${deptColor(item.dept)}20`, color: deptColor(item.dept) }}>
                                  {item.dept}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-ui-text-2">
                                {item.description}
                                {dispute && <span className="ml-1.5 text-[9px] text-amber-400 font-medium">⚠ Disputed</span>}
                              </td>
                              <td className="px-3 py-2 text-right font-medium text-ui-text">${item.amount.toLocaleString()}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {hasDisputes && (
                    <div className="mt-2 space-y-1.5">
                      {folio.disputes.map(d => (
                        <div key={d.id} className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-[11px] text-amber-300 font-medium">{d.reason}</p>
                            <p className="text-[10px] text-ui-text-2 mt-0.5">Dispute: ${d.amount} · <span className="capitalize">{d.status.replace('_', ' ')}</span></p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 rounded-xl border border-ui-border overflow-hidden">
                    <div className="flex justify-between items-center px-4 py-2.5 border-b border-ui-border/50">
                      <span className="text-xs text-ui-text-2">Total Charges</span>
                      <span className="text-sm font-medium text-ui-text">${folio.total_charges.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between items-center px-4 py-2.5 border-b border-ui-border/50 bg-green-500/5">
                      <span className="text-xs text-ui-text-2">Total Paid</span>
                      <span className="text-sm font-medium text-green-400">−${folio.total_paid.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between items-center px-4 py-3 bg-ui-elevated">
                      <span className="text-sm font-semibold text-ui-text">Balance Due</span>
                      <span className={`text-base font-bold ${folio.balance_due > 0 ? 'text-amber-400' : 'text-green-400'}`}>
                        ${folio.balance_due.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-ui-border p-6 text-center">
                  <p className="text-sm text-ui-text-2">No folio on record for this room.</p>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 p-4 border-t border-ui-border bg-ui-elevated/50">
              {error && <p className="text-xs text-red-400 flex-1">{error}</p>}
              <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
              <Button
                variant="primary"
                size="sm"
                icon={<LogOut className="w-3.5 h-3.5" />}
                onClick={async () => {
                  setSubmitting(true)
                  setError(null)
                  try {
                    const res = await fetch('/api/checkout', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        room_number: room.number,
                        reservation_id: reservation?.id ?? null,
                      }),
                    })
                    if (!res.ok) {
                      const data = await res.json().catch(() => ({}))
                      throw new Error(data.detail ?? `Server error ${res.status}`)
                    }
                    setConfirmed(true)
                    onSuccess()
                  } catch (err: any) {
                    setError(err.message ?? 'Checkout failed')
                  } finally {
                    setSubmitting(false)
                  }
                }}
              >
                {submitting ? 'Processing…' : 'Process Check Out'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ─── FrontDeskPage ─────────────────────────────────────────────────────────────

export function FrontDeskPage() {
  const [rooms, setRooms] = useState<Room[]>([])
  const [requests, setRequests] = useState<ServiceRequest[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [hkTasks, setHkTasks] = useState<HKTask[]>([])
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([])
  const [folios, setFolios] = useState<Folio[]>([])
  const [employees, setEmployees] = useState<Record<string, string>>({})
  const [shifts, setShifts] = useState<FDShift[]>([])
  const [loading, setLoading] = useState(true)
  const [floorFilter, setFloorFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null)
  const [checkInRoom, setCheckInRoom] = useState<Room | null>(null)
  const [complaints, setComplaints] = useState<Complaint[]>([])
  const [showResolvedComplaints, setShowResolvedComplaints] = useState(false)
  const [srTab, setSrTab] = useState<'open' | 'completed' | 'cancelled'>('open')
  const [srCategory, setSrCategory] = useState<string>('All')
  const [showSRForm, setShowSRForm] = useState(false)
  const [srForm, setSrForm] = useState({ room_number: '', guest_name: '', type: 'Housekeeping', subtype: 'New Towels', description: '', priority: 'Medium' })
  const [srSubmitting, setSrSubmitting] = useState(false)
  const [srError, setSrError] = useState('')
  // Work Order scheduling state
  const [woScheduleDate, setWoScheduleDate] = useState<Record<string, string>>({})
  const [woApprovingId, setWoApprovingId] = useState<string | null>(null)
  const [woConflict, setWoConflict] = useState<Record<string, { guest_name: string; check_in: string; check_out: string } | null>>({})
  const [woApprover, setWoApprover] = useState('E001')
  const [woExpandId, setWoExpandId] = useState<string | null>(null)

  // Auto-select first on-shift Front Desk employee as approver when shifts load
  useEffect(() => {
    const today = hotelWorldDateISO()
    const onShiftFD = shifts.filter(s => s.date === today && s.status === 'On Shift' && s.department === 'Front Desk')
    if (onShiftFD.length > 0 && !onShiftFD.some(s => s.employee_id === woApprover)) {
      setWoApprover(onShiftFD[0].employee_id)
    }
  }, [shifts])

  const fetchData = () => {
    Promise.all([
      fetch('/api/rooms').then(r => r.json()),
      fetch('/api/service-requests').then(r => r.json()),
      fetch('/api/reservations').then(r => r.json()).catch(() => ({ reservations: [] })),
      fetch('/api/housekeeping').then(r => r.json()).catch(() => ({})),
      fetch('/api/revenue/folios').then(r => r.json()).catch(() => ({ folios: [] })),
      fetch('/api/employees').then(r => r.json()).catch(() => ({ employees: [] })),
      fetch('/api/shifts').then(r => r.json()).catch(() => ({ shifts: [] })),
      fetch('/api/complaints').then(r => r.json()).catch(() => ({ complaints: [] })),
    ]).then(([roomData, srData, resData, hkData, folioData, empData, shiftsData, cmpData]) => {
      setRooms(roomData.rooms ?? [])
      setRequests(srData.service_requests ?? [])
      setComplaints(cmpData.complaints ?? [])
      setReservations(resData.reservations ?? [])
      const rawTasks = hkData.tasks?.tasks ?? hkData.tasks ?? []
      const rawWOs = hkData.work_orders?.work_orders ?? hkData.work_orders ?? []
      setHkTasks(Array.isArray(rawTasks) ? rawTasks : [])
      setWorkOrders(Array.isArray(rawWOs) ? rawWOs : [])
      setFolios(folioData.folios ?? [])
      const empMap: Record<string, string> = {}
      ;(empData.employees ?? []).forEach((e: { id: string; name: string }) => { empMap[e.id] = e.name })
      setEmployees(empMap)
      setShifts(shiftsData.shifts ?? [])
    }).catch(console.error).finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchData()
    const iv = setInterval(fetchData, 5000)
    return () => clearInterval(iv)
  }, [])

  const patchSR = async (id: string, status: string) => {
    await fetch(`/api/service-requests/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    fetchData()
  }

  const patchComplaint = async (id: string, status: string) => {
    await fetch(`/api/complaints/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    fetchData()
  }

  const scheduleAndApproveWO = async (woId: string, priority: string) => {
    const date = woScheduleDate[woId] || hotelDateStr(1)
    setWoApprovingId(woId)
    setWoConflict(prev => ({ ...prev, [woId]: null }))
    try {
      const res = await fetch(`/api/work-orders/${woId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'schedule_and_approve',
          scheduled_for: date,
          approved_by: woApprover,
          estimated_duration_days: woDuration(priority),
        }),
      })
      const data = await res.json()
      if (data.conflict?.has_conflict) {
        setWoConflict(prev => ({ ...prev, [woId]: data.conflict }))
      } else {
        setWoExpandId(null)
      }
      fetchData()
    } finally {
      setWoApprovingId(null)
    }
  }

  const submitSR = async () => {
    if (!srForm.room_number.trim()) { setSrError('Room number is required.'); return }
    if (!srForm.description.trim()) { setSrError('Description is required.'); return }
    setSrSubmitting(true); setSrError('')
    try {
      const desc = srForm.subtype && srForm.subtype !== 'Other'
        ? `${srForm.subtype}${srForm.description ? ': ' + srForm.description : ''}`
        : srForm.description
      const res = await fetch('/api/service-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room_number: srForm.room_number, guest_name: srForm.guest_name || '—', type: srForm.type, description: desc, priority: srForm.priority }),
      })
      if (!res.ok) throw new Error(await res.text())
      setShowSRForm(false)
      setSrForm({ room_number: '', guest_name: '', type: 'Housekeeping', subtype: 'New Towels', description: '', priority: 'Medium' })
      fetchData()
    } catch (e: unknown) {
      setSrError(e instanceof Error ? e.message : 'Failed to submit.')
    } finally {
      setSrSubmitting(false)
    }
  }

  const hwDate = hotelWorldDateISO()

  const reservedRooms = new Set(
    reservations
      .filter(r => r.status === 'Confirmed' && r.room_number && r.check_in <= hwDate)
      .map(r => r.room_number as string)
  )

  const ressByRoom: Record<string, Reservation> = {}
  for (const r of reservations) {
    if (r.status === 'Checked In' && r.room_number) ressByRoom[r.room_number] = r
  }

  const confirmedResByRoom: Record<string, Reservation> = {}
  for (const r of reservations) {
    if (r.status === 'Confirmed' && r.room_number) confirmedResByRoom[r.room_number] = r
  }

  const foliosByRoom: Record<string, Folio> = {}
  for (const f of folios) {
    if (!f.room_number) continue
    const existing = foliosByRoom[f.room_number]
    if (!existing) { foliosByRoom[f.room_number] = f; continue }
    // Prefer open over settled; among same status, prefer more line items
    const fIsOpen = f.status === 'open'
    const eIsOpen = existing.status === 'open'
    if (fIsOpen && !eIsOpen) { foliosByRoom[f.room_number] = f; continue }
    if (!fIsOpen && eIsOpen) continue
    if ((f.line_items?.length ?? 0) > (existing.line_items?.length ?? 0)) foliosByRoom[f.room_number] = f
  }

  const tasksByRoom: Record<string, HKTask> = {}
  for (const t of hkTasks) {
    if (t.room_number && !tasksByRoom[t.room_number]) tasksByRoom[t.room_number] = t
  }

  const woByRoom: Record<string, WorkOrder> = {}
  for (const wo of workOrders) {
    if (wo.room_number && !woByRoom[wo.room_number]) woByRoom[wo.room_number] = wo
  }

  const filteredRooms = rooms.filter(r =>
    (floorFilter === 'all' || String(r.floor) === floorFilter) &&
    (statusFilter === 'all' || r.status === statusFilter)
  )

  const floors = [...new Set(rooms.map(r => String(r.floor)))].sort()
  const statuses = ['Clean', 'Occupied', 'Dirty', 'In Progress', 'Maintenance', 'Blocked']
  const openRequests = requests.filter(r => r.status === 'Open' || r.status === 'In Progress' || r.status === 'On Hold')

  const selectedRes = selectedRoom ? ressByRoom[selectedRoom.number] ?? null : null
  const selectedFolio = selectedRoom ? foliosByRoom[selectedRoom.number] ?? null : null

  if (loading) return (
    <div className="flex-1 flex items-center justify-center">
      <Spinner size="lg" label="Loading front desk data…" />
    </div>
  )

  return (
    <>
      {/* Checkout modal */}
      {selectedRoom && (
        <CheckoutModal
          room={selectedRoom}
          reservation={selectedRes}
          folio={selectedFolio}
          onClose={() => setSelectedRoom(null)}
          onSuccess={() => { setSelectedRoom(null); setTimeout(fetchData, 500) }}
        />
      )}

      {/* Check-in modal */}
      {checkInRoom && (
        <CheckInModal
          room={checkInRoom}
          onClose={() => setCheckInRoom(null)}
          onSuccess={() => { setTimeout(fetchData, 500) }}
        />
      )}

      <div className="flex-1 min-h-0 relative overflow-hidden">
      <div className="absolute inset-0 overflow-y-auto">
      <PageHeader
        title="Front Desk & Room Management"
        subtitle={`${rooms.length} total rooms · ${openRequests.length} open service requests`}
        actions={
          <Button variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchData}>
            Refresh
          </Button>
        }
      />

      <div className="px-6 pt-5 pb-6 space-y-6">
        {/* Room Grid */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-ui-text">Live Room Status Board</h2>
              <p className="text-[11px] text-ui-text-2 mt-0.5">
                Click <span className="text-green-400">vacant</span> rooms to check in · Click <span className="text-blue-400">occupied</span> rooms to view charges
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={floorFilter}
                onChange={e => setFloorFilter(e.target.value)}
                className="text-xs border border-ui-border rounded-lg px-2 py-1.5 bg-ui-surface text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent"
              >
                <option value="all">All Floors</option>
                {floors.map(f => <option key={f} value={f}>Floor {f}</option>)}
              </select>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="text-xs border border-ui-border rounded-lg px-2 py-1.5 bg-ui-surface text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent"
              >
                <option value="all">All Status</option>
                {statuses.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>

          {/* Status legend */}
          <div className="flex flex-wrap gap-3 mb-5">
            {statuses.map(s => (
              <div key={s} className="flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: roomBorderColor(s) }} />
                <span className="text-xs text-ui-text-2">{s}</span>
                <span className="text-xs font-medium text-ui-text">{rooms.filter(r => r.status === s).length}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-9 gap-6">
            {filteredRooms.map(room => {
              const label = getOccupancyLabel(room, reservedRooms)
              const reason = getHoverReason(room, tasksByRoom, woByRoom)
              const res = ressByRoom[room.number]
              const confirmedRes = confirmedResByRoom[room.number]
              const isOccupied = room.status === 'Occupied'
              const isVacant = room.status === 'Clean' && !reservedRooms.has(room.number)
              const isClickable = isOccupied || isVacant

              return (
                <div
                  key={room.number}
                  className={`group relative overflow-hidden rounded-xl border-2 bg-ui-elevated transition-all
                    ${isClickable ? 'cursor-pointer hover:scale-[1.03] hover:shadow-lg' : 'hover:brightness-95 dark:hover:brightness-110 cursor-default'}`}
                  style={{ borderColor: roomBorderColor(room.status), aspectRatio: '4/3' }}
                  onClick={() => {
                    if (isOccupied) setSelectedRoom(room)
                    else if (isVacant) setCheckInRoom(room)
                  }}
                  title={isVacant ? `Room ${room.number} — click to check in` : isOccupied ? `Room ${room.number} — click to view charges` : undefined}
                >
                  <BedWatermark />

                  {/* Vacant hover: "Check In" */}
                  {isVacant && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-green-600/80 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-2">
                      <div className="text-center">
                        <UserPlus className="w-4 h-4 text-white mx-auto mb-1" />
                        <p className="text-[9px] text-white font-semibold">Check In</p>
                      </div>
                    </div>
                  )}

                  {/* Occupied hover: "View Charges / Check Out" */}
                  {isOccupied && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-blue-600/80 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-2">
                      <div className="text-center">
                        <LogOut className="w-4 h-4 text-white mx-auto mb-1" />
                        <p className="text-[9px] text-white font-semibold">View Charges</p>
                        <p className="text-[8px] text-blue-200">Check Out</p>
                      </div>
                    </div>
                  )}

                  {/* Non-interactive hover reason */}
                  {!isClickable && reason && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-2">
                      <p className="text-[9px] text-white text-center leading-snug whitespace-pre-line">{reason}</p>
                    </div>
                  )}

                  <div className="relative z-10 flex flex-col h-full p-2">
                    <div className="text-base font-bold text-ui-text leading-none tracking-tight">{room.number}</div>
                    <div className="text-[10px] text-ui-text-2 mt-0.5 truncate">{room.type}</div>
                    <div className="flex-1" />
                    <div className="flex flex-col gap-0.5">
                      {/* Check-in/out dates for occupied rooms */}
                      {isOccupied && res && (
                        <div className="text-[8px] text-blue-400/80 leading-none mb-0.5 font-medium">
                          {fmtDate(res.check_in)} → {fmtDate(res.check_out)}
                        </div>
                      )}
                      {/* Check-in time for occupied rooms */}
                      {isOccupied && (room.check_in_time) && (
                        <div className="text-[8px] text-emerald-400/80 leading-none mb-0.5 flex items-center gap-0.5">
                          <span className="text-[7px]">↓</span>{room.check_in_time}
                        </div>
                      )}
                      {/* WI / Bk badge for occupied rooms */}
                      {isOccupied && (res?.booking_type ?? room.booking_type) && (
                        <div className={`self-start text-[8px] font-bold leading-none px-1 py-0.5 rounded mb-0.5 ${
                          (res?.booking_type ?? room.booking_type) === 'walk_in'
                            ? 'bg-green-500/15 text-green-400 border border-green-500/25'
                            : 'bg-blue-500/15 text-blue-400 border border-blue-500/25'
                        }`}>
                          {(res?.booking_type ?? room.booking_type) === 'walk_in' ? 'WI' : 'Bk'}
                        </div>
                      )}
                      {/* Block period + rate + WI/Bk for blocked rooms */}
                      {room.status === 'Blocked' && room.blocked_since && (
                        <>
                          <div className="text-[8px] text-violet-400/80 leading-none mb-0.5 font-medium">
                            {fmtDate(room.blocked_since)} → {fmtDate(room.blocked_until ?? '')}
                          </div>
                          {room.block_daily_rate && (
                            <div className="text-[8px] text-amber-400/80 leading-none mb-0.5">
                              ${room.block_daily_rate}/night
                            </div>
                          )}
                          {room.block_source && (
                            <div className={`self-start text-[8px] font-bold leading-none px-1 py-0.5 rounded mb-0.5 ${
                              room.block_source === 'walk_in'
                                ? 'bg-green-500/15 text-green-400 border border-green-500/25'
                                : 'bg-blue-500/15 text-blue-400 border border-blue-500/25'
                            }`}>
                              {room.block_source === 'walk_in' ? 'WI' : 'Bk'}
                            </div>
                          )}
                        </>
                      )}
                      {/* Check-in/out dates for confirmed reservations (today = Reserved, future = upcoming) */}
                      {confirmedRes && (label === 'Reserved' || label === 'Vacant') && (
                        <div className="text-[8px] text-amber-400/80 leading-none mb-0.5 font-medium">
                          {fmtDate(confirmedRes.check_in)} → {fmtDate(confirmedRes.check_out)}
                        </div>
                      )}
                      {label && (
                        <div className="text-[9px] font-bold tracking-widest uppercase leading-none mb-0.5" style={{ color: LABEL_COLORS[label] }}>
                          {label}
                        </div>
                      )}
                      <StatusBadge label={room.status} variant={roomStatusVariant(room.status)} />
                      {room.current_guest && (
                        <div className="text-[10px] text-ui-text-2 truncate leading-tight">
                          {room.current_guest.split(' ').slice(0, 2).join(' ')}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
            {filteredRooms.length === 0 && (
              <div className="col-span-full text-center py-8 text-ui-text-2 text-sm">
                No rooms match the selected filters.
              </div>
            )}
          </div>
        </div>

        {/* Service Requests */}
        {(() => {
          const allOpen      = requests.filter(r => r.status === 'Open' || r.status === 'In Progress' || r.status === 'On Hold')
          const allCompleted = requests.filter(r => r.status === 'Completed')
          const allCancelled = requests.filter(r => r.status === 'Cancelled')
          const tabList = allOpen.length + allCompleted.length + allCancelled.length

          const SR_CATEGORIES = ['All', 'Housekeeping', 'Guest Services', 'Maintenance']
          const baseItems = srTab === 'open' ? allOpen : srTab === 'completed' ? allCompleted : allCancelled
          const tabItems = srCategory === 'All' ? baseItems : baseItems.filter(r => r.type === srCategory)

          const slaLabel = (req: ServiceRequest) => {
            if (req.status === 'On Hold') return null
            if (!req.created_at || !req.sla_minutes) return null
            const created = toUtcDate(req.created_at).getTime()
            const deadline = created + req.sla_minutes * 60 * 1000
            const hwNow = hotelWorldNowMs()
            const diffMin = (deadline - hwNow) / 60000
            const warnThreshold = Math.max(30, req.sla_minutes * 0.1)
            if (req.status === 'Open' || req.status === 'In Progress') {
              if (diffMin < 0) return { text: `Overdue ${fmtDuration(diffMin)}`, color: 'text-red-400' }
              if (diffMin <= warnThreshold) return { text: `Due in ${fmtDuration(diffMin)}`, color: 'text-amber-400' }
              return { text: `SLA ${fmtDuration(req.sla_minutes)}`, color: 'text-ui-text-2' }
            }
            return { text: `SLA ${fmtDuration(req.sla_minutes)}`, color: 'text-ui-text-2' }
          }

          return (
            <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
              {/* Header */}
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-ui-text">
                  Service Requests <span className="ml-2 text-xs font-normal text-ui-text-2">({tabList} total)</span>
                </h2>
                <button
                  onClick={() => { setShowSRForm(true); setSrError('') }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-medium hover:bg-emerald-500/20 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> New Request
                </button>
              </div>

              {/* Tabs + Category filter */}
              <div className="flex items-center gap-2 mb-4">
                {/* Status tabs */}
                <div className="flex flex-1 border border-ui-border rounded-lg overflow-hidden">
                  {([
                    { key: 'open',      label: 'Open',      count: allOpen.length,
                      active: 'bg-amber-500/10 text-amber-400 border-r border-amber-500/20',
                      idle:   'text-ui-text-2 hover:text-ui-text hover:bg-ui-hover border-r border-ui-border' },
                    { key: 'completed', label: 'Completed',  count: allCompleted.length,
                      active: 'bg-emerald-500/10 text-emerald-400 border-r border-emerald-500/20',
                      idle:   'text-ui-text-2 hover:text-ui-text hover:bg-ui-hover border-r border-ui-border' },
                    { key: 'cancelled', label: 'Cancelled',  count: allCancelled.length,
                      active: 'bg-ui-elevated text-ui-text',
                      idle:   'text-ui-text-2 hover:text-ui-text hover:bg-ui-hover' },
                  ] as const).map(t => (
                    <button key={t.key} onClick={() => setSrTab(t.key)}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors last:border-r-0 ${srTab === t.key ? t.active : t.idle}`}>
                      {t.label}
                      <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${srTab === t.key ? 'bg-white/10' : 'bg-ui-elevated text-ui-text-2'}`}>{t.count}</span>
                    </button>
                  ))}
                </div>

                {/* Category dropdown */}
                <div className="relative shrink-0">
                  <select
                    value={srCategory}
                    onChange={e => setSrCategory(e.target.value)}
                    className="appearance-none pl-3 pr-7 py-2 rounded-lg border border-ui-border bg-ui-elevated text-xs text-ui-text font-medium cursor-pointer hover:border-ui-border-hover focus:outline-none focus:ring-1 focus:ring-blue-500/40 transition-colors"
                  >
                    {SR_CATEGORIES.map(c => (
                      <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-ui-text-2" />
                </div>
              </div>

              {/* Request list */}
              <div className={srTab === 'open' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3' : 'space-y-2'}>
                {tabItems.length === 0 && (
                  <p className="text-sm text-ui-text-2 py-6 text-center col-span-full">
                    No {srTab} {srCategory !== 'All' ? srCategory.toLowerCase() : ''} requests.
                  </p>
                )}
                {(() => {
                  const renderTile = (req: ServiceRequest) => {
                    const isAutoMaint = req.description.startsWith('[Auto]')
                    const isOnHold = req.status === 'On Hold'
                    const sla = slaLabel(req)
                    const isActive = req.status === 'Open' || req.status === 'In Progress'
                    const isOverdue  = isActive && sla?.color === 'text-red-400'
                    const isWarning  = isActive && sla?.color === 'text-amber-400'
                    const tileClass = isOnHold
                      ? 'border-purple-500/30 bg-purple-500/5'
                      : isOverdue
                        ? 'border-red-500/30 bg-red-500/5'
                        : isWarning
                          ? 'border-amber-400/30 bg-amber-500/5'
                          : isAutoMaint
                            ? 'border-amber-500/30 bg-amber-500/5'
                            : 'border-ui-border'
                    const statusVariant = req.status === 'In Progress' ? 'purple'
                      : req.status === 'On Hold' ? 'neutral'
                      : req.status === 'Completed' ? 'success'
                      : req.status === 'Cancelled' ? 'neutral'
                      : 'warning'
                    return (
                      <div key={req.id} className={`rounded-lg border transition-colors ${tileClass}`}>
                        <div className="flex items-start gap-3 p-3">
                          {isAutoMaint && (
                            <div className="w-7 h-7 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0 mt-0.5">
                              <Wrench className="w-3.5 h-3.5 text-amber-400" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold text-ui-text-2">{req.id}</span>
                              <span className="text-xs text-ui-text-2">· Room {req.room_number}</span>
                              {!isAutoMaint && <span className="text-xs text-ui-text-2">· {req.guest_name}</span>}
                            </div>
                            <p className="text-sm text-ui-text mt-0.5 leading-snug">
                              {isAutoMaint ? req.description.replace('[Auto] ', '') : req.description}
                            </p>
                            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                              <StatusBadge label={req.type} variant="info" />
                              <StatusBadge label={req.priority} variant={priorityVariant(req.priority)} />
                              <StatusBadge label={req.status} variant={statusVariant} />
                              {sla && <span className={`text-[10px] font-medium ${sla.color}`}>{sla.text}</span>}
                            </div>
                            <div className="flex items-center gap-3 mt-1.5 flex-wrap text-[10px] text-ui-text-2">
                              <span>Created {fmtHotelDateTime(req.created_at)}</span>
                              {req.assigned_to && employees[req.assigned_to] && (
                                isOnHold
                                  ? <span className="text-purple-400 font-medium">Waiting for {employees[req.assigned_to]}'s shift</span>
                                  : <span className="text-blue-400 font-medium">→ {employees[req.assigned_to]}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        {isOnHold ? (
                          <div className="flex gap-2 px-3 pb-3 border-t border-ui-border/40 pt-2">
                            <button onClick={() => patchSR(req.id, 'Cancelled')}
                              className="px-2.5 py-1 rounded-md border border-red-500/30 bg-red-500/5 text-[11px] font-medium text-red-400 hover:bg-red-500/10 transition-colors">
                              Cancel
                            </button>
                          </div>
                        ) : isActive && (
                          <div className="flex gap-2 px-3 pb-3 border-t border-ui-border/40 pt-2">
                            {req.status === 'Open' && req.type === 'Maintenance' && (
                              <button onClick={() => patchSR(req.id, 'In Progress')}
                                className="px-2.5 py-1 rounded-md border border-ui-border bg-ui-elevated text-[11px] font-medium text-ui-text-2 hover:text-ui-text hover:bg-ui-hover transition-colors">
                                Start
                              </button>
                            )}
                            <button onClick={() => patchSR(req.id, 'Completed')}
                              className="px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20 transition-colors">
                              Complete
                            </button>
                            <button onClick={() => patchSR(req.id, 'Cancelled')}
                              className="px-2.5 py-1 rounded-md border border-red-500/30 bg-red-500/5 text-[11px] font-medium text-red-400 hover:bg-red-500/10 transition-colors">
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  }

                  if (srTab !== 'completed') {
                    return tabItems.map(req => renderTile(req))
                  }

                  // Completed tab: group by type, sort each group by created_at descending
                  const categoryOrder = ['Housekeeping', 'Guest Services', 'Maintenance']
                  const grouped: Record<string, ServiceRequest[]> = {}
                  for (const req of tabItems) {
                    if (!grouped[req.type]) grouped[req.type] = []
                    grouped[req.type].push(req)
                  }
                  const byDate = (a: ServiceRequest, b: ServiceRequest) =>
                    new Date(b.created_at).getTime() - new Date(a.created_at).getTime()

                  return categoryOrder
                    .filter(cat => grouped[cat]?.length)
                    .map(cat => (
                      <div key={cat}>
                        <div className="flex items-center gap-2 mb-2 mt-3 first:mt-0">
                          <span className="text-[11px] font-semibold text-ui-text-2 uppercase tracking-wide">{cat}</span>
                          <span className="text-[10px] text-ui-text-2 bg-ui-elevated px-1.5 py-0.5 rounded-full">{grouped[cat].length}</span>
                          <div className="flex-1 h-px bg-ui-border" />
                        </div>
                        <div className="space-y-2">
                          {grouped[cat].sort(byDate).map(req => renderTile(req))}
                        </div>
                      </div>
                    ))
                })()}
              </div>
            </div>
          )
        })()}

        {/* ── Maintenance Work Orders ─────────────────────────────────────────── */}
        {(() => {
          const onShiftFD = shifts
            .filter(s => s.date === hwDate && s.status === 'On Shift' && s.department === 'Front Desk')
            .map(s => ({ id: s.employee_id, name: s.employee_name }))
          const FD_APPROVERS = onShiftFD.length > 0 ? onShiftFD : shifts
            .filter(s => s.department === 'Front Desk')
            .map(s => ({ id: s.employee_id, name: s.employee_name }))
            .filter((a, i, arr) => arr.findIndex(x => x.id === a.id) === i)
          const openWOs = workOrders.filter(w => w.status === 'Open')
          const scheduledWOs = workOrders.filter(w => w.status === 'Scheduled' && w.approval_status === 'Approved')

          const WO_PRIORITY_COLOR: Record<string, string> = {
            Critical: 'text-red-400 bg-red-400/10 border-red-400/30',
            High:     'text-orange-400 bg-orange-400/10 border-orange-400/30',
            Medium:   'text-amber-400 bg-amber-400/10 border-amber-400/30',
            Low:      'text-blue-400 bg-blue-400/10 border-blue-400/30',
          }

          return (
            <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-orange-400" />
                  Maintenance Work Orders
                  {openWOs.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-orange-400/15 text-orange-400">{openWOs.length} awaiting scheduling</span>
                  )}
                </h2>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-ui-text-2">On-shift FD agent:</span>
                  <select
                    value={woApprover}
                    onChange={e => setWoApprover(e.target.value)}
                    className="text-xs bg-ui-elevated border border-ui-border rounded-md px-2 py-1 text-ui-text focus:outline-none"
                  >
                    {FD_APPROVERS.map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Open WOs — awaiting Front Desk scheduling */}
              {openWOs.length === 0 && scheduledWOs.length === 0 ? (
                <p className="text-sm text-ui-text-2 py-4 text-center">No active maintenance work orders.</p>
              ) : (
                <div className="space-y-4">
                  {openWOs.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-amber-500 uppercase tracking-wide mb-2">Awaiting Scheduling</p>
                      <div className="space-y-2">
                        {openWOs.map(wo => {
                          const dur = woDuration(wo.priority)
                          const schedDate = woScheduleDate[wo.id] || hotelDateStr(1)
                          const endDate = new Date(new Date(schedDate + 'T00:00:00Z').getTime() + dur * 86400000).toISOString().slice(0, 10)
                          const isExpanded = woExpandId === wo.id
                          const conflict = woConflict[wo.id]

                          return (
                            <div key={wo.id} className="rounded-lg border border-ui-border overflow-hidden">
                              {/* WO summary row */}
                              <div
                                className="flex items-start gap-3 p-3 cursor-pointer hover:bg-ui-hover transition-colors"
                                onClick={() => setWoExpandId(isExpanded ? null : wo.id)}
                              >
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap mb-1">
                                    <span className="text-xs font-mono font-semibold text-ui-text">{wo.id}</span>
                                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${WO_PRIORITY_COLOR[wo.priority] ?? 'text-ui-text-2 bg-ui-elevated border-ui-border'}`}>{wo.priority}</span>
                                    <span className="text-[10px] bg-ui-elevated border border-ui-border text-ui-text-2 px-2 py-0.5 rounded">{wo.category}</span>
                                    {wo.room_number && <span className="text-xs font-medium text-ui-text">Room {wo.room_number}</span>}
                                  </div>
                                  <p className="text-xs text-ui-text leading-relaxed line-clamp-2">{wo.description}</p>
                                  {wo.reported_by_name && <p className="text-[10px] text-ui-text-2 mt-1">Reported by: {wo.reported_by_name}</p>}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[10px] text-amber-400 font-medium">{dur}d block</span>
                                  <ChevronDown className={`w-4 h-4 text-ui-text-2 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                                </div>
                              </div>

                              {/* Schedule + Approve form (expanded) */}
                              {isExpanded && (
                                <div className="border-t border-ui-border bg-ui-elevated p-3 space-y-3">
                                  <div className="flex items-center gap-3 flex-wrap">
                                    <div className="flex items-center gap-2">
                                      <Calendar className="w-3.5 h-3.5 text-ui-text-2 shrink-0" />
                                      <span className="text-xs text-ui-text-2">Maintenance start:</span>
                                      <input
                                        type="date"
                                        min={hotelDateStr(1)}
                                        max={hotelDateStr(30)}
                                        value={schedDate}
                                        onChange={e => {
                                          setWoScheduleDate(prev => ({ ...prev, [wo.id]: e.target.value }))
                                          setWoConflict(prev => ({ ...prev, [wo.id]: null }))
                                        }}
                                        className="text-xs bg-ui-surface border border-ui-border rounded px-2 py-1 text-ui-text focus:outline-none focus:border-ui-accent"
                                      />
                                    </div>
                                    <div className="text-xs text-ui-text-2">
                                      → <span className="text-ui-text font-medium">{endDate}</span>
                                      <span className="ml-1 text-ui-text-2">({dur} day{dur !== 1 ? 's' : ''})</span>
                                    </div>
                                  </div>

                                  {/* Conflict warning */}
                                  {conflict && (
                                    <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30">
                                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                                      <div className="text-xs">
                                        <p className="font-semibold text-amber-400">Booking conflict on {schedDate}</p>
                                        <p className="text-amber-500/80">{conflict.guest_name} is staying {conflict.check_in?.slice(0,10)} → {conflict.check_out?.slice(0,10)}</p>
                                        <p className="text-amber-500/80 mt-0.5">Pick a different date or the guest must be relocated first.</p>
                                      </div>
                                    </div>
                                  )}

                                  <div className="flex items-center gap-2">
                                    <button
                                      onClick={() => scheduleAndApproveWO(wo.id, wo.priority)}
                                      disabled={woApprovingId === wo.id}
                                      className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-400 hover:bg-orange-500/25 disabled:opacity-50 transition-colors"
                                    >
                                      <Wrench className="w-3.5 h-3.5" />
                                      {woApprovingId === wo.id ? 'Scheduling…' : 'Approve & Block Room'}
                                    </button>
                                    <button
                                      onClick={() => setWoExpandId(null)}
                                      className="text-xs text-ui-text-2 hover:text-ui-text px-2 py-1 transition-colors"
                                    >
                                      Cancel
                                    </button>
                                    <span className="ml-auto text-[10px] text-ui-text-2">
                                      Approved by: {FD_APPROVERS.find(a => a.id === woApprover)?.name ?? woApprover}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Recently scheduled & approved WOs */}
                  {scheduledWOs.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-emerald-500 uppercase tracking-wide mb-2">Scheduled & Approved</p>
                      <div className="space-y-2">
                        {scheduledWOs.slice(0, 5).map(wo => (
                          <div key={wo.id} className="flex items-center gap-3 p-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-mono text-ui-text">{wo.id}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 rounded border ${WO_PRIORITY_COLOR[wo.priority] ?? ''}`}>{wo.priority}</span>
                                {wo.room_number && <span className="text-xs text-ui-text-2">Room {wo.room_number}</span>}
                                <span className="text-xs text-ui-text-2">{wo.category}</span>
                              </div>
                              <p className="text-[10px] text-ui-text-2 mt-0.5 line-clamp-1">{wo.description}</p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs font-medium text-emerald-400">{wo.scheduled_for?.slice(0,10)} → {wo.estimated_end_date?.slice(0,10)}</p>
                              {wo.approver_name && <p className="text-[10px] text-ui-text-2">By {wo.approver_name}</p>}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })()}

        {/* Complaints */}
        {(() => {
          const PRIORITY_COLOR: Record<string, string> = {
            Critical: 'text-red-400 bg-red-400/10 border-red-400/30',
            High:     'text-orange-400 bg-orange-400/10 border-orange-400/30',
            Medium:   'text-amber-400 bg-amber-400/10 border-amber-400/30',
            Low:      'text-blue-400 bg-blue-400/10 border-blue-400/30',
          }
          const STATUS_COLOR: Record<string, string> = {
            Open:      'text-red-400',
            Escalated: 'text-orange-400',
            'In Progress': 'text-amber-400',
            Resolved:  'text-emerald-400',
            Closed:    'text-ui-text-2',
          }
          const open = complaints.filter(c => !['Resolved','Closed'].includes(c.status))
          const resolved = complaints.filter(c => ['Resolved','Closed'].includes(c.status))
          const shown = showResolvedComplaints ? complaints : open

          return (
            <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400" />
                  Guest Complaints
                  {open.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-red-400/15 text-red-400">{open.length} open</span>
                  )}
                </h2>
                {resolved.length > 0 && (
                  <button
                    onClick={() => setShowResolvedComplaints(v => !v)}
                    className="text-xs text-ui-text-2 hover:text-ui-text transition-colors"
                  >
                    {showResolvedComplaints ? 'Hide resolved' : `Show ${resolved.length} resolved`}
                  </button>
                )}
              </div>

              {shown.length === 0 ? (
                <div className="flex items-center justify-center py-8 text-ui-text-2 text-sm">
                  <CheckCircle2 className="w-4 h-4 mr-2 text-emerald-400" />
                  No open complaints
                </div>
              ) : (
                <div className="space-y-3">
                  {shown.map(c => (
                    <div key={c.id} className="flex items-start gap-3 p-3 rounded-lg bg-ui-elevated border border-ui-border">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${PRIORITY_COLOR[c.priority] ?? 'text-ui-text-2 bg-ui-elevated border-ui-border'}`}>
                            {c.priority}
                          </span>
                          <span className={`text-xs font-medium ${STATUS_COLOR[c.status] ?? 'text-ui-text-2'}`}>{c.status}</span>
                          <span className="text-xs text-ui-text-2">Room {c.room_number} · {c.category}</span>
                        </div>
                        <p className="text-xs text-ui-text-2 font-medium">{c.guest_name}</p>
                        <p className="text-xs text-ui-text mt-1 leading-relaxed">{c.description}</p>
                        <p className="text-[10px] text-ui-text-2 mt-1.5">
                          Filed {c.created_at ? new Date(c.created_at).toLocaleDateString() : '—'}
                          {c.resolved_at ? ` · Resolved ${new Date(c.resolved_at).toLocaleDateString()}` : ''}
                        </p>
                      </div>
                      {!['Resolved','Closed'].includes(c.status) && (
                        <div className="flex flex-col gap-1.5 shrink-0">
                          {c.status === 'Open' && (
                            <button
                              onClick={() => patchComplaint(c.id, 'In Progress')}
                              className="text-[10px] px-2 py-1 rounded bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                            >
                              In Progress
                            </button>
                          )}
                          <button
                            onClick={() => patchComplaint(c.id, 'Resolved')}
                            className="text-[10px] px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })()}
      </div>
      </div>
      </div>

      {/* New Service Request Modal */}
      {showSRForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={e => { if (e.target === e.currentTarget) setShowSRForm(false) }}>
          <div className="bg-ui-surface border border-ui-border rounded-2xl shadow-2xl w-full max-w-lg">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-ui-border">
              <div>
                <h3 className="text-base font-semibold text-ui-text">New Service Request</h3>
                <p className="text-xs text-ui-text-2 mt-0.5">Log a guest or maintenance request</p>
              </div>
              <button onClick={() => setShowSRForm(false)} className="p-1.5 rounded-lg hover:bg-ui-hover transition-colors text-ui-text-2 hover:text-ui-text">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="px-6 py-5 space-y-4">
              {/* Room + Guest row */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ui-text-2 mb-1.5">Room Number <span className="text-red-400">*</span></label>
                  <input
                    type="text" placeholder="e.g. 201"
                    value={srForm.room_number}
                    onChange={e => setSrForm(f => ({ ...f, room_number: e.target.value }))}
                    list="sr-room-list"
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-elevated text-sm text-ui-text placeholder-ui-text-2/50 focus:outline-none focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/20"
                  />
                  <datalist id="sr-room-list">
                    {rooms.map(r => <option key={r.number} value={r.number}>{r.number} · {r.type}{r.current_guest ? ` (${r.current_guest})` : ''}</option>)}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ui-text-2 mb-1.5">Guest Name</label>
                  <input
                    type="text" placeholder="Guest or staff name"
                    value={srForm.guest_name}
                    onChange={e => setSrForm(f => ({ ...f, guest_name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-elevated text-sm text-ui-text placeholder-ui-text-2/50 focus:outline-none focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              {/* Type */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">Request Type</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Housekeeping', 'Maintenance', 'Guest Services'] as const).map(t => (
                    <button key={t}
                      onClick={() => setSrForm(f => ({ ...f, type: t, subtype: t === 'Housekeeping' ? 'New Towels' : t === 'Maintenance' ? 'HVAC' : 'Concierge' }))}
                      className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${srForm.type === t ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-400' : 'border-ui-border bg-ui-elevated text-ui-text-2 hover:border-ui-border-hover hover:text-ui-text'}`}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Subtype */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                  {srForm.type === 'Housekeeping' ? 'Service' : srForm.type === 'Maintenance' ? 'Issue Category' : 'Request Category'}
                </label>
                <div className="relative">
                  <select
                    value={srForm.subtype}
                    onChange={e => setSrForm(f => ({ ...f, subtype: e.target.value }))}
                    className="w-full appearance-none px-3 py-2 pr-8 rounded-lg border border-ui-border bg-ui-elevated text-sm text-ui-text focus:outline-none focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/20"
                  >
                    {srForm.type === 'Housekeeping' && <>
                      <option>New Towels</option>
                      <option>Toiletries Restock</option>
                      <option>Minibar Refill</option>
                      <option>Laundry Pickup</option>
                      <option>Room Cleaning</option>
                      <option>Turndown Service</option>
                      <option>Extra Pillows / Blankets</option>
                      <option>Other</option>
                    </>}
                    {srForm.type === 'Maintenance' && <>
                      <option>HVAC</option>
                      <option>Plumbing</option>
                      <option>Electrical</option>
                      <option>Furniture</option>
                      <option>TV / Electronics</option>
                      <option>Door / Lock</option>
                      <option>General</option>
                      <option>Other</option>
                    </>}
                    {srForm.type === 'Guest Services' && <>
                      <option>Concierge</option>
                      <option>Wake-Up Call</option>
                      <option>Transportation</option>
                      <option>Restaurant Reservation</option>
                      <option>Luggage Assistance</option>
                      <option>Room Move Request</option>
                      <option>Early Check-In</option>
                      <option>Late Check-Out</option>
                      <option>Other</option>
                    </>}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-ui-text-2 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">
                  Additional Details {srForm.subtype === 'Other' && <span className="text-red-400">*</span>}
                </label>
                <textarea
                  rows={3}
                  placeholder={srForm.subtype === 'Other' ? 'Describe the request…' : 'Optional notes or context…'}
                  value={srForm.description}
                  onChange={e => setSrForm(f => ({ ...f, description: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-elevated text-sm text-ui-text placeholder-ui-text-2/50 focus:outline-none focus:border-emerald-500/60 focus:ring-1 focus:ring-emerald-500/20 resize-none"
                />
              </div>

              {/* Priority */}
              <div>
                <label className="block text-xs font-medium text-ui-text-2 mb-1.5">Priority</label>
                <div className="flex gap-2">
                  {(['Low', 'Medium', 'High'] as const).map(p => (
                    <button key={p}
                      onClick={() => setSrForm(f => ({ ...f, priority: p }))}
                      className={`flex-1 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${srForm.priority === p
                        ? p === 'High' ? 'border-red-500/60 bg-red-500/10 text-red-400'
                          : p === 'Medium' ? 'border-amber-500/60 bg-amber-500/10 text-amber-400'
                          : 'border-blue-500/60 bg-blue-500/10 text-blue-400'
                        : 'border-ui-border bg-ui-elevated text-ui-text-2 hover:border-ui-border-hover hover:text-ui-text'}`}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {srError && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{srError}</p>}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-ui-border">
              <button onClick={() => setShowSRForm(false)} className="px-4 py-2 rounded-lg border border-ui-border text-sm text-ui-text-2 hover:text-ui-text hover:bg-ui-hover transition-colors">
                Cancel
              </button>
              <button
                onClick={submitSR}
                disabled={srSubmitting}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center gap-2"
              >
                {srSubmitting ? <><span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block" /> Submitting…</> : 'Submit Request'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
