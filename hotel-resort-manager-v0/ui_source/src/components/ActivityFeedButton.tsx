import { useEffect, useState } from 'react'
import { Activity, X, Bot, User, Cpu, UserCheck, RefreshCw } from 'lucide-react'

interface FeedItem {
  id: string
  timestamp: string
  event_type: string
  actor: string
  actor_type: string
  channel: string
  summary: string
}

const EVENT_LABEL: Record<string, string> = {
  checked_in:            'Check-In',
  checked_out:           'Check-Out',
  reservation_created:   'New Reservation',
  reservation_modified:  'Reservation Modified',
  email_received:        'Email Received',
  email_sent:            'Email Sent',
  cancelled:             'Cancelled',
  agent_action:          'AI Action',
  staff_note:            'Staff Note',
  escalated:             'Escalated',
  upsell_offered:        'Upsell',
  no_show:               'No-Show',
}

const EVENT_COLOR: Record<string, string> = {
  checked_in:           'bg-emerald-500/15 text-emerald-400 border-emerald-500/20',
  checked_out:          'bg-slate-500/15 text-slate-400 border-slate-500/20',
  reservation_created:  'bg-blue-500/15 text-blue-400 border-blue-500/20',
  reservation_modified: 'bg-amber-500/15 text-amber-400 border-amber-500/20',
  email_received:       'bg-purple-500/15 text-purple-400 border-purple-500/20',
  email_sent:           'bg-purple-500/15 text-purple-400 border-purple-500/20',
  cancelled:            'bg-red-500/15 text-red-400 border-red-500/20',
  agent_action:         'bg-violet-500/15 text-violet-400 border-violet-500/20',
  staff_note:           'bg-sky-500/15 text-sky-400 border-sky-500/20',
  escalated:            'bg-orange-500/15 text-orange-400 border-orange-500/20',
  upsell_offered:       'bg-amber-500/15 text-amber-400 border-amber-500/20',
  no_show:              'bg-red-500/15 text-red-400 border-red-500/20',
}

const ACTOR_ICON: Record<string, React.ReactNode> = {
  agent:  <Bot className="w-3 h-3" />,
  staff:  <UserCheck className="w-3 h-3" />,
  guest:  <User className="w-3 h-3" />,
  system: <Cpu className="w-3 h-3" />,
}

const ACTOR_COLOR: Record<string, string> = {
  agent:  'bg-violet-500/20 text-violet-400',
  staff:  'bg-blue-500/20 text-blue-400',
  guest:  'bg-amber-500/20 text-amber-400',
  system: 'bg-slate-500/20 text-slate-400',
}

function formatTs(ts: string): string {
  try {
    const d = new Date(ts)
    if (isNaN(d.getTime())) return ts
    return d.toLocaleString('en-US', {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false,
    })
  } catch {
    return ts
  }
}

export function ActivityFeedButton() {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<FeedItem[]>([])
  const [loading, setLoading] = useState(false)

  const load = () => {
    setLoading(true)
    fetch('/api/activity?limit=80')
      .then(r => r.json())
      .then(data => setItems(data.items ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    const iv = setInterval(load, 10000)
    return () => clearInterval(iv)
  }, [])

  return (
    <div className="fixed bottom-10 right-12 z-40 flex flex-col items-end gap-2">
      {/* Panel */}
      <div
        className={`w-[380px] bg-ui-surface border border-ui-border rounded-xl shadow-2xl flex flex-col overflow-hidden transition-all duration-300 origin-bottom ${
          open ? 'max-h-[520px] opacity-100 scale-y-100' : 'max-h-0 opacity-0 scale-y-95 pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-ui-border flex-shrink-0">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-ui-accent" />
            <span className="text-sm font-semibold text-ui-text">Site Activity Feed</span>
            {items.length > 0 && (
              <span className="text-[10px] font-medium text-ui-text-2 bg-ui-elevated px-1.5 py-0.5 rounded-full border border-ui-border">
                {items.length}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={load}
              className="p-1.5 rounded-md hover:bg-ui-hover text-ui-text-2 hover:text-ui-text transition-colors"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-md hover:bg-ui-hover text-ui-text-2 hover:text-ui-text transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Feed list */}
        <div className="flex-1 overflow-y-auto divide-y divide-ui-border">
          {loading && items.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-xs text-ui-text-2">Loading…</div>
          ) : items.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-xs text-ui-text-2">No activity yet</div>
          ) : items.map(item => (
            <div key={item.id} className="px-4 py-2.5 hover:bg-ui-hover transition-colors">
              <div className="flex items-start gap-2.5">
                {/* Actor icon */}
                <span className={`mt-0.5 flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center ${ACTOR_COLOR[item.actor_type] ?? ACTOR_COLOR.system}`}>
                  {ACTOR_ICON[item.actor_type] ?? ACTOR_ICON.system}
                </span>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                    {/* Event badge */}
                    <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${EVENT_COLOR[item.event_type] ?? 'bg-ui-elevated text-ui-text-2 border-ui-border'}`}>
                      {EVENT_LABEL[item.event_type] ?? item.event_type.replace(/_/g, ' ')}
                    </span>
                    {/* Actor */}
                    <span className="text-[10px] text-ui-text-2 truncate">{item.actor}</span>
                  </div>
                  {/* Summary */}
                  <p className="text-[11px] text-ui-text leading-snug line-clamp-2">{item.summary}</p>
                  {/* Timestamp + channel */}
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[9px] text-ui-text-2 tabular-nums">{formatTs(item.timestamp)}</span>
                    {item.channel && (
                      <>
                        <span className="text-ui-border">·</span>
                        <span className="text-[9px] text-ui-text-2 capitalize">{item.channel.replace(/_/g, ' ')}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* FAB */}
      <button
        onClick={() => setOpen(v => !v)}
        className={`w-11 h-11 rounded-full flex items-center justify-center shadow-lg transition-all duration-200 ${
          open
            ? 'bg-ui-accent text-ui-on-accent rotate-12 scale-95'
            : 'bg-ui-accent text-ui-on-accent hover:scale-105 hover:shadow-xl'
        }`}
        title="Site activity feed"
      >
        <Activity className="w-5 h-5" />
      </button>
    </div>
  )
}
