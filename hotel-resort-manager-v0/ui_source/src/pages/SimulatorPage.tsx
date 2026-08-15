import { useState, useEffect, useCallback } from 'react'
import {
  Play, Zap, Bot, RefreshCw, Clock,
  CheckCircle2, AlertCircle, XCircle,
} from 'lucide-react'
import { PageHeader } from '../components/PageHeader'

interface SimRun {
  id: string
  persona_name: string
  persona_email: string
  persona_type: string
  language: string
  thread_id: string | null
  status: 'running' | 'completed' | 'failed'
  turn_count: number
  started_at: string
  completed_at: string | null
  outcome: 'confirmed' | 'escalated' | 'abandoned' | 'error' | null
  notes: string | null
}

interface SimStatus {
  auto_run_active: boolean
  auto_interval_seconds: number
  total_runs: number
  running: number
  completed: number
  outcomes: Record<string, number>
}

const ARCHETYPES = [
  'anniversary_couple', 'family_vacation', 'business_traveler', 'budget_traveler',
  'luxury_guest', 'group_booking', 'vague_guest', 'last_minute',
  'complaint_guest', 'international_traveler',
]

const ARCHETYPE_COLORS: Record<string, string> = {
  anniversary_couple:   'bg-pink-500/10 text-pink-400 border-pink-500/20',
  family_vacation:      'bg-blue-500/10 text-blue-400 border-blue-500/20',
  business_traveler:    'bg-slate-500/10 text-slate-400 border-slate-500/20',
  budget_traveler:      'bg-amber-500/10 text-amber-400 border-amber-500/20',
  luxury_guest:         'bg-purple-500/10 text-purple-400 border-purple-500/20',
  group_booking:        'bg-cyan-500/10 text-cyan-400 border-cyan-500/20',
  vague_guest:          'bg-orange-500/10 text-orange-400 border-orange-500/20',
  last_minute:          'bg-red-500/10 text-red-400 border-red-500/20',
  complaint_guest:      'bg-rose-500/10 text-rose-400 border-rose-500/20',
  international_traveler: 'bg-teal-500/10 text-teal-400 border-teal-500/20',
}

