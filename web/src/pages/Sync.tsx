/**
 * 认知同步 — 与 Chat 同一套主面板语言
 */
import { useState } from 'react'
import { RefreshCw, CheckCircle, Circle, ChevronDown, ChevronUp, Radar } from 'lucide-react'
import { fetchUnprocessed, syncObservation } from '../api/backend'
import { cn } from '../lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Card, CardContent } from '@/components/ui/card'
import { SidebarTrigger } from '@/components/ui/sidebar'

interface Observation {
  id: string
  text: string
  status: 'pending' | 'processing' | 'done' | 'error'
  result?: {
    confidence: number
    fact_stripped: string
  }
  error?: string
}

export default function Sync() {
  const [observations, setObservations] = useState<Observation[]>([])
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const scan = async () => {
    setScanning(true)
    try {
      const data = await fetchUnprocessed()
      setObservations(
        data.map((obs) => ({
          id: obs.id,
          text: obs.text,
          status: 'pending',
        }))
      )
    } catch (err) {
      console.error(err)
    } finally {
      setScanning(false)
    }
  }

  const runSync = async () => {
    setLoading(true)
    const pending = observations.filter((o) => o.status === 'pending')
    for (const obs of pending) {
      setObservations((prev) =>
        prev.map((o) => (o.id === obs.id ? { ...o, status: 'processing' } : o))
      )
      try {
        const result = await syncObservation({ obs_id: obs.id, raw_text: obs.text })
        setObservations((prev) =>
          prev.map((o) =>
            o.id === obs.id
              ? { ...o, status: 'done', result: result.result as Observation['result'] }
              : o
          )
        )
      } catch (err) {
        setObservations((prev) =>
          prev.map((o) =>
            o.id === obs.id
              ? { ...o, status: 'error', error: String(err) }
              : o
          )
        )
      }
    }
    setLoading(false)
  }

  const statusIcon = (status: Observation['status']) => {
    switch (status) {
      case 'done':
        return <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={2} />
      case 'error':
        return <Circle className="h-4 w-4 shrink-0 text-destructive" strokeWidth={2} />
      case 'processing':
        return <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-primary" strokeWidth={2} />
      default:
        return <Circle className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={2} />
    }
  }

  const pendingCount = observations.filter((o) => o.status === 'pending').length
  const doneCount = observations.filter((o) => o.status === 'done').length

  return (
    <div className="flex h-full min-h-0 w-full flex-col px-4 pb-5 pt-4 sm:px-6">
      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/70 bg-card/90 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.12)] backdrop-blur-md dark:shadow-[0_24px_64px_-16px_rgba(0,0,0,0.45)]"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border/60 px-4 py-4 sm:px-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <SidebarTrigger variant="outline" size="icon" className="mt-0.5 size-9 shrink-0 rounded-xl shadow-sm" />
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">认知同步</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Notion 未处理碎片 → LangGraph 加工 → 写回 RAG 记忆
              </p>
            </div>
          </div>
        </header>

        <div className="shrink-0 space-y-4 border-b border-border/60 bg-muted/20 px-4 py-4 sm:px-5">
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              className="rounded-xl shadow-sm"
              onClick={scan}
              disabled={scanning || loading}
            >
              <RefreshCw className={cn('mr-2 h-4 w-4', scanning && 'animate-spin')} />
              扫描传感器
            </Button>
            <Button className="rounded-xl shadow-md shadow-primary/20" onClick={runSync} disabled={loading || pendingCount === 0}>
              <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
              启动认知循环
              {pendingCount > 0 && (
                <Badge variant="secondary" className="ml-2 font-medium">
                  {pendingCount}
                </Badge>
              )}
            </Button>
          </div>
          {observations.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span>
                共 <span className="font-semibold text-foreground">{observations.length}</span> 条
              </span>
              <Separator orientation="vertical" className="h-4" />
              <span className="font-medium text-emerald-700 dark:text-emerald-400">{doneCount} 已完成</span>
              {pendingCount > 0 && (
                <>
                  <Separator orientation="vertical" className="h-4" />
                  <span>{pendingCount} 待处理</span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="mx-auto max-w-3xl space-y-3 px-4 py-4 sm:px-6">
              {observations.length === 0 && (
                <div className="flex min-h-[240px] flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border/80 bg-muted/20 py-16 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-card text-primary shadow-sm">
                    <Radar className="h-7 w-7" strokeWidth={1.75} />
                  </div>
                  <p className="max-w-xs text-sm text-muted-foreground">点击「扫描传感器」拉取 Notion 中未处理的观察</p>
                </div>
              )}

              {observations.map((obs) => (
                <Card
                  key={obs.id}
                  className={cn(
                    'overflow-hidden rounded-xl border transition-shadow duration-200 hover:shadow-md',
                    obs.status === 'processing' && 'border-primary/40 bg-primary/5 ring-1 ring-primary/10',
                    obs.status === 'done' && 'border-emerald-200/90 dark:border-emerald-900/40',
                    obs.status === 'error' && 'border-destructive/40 bg-destructive/5'
                  )}
                >
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40"
                    onClick={() => setExpanded((prev) => ({ ...prev, [obs.id]: !prev[obs.id] }))}
                  >
                    {statusIcon(obs.status)}
                    <span className="min-w-0 flex-1 text-[15px] leading-snug text-foreground">{obs.text}</span>
                    {expanded[obs.id] ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                  </button>

                  {expanded[obs.id] && obs.status === 'done' && obs.result && (
                    <>
                      <Separator />
                      <CardContent className="space-y-3 px-4 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">置信度</span>
                          <Badge variant="secondary" className="font-mono text-xs">
                            {(obs.result.confidence * 100).toFixed(0)}%
                          </Badge>
                        </div>
                        {obs.result.fact_stripped && (
                          <div>
                            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">事实提取</span>
                            <p className="mt-2 text-sm leading-relaxed">{obs.result.fact_stripped}</p>
                          </div>
                        )}
                      </CardContent>
                    </>
                  )}

                  {expanded[obs.id] && obs.status === 'error' && (
                    <div className="border-t border-destructive/30 px-4 py-3 font-mono text-xs leading-relaxed text-destructive">
                      {obs.error}
                    </div>
                  )}

                  {expanded[obs.id] && obs.status === 'pending' && (
                    <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
                      使用「启动认知循环」处理此碎片
                    </div>
                  )}
                </Card>
              ))}
            </div>
          </ScrollArea>
        </div>
      </div>
    </div>
  )
}
