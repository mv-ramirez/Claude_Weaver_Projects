import { useState, useEffect } from 'react'
import { Plus, RefreshCw, BedDouble, ChevronRight, X, AlertCircle, CheckCircle2, Layers } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { StatusBadge } from '../components/StatusBadge'

// ─── Types ─────────────────────────────────────────────────────────────────────

interface RoomBlock {
  id: string
  block_name: string
  group_name: string | null
  room_type: string | null
  total_rooms: number
  allocated_rooms: number
  check_in: string
  check_out: string
  contracted_rate: number | null
  source: string
  status: 'active' | 'closed' | 'cancelled'
  contact_name: string | null
  contact_email: string | null
  notes: string | null
  created_at: string
}

interface BlockAllocation {
  id: string
  block_id: string
  reservation_id: string | null
  room_number: string | null
  guest_name: string | null
  status: 'held' | 'confirmed' | 'cancelled'
  allocated_at: string
}

interface BlockDetail extends RoomBlock {
  allocations: BlockAllocation[]
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
function fmtDate(d: string) {
  if (!d) return '—'
  const [, m, day] = d.split('-')
  return `${MONTHS[+m - 1]} ${+day}`
}
function nightsBetween(ci: string, co: string) {
  if (!ci || !co) return 0
  try {
    const n = (new Date(co).getTime() - new Date(ci).getTime()) / 86_400_000
    return isNaN(n) ? 0 : Math.max(0, n)
  }
  catch { return 0 }
}

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'neutral' | 'purple'> = {
  active:    'success',
  closed:    'neutral',
  cancelled: 'error',
}
const ALLOC_VARIANT: Record<string, 'success' | 'warning' | 'neutral'> = {
  confirmed: 'success',
  held:      'warning',
  cancelled: 'neutral',
}

// ─── Sub-components ────────────────────────────────────────────────────────────

function StatCard({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="bg-ui-surface border border-ui-border rounded-lg p-4 flex flex-col gap-1">
      <span className="text-xs text-ui-text-2">{label}</span>
      <span className="text-2xl font-semibold text-ui-text tabular-nums">{value}</span>
      {sub && <span className="text-xs text-ui-text-2">{sub}</span>}
    </div>
  )
}

function ProgressBar({ value, total }: { value: number; total: number }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0
  const color = pct >= 100 ? 'bg-emerald-500' : pct >= 75 ? 'bg-amber-500' : 'bg-ui-accent'
  return (
    <div className="flex items-center gap-2 min-w-0">
      <div className="flex-1 h-1.5 bg-ui-border rounded-full overflow-hidden">
        <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <span className="text-xs text-ui-text-2 tabular-nums whitespace-nowrap">{value}/{total}</span>
    </div>
  )
}

// ─── Create Block Modal ────────────────────────────────────────────────────────

function CreateBlockModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({
    block_name: '', group_name: '', room_type: '', total_rooms: '1',
    check_in: '', check_out: '', contracted_rate: '', source: 'Direct',
    contact_name: '', contact_email: '', notes: '',
  })
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')

  function set(k: string, v: string) { setForm(f => ({ ...f, [k]: v })) }

