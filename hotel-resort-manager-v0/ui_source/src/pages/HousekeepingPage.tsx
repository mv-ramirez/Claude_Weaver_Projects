import { useEffect, useState } from 'react'
import { RefreshCw, X, CheckCircle2, Sparkles, ClipboardList, Wrench, BedDouble, Calendar, ShieldCheck, XCircle, Plus, AlertTriangle } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { StatusBadge } from '../components/StatusBadge'
import { StatCard } from '../components/StatCard'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'

interface Room {
  number: string; floor: number; type: string; beds: string; view: string; status: string
}

interface HKTask {
  id: string; room_number: string; housekeeper_name: string; priority: string; type: string; status: string
  checklist: Record<string, boolean>; started_at: string | null; notes: string | null; shift_date: string
}

interface WorkOrder {
  id: string; room_number: string | null; category: string; description: string; priority: string; status: string
  technician_name: string | null; created_at: string; resolved_at: string | null; started_at: string | null
  work_done: string | null; assigned_to: string | null
  // scheduling & approval
  approval_status: string | null; approved_by: string | null; approver_name: string | null; approved_at: string | null
  scheduled_for: string | null; rescheduled_from: string | null; cancellation_reason: string | null; cancelled_at: string | null
}

interface ServiceRequest {
  id: string; type: string; status: string; priority: string; sla_minutes: number
  created_at: string; resolved_at: string | null; assigned_to: string | null
  description: string; room_number: string | null; guest_name: string | null
}

// ─── Time helpers ─────────────────────────────────────────────────────────────

const HOTEL_ANCHOR_MS = new Date('2026-07-21T00:00:00Z').getTime()
const HOTEL_SPEED = 12

function hotelWorldNowMs() {
  return HOTEL_ANCHOR_MS + (Date.now() - HOTEL_ANCHOR_MS) * HOTEL_SPEED
}

function toUtcDate(isoStr: string): Date {
  const normalized = (isoStr.includes('Z') || isoStr.includes('+')) ? isoStr : isoStr + 'Z'
  return new Date(normalized)
}

function fmtHotelDateTime(isoStr: string): string {
  const d = toUtcDate(isoStr)
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'UTC' })
}

function fmtHotelFull(isoStr: string): string {
  const d = toUtcDate(isoStr)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    + ' · ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'UTC' })
}

function slaLabel(req: ServiceRequest): { text: string; cls: string } {
  if (req.status === 'Completed' || req.status === 'Cancelled') {
    return { text: req.status, cls: 'text-ui-text-2' }
  }
  const createdMs = toUtcDate(req.created_at).getTime()
  const slaMs = req.sla_minutes * 60 * 1000
  const deadlineMs = createdMs + slaMs
  const nowMs = hotelWorldNowMs()
  const diffMs = deadlineMs - nowMs
  const diffMin = Math.round(Math.abs(diffMs) / 60000)
  if (diffMs < 0) {
    const h = Math.floor(diffMin / 60); const m = diffMin % 60
    return { text: `Overdue ${h > 0 ? h + 'h ' : ''}${m}m`, cls: 'text-red-500 font-semibold' }
  }
  if (diffMs < 10 * 60 * 1000) {
    return { text: `Due in ${diffMin}m`, cls: 'text-amber-500' }
  }
  const h = Math.floor(diffMin / 60); const m = diffMin % 60
  return { text: `${h > 0 ? h + 'h ' : ''}${m}m left`, cls: 'text-ui-text-2' }
}

function srPriorityVariant(priority: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (priority) {
    case 'Critical': return 'error'
    case 'High': return 'error'
    case 'Medium': return 'warning'
    case 'Low': return 'neutral'
    default: return 'neutral'
  }
}

function srStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (status) {
    case 'Completed': return 'success'
    case 'In Progress': return 'purple'
    case 'Open': return 'warning'
    case 'Cancelled': return 'neutral'
    default: return 'neutral'
  }
}

function taskStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (status) {
    case 'Completed': return 'success'
    case 'In Progress': return 'purple'
    case 'Pending': return 'warning'
    case 'Ready for Inspection': return 'info'
    default: return 'neutral'
  }
}

function woPriorityVariant(priority: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (priority) {
    case 'Critical': return 'error'
    case 'High': return 'error'
    case 'Medium': return 'warning'
    case 'Low': return 'neutral'
    default: return 'neutral'
  }
}

function woStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (status) {
    case 'Resolved': return 'success'
    case 'In Progress': return 'purple'
    case 'Open': return 'warning'
    case 'Scheduled': return 'info'
    case 'Cancelled': return 'neutral'
    default: return 'neutral'
  }
}

function approvalVariant(s: string | null): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  if (s === 'Approved') return 'success'
  if (s === 'Rejected') return 'error'
  if (s === 'Pending') return 'warning'
  return 'neutral'
}

// Hotel-world date helpers for the date picker
function hotelWorldDateStr(offsetDays: number): string {
  return new Date(hotelWorldNowMs() + offsetDays * 86400000).toISOString().slice(0, 10)
}

// ─── Create Work Order Modal ──────────────────────────────────────────────────

// Employees allowed to create work orders
const WO_REPORTERS = [
  { id: 'E001', name: 'Sarah Johnson',    dept: 'Front Desk'  },
  { id: 'E002', name: 'Miguel Torres',    dept: 'Front Desk'  },
  { id: 'E003', name: 'Rachel Kim',       dept: 'Front Desk'  },
  { id: 'E008', name: 'Thomas Mueller',   dept: 'Maintenance' },
  { id: 'E009', name: 'James Park',       dept: 'Maintenance' },
  { id: 'E013', name: 'Kevin O\'Brien',   dept: 'Management'  },
  { id: 'E015', name: 'Alex Rivera',      dept: 'Front Desk'  },
  { id: 'E017', name: 'Marco Bianchi',    dept: 'Maintenance' },
  { id: 'E027', name: 'Daniel Cruz',      dept: 'Maintenance' },
]

interface CreateWOModalProps {
  rooms: Room[]
  onClose: () => void
  onSuccess: (wasScheduled: boolean) => void
}