const OUTCOME_CONFIG: Record<string, { label: string; color: string; icon: JSX.Element }> = {
  confirmed: {
    label: 'Confirmed',
    color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  escalated: {
    label: 'Escalated',
    color: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    icon: <AlertCircle className="w-3.5 h-3.5" />,
  },
  abandoned: {
    label: 'Abandoned',
    color: 'bg-ui-hover text-ui-text-2 border-ui-border',
    icon: <XCircle className="w-3.5 h-3.5" />,
  },
  error: {
    label: 'Error',
    color: 'bg-red-500/10 text-red-400 border-red-500/20',
    icon: <XCircle className="w-3.5 h-3.5" />,
  },
}

const INTERVAL_OPTIONS = [
  { label: '30s', value: 30 },
  { label: '1 min', value: 60 },
  { label: '2 min', value: 120 },
  { label: '5 min', value: 300 },
  { label: '10 min', value: 600 },
]

function relativeTime(isoStr: string): string {
  const diff = Date.now() - new Date(isoStr).getTime()
  if (diff < 60000) return 'just now'
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`
  return `${Math.floor(diff / 86400000)}d ago`
}

function archetypeLabel(type: string): string {
  return type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

export function SimulatorPage({ onNavigate }: { onNavigate?: (page: string, extra?: unknown) => void }) {
  const [status, setStatus] = useState<SimStatus>({
    auto_run_active: false,
    auto_interval_seconds: 120,
    total_runs: 0,
    running: 0,
    completed: 0,
    outcomes: {},
  })
  const [runs, setRuns] = useState<SimRun[]>([])
  const [loading, setLoading] = useState(true)
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [selectedArchetype, setSelectedArchetype] = useState('')
  const [togglingAuto, setTogglingAuto] = useState(false)
  const [selectedInterval, setSelectedInterval] = useState(120)

  const fetchAll = useCallback(async () => {
    try {
      const [statusRes, runsRes] = await Promise.all([
        fetch('/api/simulator/status'),
        fetch('/api/simulator/runs?limit=30'),
      ])
      if (statusRes.ok) {
        const s: SimStatus = await statusRes.json()
        setStatus(s)
        setSelectedInterval(s.auto_interval_seconds)
      }
      if (runsRes.ok) {
        const r = await runsRes.json()
        setRuns(r.runs ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll()
    const id = setInterval(fetchAll, 10000)
    return () => clearInterval(id)
  }, [fetchAll])

  async function handleRunOnce() {
    setLaunching(true)
    setLaunchError(null)
    try {
      const body = selectedArchetype ? { persona: { archetype: selectedArchetype } } : {}
      const res = await fetch('/api/simulator/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const d = await res.json()
        setLaunchError(d.detail ?? 'Failed to start simulation')
      } else {
        setTimeout(fetchAll, 1500)
      }
    } catch (e) {
      setLaunchError('Network error — is the server running?')
    } finally {
      setLaunching(false)
    }
  }

  async function handleToggleAuto() {
    const newEnabled = !status.auto_run_active
    setTogglingAuto(true)
    try {
      // Optimistic update
      setStatus(prev => ({ ...prev, auto_run_active: newEnabled }))
      await fetch('/api/simulator/auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: newEnabled, interval_seconds: selectedInterval }),
      })
      await fetchAll()
    } finally {
      setTogglingAuto(false)
    }
  }

  async function handleIntervalChange(val: number) {
    setSelectedInterval(val)
    if (status.auto_run_active) {
      await fetch('/api/simulator/auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, interval_seconds: val }),
      })
    }
  }

  const totalOutcomes = Object.values(status.outcomes).reduce((a, b) => a + b, 0)

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex-shrink-0 px-6 pt-5 pb-4 border-b border-ui-border bg-ui-surface">
        <div className="flex items-center justify-between">
          <PageHeader
            title="Email Simulator"
            subtitle="AI-powered guest conversation simulation"
          />
          <button
            onClick={fetchAll}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-ui-border bg-ui-hover text-ui-text-2 hover:text-ui-text"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="flex gap-5 p-6 h-full min-h-0">

          {/* Left panel — 40% */}
          <div className="w-[40%] flex-shrink-0 flex flex-col gap-4">

            {/* Auto-Run Control */}
            <div className="bg-ui-surface border border-ui-border rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-ui-accent" />
                  <span className="text-sm font-semibold text-ui-text">Auto-Run</span>
                </div>
                <div className="flex items-center gap-2">
                  {status.auto_run_active && (
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                    </span>
                  )}
                  <span className={`text-xs font-medium ${status.auto_run_active ? 'text-emerald-400' : 'text-ui-text-2'}`}>
                    {status.auto_run_active ? 'Active' : 'Inactive'}
                  </span>
                </div>
              </div>

              <button
                onClick={handleToggleAuto}
                disabled={togglingAuto}
                className={`w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  status.auto_run_active
                    ? 'bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20'
                    : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20'
                } disabled:opacity-50`}
              >
                <Zap className="w-4 h-4" />
                {status.auto_run_active ? 'Disable Auto-Run' : 'Enable Auto-Run'}
              </button>

              <div className="mt-3">
                <p className="text-[11px] text-ui-text-2 mb-1.5">Interval between runs</p>
                <div className="flex gap-1.5 flex-wrap">
                  {INTERVAL_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => handleIntervalChange(opt.value)}
                      className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                        selectedInterval === opt.value
                          ? 'bg-ui-accent/10 text-ui-accent border-ui-accent/30'
                          : 'bg-ui-hover text-ui-text-2 border-ui-border hover:text-ui-text'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Run Once */}
            <div className="bg-ui-surface border border-ui-border rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <Play className="w-4 h-4 text-ui-accent" />
                <span className="text-sm font-semibold text-ui-text">Run Once</span>
              </div>

              <div className="mb-3">
                <label className="text-[11px] text-ui-text-2 mb-1.5 block">Persona archetype (optional)</label>
                <select
                  value={selectedArchetype}
                  onChange={e => setSelectedArchetype(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
                >
                  <option value="">Random persona</option>
                  {ARCHETYPES.map(a => (
                    <option key={a} value={a}>{archetypeLabel(a)}</option>
                  ))}
                </select>
              </div>

              <button
                onClick={handleRunOnce}
                disabled={launching}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-ui-accent text-ui-on-accent hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                {launching ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                {launching ? 'Launching...' : 'Run Simulation'}
              </button>

              {launchError && (
                <div className="mt-2 flex items-start gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                  <span>{launchError}</span>
                </div>
              )}
            </div>

            {/* Stats */}
            <div className="bg-ui-surface border border-ui-border rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <Bot className="w-4 h-4 text-ui-accent" />
                <span className="text-sm font-semibold text-ui-text">Statistics</span>
              </div>

              <div className="grid grid-cols-3 gap-2 mb-4">
                <div className="bg-ui-bg rounded-lg border border-ui-border px-3 py-2 text-center">
                  <div className="text-xl font-bold text-ui-text">{status.total_runs}</div>
                  <div className="text-[10px] text-ui-text-2 mt-0.5">Total</div>
                </div>
                <div className="bg-ui-bg rounded-lg border border-ui-border px-3 py-2 text-center">
                  <div className="text-xl font-bold text-blue-400">{status.running}</div>
                  <div className="text-[10px] text-ui-text-2 mt-0.5">Running</div>
                </div>
                <div className="bg-ui-bg rounded-lg border border-ui-border px-3 py-2 text-center">
                  <div className="text-xl font-bold text-emerald-400">{status.completed}</div>
                  <div className="text-[10px] text-ui-text-2 mt-0.5">Done</div>
                </div>
              </div>

              {/* Outcome bars */}
              {totalOutcomes > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] text-ui-text-2 font-medium">Outcomes</p>
                  {(['confirmed', 'escalated', 'abandoned', 'error'] as const).map(outcome => {
                    const count = status.outcomes[outcome] ?? 0
                    const pct = totalOutcomes > 0 ? Math.round((count / totalOutcomes) * 100) : 0
                    const cfg = OUTCOME_CONFIG[outcome]
                    return (
                      <div key={outcome} className="flex items-center gap-2">
                        <span className={`text-[10px] font-medium w-20 flex-shrink-0 ${cfg.color.split(' ')[1]}`}>
                          {cfg.label}
                        </span>
                        <div className="flex-1 bg-ui-bg rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              outcome === 'confirmed' ? 'bg-emerald-400' :
                              outcome === 'escalated' ? 'bg-amber-400' :
                              outcome === 'abandoned' ? 'bg-ui-text-2' : 'bg-red-400'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-ui-text-2 w-8 text-right flex-shrink-0">{count}</span>
                      </div>
                    )
                  })}
                </div>
              )}

              {totalOutcomes === 0 && (
                <p className="text-xs text-ui-text-2 text-center py-2">No completed runs yet</p>
              )}
            </div>
          </div>

          {/* Right panel — 60% */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-ui-text">Run History</h2>
              <span className="text-xs text-ui-text-2">{runs.length} runs</span>
            </div>

            {runs.length === 0 && !loading ? (
              <div className="flex flex-col items-center justify-center flex-1 gap-3 text-center">
                <Bot className="w-12 h-12 text-ui-border" />
                <p className="text-ui-text-2 text-sm">No simulations run yet</p>
                <p className="text-ui-text-2 text-xs">Click "Run Simulation" to start your first guest conversation</p>
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto flex-1 pr-1">
                {runs.map(run => {
                  const outcomeCfg = run.outcome ? OUTCOME_CONFIG[run.outcome] : null
                  const archetypeColor = ARCHETYPE_COLORS[run.persona_type] ?? 'bg-ui-hover text-ui-text-2 border-ui-border'
                  const isRunning = run.status === 'running'

                  return (
                    <div
                      key={run.id}
                      className="bg-ui-surface border border-ui-border rounded-xl p-3.5 hover:border-ui-accent/30 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="text-sm font-medium text-ui-text truncate">{run.persona_name}</span>
                            {/* Archetype chip */}
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium border flex-shrink-0 ${archetypeColor}`}>
                              {archetypeLabel(run.persona_type)}
                            </span>
                            {/* Language badge */}
                            {run.language !== 'English' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium border bg-violet-500/10 text-violet-400 border-violet-500/20 flex-shrink-0">
                                {run.language}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-ui-text-2 truncate">{run.persona_email}</p>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {/* Status / outcome badge */}
                          {isRunning ? (
                            <span className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20">
                              <span className="relative flex h-1.5 w-1.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-blue-400" />
                              </span>
                              Running
                            </span>
                          ) : outcomeCfg ? (
                            <span className={`flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium border ${outcomeCfg.color}`}>
                              {outcomeCfg.icon}
                              {outcomeCfg.label}
                            </span>
                          ) : (
                            <span className="px-2 py-1 rounded-md text-[10px] font-medium bg-ui-hover text-ui-text-2 border border-ui-border">
                              {run.status}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between mt-2">
                        <div className="flex items-center gap-3 text-[10px] text-ui-text-2">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {relativeTime(run.started_at)}
                          </span>
                          <span>{run.turn_count} turn{run.turn_count !== 1 ? 's' : ''}</span>
                        </div>

                        {run.thread_id && onNavigate && (
                          <button
                            onClick={() => onNavigate('email')}
                            className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-ui-hover border border-ui-border text-ui-text-2 hover:text-ui-accent hover:border-ui-accent/30 transition-colors"
                          >
                            View Thread
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
