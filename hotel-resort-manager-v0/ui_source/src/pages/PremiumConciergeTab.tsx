import { useEffect, useState } from 'react'
import { RefreshCw, Plus, Pencil, X, Check, Star, Calendar, Clock, CheckCircle, Ban } from 'lucide-react'
import { StatusBadge } from '../components/StatusBadge'
import { StatCard } from '../components/StatCard'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'

interface Activity {
  id: string
  room_number: string
  guest_name: string
  concierge_id: string
  concierge_name: string
  activity_type: string
  date: string
  time: string
  details: string
  status: string
  notes: string
  completed_by?: string
  activity_price?: number
  payment_method?: '' | 'cash' | 'charge_to_bill'
  downpayment_paid?: boolean
  cancellation_reason?: string
  cancelled_by?: string
  refund_amount?: number
}

const ACTIVITY_STATUSES = ['Pending', 'Upcoming', 'Confirmed', 'In Progress', 'Completed', 'Cancelled']
const LATE_CANCEL_STATUSES = ['Confirmed', 'In Progress']

function activityStatusVariant(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'purple' {
  switch (status) {
    case 'Completed':   return 'success'
    case 'In Progress': return 'warning'
    case 'Confirmed':   return 'info'
    case 'Upcoming':    return 'purple'
    case 'Pending':     return 'neutral'
    case 'Cancelled':   return 'error'
    default:            return 'neutral'
  }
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

function sortByDateTime(list: Activity[]): Activity[] {
  return [...list].sort((a, b) => {
    const av = `${a.date}T${a.time}`
    const bv = `${b.date}T${b.time}`
    return bv.localeCompare(av)
  })
}

/* ─── Edit Modal ───────────────────────────────────────────────────── */
function EditModal({ activity, onClose, onSave }: {
  activity: Activity
  onClose: () => void
  onSave: (id: string, patch: Partial<Activity>) => void
}) {
  const [status, setStatus] = useState(activity.status)
  const [notes, setNotes] = useState(activity.notes ?? '')
  const [date, setDate] = useState(activity.date)
  const [time, setTime] = useState(activity.time)
  const [details, setDetails] = useState(activity.details)
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    await onSave(activity.id, { status, notes, date, time, details })
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-ui-surface border border-ui-border rounded-xl shadow-xl w-full max-w-lg mx-4">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border">
          <div>
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider font-semibold">Edit Activity — {activity.id}</p>
            <p className="text-sm font-semibold text-ui-text mt-0.5">{activity.activity_type}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-ui-hover text-ui-text-2"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Status</label>
            <div className="flex flex-wrap gap-2">
              {ACTIVITY_STATUSES.map(s => (
                <button key={s} onClick={() => setStatus(s)}
                  className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                    status === s ? 'bg-ui-accent text-ui-on-accent border-ui-accent' : 'border-ui-border text-ui-text-2 hover:border-ui-accent/60'
                  }`}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Date</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Time</label>
              <input type="time" value={time} onChange={e => setTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Activity Details</label>
            <textarea value={details} onChange={e => setDetails(e.target.value)} rows={3}
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent resize-none" />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Concierge Notes</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              placeholder="Internal notes for the concierge team…"
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent resize-none placeholder:text-ui-text-2" />
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-ui-border">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" icon={saving ? <Spinner size="sm" /> : <Check className="w-3.5 h-3.5" />} onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </Button>
        </div>
      </div>
    </div>
  )
}

/* ─── Mark Complete Modal ──────────────────────────────────────────── */
function CompleteModal({ activity, onClose, onComplete }: {
  activity: Activity
  onClose: () => void
  onComplete: (id: string, employeeId: string) => Promise<void>
}) {
  const [empId, setEmpId] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleConfirm = async () => {
    if (!empId.trim()) { setError('Employee ID is required.'); return }
    setSaving(true)
    await onComplete(activity.id, empId.trim())
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-ui-surface border border-ui-border rounded-xl shadow-xl w-full max-w-md mx-4">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-400" />
            <p className="text-sm font-semibold text-ui-text">Mark Activity as Completed</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-ui-hover text-ui-text-2"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div className="p-3 rounded-lg bg-ui-bg border border-ui-border">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider font-semibold">Activity</p>
            <p className="text-sm font-medium text-ui-text mt-1">{activity.activity_type}</p>
            <p className="text-xs text-ui-text-2 mt-0.5">
              Room {activity.room_number} &middot; {activity.guest_name} &middot; {activity.date} {activity.time}
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">
              Employee ID <span className="text-red-400">*</span>
            </label>
            <input value={empId} onChange={e => { setEmpId(e.target.value); setError('') }}
              placeholder="e.g. E018" autoFocus
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent placeholder:text-ui-text-2" />
            {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
            <p className="text-xs text-ui-text-2 mt-1.5">Enter your Employee ID to confirm you are marking this activity as completed.</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-ui-border">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm"
            icon={saving ? <Spinner size="sm" /> : <Check className="w-3.5 h-3.5" />}
            onClick={handleConfirm} disabled={saving}>
            {saving ? 'Saving…' : 'Confirm Complete'}
          </Button>
        </div>
      </div>
    </div>
  )
}

/* ─── Cancel Activity Modal ────────────────────────────────────────── */
function CancelModal({ activity, onClose, onCancel }: {
  activity: Activity
  onClose: () => void
  onCancel: (id: string, reason: string, employeeId: string, refundAmount: number) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [empId, setEmpId] = useState('')
  const [errors, setErrors] = useState<{ reason?: string; empId?: string }>({})
  const [saving, setSaving] = useState(false)

  const dp = (activity.activity_price ?? 0) * 0.5
  const isLateCancel = LATE_CANCEL_STATUSES.includes(activity.status)
  const refund = isLateCancel ? dp * 0.20 : dp
  const forfeited = dp - refund

  const handleConfirm = async () => {
    const errs: { reason?: string; empId?: string } = {}
    if (!reason.trim()) errs.reason = 'Cancellation reason is required.'
    if (!empId.trim()) errs.empId = 'Employee ID is required.'
    if (Object.keys(errs).length) { setErrors(errs); return }
    setSaving(true)
    await onCancel(activity.id, reason.trim(), empId.trim(), refund)
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-ui-surface border border-ui-border rounded-xl shadow-xl w-full max-w-md mx-4">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border">
          <div className="flex items-center gap-2">
            <Ban className="w-4 h-4 text-red-400" />
            <p className="text-sm font-semibold text-ui-text">Cancel Activity</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-ui-hover text-ui-text-2"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-5 py-4 space-y-4">
          {/* Activity context */}
          <div className="p-3 rounded-lg bg-ui-bg border border-ui-border">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider font-semibold">Activity</p>
            <p className="text-sm font-medium text-ui-text mt-1">{activity.activity_type}</p>
            <p className="text-xs text-ui-text-2 mt-0.5">
              Room {activity.room_number} &middot; {activity.guest_name} &middot; {activity.date} at {activity.time}
            </p>
          </div>

          {/* Refund policy */}
          {dp > 0 && (
            <div className={`p-3 rounded-lg border ${isLateCancel ? 'border-orange-500/30 bg-orange-500/5' : 'border-emerald-500/30 bg-emerald-500/5'}`}>
              <p className={`text-[11px] font-semibold uppercase tracking-wider mb-2 ${isLateCancel ? 'text-orange-400' : 'text-emerald-400'}`}>
                Refund Policy
              </p>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-ui-text-2">Activity Price</span>
                  <span className="text-ui-text font-medium">${(activity.activity_price ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ui-text-2">50% Downpayment Charged</span>
                  <span className="text-ui-text font-medium">${dp.toFixed(2)}</span>
                </div>
                <div className="border-t border-ui-border pt-1 mt-1" />
                {isLateCancel ? (
                  <>
                    <p className="text-orange-400 font-medium">Late cancellation — activity already booked</p>
                    <div className="flex justify-between">
                      <span className="text-ui-text-2">Refund to guest (20%)</span>
                      <span className="text-emerald-400 font-semibold">${refund.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ui-text-2">Forfeited by guest (80%)</span>
                      <span className="text-red-400 font-semibold">${forfeited.toFixed(2)}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-emerald-400 font-medium">Booking not yet confirmed — full refund applies</p>
                    <div className="flex justify-between">
                      <span className="text-ui-text-2">Full refund to guest</span>
                      <span className="text-emerald-400 font-semibold">${refund.toFixed(2)}</span>
                    </div>
                  </>
                )}
                <p className="text-ui-text-2/70 italic pt-1">Refund applied automatically to guest bill at checkout.</p>
              </div>
            </div>
          )}

          {/* Cancellation Reason */}
          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">
              Reason for Cancellation <span className="text-red-400">*</span>
            </label>
            <textarea value={reason}
              onChange={e => { setReason(e.target.value); setErrors(prev => ({ ...prev, reason: undefined })) }}
              rows={3} placeholder="Describe why this activity is being cancelled…"
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent resize-none placeholder:text-ui-text-2" />
            {errors.reason && <p className="text-xs text-red-400 mt-1">{errors.reason}</p>}
          </div>

          {/* Employee ID */}
          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">
              Employee ID <span className="text-red-400">*</span>
            </label>
            <input value={empId}
              onChange={e => { setEmpId(e.target.value); setErrors(prev => ({ ...prev, empId: undefined })) }}
              placeholder="e.g. E018"
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent placeholder:text-ui-text-2" />
            {errors.empId && <p className="text-xs text-red-400 mt-1">{errors.empId}</p>}
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-ui-border">
          <Button variant="ghost" size="sm" onClick={onClose}>Back</Button>
          <button
            onClick={handleConfirm} disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-red-500 hover:bg-red-600 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            {saving ? <Spinner size="sm" /> : <Ban className="w-3.5 h-3.5" />}
            {saving ? 'Cancelling…' : 'Confirm Cancellation'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─── Add Activity Modal ───────────────────────────────────────────── */
const PREMIUM_CONCIERGE = [
  { id: 'E018', name: 'Isabella Monroe' },
  { id: 'E019', name: 'Luca Ferraro' },
  { id: 'E020', name: 'Yuna Park' },
  { id: 'E021', name: 'Diego Santos' },
  { id: 'E022', name: 'Aisha Nkrumah' },
  { id: 'E023', name: 'Benjamin Walsh' },
  { id: 'E024', name: 'Sofia Rossi' },
]

const PREMIUM_ROOMS = ['501', '502', '503', '504', '505', '506', '507']

function AddModal({ onClose, onAdd }: {
  onClose: () => void
  onAdd: (activity: Omit<Activity, 'id'>) => void
}) {
  const [form, setForm] = useState({
    room_number: '501', guest_name: '', concierge_id: 'E018', concierge_name: 'Isabella Monroe',
    activity_type: '', date: '', time: '', details: '', status: 'Pending', notes: '',
    activity_price: '',
    payment_method: '' as '' | 'cash' | 'charge_to_bill',
  })
  const [saving, setSaving] = useState(false)
  const [paymentError, setPaymentError] = useState(false)

  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }))

  const handleConciergeChange = (id: string) => {
    const c = PREMIUM_CONCIERGE.find(c => c.id === id)
    if (c) { set('concierge_id', c.id); set('concierge_name', c.name) }
  }

  const price = form.activity_price ? parseFloat(form.activity_price) : 0
  const downpayment = price * 0.5

  const handleAdd = async () => {
    if (!form.activity_type || !form.date || !form.time) return
    if (!form.payment_method) { setPaymentError(true); return }
    setSaving(true)
    await onAdd({
      room_number: form.room_number,
      guest_name: form.guest_name,
      concierge_id: form.concierge_id,
      concierge_name: form.concierge_name,
      activity_type: form.activity_type,
      date: form.date,
      time: form.time,
      details: form.details,
      status: form.status,
      notes: form.notes,
      activity_price: price || undefined,
      payment_method: form.payment_method,
      downpayment_paid: form.payment_method === 'charge_to_bill',
    })
    setSaving(false)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-ui-surface border border-ui-border rounded-xl shadow-xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border sticky top-0 bg-ui-surface">
          <p className="text-sm font-semibold text-ui-text">Add New Activity</p>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-ui-hover text-ui-text-2"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Room</label>
              <select value={form.room_number} onChange={e => set('room_number', e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent">
                {PREMIUM_ROOMS.map(r => <option key={r} value={r}>Room {r} — {ROOM_TYPE[r]}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Status</label>
              <select value={form.status} onChange={e => set('status', e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent">
                {ACTIVITY_STATUSES.filter(s => s !== 'Completed' && s !== 'Cancelled').map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Guest Name</label>
            <input value={form.guest_name} onChange={e => set('guest_name', e.target.value)} placeholder="e.g. John & Jane Doe"
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent placeholder:text-ui-text-2" />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Concierge</label>
            <select value={form.concierge_id} onChange={e => handleConciergeChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent">
              {PREMIUM_CONCIERGE.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Activity Type</label>
            <input value={form.activity_type} onChange={e => set('activity_type', e.target.value)} placeholder="e.g. Snorkeling, Wine Tasting, Spa…"
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent placeholder:text-ui-text-2" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Date</label>
              <input type="date" value={form.date} onChange={e => set('date', e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Time</label>
              <input type="time" value={form.time} onChange={e => set('time', e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Activity Details</label>
            <textarea value={form.details} onChange={e => set('details', e.target.value)} rows={3} placeholder="Describe the activity, what's included, special arrangements…"
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent resize-none placeholder:text-ui-text-2" />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">Concierge Notes</label>
            <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} placeholder="Internal notes, dietary restrictions, special requests…"
              className="w-full px-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent resize-none placeholder:text-ui-text-2" />
          </div>

          {/* Activity Price */}
          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">
              Activity Price (USD)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ui-text-2 font-semibold pointer-events-none">$</span>
              <input type="number" min="0" step="0.01" value={form.activity_price}
                onChange={e => set('activity_price', e.target.value)} placeholder="0.00"
                className="w-full pl-7 pr-3 py-2 rounded-lg border border-ui-border bg-ui-bg text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent placeholder:text-ui-text-2" />
            </div>
            {downpayment > 0 && (
              <p className="text-xs text-amber-400 mt-1.5 flex items-center gap-1">
                <span className="font-semibold">50% downpayment required:</span>
                <span className="font-bold">${downpayment.toFixed(2)}</span>
                <span className="text-ui-text-2">charged to guest upon booking</span>
              </p>
            )}
          </div>

          {/* Payment Method — required */}
          <div>
            <label className="block text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider mb-1.5">
              Payment Method <span className="text-red-400">*</span>
            </label>
            <div className="flex gap-3">
              {[
                { value: 'cash' as const, label: 'Cash', sub: 'Collect from guest directly' },
                { value: 'charge_to_bill' as const, label: 'Charge to Room Bill', sub: 'Auto-applied at checkout' },
              ].map(opt => (
                <button key={opt.value} type="button"
                  onClick={() => { setForm(f => ({ ...f, payment_method: opt.value })); setPaymentError(false) }}
                  className={`flex-1 p-3 rounded-lg border-2 text-left transition-colors ${
                    form.payment_method === opt.value
                      ? 'border-ui-accent bg-ui-accent/5'
                      : `border-ui-border hover:border-ui-accent/40 ${paymentError ? 'border-red-400/60' : ''}`
                  }`}>
                  <div className="flex items-center gap-2">
                    <div className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                      form.payment_method === opt.value ? 'border-ui-accent bg-ui-accent' : 'border-ui-text-2'
                    }`}>
                      {form.payment_method === opt.value && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                    <span className={`text-sm font-medium ${form.payment_method === opt.value ? 'text-ui-accent' : 'text-ui-text'}`}>
                      {opt.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-ui-text-2 mt-1 pl-5">{opt.sub}</p>
                </button>
              ))}
            </div>
            {paymentError && <p className="text-xs text-red-400 mt-1.5">Please select a payment method before submitting.</p>}
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-ui-border sticky bottom-0 bg-ui-surface">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm"
            icon={saving ? <Spinner size="sm" /> : <Plus className="w-3.5 h-3.5" />}
            onClick={handleAdd}
            disabled={saving || !form.activity_type || !form.date || !form.time}>
            {saving ? 'Adding…' : 'Add Activity'}
          </Button>
        </div>
      </div>
    </div>
  )
}

/* ─── Activity Table ───────────────────────────────────────────────── */
type TableMode = 'active' | 'completed' | 'cancelled'

function ActivityTable({ activities, onEdit, onComplete, onCancel, mode = 'active' }: {
  activities: Activity[]
  onEdit: (a: Activity) => void
  onComplete?: (a: Activity) => void
  onCancel?: (a: Activity) => void
  mode?: TableMode
}) {
  const activeCols    = ['Room', 'Guest', 'Concierge', 'Activity', 'Date & Time', 'Details', '$', 'Status', '']
  const completedCols = ['Room', 'Guest', 'Concierge', 'Activity', 'Date & Time', 'Details', 'Completed By', '$', 'Status', '']
  const cancelledCols = ['Room', 'Guest', 'Activity', 'Date & Time', 'Cancelled By', 'Reason', 'Refund', 'Status', '']
  const cols = mode === 'cancelled' ? cancelledCols : mode === 'completed' ? completedCols : activeCols

  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 shadow-card overflow-hidden">
      <div className="overflow-x-auto bg-ui-surface">
        <table className="w-full">
          <thead>
            <tr className="border-b border-ui-border">
              {cols.map(col => (
                <th key={col} className={`text-left py-2.5 px-4 text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap ${
                  col === '$' ? 'text-amber-400 text-center' : 'text-ui-text-2'
                }`}>
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-border">
            {activities.length === 0 ? (
              <tr>
                <td colSpan={cols.length} className="py-8 text-center text-sm text-ui-text-2">
                  No activities found.
                </td>
              </tr>
            ) : activities.map(activity => (
              <tr key={activity.id} className="hover:bg-amber-500/10 transition-colors cursor-default">

                {/* Room */}
                <td className="py-3 px-4 whitespace-nowrap">
                  <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-semibold ${ROOM_COLORS[activity.room_number] ?? 'bg-ui-surface text-ui-text border-ui-border'}`}>
                    {activity.room_number}
                  </div>
                  <p className="text-[10px] text-ui-text-2 mt-0.5 whitespace-nowrap">{ROOM_TYPE[activity.room_number] ?? ''}</p>
                </td>

                {/* Guest (active + completed) */}
                {mode !== 'cancelled' && (
                  <td className="py-3 px-4">
                    <span className="text-sm font-medium text-ui-text">{activity.guest_name}</span>
                  </td>
                )}

                {/* Concierge (active + completed) */}
                {mode !== 'cancelled' && (
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="text-sm text-ui-text">{activity.concierge_name}</span>
                  </td>
                )}

                {/* Activity type (+ guest name inline for cancelled) */}
                <td className="py-3 px-4 whitespace-nowrap">
                  <span className="text-sm font-medium text-ui-text">{activity.activity_type}</span>
                  {mode === 'cancelled' && (
                    <p className="text-[10px] text-ui-text-2 mt-0.5">{activity.guest_name}</p>
                  )}
                </td>

                {/* Date & Time */}
                <td className="py-3 px-4 whitespace-nowrap">
                  <span className="text-sm tabular-nums text-ui-text">{activity.date}</span>
                  <span className="mx-1 text-ui-text-2">·</span>
                  <span className="text-sm tabular-nums text-ui-text-2">{activity.time}</span>
                </td>

                {/* Details (active + completed) */}
                {mode !== 'cancelled' && (
                  <td className="py-3 px-4 max-w-xs">
                    <p className="text-sm text-ui-text-2 line-clamp-2">{activity.details}</p>
                    {activity.notes && (
                      <p className="text-[11px] text-ui-text-2/70 mt-0.5 italic line-clamp-1">Note: {activity.notes}</p>
                    )}
                  </td>
                )}

                {/* Completed By (completed only) */}
                {mode === 'completed' && (
                  <td className="py-3 px-4 whitespace-nowrap">
                    {activity.completed_by ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-400">
                        <CheckCircle className="w-3 h-3" />{activity.completed_by}
                      </span>
                    ) : (
                      <span className="text-sm text-ui-text-2">—</span>
                    )}
                  </td>
                )}

                {/* Cancelled By (cancelled only) */}
                {mode === 'cancelled' && (
                  <td className="py-3 px-4 whitespace-nowrap">
                    {activity.cancelled_by ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/10 border border-red-500/30 text-xs font-semibold text-red-400">
                        <Ban className="w-3 h-3" />{activity.cancelled_by}
                      </span>
                    ) : (
                      <span className="text-sm text-ui-text-2">—</span>
                    )}
                  </td>
                )}

                {/* Cancellation Reason (cancelled only) */}
                {mode === 'cancelled' && (
                  <td className="py-3 px-4 max-w-xs">
                    <p className="text-sm text-ui-text-2 line-clamp-2">{activity.cancellation_reason ?? '—'}</p>
                  </td>
                )}

                {/* Refund Amount (cancelled only) */}
                {mode === 'cancelled' && (
                  <td className="py-3 px-4 whitespace-nowrap">
                    {activity.refund_amount != null && activity.refund_amount > 0 ? (
                      <span className="text-sm font-semibold text-emerald-400">${activity.refund_amount.toFixed(2)}</span>
                    ) : (
                      <span className="text-sm text-ui-text-2">—</span>
                    )}
                  </td>
                )}

                {/* $ Payment Indicator (active + completed) */}
                {mode !== 'cancelled' && (
                  <td className="py-3 px-4 text-center whitespace-nowrap">
                    <div
                      title={
                        activity.downpayment_paid
                          ? `Downpayment received · $${((activity.activity_price ?? 0) * 0.5).toFixed(2)}`
                          : activity.payment_method
                            ? `Downpayment pending · ${activity.payment_method === 'cash' ? 'Cash' : 'Charge to Bill'}`
                            : 'No payment info'
                      }>
                      <span className={`text-base font-bold leading-none block ${
                        activity.downpayment_paid
                          ? 'text-emerald-400'
                          : activity.payment_method
                            ? 'text-amber-400/50'
                            : 'text-ui-text-2/20'
                      }`}>$</span>
                      {activity.activity_price && activity.activity_price > 0 && (
                        <span className={`text-[9px] tabular-nums block mt-0.5 ${
                          activity.downpayment_paid ? 'text-emerald-400/60' : 'text-ui-text-2/25'
                        }`}>
                          {(activity.activity_price * 0.5).toFixed(0)}
                        </span>
                      )}
                    </div>
                  </td>
                )}

                {/* Status */}
                <td className="py-3 px-4 whitespace-nowrap">
                  <StatusBadge label={activity.status} variant={activityStatusVariant(activity.status)} />
                </td>

                {/* Actions */}
                <td className="py-3 px-4">
                  <div className="flex items-center gap-1">
                    {mode === 'active' && onCancel && (
                      <button onClick={() => onCancel(activity)} title="Cancel activity"
                        className="p-1.5 rounded-md hover:bg-red-500/10 text-ui-text-2 hover:text-red-400 transition-colors">
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {mode === 'active' && onComplete && (
                      <button onClick={() => onComplete(activity)} title="Mark as Completed"
                        className="p-1.5 rounded-md hover:bg-emerald-500/10 text-ui-text-2 hover:text-emerald-400 transition-colors">
                        <CheckCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button onClick={() => onEdit(activity)} title="Edit activity"
                      className="p-1.5 rounded-md hover:bg-ui-hover text-ui-text-2 hover:text-ui-text transition-colors">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ─── Main Tab ─────────────────────────────────────────────────────── */
type ContentTab = 'active' | 'completed' | 'cancelled'

export function PremiumConciergeTab() {
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Activity | null>(null)
  const [adding, setAdding] = useState(false)
  const [completing, setCompleting] = useState<Activity | null>(null)
  const [cancelling, setCancelling] = useState<Activity | null>(null)
  const [filterRoom, setFilterRoom] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')
  const [contentTab, setContentTab] = useState<ContentTab>('active')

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

  const handleSave = async (id: string, patch: Partial<Activity>) => {
    await fetch(`/api/concierge-activities/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    fetchData()
  }

  const handleAdd = async (data: Omit<Activity, 'id'>) => {
    await fetch('/api/concierge-activities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    fetchData()
  }

  const handleComplete = async (id: string, employeeId: string) => {
    await fetch(`/api/concierge-activities/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Completed', completed_by: employeeId, downpayment_paid: true }),
    })
    fetchData()
  }

  const handleCancel = async (id: string, reason: string, employeeId: string, refundAmount: number) => {
    await fetch(`/api/concierge-activities/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Cancelled', cancellation_reason: reason, cancelled_by: employeeId, refund_amount: refundAmount }),
    })
    fetchData()
  }

  const roomFiltered = activities.filter(a => filterRoom === 'all' || a.room_number === filterRoom)

  const activeActivities = sortByDateTime(
    roomFiltered
      .filter(a => a.status !== 'Completed' && a.status !== 'Cancelled')
      .filter(a => filterStatus === 'all' || a.status === filterStatus)
  )

  const completedActivities = sortByDateTime(roomFiltered.filter(a => a.status === 'Completed'))
  const cancelledActivities = sortByDateTime(roomFiltered.filter(a => a.status === 'Cancelled'))

  const total     = activities.length
  const upcoming  = activities.filter(a => ['Pending', 'Upcoming', 'Confirmed'].includes(a.status)).length
  const inProg    = activities.filter(a => a.status === 'In Progress').length
  const completed = activities.filter(a => a.status === 'Completed').length

  if (loading) return (
    <div className="flex-1 flex items-center justify-center py-12">
      <Spinner size="lg" label="Loading activities…" />
    </div>
  )

  const currentCount = contentTab === 'active' ? activeActivities.length : contentTab === 'completed' ? completedActivities.length : cancelledActivities.length

  return (
    <div className="space-y-5">
      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Total Activities" value={total}     icon={<Star className="w-5 h-5" />} color="amber" />
        <StatCard label="Upcoming"         value={upcoming}  icon={<Calendar className="w-5 h-5" />} color="blue" />
        <StatCard label="In Progress"      value={inProg}    icon={<Clock className="w-5 h-5" />} color="orange" />
        <StatCard label="Completed"        value={completed} icon={<Check className="w-5 h-5" />} color="emerald" />
      </div>

      {/* Filters + Add */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <select value={filterRoom} onChange={e => setFilterRoom(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-ui-border bg-ui-surface text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent">
            <option value="all">All Rooms</option>
            {['501','502','503','504','505','506','507'].map(r => (
              <option key={r} value={r}>Room {r} — {ROOM_TYPE[r]}</option>
            ))}
          </select>
          {contentTab === 'active' && (
            <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-ui-border bg-ui-surface text-sm text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent">
              <option value="all">All Statuses</option>
              {ACTIVITY_STATUSES.filter(s => s !== 'Completed' && s !== 'Cancelled').map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchData}>Refresh</Button>
          <Button variant="primary" size="sm" icon={<Plus className="w-3.5 h-3.5" />} onClick={() => setAdding(true)}>Add Activity</Button>
        </div>
      </div>

      {/* Content Tabs */}
      <div className="border-b border-ui-border">
        <div className="flex gap-0.5">
          <button onClick={() => setContentTab('active')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              contentTab === 'active' ? 'border-ui-accent text-ui-accent' : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}>
            Active Activities
            <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${contentTab === 'active' ? 'bg-ui-accent/15 text-ui-accent' : 'bg-ui-bg text-ui-text-2'}`}>
              {activeActivities.length}
            </span>
          </button>

          <button onClick={() => setContentTab('completed')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              contentTab === 'completed' ? 'border-emerald-400 text-emerald-400' : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}>
            <CheckCircle className="w-3.5 h-3.5" />
            Completed
            <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${contentTab === 'completed' ? 'bg-emerald-400/15 text-emerald-400' : 'bg-ui-bg text-ui-text-2'}`}>
              {completedActivities.length}
            </span>
          </button>

          <button onClick={() => setContentTab('cancelled')}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              contentTab === 'cancelled' ? 'border-red-400 text-red-400' : 'border-transparent text-ui-text-2 hover:text-ui-text'
            }`}>
            <Ban className="w-3.5 h-3.5" />
            Cancelled
            <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${contentTab === 'cancelled' ? 'bg-red-400/15 text-red-400' : 'bg-ui-bg text-ui-text-2'}`}>
              {cancelledActivities.length}
            </span>
          </button>
        </div>
      </div>

      {/* Table heading */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-amber-400 flex items-center gap-2">
          <Star className="w-3.5 h-3.5" />
          {contentTab === 'active' ? 'Active Activity Schedule' : contentTab === 'completed' ? 'Completed Activities' : 'Cancelled Activities'}
        </h3>
        <span className="text-xs text-ui-text-2">
          {currentCount} {currentCount !== 1 ? 'activities' : 'activity'} &middot; sorted by date desc
        </span>
      </div>

      {/* Table */}
      {contentTab === 'active' && (
        <ActivityTable activities={activeActivities} onEdit={setEditing} onComplete={setCompleting} onCancel={setCancelling} mode="active" />
      )}
      {contentTab === 'completed' && (
        <ActivityTable activities={completedActivities} onEdit={setEditing} mode="completed" />
      )}
      {contentTab === 'cancelled' && (
        <ActivityTable activities={cancelledActivities} onEdit={setEditing} mode="cancelled" />
      )}

      {editing    && <EditModal activity={editing} onClose={() => setEditing(null)} onSave={handleSave} />}
      {adding     && <AddModal onClose={() => setAdding(false)} onAdd={handleAdd} />}
      {completing && <CompleteModal activity={completing} onClose={() => setCompleting(null)} onComplete={handleComplete} />}
      {cancelling && <CancelModal activity={cancelling} onClose={() => setCancelling(null)} onCancel={handleCancel} />}
    </div>
  )
}
