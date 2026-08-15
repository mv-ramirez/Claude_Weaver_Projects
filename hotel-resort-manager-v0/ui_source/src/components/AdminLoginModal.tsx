import { useState } from 'react'
import { Shield, X, Eye, EyeOff, AlertCircle } from 'lucide-react'

interface Props {
  onClose: () => void
  onSuccess: (token: string, user: AdminUser) => void
}

export interface AdminUser {
  id: string
  username: string
  email: string | null
  role: string
  entitlements: string[] | null
}

export function AdminLoginModal({ onClose, onSuccess }: Props) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw]     = useState(false)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        setError(d.detail ?? 'Login failed')
        return
      }
      const data = await res.json()
      localStorage.setItem('admin-token', data.token)
      onSuccess(data.token, data.user)
    } catch {
      setError('Network error — is the server running?')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-ui-surface border border-ui-border rounded-2xl shadow-2xl w-full max-w-sm mx-4 p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-ui-accent/10 flex items-center justify-center">
              <Shield className="w-4 h-4 text-ui-accent" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-ui-text">Admin Sign In</h2>
              <p className="text-[11px] text-ui-text-2">Restricted access</p>
            </div>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-ui-text-2 mb-1">Username</label>
            <input
              type="text" value={username} onChange={e => setUsername(e.target.value)}
              autoFocus required
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40 focus:border-ui-accent"
              placeholder="admin"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ui-text-2 mb-1">Password</label>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                required
                className="w-full px-3 py-2 pr-9 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40 focus:border-ui-accent"
                placeholder="••••••••"
              />
              <button type="button" onClick={() => setShowPw(v => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ui-text-2 hover:text-ui-text">
                {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
              {error}
            </div>
          )}

          <button type="submit" disabled={loading}
            className="w-full py-2 rounded-lg bg-ui-accent text-ui-on-accent text-sm font-medium hover:opacity-90 disabled:opacity-50 transition-opacity">
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="mt-4 text-center text-[11px] text-ui-text-2">
          Default credentials: <span className="font-mono text-ui-text">admin / admin123</span>
        </p>
      </div>
    </div>
  )
}
