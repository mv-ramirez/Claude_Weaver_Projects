import { useRef, useEffect, useState } from 'react'
import { Send, Bot, User, Wrench, RotateCcw } from 'lucide-react'
import { useWebSocket } from '../hooks/useWebSocket'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import clsx from 'clsx'

const EXAMPLE_QUERIES = [
  "Give me the operations summary for today",
  "Which rooms need cleaning urgently?",
  "Are there any critical complaints or work orders?",
  "Who is on duty right now in housekeeping?",
  "What rooms are available for a walk-in guest?",
  "What's the current occupancy rate and daily revenue?",
]

function MessageBubble({ role, content, isStreaming, toolCalls }: {
  role: 'user' | 'assistant'; content: string; isStreaming?: boolean; toolCalls?: string[]
}) {
  return (
    <div className={clsx('flex gap-3', role === 'user' && 'flex-row-reverse')}>
      <div className={clsx('w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5',
        role === 'assistant' ? 'bg-ui-accent text-ui-on-accent' : 'bg-ui-elevated border border-ui-border text-ui-text-2')}>
        {role === 'assistant' ? <Bot className="w-4 h-4" /> : <User className="w-4 h-4" />}
      </div>
      <div className={clsx('max-w-[80%] space-y-1', role === 'user' && 'items-end flex flex-col')}>
        {toolCalls && toolCalls.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {toolCalls.map((t, i) => (
              <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 bg-ui-elevated border border-ui-border rounded-full text-xs text-ui-text-2">
                <Wrench className="w-3 h-3" />
                {t}
              </span>
            ))}
          </div>
        )}
        <div className={clsx('px-4 py-3 rounded-2xl text-sm leading-relaxed',
          role === 'assistant'
            ? 'bg-ui-surface border border-ui-border text-ui-text rounded-tl-sm'
            : 'bg-ui-accent text-ui-on-accent rounded-tr-sm')}>
          {content || (isStreaming ? <span className="flex items-center gap-1"><span className="w-1 h-4 bg-current rounded-full animate-pulse" /></span> : '')}
          {isStreaming && content && <span className="inline-block w-0.5 h-4 bg-current ml-0.5 animate-pulse rounded-full" />}
        </div>
      </div>
    </div>
  )
}

export function AIAssistantPage() {
  const sessionId = useRef(`session-${Date.now()}`).current
  const { messages, isConnected, isLoading, send, clearMessages } = useWebSocket(sessionId)
  const [input, setInput] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleSend = () => {
    if (!input.trim() || !isConnected || isLoading) return
    send(input.trim())
    setInput('')
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend() }
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-ui-border bg-ui-surface flex-shrink-0">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5 text-ui-accent" />
          <span className="font-semibold text-ui-text text-sm">Hotel Operations AI</span>
          <span className={clsx('w-2 h-2 rounded-full flex-shrink-0', isConnected ? 'bg-emerald-500' : 'bg-ui-border')} />
          <span className="text-xs text-ui-text-2">{isConnected ? 'Connected' : 'Connecting…'}</span>
        </div>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" icon={<RotateCcw className="w-3.5 h-3.5" />} onClick={clearMessages}>
            Clear
          </Button>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full gap-6 py-8">
            <div className="w-14 h-14 rounded-2xl bg-ui-accent/10 flex items-center justify-center">
              <Bot className="w-7 h-7 text-ui-accent" />
            </div>
            <div className="text-center max-w-sm">
              <h2 className="text-base font-semibold text-ui-text mb-1">Hotel Operations Assistant</h2>
              <p className="text-sm text-ui-text-2">I can help you manage rooms, staff, housekeeping, maintenance, and guest requests. Try one of these:</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-2xl">
              {EXAMPLE_QUERIES.map(q => (
                <button key={q} onClick={() => send(q)}
                  className="text-left px-4 py-3 rounded-xl border border-ui-border bg-ui-surface hover:bg-ui-hover hover:border-ui-accent/50 transition-colors text-sm text-ui-text-2 hover:text-ui-text">
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map(msg => (
          <MessageBubble key={msg.id} {...msg} />
        ))}

        {isLoading && messages[messages.length - 1]?.role === 'user' && (
          <div className="flex gap-3">
            <div className="w-7 h-7 rounded-full bg-ui-accent flex items-center justify-center flex-shrink-0">
              <Bot className="w-4 h-4 text-ui-on-accent" />
            </div>
            <div className="px-4 py-3 rounded-2xl bg-ui-surface border border-ui-border rounded-tl-sm">
              <Spinner size="sm" />
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="px-6 py-4 border-t border-ui-border bg-ui-surface flex-shrink-0">
        <div className="flex gap-2">
          <textarea
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about rooms, guests, staff, housekeeping, maintenance…"
            rows={1}
            disabled={!isConnected}
            className="flex-1 resize-none rounded-xl border border-ui-border bg-ui-elevated px-4 py-2.5 text-sm text-ui-text placeholder:text-ui-muted focus:outline-none focus:ring-2 focus:ring-ui-accent focus:border-ui-accent disabled:opacity-50 transition-colors"
            style={{ minHeight: '44px', maxHeight: '120px' }}
            onInput={e => {
              const t = e.currentTarget
              t.style.height = 'auto'
              t.style.height = `${Math.min(t.scrollHeight, 120)}px`
            }}
          />
          <Button
            onClick={handleSend}
            disabled={!isConnected || isLoading || !input.trim()}
            loading={isLoading}
            icon={<Send className="w-4 h-4" />}
            className="h-[44px] px-4"
          >
            Send
          </Button>
        </div>
        <p className="text-xs text-ui-text-2 mt-1.5 text-center">Press Enter to send · Shift+Enter for new line</p>
      </div>
    </div>
  )
}