  async function submit() {
    if (!form.block_name.trim()) { setErr('Block name is required'); return }
    if (!form.check_in || !form.check_out) { setErr('Check-in and check-out dates are required'); return }
    if (form.check_out <= form.check_in) { setErr('Check-out must be after check-in'); return }
    const rate = parseFloat(form.contracted_rate)
    if (!form.contracted_rate.trim() || isNaN(rate) || rate <= 0) { setErr('Contracted rate / night must be greater than 0'); return }
    setLoading(true); setErr('')
    try {
      const r = await fetch('/api/room-blocks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          total_rooms: parseInt(form.total_rooms) || 1,
          contracted_rate: rate,
        }),
      })
      if (!r.ok) { const d = await r.json(); setErr(d.detail || 'Failed to create block'); return }
      onCreated()
    } catch { setErr('Network error') }
    finally { setLoading(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-ui-surface border border-ui-border rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border">
          <h2 className="text-sm font-semibold text-ui-text">New Group / Room Block</h2>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          {err && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-ui-error-bg border border-ui-error/30 text-xs text-ui-error">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />{err}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Block name *</label>
              <input value={form.block_name} onChange={e => set('block_name', e.target.value)} placeholder="e.g. Smith Wedding" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="col-span-2 flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Group name</label>
              <input value={form.group_name} onChange={e => set('group_name', e.target.value)} placeholder="Full group name for communications" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Room type</label>
              <select value={form.room_type} onChange={e => set('room_type', e.target.value)} className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent">
                <option value="">Any</option>
                {['Standard','Deluxe','Suite','Penthouse','Honeymoon Suite','Seaside Suite','Moonlight Suite','Nature View Suite'].map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Total rooms *</label>
              <input type="number" min="1" max="100" value={form.total_rooms} onChange={e => set('total_rooms', e.target.value)} className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Check-in *</label>
              <input type="date" value={form.check_in} onChange={e => set('check_in', e.target.value)} className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Check-out *</label>
              <input type="date" value={form.check_out} onChange={e => set('check_out', e.target.value)} className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Contracted rate / night</label>
              <input type="number" min="0" step="0.01" value={form.contracted_rate} onChange={e => set('contracted_rate', e.target.value)} placeholder="0.00" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Source</label>
              <select value={form.source} onChange={e => set('source', e.target.value)} className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent">
                {['Direct','Corporate','Travel Agent','OTA','Phone'].map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Contact name</label>
              <input value={form.contact_name} onChange={e => set('contact_name', e.target.value)} placeholder="Group coordinator" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Contact email</label>
              <input type="email" value={form.contact_email} onChange={e => set('contact_email', e.target.value)} placeholder="coordinator@example.com" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
            </div>
            <div className="col-span-2 flex flex-col gap-1">
              <label className="text-xs text-ui-text-2">Notes</label>
              <textarea value={form.notes} onChange={e => set('notes', e.target.value)} rows={2} placeholder="Special arrangements, catering notes..." className="px-3 py-2 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent resize-none" />
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-ui-border">
          <button onClick={onClose} className="h-8 px-4 text-sm rounded-md bg-ui-hover text-ui-text-2 hover:text-ui-text">Cancel</button>
          <button onClick={submit} disabled={loading} className="h-8 px-4 text-sm rounded-md bg-ui-accent text-ui-on-accent hover:bg-ui-accent/90 disabled:opacity-50 flex items-center gap-1.5">
            {loading ? <span className="w-3 h-3 border border-ui-on-accent/40 border-t-ui-on-accent rounded-full animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            Create Block
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Allocate Room Modal ───────────────────────────────────────────────────────

interface AvailableRoom { number: string; type: string; floor: number; beds: string; view: string }

function AllocateModal({ block, onClose, onAllocated }: { block: BlockDetail; onClose: () => void; onAllocated: () => void }) {
  const [form, setForm] = useState({ guest_name: '', room_number: '', reservation_id: '' })
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [availRooms, setAvailRooms] = useState<AvailableRoom[]>([])
  const [roomsLoading, setRoomsLoading] = useState(true)

  const remaining = block.total_rooms - (block.allocated_rooms || 0)

  useEffect(() => {
    const params = new URLSearchParams()
    if (block.check_in)  params.set('check_in',  block.check_in)
    if (block.check_out) params.set('check_out', block.check_out)
    fetch(`/api/rooms?${params}`)
      .then(r => r.json())
      .then(d => {
        // backend already filtered by date conflicts; still exclude non-Available rooms
        let rooms: AvailableRoom[] = (d.rooms ?? []).filter((r: AvailableRoom & { status: string }) => r.status === 'Available')
        if (block.room_type) rooms = rooms.filter(r => r.type === block.room_type)
        setAvailRooms(rooms)
      })
      .catch(() => {})
      .finally(() => setRoomsLoading(false))
  }, [])

  async function submit() {
    if (!form.guest_name.trim()) { setErr('Guest name is required'); return }
    setLoading(true); setErr('')
    try {
      const r = await fetch(`/api/room-blocks/${block.id}/allocate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guest_name: form.guest_name,
          room_number: form.room_number || undefined,
          reservation_id: form.reservation_id || undefined,
        }),
      })
      if (!r.ok) { const d = await r.json(); setErr(d.detail || 'Failed to allocate'); return }
      onAllocated()
    } catch { setErr('Network error') }
    finally { setLoading(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-ui-surface border border-ui-border rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-ui-border flex-shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-ui-text">Allocate Room</h2>
            <p className="text-xs text-ui-text-2 mt-0.5">{block.block_name} · {remaining} room{remaining !== 1 ? 's' : ''} remaining</p>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {err && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-ui-error-bg border border-ui-error/30 text-xs text-ui-error">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />{err}
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label className="text-xs text-ui-text-2">Guest name *</label>
            <input value={form.guest_name} onChange={e => setForm(f => ({ ...f, guest_name: e.target.value }))} placeholder="Full name" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-ui-text-2">Room number <span className="text-ui-text-2/60">(optional — assign later)</span></label>
            <input value={form.room_number} onChange={e => setForm(f => ({ ...f, room_number: e.target.value }))} placeholder="e.g. 401" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
          </div>

          {/* Available rooms */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ui-text-2 uppercase tracking-wide">
                Available Rooms{block.room_type ? ` · ${block.room_type}` : ''}
              </span>
              {!roomsLoading && (
                <span className="text-xs text-ui-text-2">{availRooms.length} available</span>
              )}
            </div>
            {roomsLoading ? (
              <div className="flex items-center gap-2 py-3 text-xs text-ui-text-2">
                <span className="w-3 h-3 border border-ui-border border-t-ui-accent rounded-full animate-spin" />Loading rooms…
              </div>
            ) : availRooms.length === 0 ? (
              <p className="text-xs text-ui-text-2 italic py-2">
                {block.room_type ? `No available ${block.room_type} rooms right now.` : 'No available rooms right now.'}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
                {availRooms.map(r => {
                  const selected = form.room_number === r.number
                  return (
                    <button
                      key={r.number}
                      type="button"
                      onClick={() => setForm(f => ({ ...f, room_number: selected ? '' : r.number }))}
                      className={`flex items-start gap-2 px-3 py-2 rounded-md border text-left transition-colors ${
                        selected
                          ? 'border-ui-accent bg-ui-accent/10 text-ui-accent'
                          : 'border-ui-border bg-ui-bg hover:bg-ui-hover text-ui-text'
                      }`}
                    >
                      <BedDouble className={`w-3.5 h-3.5 flex-shrink-0 mt-0.5 ${selected ? 'text-ui-accent' : 'text-ui-text-2'}`} />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold leading-tight">Room {r.number}</p>
                        <p className="text-[10px] text-ui-text-2 leading-tight truncate">{r.type}</p>
                        <p className="text-[10px] text-ui-text-2 leading-tight truncate">Fl {r.floor} · {r.beds}</p>
                        {r.view && <p className="text-[10px] text-ui-text-2 leading-tight truncate">{r.view}</p>}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs text-ui-text-2">Reservation ID <span className="text-ui-text-2/60">(link existing reservation)</span></label>
            <input value={form.reservation_id} onChange={e => setForm(f => ({ ...f, reservation_id: e.target.value }))} placeholder="RES001" className="h-8 px-3 text-sm bg-ui-bg border border-ui-border rounded-md text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent" />
          </div>
        </div>
        <div className="flex justify-end gap-2 px-5 py-4 border-t border-ui-border flex-shrink-0">
          <button onClick={onClose} className="h-8 px-4 text-sm rounded-md bg-ui-hover text-ui-text-2 hover:text-ui-text">Cancel</button>
          <button onClick={submit} disabled={loading || remaining <= 0} className="h-8 px-4 text-sm rounded-md bg-ui-accent text-ui-on-accent hover:bg-ui-accent/90 disabled:opacity-50 flex items-center gap-1.5">
            {loading ? <span className="w-3 h-3 border border-ui-on-accent/40 border-t-ui-on-accent rounded-full animate-spin" /> : <BedDouble className="w-3.5 h-3.5" />}
            Allocate
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Block Detail Panel ────────────────────────────────────────────────────────

function BlockDetailPanel({ block, onClose, onAllocate, onStatusChange }: {
  block: BlockDetail
  onClose: () => void
  onAllocate: () => void
  onStatusChange: (status: string) => void
}) {
  const nights = nightsBetween(block.check_in, block.check_out)
  const totalValue = (block.contracted_rate ?? 0) * block.total_rooms * nights
  const remaining = block.total_rooms - (block.allocated_rooms || 0)

  return (
    <div className="flex flex-col h-full border-l border-ui-border bg-ui-surface w-80 flex-shrink-0">
      <div className="flex items-center justify-between px-4 py-3 border-b border-ui-border">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ui-text truncate">{block.block_name}</p>
          {block.group_name && <p className="text-xs text-ui-text-2 truncate">{block.group_name}</p>}
        </div>
        <button onClick={onClose} className="w-7 h-7 flex-shrink-0 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2"><X className="w-4 h-4" /></button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Meta */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-ui-text-2">Dates</span>
            <span className="text-sm text-ui-text">{fmtDate(block.check_in)} → {fmtDate(block.check_out)}</span>
            <span className="text-xs text-ui-text-2">{nights} night{nights !== 1 ? 's' : ''}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-ui-text-2">Room type</span>
            <span className="text-sm text-ui-text">{block.room_type || 'Any'}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-ui-text-2">Rate / night</span>
            <span className="text-sm font-medium text-ui-text">${(block.contracted_rate ?? 0).toFixed(0)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-ui-text-2">Block value</span>
            <span className="text-sm font-medium text-emerald-500">${totalValue.toLocaleString()}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-ui-text-2">Source</span>
            <span className="text-sm text-ui-text">{block.source}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-ui-text-2">Status</span>
            <StatusBadge label={block.status} variant={STATUS_VARIANT[block.status] ?? 'neutral'} />
          </div>
        </div>

        {/* Capacity bar */}
        <div className="bg-ui-bg rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-ui-text-2">Allocation</span>
            <span className="text-ui-text font-medium">{block.allocated_rooms}/{block.total_rooms} rooms</span>
          </div>
          <ProgressBar value={block.allocated_rooms || 0} total={block.total_rooms} />
          <p className="text-xs text-ui-text-2">{remaining} room{remaining !== 1 ? 's' : ''} still available</p>
        </div>

        {/* Contact */}
        {(block.contact_name || block.contact_email) && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ui-text-2 uppercase tracking-wide">Contact</span>
            {block.contact_name && <span className="text-sm text-ui-text">{block.contact_name}</span>}
            {block.contact_email && <a href={`mailto:${block.contact_email}`} className="text-xs text-ui-accent hover:underline">{block.contact_email}</a>}
          </div>
        )}

        {/* Notes */}
        {block.notes && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ui-text-2 uppercase tracking-wide">Notes</span>
            <p className="text-xs text-ui-text leading-relaxed">{block.notes}</p>
          </div>
        )}

        {/* Allocations */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-ui-text-2 uppercase tracking-wide">Allocations</span>
            <span className="text-xs text-ui-text-2">{block.allocations.length} guest{block.allocations.length !== 1 ? 's' : ''}</span>
          </div>
          {block.allocations.length === 0 ? (
            <p className="text-xs text-ui-text-2 italic">No rooms allocated yet.</p>
          ) : (
            <div className="space-y-1.5">
              {block.allocations.map(a => (
                <div key={a.id} className="flex items-center gap-2 px-3 py-2 rounded-md bg-ui-bg border border-ui-border">
                  <BedDouble className="w-3.5 h-3.5 text-ui-text-2 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-ui-text truncate">{a.guest_name || 'Guest'}</p>
                    <p className="text-xs text-ui-text-2">
                      {a.room_number ? `Room ${a.room_number}` : 'Room TBD'}
                      {a.reservation_id && <> · <span className="text-ui-accent">{a.reservation_id}</span></>}
                    </p>
                  </div>
                  <StatusBadge label={a.status} variant={ALLOC_VARIANT[a.status] ?? 'neutral'} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="border-t border-ui-border p-3 space-y-2">
        {block.status === 'active' && remaining > 0 && (
          <button onClick={onAllocate} className="w-full h-8 flex items-center justify-center gap-1.5 text-sm rounded-md bg-ui-accent text-ui-on-accent hover:bg-ui-accent/90">
            <Plus className="w-3.5 h-3.5" />Allocate Room
          </button>
        )}
        {block.status === 'active' && (
          <button onClick={() => onStatusChange('closed')} className="w-full h-8 flex items-center justify-center gap-1.5 text-xs rounded-md bg-ui-hover text-ui-text-2 hover:text-ui-text">
            Close Block
          </button>
        )}
        {block.status !== 'cancelled' && (
          <button onClick={() => onStatusChange('cancelled')} className="w-full h-8 flex items-center justify-center gap-1.5 text-xs rounded-md hover:bg-ui-error-bg text-ui-error">
            Cancel Block
          </button>
        )}
      </div>
    </div>
  )
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export function GroupsBlocksPage() {
  const [blocks, setBlocks]           = useState<RoomBlock[]>([])
  const [detail, setDetail]           = useState<BlockDetail | null>(null)
  const [loading, setLoading]         = useState(true)
  const [selectedId, setSelectedId]   = useState<string | null>(null)
  const [showCreate, setShowCreate]   = useState(false)
  const [showAllocate, setShowAllocate] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'closed' | 'cancelled'>('all')
  const [toast, setToast]             = useState<{ msg: string; ok: boolean } | null>(null)

  function showToast(msg: string, ok = true) {
    setToast({ msg, ok })
    setTimeout(() => setToast(null), 3000)
  }

  async function load() {
    setLoading(true)
    try {
      const r = await fetch(`/api/room-blocks?status=${statusFilter}`)
      const d = await r.json()
      setBlocks(d.blocks ?? [])
    } catch {}
    finally { setLoading(false) }
  }

  async function loadDetail(id: string) {
    try {
      const r = await fetch(`/api/room-blocks/${id}`)
      const d = await r.json()
      setDetail(d)
    } catch {}
  }

  async function changeStatus(id: string, status: string) {
    try {
      await fetch(`/api/room-blocks/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      showToast(`Block ${status === 'closed' ? 'closed' : 'cancelled'}`)
      load()
      if (selectedId === id) loadDetail(id)
    } catch { showToast('Failed to update status', false) }
  }

  useEffect(() => { load() }, [statusFilter])

  useEffect(() => {
    if (selectedId) loadDetail(selectedId)
    else setDetail(null)
  }, [selectedId])

  // Stats
  const activeBlocks  = blocks.filter(b => b.status === 'active')
  const totalRooms    = blocks.filter(b => b.status === 'active').reduce((s, b) => s + b.total_rooms, 0)
  const allocatedRooms = blocks.filter(b => b.status === 'active').reduce((s, b) => s + (b.allocated_rooms || 0), 0)
  const blockValue    = activeBlocks.reduce((s, b) => s + (b.contracted_rate ?? 0) * b.total_rooms * nightsBetween(b.check_in, b.check_out), 0)

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      <PageHeader
        title="Groups & Blocks"
        subtitle="Manage group reservations, room blocks, and individual allocations"
        actions={
          <div className="flex items-center gap-2">
            <button onClick={load} className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2" title="Refresh">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={() => setShowCreate(true)} className="h-8 px-3 flex items-center gap-1.5 text-sm rounded-md bg-ui-accent text-ui-on-accent hover:bg-ui-accent/90">
              <Plus className="w-3.5 h-3.5" />New Block
            </button>
          </div>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3 px-4 pt-4">
        <StatCard label="Active blocks" value={activeBlocks.length} />
        <StatCard label="Rooms held" value={totalRooms} sub={`${allocatedRooms} allocated`} />
        <StatCard label="Available rooms" value={Math.max(0, totalRooms - allocatedRooms)} sub="across active blocks" />
        <StatCard label="Total block value" value={`$${blockValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}`} sub="contracted" />
      </div>

      {/* Filter */}
      <div className="flex items-center gap-1 px-4 pt-3">
        {(['all', 'active', 'closed', 'cancelled'] as const).map(s => (
          <button key={s} onClick={() => setStatusFilter(s)}
            className={`h-7 px-3 text-xs rounded-full capitalize transition-colors ${
              statusFilter === s
                ? 'bg-ui-accent text-ui-on-accent'
                : 'bg-ui-hover text-ui-text-2 hover:text-ui-text'
            }`}>
            {s}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex flex-1 min-h-0 overflow-hidden mx-4 mb-4 mt-3 gap-3">
        {/* Table */}
        <div className="flex-1 min-w-0 bg-ui-surface border border-ui-border rounded-lg overflow-hidden flex flex-col">
          <div className="overflow-auto flex-1">
            {loading ? (
              <div className="flex items-center justify-center h-40 text-ui-text-2 text-sm gap-2">
                <span className="w-4 h-4 border border-ui-border border-t-ui-accent rounded-full animate-spin" />Loading...
              </div>
            ) : blocks.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 gap-2 text-ui-text-2">
                <Layers className="w-8 h-8 opacity-30" />
                <p className="text-sm">No {statusFilter === 'all' ? '' : statusFilter + ' '}blocks found</p>
                <button onClick={() => setShowCreate(true)} className="text-xs text-ui-accent hover:underline mt-1">Create the first block</button>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-ui-surface border-b border-ui-border">
                  <tr>
                    {['Block', 'Group', 'Dates', 'Type', 'Allocation', 'Rate', 'Value', 'Status', ''].map(h => (
                      <th key={h} className="text-left text-xs font-medium text-ui-text-2 px-3 py-2.5 whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-border">
                  {blocks.map(b => {
                    const nights = nightsBetween(b.check_in, b.check_out)
                    const value  = (b.contracted_rate ?? 0) * b.total_rooms * nights
                    const active = selectedId === b.id
                    return (
                      <tr key={b.id}
                        onClick={() => setSelectedId(active ? null : b.id)}
                        className={`cursor-pointer transition-colors ${active ? 'bg-ui-accent/5' : 'hover:bg-ui-hover'}`}>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-ui-text">{b.block_name}</p>
                          <p className="text-xs text-ui-text-2">{b.id}</p>
                        </td>
                        <td className="px-3 py-2.5 text-ui-text-2 max-w-[140px]">
                          <p className="truncate">{b.group_name || '—'}</p>
                          {b.contact_name && <p className="text-xs truncate">{b.contact_name}</p>}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <p className="text-ui-text">{fmtDate(b.check_in)} → {fmtDate(b.check_out)}</p>
                          <p className="text-xs text-ui-text-2">{nights}n</p>
                        </td>
                        <td className="px-3 py-2.5 text-ui-text-2 whitespace-nowrap">{b.room_type || 'Any'}</td>
                        <td className="px-3 py-2.5 w-32">
                          <ProgressBar value={b.allocated_rooms || 0} total={b.total_rooms} />
                        </td>
                        <td className="px-3 py-2.5 text-ui-text tabular-nums">${(b.contracted_rate ?? 0).toFixed(0)}</td>
                        <td className="px-3 py-2.5 text-emerald-500 tabular-nums">${value.toLocaleString(undefined, { maximumFractionDigits: 0 })}</td>
                        <td className="px-3 py-2.5">
                          <StatusBadge label={b.status} variant={STATUS_VARIANT[b.status] ?? 'neutral'} />
                        </td>
                        <td className="px-3 py-2.5">
                          <ChevronRight className={`w-4 h-4 text-ui-text-2 transition-transform ${active ? 'rotate-90 text-ui-accent' : ''}`} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Detail panel */}
        {detail && (
          <BlockDetailPanel
            block={detail}
            onClose={() => setSelectedId(null)}
            onAllocate={() => setShowAllocate(true)}
            onStatusChange={s => changeStatus(detail.id, s)}
          />
        )}
      </div>

      {/* Modals */}
      {showCreate && (
        <CreateBlockModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); showToast('Block created'); load() }}
        />
      )}
      {showAllocate && detail && (
        <AllocateModal
          block={detail}
          onClose={() => setShowAllocate(false)}
          onAllocated={() => {
            setShowAllocate(false)
            showToast('Room allocated')
            load()
            loadDetail(detail.id)
          }}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-lg shadow-lg border text-sm font-medium transition-all ${
          toast.ok
            ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
            : 'bg-ui-error-bg border-ui-error/20 text-ui-error'
        }`}>
          {toast.ok
            ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            : <AlertCircle className="w-4 h-4 flex-shrink-0" />}
          {toast.msg}
        </div>
      )}
    </div>
  )
}