function CreateWorkOrderModal({ rooms, onClose, onSuccess }: CreateWOModalProps) {
  const [roomNumber, setRoomNumber] = useState('')
  const [category, setCategory] = useState('General')
  const [priority, setPriority] = useState('Medium')
  const [description, setDescription] = useState('')
  const [reportedBy, setReportedBy] = useState('E001')
  const [estimatedDuration, setEstimatedDuration] = useState(2)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async () => {
    if (!description.trim()) { setError('Please enter a description.'); return }
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/work-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          priority,
          description,
          room_number: roomNumber || null,
          reported_by: reportedBy,
          estimated_duration_days: estimatedDuration,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail ?? `Error ${res.status}`)
      onSuccess(false)
    } catch (err: any) {
      setError(err.message ?? 'Failed to create work order')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-ui-surface rounded-2xl border border-ui-border shadow-2xl w-full max-w-md mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-ui-accent" />
            <h2 className="text-sm font-semibold text-ui-text">New Maintenance Work Order</h2>
          </div>
          <button onClick={onClose} className="text-ui-text-2 hover:text-ui-text transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-5 space-y-4">
          {/* Reported by */}
          <div>
            <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Reported by *</label>
            <select
              className="w-full text-sm bg-ui-elevated border border-ui-border rounded-lg px-3 py-2 text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent"
              value={reportedBy}
              onChange={e => setReportedBy(e.target.value)}
            >
              {WO_REPORTERS.map(r => (
                <option key={r.id} value={r.id}>{r.name} — {r.dept}</option>
              ))}
            </select>
            <p className="text-xs text-ui-text-2 mt-1">Only Maintenance, Front Desk, or Management staff may create work orders</p>
          </div>

          {/* Room */}
          <div>
            <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Room</label>
            <select
              className="w-full text-sm bg-ui-elevated border border-ui-border rounded-lg px-3 py-2 text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent"
              value={roomNumber}
              onChange={e => setRoomNumber(e.target.value)}
            >
              <option value="">Common Area / No Room</option>
              {rooms.map(r => (
                <option key={r.number} value={r.number}>Room {r.number} — {r.type} (Floor {r.floor})</option>
              ))}
            </select>
          </div>

          {/* Category + Priority */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Category</label>
              <select
                className="w-full text-sm bg-ui-elevated border border-ui-border rounded-lg px-3 py-2 text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent"
                value={category}
                onChange={e => setCategory(e.target.value)}
              >
                {['HVAC', 'Plumbing', 'Electrical', 'Furniture', 'General'].map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Priority</label>
              <select
                className="w-full text-sm bg-ui-elevated border border-ui-border rounded-lg px-3 py-2 text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent"
                value={priority}
                onChange={e => setPriority(e.target.value)}
              >
                {['Low', 'Medium', 'High', 'Critical'].map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Estimated duration */}
          <div>
            <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Estimated Duration</label>
            <div className="flex gap-2">
              {[1, 2, 3].map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setEstimatedDuration(d)}
                  className={`flex-1 py-2 rounded-lg text-sm font-medium border transition-colors ${
                    estimatedDuration === d
                      ? 'bg-ui-accent text-ui-on-accent border-ui-accent'
                      : 'bg-ui-elevated border-ui-border text-ui-text-2 hover:text-ui-text hover:border-ui-accent'
                  }`}
                >
                  {d} day{d !== 1 ? 's' : ''}
                </button>
              ))}
            </div>
            <p className="text-xs text-ui-text-2 mt-1">Room stays unavailable for this many days starting from the scheduled date</p>
          </div>

          {/* Description */}
          <div>
            <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Description *</label>
            <textarea
              className="w-full text-sm bg-ui-elevated border border-ui-border rounded-lg px-3 py-2 text-ui-text placeholder-ui-muted resize-none focus:outline-none focus:ring-1 focus:ring-ui-accent"
              rows={3}
              placeholder="Describe the maintenance issue…"
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </div>

          <div className="rounded-xl bg-blue-500/5 border border-blue-500/20 p-3">
            <p className="text-xs text-blue-400 font-medium flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              Scheduling & room blocking is handled by the Front Desk agent on shift
            </p>
          </div>

          {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-ui-border">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Creating…' : 'Create Work Order'}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ─── Cancel / Reschedule Modal ────────────────────────────────────────────────

interface CancelModalProps {
  wo: WorkOrder
  onClose: () => void
  onSuccess: () => void
}

function CancelModal({ wo, onClose, onSuccess }: CancelModalProps) {
  const [reason, setReason] = useState('')
  const [reschedule, setReschedule] = useState(false)
  const [scheduledFor, setScheduledFor] = useState(hotelWorldDateStr(14))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const minDate = hotelWorldDateStr(14)
  const maxDate = hotelWorldDateStr(21)

  const handleSubmit = async () => {
    if (!reason.trim()) { setError('Please provide a cancellation reason.'); return }
    if (reschedule && !scheduledFor) { setError('Please select a scheduled date.'); return }
    setSubmitting(true)
    setError(null)
    try {
      const body: Record<string, unknown> = {
        action: 'cancel',
        cancellation_reason: reason,
        reschedule,
      }
      if (reschedule) body.scheduled_for = scheduledFor + 'T00:00:00+00:00'
      const res = await fetch(`/api/work-orders/${wo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail ?? `Error ${res.status}`)
      onSuccess()
    } catch (err: any) {
      setError(err.message ?? 'Failed to cancel work order')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-ui-surface rounded-2xl border border-ui-border shadow-2xl w-full max-w-md mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border">
          <div className="flex items-center gap-2">
            <XCircle className="w-4 h-4 text-red-400" />
            <h2 className="text-sm font-semibold text-ui-text">Cancel Work Order {wo.id}</h2>
          </div>
          <button onClick={onClose} className="text-ui-text-2 hover:text-ui-text transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-5 space-y-4">
          <div className="rounded-xl bg-ui-elevated border border-ui-border p-3 text-sm">
            <p className="font-medium text-ui-text">{wo.category}{wo.room_number ? ` · Room ${wo.room_number}` : ''}</p>
            <p className="text-ui-text-2 text-xs mt-0.5 line-clamp-2">{wo.description}</p>
          </div>

          <div>
            <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Reason for cancellation *</label>
            <textarea
              className="w-full text-sm bg-ui-elevated border border-ui-border rounded-lg px-3 py-2 text-ui-text placeholder-ui-muted resize-none focus:outline-none focus:ring-1 focus:ring-ui-accent"
              rows={3}
              placeholder="Describe why this work order is being cancelled…"
              value={reason}
              onChange={e => setReason(e.target.value)}
            />
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              className="w-4 h-4 accent-ui-accent"
              checked={reschedule}
              onChange={e => setReschedule(e.target.checked)}
            />
            <span className="text-sm text-ui-text">Reschedule this work order</span>
          </label>

          {reschedule && (
            <div className="rounded-xl bg-blue-500/5 border border-blue-500/20 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs text-blue-400 font-medium">
                <Calendar className="w-3.5 h-3.5" />
                Schedule 2–3 hotel-world weeks in advance · Requires manager approval
              </div>
              <div>
                <label className="text-xs font-semibold text-ui-text-2 uppercase tracking-wide mb-1.5 block">Scheduled date</label>
                <input
                  type="date"
                  min={minDate}
                  max={maxDate}
                  value={scheduledFor}
                  onChange={e => setScheduledFor(e.target.value)}
                  className="text-sm bg-ui-elevated border border-ui-border rounded-lg px-3 py-2 text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent w-full"
                />
                <p className="text-xs text-ui-text-2 mt-1">Hotel-world window: {minDate} → {maxDate}</p>
              </div>
            </div>
          )}

          {error && <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-ui-border">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={submitting}>Back</Button>
          <Button variant="danger" size="sm" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Cancelling…' : reschedule ? 'Cancel & Reschedule' : 'Cancel Work Order'}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ─── Mark-Clean Confirmation Modal ────────────────────────────────────────────

interface MarkCleanModalProps {
  room: Room
  onClose: () => void
  onSuccess: () => void
}

function MarkCleanModal({ room, onClose, onSuccess }: MarkCleanModalProps) {
  const [confirmed, setConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleConfirm = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/api/mark-clean', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room_number: room.number }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.detail ?? `Server error ${res.status}`)
      }
      setConfirmed(true)
      onSuccess()
    } catch (err: any) {
      setError(err.message ?? 'Failed to mark room clean')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-ui-surface rounded-2xl border border-ui-border shadow-2xl w-full max-w-md mx-4 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-ui-text">Mark Room as Available</h2>
          </div>
          <button onClick={onClose} className="text-ui-text-2 hover:text-ui-text transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 space-y-4">
          {/* Room summary */}
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-lg bg-emerald-500/20 flex items-center justify-center flex-shrink-0">
              <span className="text-sm font-bold text-emerald-600">{room.number}</span>
            </div>
            <div>
              <p className="text-sm font-semibold text-ui-text">Room {room.number} — {room.type}</p>
              <p className="text-xs text-ui-text-2">{room.beds} · {room.view} · Floor {room.floor}</p>
            </div>
            <StatusBadge label="Dirty" variant="error" />
          </div>

          {confirmed ? (
            <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0" />
              <div>
                <p className="text-sm font-semibold text-emerald-600">Room marked as Available</p>
                <p className="text-xs text-ui-text-2 mt-0.5">Housekeeping tasks completed. Room is ready for guests.</p>
              </div>
            </div>
          ) : (
            <>
              <p className="text-sm text-ui-text-2">
                Confirm that Room <span className="font-semibold text-ui-text">{room.number}</span> has been fully cleaned and inspected.
                This will set the status to <span className="font-semibold text-emerald-600">Available</span> and complete all open housekeeping tasks for this room.
              </p>
              {error && (
                <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-ui-border">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {confirmed ? 'Close' : 'Cancel'}
          </Button>
          {!confirmed && (
            <Button
              variant="primary"
              size="sm"
              icon={<CheckCircle2 className="w-3.5 h-3.5" />}
              onClick={handleConfirm}
              disabled={submitting}
            >
              {submitting ? 'Marking…' : 'Mark as Available'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export function HousekeepingPage() {
  const [tasks, setTasks] = useState<HKTask[]>([])
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([])
  const [allRooms, setAllRooms] = useState<Room[]>([])
  const [dirtyRooms, setDirtyRooms] = useState<Room[]>([])
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([])
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null)
  const [cancelTarget, setCancelTarget] = useState<WorkOrder | null>(null)
  const [showCreateWO, setShowCreateWO] = useState(false)
  const [completingId, setCompletingId] = useState<string | null>(null)
  const [schedulingId, setSchedulingId] = useState<string | null>(null)
  const [scheduleDate, setScheduleDate] = useState(hotelWorldDateStr(1))
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  const [submittingApprovalId, setSubmittingApprovalId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'active' | 'scheduled' | 'completed'>('active')
  const [loading, setLoading] = useState(true)

  const fetchData = () => {
    Promise.all([
      fetch('/api/housekeeping').then(r => r.json()),
      fetch('/api/rooms').then(r => r.json()),
      fetch('/api/service-requests').then(r => r.json()),
      fetch('/api/work-orders').then(r => r.json()),
    ])
      .then(([hkData, roomData, srData, woData]) => {
        setTasks(hkData.tasks?.tasks ?? [])
        setWorkOrders(woData.work_orders ?? [])
        const allRooms: Room[] = roomData.rooms ?? []
        setAllRooms(allRooms)
        setDirtyRooms(allRooms.filter(r => r.status === 'Dirty'))
        const allSRs: ServiceRequest[] = srData.service_requests ?? []
        setServiceRequests(allSRs.filter(r => r.type === 'Housekeeping'))
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }

  const handleComplete = async (wo: WorkOrder) => {
    setCompletingId(wo.id)
    try {
      await fetch(`/api/work-orders/${wo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'complete' }),
      })
      setTimeout(fetchData, 300)
    } finally {
      setCompletingId(null)
    }
  }

  const handleApproval = async (wo: WorkOrder, action: 'approve' | 'reject') => {
    await fetch(`/api/work-orders/${wo.id}/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, approved_by: 'E013' }),
    })
    setTimeout(fetchData, 300)
  }

  const handleSetSchedule = async (wo: WorkOrder) => {
    if (!scheduleDate) return
    setScheduleError(null)
    try {
      const res = await fetch(`/api/work-orders/${wo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set_schedule', scheduled_for: scheduleDate + 'T00:00:00+00:00' }),
      })
      const data = await res.json()
      if (!res.ok) { setScheduleError(data.detail ?? `Error ${res.status}`); return }
      setSchedulingId(null)
      setTimeout(fetchData, 300)
    } catch {
      setScheduleError('Network error — please try again.')
    }
  }

  const handleSubmitApproval = async (wo: WorkOrder) => {
    setSubmittingApprovalId(wo.id)
    try {
      await fetch(`/api/work-orders/${wo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'submit_approval' }),
      })
      setActiveTab('scheduled')
      setTimeout(fetchData, 300)
    } finally {
      setSubmittingApprovalId(null)
    }
  }

  useEffect(() => {
    fetchData()
    const iv = setInterval(fetchData, 5000)
    return () => clearInterval(iv)
  }, [])

  // Active items
  const activeTasks = tasks.filter(t => t.status !== 'Completed')
  const activeWorkOrders = workOrders.filter(wo => wo.status === 'Open' || wo.status === 'In Progress')
  const activeSRs = serviceRequests.filter(r => r.status !== 'Completed' && r.status !== 'Cancelled')

  // Maintenance rooms + their work orders
  const maintenanceRooms = allRooms.filter(r => r.status === 'Maintenance')
  const woByRoom = activeWorkOrders.reduce<Record<string, WorkOrder[]>>((acc, wo) => {
    if (wo.room_number) {
      acc[wo.room_number] = [...(acc[wo.room_number] ?? []), wo]
    }
    return acc
  }, {})

  // Dirty rooms that do NOT already have an active cleaning task (truly unassigned)
  const activeTaskRooms = new Set(activeTasks.map(t => t.room_number))
  const unassignedDirtyRooms = dirtyRooms.filter(r => !activeTaskRooms.has(r.number))

  // Non-maintenance active work orders (facility-level, no room or room not in maintenance)
  const facilityWorkOrders = activeWorkOrders.filter(
    wo => !wo.room_number || !maintenanceRooms.some(r => r.number === wo.room_number)
  )

  // True when any maintenance room WO is missing a return date (Front Desk can't inform guests)
  const maintenanceWOsMissingSchedule = maintenanceRooms.some(
    room => (woByRoom[room.number] ?? []).some(wo => !wo.scheduled_for)
  )

  // Scheduled WOs awaiting approval
  const scheduledWorkOrders = workOrders.filter(wo => wo.status === 'Scheduled')
  const pendingApprovals = scheduledWorkOrders.filter(wo => wo.approval_status === 'Pending').length

  // Completed items
  const todayStr = hotelWorldDateStr(0)
  const completedTasks = tasks.filter(t => t.status === 'Completed')
  const completedWorkOrders = workOrders.filter(wo => wo.status === 'Resolved' || wo.status === 'Cancelled')
  const completedSRs = serviceRequests.filter(r => r.status === 'Completed' || r.status === 'Cancelled')

  const pending = activeTasks.filter(t => t.status === 'Pending').length
  const inProgress = activeTasks.filter(t => t.status === 'In Progress').length
  const completed = completedTasks.filter(t => t.shift_date === todayStr).length
  const openSRs = activeSRs.length
  const overdueSRs = activeSRs.filter(r => {
    return hotelWorldNowMs() > toUtcDate(r.created_at).getTime() + r.sla_minutes * 60000
  }).length

  if (loading) return (
    <div className="flex-1 flex items-center justify-center">
      <Spinner size="lg" label="Loading housekeeping data…" />
    </div>
  )

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Housekeeping & Maintenance"
        subtitle={`${tasks.length} tasks · ${workOrders.length} work orders · ${openSRs} open SRs`}
        actions={
          <Button variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchData}>
            Refresh
          </Button>
        }
      />

      <div className="px-6 pt-5 pb-6 space-y-6">
        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          <StatCard label="Maintenance" value={maintenanceRooms.length} icon={<Wrench className="w-5 h-5" />} color={maintenanceRooms.length > 0 ? 'red' : 'emerald'} />
          <StatCard label="Pending Tasks" value={pending} icon={<ClipboardList className="w-5 h-5" />} color="amber" />
          <StatCard label="In Progress" value={inProgress} icon={<ClipboardList className="w-5 h-5" />} color="brand" />
          <StatCard label="Completed Today" value={completed} icon={<ClipboardList className="w-5 h-5" />} color="emerald" />
          <StatCard label="Open HK Requests" value={openSRs} icon={<BedDouble className="w-5 h-5" />} color={overdueSRs > 0 ? 'red' : 'amber'} />
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-ui-border">
          <button
            onClick={() => setActiveTab('active')}
            className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${
              activeTab === 'active'
                ? 'border-ui-accent text-ui-accent'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
          >
            Active
            <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${activeTab === 'active' ? 'bg-ui-accent/15 text-ui-accent' : 'bg-ui-border text-ui-text-2'}`}>
              {activeSRs.length + activeTasks.length + activeWorkOrders.length}
            </span>
          </button>
          <button
            onClick={() => setActiveTab('scheduled')}
            className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${
              activeTab === 'scheduled'
                ? 'border-blue-400 text-blue-400'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
          >
            Scheduled
            {scheduledWorkOrders.length > 0 && (
              <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${pendingApprovals > 0 ? 'bg-amber-500/15 text-amber-500' : 'bg-ui-border text-ui-text-2'}`}>
                {scheduledWorkOrders.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('completed')}
            className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${
              activeTab === 'completed'
                ? 'border-emerald-500 text-emerald-500'
                : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}
          >
            Completed
            <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full ${activeTab === 'completed' ? 'bg-emerald-500/15 text-emerald-600' : 'bg-ui-border text-ui-text-2'}`}>
              {completedSRs.length + completedTasks.length + completedWorkOrders.length}
            </span>
          </button>
        </div>

        {/* ── ACTIVE TAB ─────────────────────────────────────────────────── */}
        {activeTab === 'active' && (
          <>
            {/* ── Missing schedule warning ────────────────────────────── */}
            {maintenanceWOsMissingSchedule && (
              <div className="flex items-start gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-600">Maintenance schedule missing</p>
                  <p className="text-xs text-amber-500 mt-0.5">One or more rooms under maintenance have no scheduled date. Front Desk cannot give guests an estimated availability — use "Set Schedule" on the work order below.</p>
                </div>
              </div>
            )}

            {/* ── Rooms Under Maintenance ────────────────────────────────── */}
            {maintenanceRooms.length > 0 && (
              <div className="bg-red-500/5 rounded-xl border-2 border-red-500/30 p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold text-red-500 flex items-center gap-2">
                    <Wrench className="w-4 h-4" />
                    Rooms Under Maintenance
                    <span className="text-xs font-bold bg-red-500 text-white px-2 py-0.5 rounded-full">{maintenanceRooms.length}</span>
                  </h2>
                  <span className="text-xs text-red-400">Out of service — do not assign guests</span>
                </div>
                <div className="space-y-3">
                  {maintenanceRooms.map(room => {
                    const roomWOs = woByRoom[room.number] ?? []
                    return (
                      <div key={room.number} className="bg-ui-surface rounded-xl border border-red-500/20 overflow-hidden">
                        {/* Room header */}
                        <div className="flex items-center gap-3 px-4 py-3 bg-red-500/5 border-b border-red-500/15">
                          <div className="w-10 h-10 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center justify-center flex-shrink-0">
                            <BedDouble className="w-5 h-5 text-red-400" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-ui-text">Room {room.number}</p>
                            <p className="text-xs text-ui-text-2">{room.type} · {room.beds} · Floor {room.floor}</p>
                          </div>
                          <StatusBadge label="Maintenance" variant="error" />
                          <span className="text-xs text-ui-text-2">{roomWOs.length} active WO{roomWOs.length !== 1 ? 's' : ''}</span>
                        </div>
                        {/* Work orders for this room */}
                        {roomWOs.length === 0 ? (
                          <div className="px-4 py-3 text-xs text-ui-text-2 italic">No active work order — create one to track repairs.</div>
                        ) : (
                          <div className="divide-y divide-ui-border">
                            {roomWOs.map(wo => (
                              <div key={wo.id} className="px-4 py-3">
                                <div className="flex-1 min-w-0 mb-2">
                                  <div className="flex items-center gap-2 flex-wrap mb-1">
                                    <span className="text-xs font-mono font-semibold text-ui-text">{wo.id}</span>
                                    <StatusBadge label={wo.category} variant="info" />
                                    <StatusBadge label={wo.priority} variant={woPriorityVariant(wo.priority)} />
                                    <StatusBadge label={wo.status} variant={wo.status === 'In Progress' ? 'purple' : 'warning'} />
                                  </div>
                                  <p className="text-sm text-ui-text leading-snug mb-1">{wo.description}</p>
                                  {wo.work_done && (
                                    <p className="text-xs text-emerald-500 mt-1">
                                      <span className="font-medium">Progress: </span>{wo.work_done}
                                    </p>
                                  )}
                                  <div className="flex items-center gap-3 mt-2 text-xs text-ui-text-2 flex-wrap">
                                    {wo.technician_name
                                      ? <span className="flex items-center gap-1"><Wrench className="w-3 h-3" />{wo.technician_name}</span>
                                      : <span className="text-amber-500 font-medium">⚠ Unassigned</span>}
                                    <span>Opened: {fmtHotelFull(wo.created_at)}</span>
                                    {wo.started_at && <span>Started: {fmtHotelDateTime(wo.started_at)}</span>}
                                    <span className={`flex items-center gap-1 ${wo.scheduled_for ? 'text-blue-400' : 'text-amber-500 font-medium'}`}>
                                      <Calendar className="w-3 h-3 flex-shrink-0" />
                                      {wo.scheduled_for ? `Scheduled: ${wo.scheduled_for.slice(0, 10)}` : '⚠ Not scheduled'}
                                    </span>
                                  </div>
                                </div>
                                <div className="mt-2 pt-2 border-t border-red-500/15 space-y-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                      onClick={() => handleComplete(wo)}
                                      disabled={completingId === wo.id}
                                      className="flex items-center gap-1 text-xs font-medium text-emerald-500 hover:text-emerald-400 disabled:opacity-50 transition-colors px-2 py-1 rounded-md hover:bg-emerald-500/10 whitespace-nowrap"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {completingId === wo.id ? 'Completing…' : 'Mark Resolved'}
                                    </button>
                                    <button
                                      onClick={() => setCancelTarget(wo)}
                                      className="flex items-center gap-1 text-xs font-medium text-red-400 hover:text-red-300 transition-colors px-2 py-1 rounded-md hover:bg-red-500/10 whitespace-nowrap"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      Cancel
                                    </button>
                                    {!wo.scheduled_for && schedulingId !== wo.id && (
                                      <button
                                        onClick={() => {
                                          const defaultDays = wo.priority === 'High' ? 1 : wo.priority === 'Low' ? 3 : 2
                                          setScheduleDate(hotelWorldDateStr(defaultDays))
                                          setSchedulingId(wo.id)
                                        }}
                                        className="flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors px-2 py-1 rounded-md hover:bg-blue-500/10 ml-auto"
                                      >
                                        <Calendar className="w-3.5 h-3.5" />
                                        Set Schedule
                                      </button>
                                    )}
                                  </div>
                                  {schedulingId === wo.id && (
                                    <div className="rounded-lg bg-blue-500/5 border border-blue-500/20 overflow-hidden">
                                      <div className="flex items-center gap-2 px-2 pt-2 pb-1 flex-wrap">
                                        {[
                                          { label: 'Tomorrow', days: 1 },
                                          { label: 'In 2 days', days: 2 },
                                          { label: 'In 3 days', days: 3 },
                                          { label: 'In 5 days', days: 5 },
                                        ].map(({ label, days }) => {
                                          const val = hotelWorldDateStr(days)
                                          return (
                                            <button
                                              key={days}
                                              onClick={() => { setScheduleDate(val); setScheduleError(null) }}
                                              className={`text-xs px-2 py-0.5 rounded-full border transition-colors whitespace-nowrap ${
                                                scheduleDate === val
                                                  ? 'bg-blue-500 border-blue-500 text-white'
                                                  : 'border-blue-500/30 text-blue-400 hover:bg-blue-500/10'
                                              }`}
                                            >
                                              {label}
                                            </button>
                                          )
                                        })}
                                      </div>
                                      <div className="flex items-center gap-2 p-2 border-t border-blue-500/10">
                                        <Calendar className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                                        <span className="text-xs text-blue-400 font-medium">Maintenance date:</span>
                                        <input
                                          type="date"
                                          min={hotelWorldDateStr(1)}
                                          max={hotelWorldDateStr(30)}
                                          value={scheduleDate}
                                          onChange={e => { setScheduleDate(e.target.value); setScheduleError(null) }}
                                          className="flex-1 text-xs bg-transparent border-none text-ui-text focus:outline-none"
                                        />
                                        <button
                                          onClick={() => handleSetSchedule(wo)}
                                          className="text-xs font-medium text-emerald-500 hover:text-emerald-400 px-2 py-0.5 rounded hover:bg-emerald-500/10"
                                        >
                                          Save
                                        </button>
                                        <button
                                          onClick={() => { setSchedulingId(null); setScheduleError(null) }}
                                          className="text-ui-muted hover:text-ui-text"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                      {scheduleError && (
                                        <p className="px-3 pb-2 text-xs text-red-400 bg-red-500/10 border-t border-red-500/20">
                                          {scheduleError}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Housekeeping Service Requests */}
            <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                  <BedDouble className="w-4 h-4 text-ui-text-2" />
                  Housekeeping Service Requests
                </h2>
                <div className="flex items-center gap-2">
                  {overdueSRs > 0 && (
                    <span className="text-xs font-semibold text-red-500 bg-red-500/10 border border-red-500/20 rounded-full px-2 py-0.5">
                      {overdueSRs} overdue
                    </span>
                  )}
                  <span className="text-xs text-ui-text-2">{activeSRs.length} open</span>
                </div>
              </div>
              {activeSRs.length === 0 ? (
                <p className="text-sm text-ui-text-2 py-4 text-center">No open housekeeping service requests.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {activeSRs
                    .sort((a, b) => {
                      const order: Record<string, number> = { Open: 0, 'In Progress': 1 }
                      return (order[a.status] ?? 9) - (order[b.status] ?? 9)
                    })
                    .map(sr => {
                      const sla = slaLabel(sr)
                      return (
                        <div
                          key={sr.id}
                          className={`p-3 rounded-lg border transition-colors ${
                            sla.cls.includes('red-500')
                              ? 'border-red-500/30 bg-red-500/5'
                              : sla.cls.includes('amber-500')
                              ? 'border-amber-400/30 bg-amber-500/5'
                              : 'border-ui-border'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-mono text-ui-text-2">{sr.id}</span>
                              {sr.room_number && <span className="text-xs font-semibold text-ui-text">· Rm {sr.room_number}</span>}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <StatusBadge label={sr.priority} variant={srPriorityVariant(sr.priority)} />
                              <StatusBadge label={sr.status} variant={srStatusVariant(sr.status)} />
                            </div>
                          </div>
                          <p className="text-sm text-ui-text line-clamp-2 mb-2">{sr.description}</p>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex flex-col gap-0.5">
                              {sr.guest_name && <span className="text-ui-text-2">{sr.guest_name}</span>}
                              {sr.assigned_to && <span className="text-ui-text-2">Assigned: {sr.assigned_to}</span>}
                              <span className="text-ui-text-2">Created: {fmtHotelDateTime(sr.created_at)}</span>
                            </div>
                            <span className={`text-right font-medium ${sla.cls}`}>{sla.text}</span>
                          </div>
                        </div>
                      )
                    })}
                </div>
              )}
            </div>

            {/* Dirty Rooms — Awaiting Assignment (no active task yet) */}
            {unassignedDirtyRooms.length > 0 && (
              <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Dirty Rooms — Awaiting Assignment
                  </h2>
                  <span className="text-xs text-ui-text-2">{unassignedDirtyRooms.length} room{unassignedDirtyRooms.length !== 1 ? 's' : ''} not yet assigned to a housekeeper</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {unassignedDirtyRooms.map(room => (
                    <button
                      key={room.number}
                      onClick={() => setSelectedRoom(room)}
                      className="group p-3 rounded-xl border-2 border-amber-400/40 bg-amber-500/5 hover:bg-amber-500/10 hover:border-amber-400/70 transition-all text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-bold text-ui-text">Room {room.number}</span>
                        <StatusBadge label="Dirty" variant="error" />
                      </div>
                      <p className="text-xs text-ui-text-2">{room.type}</p>
                      <p className="text-xs text-ui-text-2">{room.beds} · Floor {room.floor}</p>
                      <p className="text-xs text-emerald-500 mt-2 opacity-0 group-hover:opacity-100 transition-opacity font-medium">
                        Click to mark clean →
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Cleaning Tasks */}
              <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 flex flex-col h-[600px]">
                <h2 className="text-sm font-semibold text-ui-text mb-4 flex-shrink-0">Cleaning Tasks</h2>
                <div className="flex-1 overflow-y-auto min-h-0 pr-1">
                <div className="space-y-2">
                  {activeTasks.map(task => {
                    const checklistTotal = Object.keys(task.checklist).length
                    const checklistDone = Object.values(task.checklist).filter(Boolean).length
                    return (
                      <div key={task.id} className="p-3 rounded-lg border border-ui-border hover:bg-emerald-500/5 transition-colors cursor-default">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-ui-text">Room {task.room_number}</span>
                              <StatusBadge label={task.type} variant="neutral" />
                              <StatusBadge label={task.priority} variant={woPriorityVariant(task.priority)} />
                            </div>
                            <p className="text-xs text-ui-text-2 mt-0.5">{task.housekeeper_name}</p>
                            {task.notes && <p className="text-xs text-amber-500 mt-0.5">{task.notes}</p>}
                            <div className="mt-2 flex items-center gap-2">
                              <div className="flex-1 bg-ui-border rounded-full h-1.5 overflow-hidden">
                                <div className="h-full bg-ui-accent rounded-full transition-all" style={{ width: `${checklistTotal > 0 ? (checklistDone / checklistTotal) * 100 : 0}%` }} />
                              </div>
                              <span className="text-xs text-ui-text-2">{checklistDone}/{checklistTotal}</span>
                            </div>
                          </div>
                          <StatusBadge label={task.status} variant={taskStatusVariant(task.status)} />
                        </div>
                      </div>
                    )
                  })}
                  {activeTasks.length === 0 && <p className="text-sm text-ui-text-2 py-4 text-center">No active cleaning tasks.</p>}
                </div>
                </div>
              </div>

              {/* Work Orders — facility-level (no room or room not under maintenance) */}
              <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 flex flex-col h-[600px]">
                <div className="flex items-center justify-between mb-4 flex-shrink-0">
                  <div>
                    <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-ui-text-2" />
                      Other Work Orders
                    </h2>
                    <p className="text-xs text-ui-text-2 mt-0.5">Facility-level — room maintenance shown above</p>
                  </div>
                  <Button variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setShowCreateWO(true)}>
                    New WO
                  </Button>
                </div>
                <div className="flex-1 overflow-y-auto min-h-0 pr-1">
                <div className="space-y-2">
                  {facilityWorkOrders.map(wo => (
                    <div key={wo.id} className="p-3 rounded-lg border border-ui-border hover:bg-orange-500/5 transition-colors">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-ui-text">{wo.id}</span>
                            {wo.room_number && <span className="text-xs text-ui-text-2">· Room {wo.room_number}</span>}
                            <StatusBadge label={wo.category} variant="info" />
                          </div>
                          <p className="text-sm text-ui-text-2 mt-1 line-clamp-2">{wo.description}</p>
                          {wo.technician_name && <p className="text-xs text-ui-text-2 mt-1">Assigned: {wo.technician_name}</p>}
                          <p className="text-xs text-ui-muted mt-1">Created: {fmtHotelFull(wo.created_at)}</p>
                          <p className={`text-xs mt-0.5 flex items-center gap-1 ${wo.scheduled_for ? 'text-blue-400' : 'text-ui-muted'}`}>
                            <Calendar className="w-3 h-3 flex-shrink-0" />
                            Scheduled: {wo.scheduled_for ? wo.scheduled_for.slice(0, 10) : '—'}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <StatusBadge label={wo.priority} variant={woPriorityVariant(wo.priority)} />
                          <StatusBadge label={wo.status} variant={wo.status === 'In Progress' ? 'purple' : 'warning'} />
                        </div>
                      </div>
                      <div className="mt-2 pt-2 border-t border-ui-border space-y-2">
                        {/* Primary actions */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => handleComplete(wo)}
                            disabled={completingId === wo.id}
                            className="flex items-center gap-1 text-xs font-medium text-emerald-500 hover:text-emerald-400 disabled:opacity-50 transition-colors px-2 py-1 rounded-md hover:bg-emerald-500/10"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {completingId === wo.id ? 'Completing…' : 'Complete'}
                          </button>
                          <button
                            onClick={() => setCancelTarget(wo)}
                            className="flex items-center gap-1 text-xs font-medium text-red-400 hover:text-red-300 transition-colors px-2 py-1 rounded-md hover:bg-red-500/10"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                          {/* Set Schedule — only when no schedule yet and not in scheduling mode */}
                          {!wo.scheduled_for && schedulingId !== wo.id && (
                            <button
                              onClick={() => { setScheduleDate(hotelWorldDateStr(1)); setSchedulingId(wo.id) }}
                              className="flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors px-2 py-1 rounded-md hover:bg-blue-500/10 ml-auto"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              Set Schedule
                            </button>
                          )}
                          {/* Send to Front Desk — once schedule is set */}
                          {wo.scheduled_for && schedulingId !== wo.id && (
                            <button
                              onClick={() => handleSubmitApproval(wo)}
                              disabled={submittingApprovalId === wo.id}
                              className="flex items-center gap-1 text-xs font-medium text-amber-500 hover:text-amber-400 disabled:opacity-50 transition-colors px-2 py-1 rounded-md hover:bg-amber-500/10 ml-auto"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              {submittingApprovalId === wo.id ? 'Submitting…' : 'Send to Front Desk'}
                            </button>
                          )}
                        </div>
                        {/* Inline date picker when scheduling */}
                        {schedulingId === wo.id && (
                          <div className="rounded-lg bg-blue-500/5 border border-blue-500/20 overflow-hidden">
                            <div className="flex items-center gap-2 p-2">
                              <Calendar className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                              <input
                                type="date"
                                min={hotelWorldDateStr(1)}
                                max={hotelWorldDateStr(30)}
                                value={scheduleDate}
                                onChange={e => { setScheduleDate(e.target.value); setScheduleError(null) }}
                                className="flex-1 text-xs bg-transparent border-none text-ui-text focus:outline-none"
                              />
                              <button
                                onClick={() => handleSetSchedule(wo)}
                                className="text-xs font-medium text-emerald-500 hover:text-emerald-400 px-2 py-0.5 rounded hover:bg-emerald-500/10"
                              >
                                Save
                              </button>
                              <button
                                onClick={() => { setSchedulingId(null); setScheduleError(null) }}
                                className="text-ui-muted hover:text-ui-text"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {scheduleError && (
                              <p className="px-3 pb-2 text-xs text-red-400 bg-red-500/10 border-t border-red-500/20">
                                {scheduleError}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {facilityWorkOrders.length === 0 && <p className="text-sm text-ui-text-2 py-4 text-center">No open facility work orders.</p>}
                </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ── SCHEDULED TAB ──────────────────────────────────────────────── */}
        {activeTab === 'scheduled' && (
          <div className="space-y-4">
            {pendingApprovals > 0 && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-sm text-amber-600">
                <ShieldCheck className="w-4 h-4 flex-shrink-0" />
                <span><strong>{pendingApprovals}</strong> work order{pendingApprovals !== 1 ? 's' : ''} pending — schedule &amp; approve from the <strong>Front Desk</strong> page</span>
              </div>
            )}
            {scheduledWorkOrders.length === 0 ? (
              <div className="bg-ui-surface rounded-xl border border-ui-border p-10 text-center text-ui-text-2 text-sm">
                No scheduled work orders. Cancel an active work order and choose to reschedule it to create one.
              </div>
            ) : (
              <div className="space-y-3">
                {scheduledWorkOrders.map(wo => (
                  <div key={wo.id} className="bg-ui-surface rounded-xl border border-ui-border p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-ui-text">{wo.id}</span>
                          {wo.room_number && <span className="text-xs text-ui-text-2">· Room {wo.room_number}</span>}
                          <StatusBadge label={wo.category} variant="info" />
                          {wo.rescheduled_from && (
                            <span className="text-xs text-ui-text-2 font-mono">rescheduled from {wo.rescheduled_from}</span>
                          )}
                        </div>
                        <p className="text-sm text-ui-text-2 mt-1">{wo.description}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1 flex-shrink-0">
                        <StatusBadge label={wo.priority} variant={woPriorityVariant(wo.priority)} />
                        <StatusBadge
                          label={wo.approval_status ?? 'Pending'}
                          variant={approvalVariant(wo.approval_status)}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs text-ui-text-2">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>Scheduled: <span className="text-ui-text font-medium">{wo.scheduled_for ? wo.scheduled_for.slice(0, 10) : '—'}</span></span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span>Created: <span className="text-ui-text font-medium">{fmtHotelFull(wo.created_at)}</span></span>
                      </div>
                      {wo.approver_name && (
                        <div className="flex items-center gap-1.5 col-span-2">
                          <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                          <span>{wo.approval_status} by <span className="text-ui-text font-medium">{wo.approver_name}</span>{wo.approved_at ? ` · ${fmtHotelFull(wo.approved_at)}` : ''}</span>
                        </div>
                      )}
                    </div>

                    {wo.approval_status === 'Pending' && (
                      <div className="flex items-center gap-2 pt-2 border-t border-ui-border">
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                        <span className="text-xs text-amber-500">Awaiting Front Desk scheduling &amp; approval</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── COMPLETED TAB ──────────────────────────────────────────────── */}
        {activeTab === 'completed' && (
          <>
            {/* Completed Service Requests */}
            <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 flex flex-col h-[600px]">
              <div className="flex items-center justify-between mb-4 flex-shrink-0">
                <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                  <BedDouble className="w-4 h-4 text-emerald-500" />
                  Completed Service Requests
                </h2>
                <span className="text-xs text-ui-text-2">{completedSRs.length} resolved</span>
              </div>
              <div className="flex-1 overflow-y-auto min-h-0">
                {completedSRs.length === 0 ? (
                  <p className="text-sm text-ui-text-2 py-4 text-center">No completed service requests yet.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pr-1">
                    {completedSRs.map(sr => (
                      <div key={sr.id} className="p-3 rounded-lg border border-ui-border opacity-80">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-mono text-ui-text-2">{sr.id}</span>
                            {sr.room_number && <span className="text-xs font-semibold text-ui-text">· Rm {sr.room_number}</span>}
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <StatusBadge label={sr.priority} variant={srPriorityVariant(sr.priority)} />
                            <StatusBadge label={sr.status} variant={srStatusVariant(sr.status)} />
                          </div>
                        </div>
                        <p className="text-sm text-ui-text line-clamp-2 mb-2">{sr.description}</p>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex flex-col gap-0.5">
                            {sr.guest_name && <span className="text-ui-text-2">{sr.guest_name}</span>}
                            {sr.assigned_to && <span className="text-ui-text-2">Assigned: {sr.assigned_to}</span>}
                            <span className="text-ui-text-2">Created: {fmtHotelDateTime(sr.created_at)}</span>
                            {sr.resolved_at && <span className="text-emerald-500">Resolved: {fmtHotelDateTime(sr.resolved_at)}</span>}
                          </div>
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Completed Cleaning Tasks */}
              <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 flex flex-col h-[600px]">
                <h2 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2 flex-shrink-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Completed Cleaning Tasks
                </h2>
                <div className="flex-1 overflow-y-auto min-h-0 pr-1">
                <div className="space-y-2">
                  {completedTasks.map(task => {
                    const checklistTotal = Object.keys(task.checklist).length
                    const checklistDone = Object.values(task.checklist).filter(Boolean).length
                    return (
                      <div key={task.id} className="p-3 rounded-lg border border-ui-border opacity-75 cursor-default">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-ui-text">Room {task.room_number}</span>
                              <StatusBadge label={task.type} variant="neutral" />
                            </div>
                            <p className="text-xs text-ui-text-2 mt-0.5">{task.housekeeper_name}</p>
                            <div className="mt-2 flex items-center gap-2">
                              <div className="flex-1 bg-ui-border rounded-full h-1.5 overflow-hidden">
                                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${checklistTotal > 0 ? (checklistDone / checklistTotal) * 100 : 100}%` }} />
                              </div>
                              <span className="text-xs text-ui-text-2">{checklistDone}/{checklistTotal}</span>
                            </div>
                          </div>
                          <StatusBadge label={task.status} variant="success" />
                        </div>
                      </div>
                    )
                  })}
                  {completedTasks.length === 0 && <p className="text-sm text-ui-text-2 py-4 text-center">No completed cleaning tasks yet.</p>}
                </div>
                </div>
              </div>

              {/* Completed Work Orders */}
              <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5 flex flex-col h-[600px]">
                <h2 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2 flex-shrink-0">
                  <Wrench className="w-4 h-4 text-emerald-500" />
                  Completed Work Orders
                </h2>
                <div className="flex-1 overflow-y-auto min-h-0 pr-1">
                <div className="space-y-2">
                  {completedWorkOrders.map(wo => (
                    <div key={wo.id} className="p-3 rounded-lg border border-ui-border opacity-75 cursor-default">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-ui-text">{wo.id}</span>
                            {wo.room_number && <span className="text-xs text-ui-text-2">· Room {wo.room_number}</span>}
                            <StatusBadge label={wo.category} variant="info" />
                          </div>
                          <p className="text-sm text-ui-text-2 mt-1 line-clamp-2">{wo.description}</p>
                          {wo.technician_name && <p className="text-xs text-ui-text-2 mt-1">Assigned: {wo.technician_name}</p>}
                          <div className="mt-2 space-y-0.5 text-xs text-ui-muted">
                            <p>Created: {fmtHotelFull(wo.created_at)}</p>
                            {wo.scheduled_for && (
                              <p className="text-blue-400 flex items-center gap-1">
                                <Calendar className="w-3 h-3 flex-shrink-0" />
                                Scheduled: {wo.scheduled_for.slice(0, 10)}
                              </p>
                            )}
                            {wo.resolved_at && <p className="text-emerald-500">Completed: {fmtHotelFull(wo.resolved_at)}</p>}
                            {wo.cancelled_at && <p className="text-red-400">Cancelled: {fmtHotelFull(wo.cancelled_at)}</p>}
                            {wo.cancellation_reason && <p className="text-ui-muted italic">"{wo.cancellation_reason}"</p>}
                          </div>
                        </div>
                        <StatusBadge label={wo.status === 'Resolved' ? 'Resolved' : 'Cancelled'} variant={wo.status === 'Resolved' ? 'success' : 'neutral'} />
                      </div>
                    </div>
                  ))}
                  {completedWorkOrders.length === 0 && <p className="text-sm text-ui-text-2 py-4 text-center">No completed work orders yet.</p>}
                </div>
                </div>
              </div>
            </div>
          </>
        )}

      </div>

      {/* Mark-Clean Confirmation Modal */}
      {selectedRoom && (
        <MarkCleanModal
          room={selectedRoom}
          onClose={() => setSelectedRoom(null)}
          onSuccess={() => { setSelectedRoom(null); setTimeout(fetchData, 500) }}
        />
      )}

      {/* Cancel / Reschedule Modal */}
      {cancelTarget && (
        <CancelModal
          wo={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onSuccess={() => { setCancelTarget(null); setActiveTab('scheduled'); setTimeout(fetchData, 300) }}
        />
      )}

      {/* Create Work Order Modal */}
      {showCreateWO && (
        <CreateWorkOrderModal
          rooms={allRooms}
          onClose={() => setShowCreateWO(false)}
          onSuccess={(wasScheduled) => {
            setShowCreateWO(false)
            setActiveTab(wasScheduled ? 'scheduled' : 'active')
            setTimeout(fetchData, 300)
          }}
        />
      )}
    </div>
  )
}
