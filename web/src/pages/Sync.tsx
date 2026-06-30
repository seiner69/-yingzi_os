/**
 * 认知同步 — 把 Notion 碎片处理改成可选择、可确认、可追踪的流水线。
 */
import { useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Database,
  FileText,
  RefreshCw,
  ShieldCheck,
  Square,
  CheckSquare,
  Radar,
  ScrollText,
} from 'lucide-react'
import { analyzePreview, fetchUnprocessed, syncObservation } from '../api/backend'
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
  status: 'pending' | 'previewing' | 'previewed' | 'processing' | 'done' | 'error'
  previewDurationMs?: number
  syncDurationMs?: number
  result?: {
    confidence?: number
    fact_stripped?: string
    human_readable_analysis?: string
    dynamic_game_analysis?: {
      agent_positions?: string[]
      predicted_reactions?: string[]
      option_tree?: string[]
    }
  }
  error?: string
}

interface SyncSummary {
  successCount: number
  failCount: number
  durationMs: number
  finishedAt: number
}

type ViewFilter = 'all' | 'pending' | 'ready' | 'low-confidence' | 'missing-fields' | 'slow' | 'error'

function confidenceTone(confidence?: number) {
  if (confidence === undefined) return 'bg-muted text-muted-foreground'
  if (confidence >= 0.8) return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
  if (confidence >= 0.5) return 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
  return 'bg-destructive/10 text-destructive'
}

function confidenceLabel(confidence?: number) {
  if (confidence === undefined) return '未返回'
  if (confidence >= 0.8) return '高置信'
  if (confidence >= 0.5) return '中置信'
  return '待确认'
}

function compactId(id: string) {
  return id.replace(/-/g, '').slice(0, 8)
}

function readableError(message: string) {
  const normalized = message.toLowerCase()
  if (normalized.includes('failed to fetch') || normalized.includes('networkerror')) {
    return '无法连接后端服务。先确认后端仍在运行，再重试。'
  }
  if (message.includes('500')) {
    return `后端内部错误（500）。通常是 Notion、模型或写回链路异常；原始信息：${message}`
  }
  if (message.includes('404')) {
    return `接口不存在（404）。前端调用路径和后端路由可能不一致；原始信息：${message}`
  }
  if (message.includes('401') || message.includes('403')) {
    return `鉴权失败。检查 Notion 或模型 API Key 权限；原始信息：${message}`
  }
  return message
}

function errorKind(message?: string) {
  if (!message) return '未知错误'
  if (message.includes('无法连接后端') || message.toLowerCase().includes('network')) return '网络/后端连接'
  if (message.includes('500') || message.includes('后端内部错误')) return '后端执行'
  if (message.includes('404') || message.includes('接口不存在')) return '接口路由'
  if (message.includes('鉴权') || message.includes('401') || message.includes('403')) return '权限/API Key'
  if (message.includes('预览结果不完整') || message.includes('需复核')) return '模型输出'
  return '执行异常'
}

function isSlow(ms?: number) {
  return ms !== undefined && ms >= 3000
}

function logTone(item: string) {
  if (item.includes('失败') || item.includes('错误') || item.includes('需复核')) {
    return 'border-destructive/20 bg-destructive/5 text-destructive'
  }
  if (item.includes('低置信') || item.includes('重复') || item.includes('排除')) {
    return 'border-amber-200/70 bg-amber-50 text-amber-950 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200'
  }
  if (item.includes('成功') || item.includes('完成') || item.includes('结束')) {
    return 'border-emerald-200/70 bg-emerald-50 text-emerald-950 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-200'
  }
  return 'border-border/60 bg-muted/25 text-muted-foreground'
}

function isMissingKeyFields(obs: Observation) {
  if (!obs.result) return false
  return !obs.result.fact_stripped || !obs.result.human_readable_analysis
}

function readStoredFilter(): ViewFilter {
  if (typeof window === 'undefined') return 'all'
  const stored = window.localStorage.getItem('yingzi-sync-filter')
  return stored === 'pending' ||
    stored === 'ready' ||
    stored === 'low-confidence' ||
    stored === 'missing-fields' ||
    stored === 'slow' ||
    stored === 'error'
    ? stored
    : 'all'
}

export default function Sync() {
  const [observations, setObservations] = useState<Observation[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [hasScanned, setHasScanned] = useState(false)
  const [lastScanAt, setLastScanAt] = useState<number | null>(null)
  const [lastScanDurationMs, setLastScanDurationMs] = useState<number | null>(null)
  const [scanDuplicateCount, setScanDuplicateCount] = useState(0)
  const [scanError, setScanError] = useState<string | null>(null)
  const [writeConfirmed, setWriteConfirmed] = useState(false)
  const [writeConfirmCount, setWriteConfirmCount] = useState('')
  const [lowConfidenceConfirmed, setLowConfidenceConfirmed] = useState(false)
  const [lastWriteAt, setLastWriteAt] = useState<number | null>(null)
  const [lastSyncSummary, setLastSyncSummary] = useState<SyncSummary | null>(null)
  const [copiedPreviewId, setCopiedPreviewId] = useState<string | null>(null)
  const [copiedErrorId, setCopiedErrorId] = useState<string | null>(null)
  const [copiedRisk, setCopiedRisk] = useState(false)
  const [copiedSummary, setCopiedSummary] = useState(false)
  const [copiedLog, setCopiedLog] = useState(false)
  const [viewFilter, setViewFilterState] = useState<ViewFilter>(readStoredFilter)
  const [hideCompleted, setHideCompletedState] = useState(() => window.localStorage.getItem('yingzi-sync-hide-completed') === 'true')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [activityLog, setActivityLog] = useState<string[]>([])

  const pending = observations.filter((o) => o.status === 'pending')
  const selectedPending = pending.filter((o) => selectedIds.has(o.id))
  const selectedPreviewed = observations.filter((o) => o.status === 'previewed' && selectedIds.has(o.id))
  const selectedLowConfidence = selectedPreviewed.filter((o) => (o.result?.confidence ?? 0) < 0.5)
  const writeCountConfirmed = writeConfirmCount.trim() === String(selectedPreviewed.length)
  const canWriteBack = selectedPreviewed.length > 0 && writeConfirmed && writeCountConfirmed && (selectedLowConfidence.length === 0 || lowConfidenceConfirmed)
  const previewedCount = observations.filter((o) => o.status === 'previewed').length
  const doneCount = observations.filter((o) => o.status === 'done').length
  const errorCount = observations.filter((o) => o.status === 'error').length
  const lowConfidenceCount = observations.filter((o) => o.result?.confidence !== undefined && o.result.confidence < 0.5).length
  const missingFieldsCount = observations.filter(isMissingKeyFields).length
  const slowCount = observations.filter((o) => isSlow(o.previewDurationMs) || isSlow(o.syncDurationMs)).length
  const readyCount = observations.filter((o) => o.status === 'previewed').length
  const filteredObservations = viewFilter === 'pending'
    ? observations.filter((o) => o.status === 'pending')
    : viewFilter === 'ready'
    ? observations.filter((o) => o.status === 'previewed')
    : viewFilter === 'low-confidence'
      ? observations.filter((o) => o.result?.confidence !== undefined && o.result.confidence < 0.5)
      : viewFilter === 'missing-fields'
        ? observations.filter(isMissingKeyFields)
      : viewFilter === 'slow'
        ? observations.filter((o) => isSlow(o.previewDurationMs) || isSlow(o.syncDurationMs))
    : viewFilter === 'error'
      ? observations.filter((o) => o.status === 'error')
      : observations
  const visibleObservations = hideCompleted
    ? filteredObservations.filter((o) => o.status !== 'done')
    : filteredObservations
  const firstErrorId = observations.find((obs) => obs.status === 'error')?.id
  const selectedErrorCount = observations.filter((o) => o.status === 'error' && selectedIds.has(o.id)).length
  const selectedSlowCount = selectedPreviewed.filter((o) => isSlow(o.previewDurationMs) || isSlow(o.syncDurationMs)).length
  const selectedWithoutFacts = selectedPreviewed.filter(isMissingKeyFields).length
  const selectedCompleteCount = selectedPreviewed.length - selectedWithoutFacts
  const writeDisabledReason = selectedPreviewed.length === 0
    ? '需要先预览并选择至少 1 条碎片'
    : !writeConfirmed
      ? '需要先勾选写回确认'
      : !writeCountConfirmed
        ? `需要输入写回数量 ${selectedPreviewed.length}`
        : selectedLowConfidence.length > 0 && !lowConfidenceConfirmed
          ? '低置信结果需要二次确认或排除'
          : ''

  const setViewFilter = (filter: ViewFilter) => {
    setViewFilterState(filter)
    window.localStorage.setItem('yingzi-sync-filter', filter)
  }

  const setHideCompleted = (value: boolean | ((current: boolean) => boolean)) => {
    setHideCompletedState((current) => {
      const next = typeof value === 'function' ? value(current) : value
      window.localStorage.setItem('yingzi-sync-hide-completed', String(next))
      return next
    })
  }

  const scan = async () => {
    const startedAt = performance.now()
    setScanning(true)
    setScanError(null)
    setWriteConfirmed(false)
    setWriteConfirmCount('')
    setScanDuplicateCount(0)
    setLastScanDurationMs(null)
    setActivityLog((prev) => [`${new Date().toLocaleTimeString('zh-CN')} 开始扫描 Notion 未处理碎片`, ...prev].slice(0, 8))
    try {
      const data = await fetchUnprocessed()
      const seen = new Set<string>()
      const unique = data.filter((obs) => {
        if (seen.has(obs.id)) return false
        seen.add(obs.id)
        return true
      })
      const duplicateCount = data.length - unique.length
      const durationMs = Math.round(performance.now() - startedAt)
      const next = unique.map((obs) => ({
        id: obs.id,
        text: obs.text,
        status: 'pending' as const,
      }))
      setObservations(next)
      setSelectedIds(new Set(next.map((obs) => obs.id)))
      setExpanded({})
      setHasScanned(true)
      setLastScanAt(Date.now())
      setLastScanDurationMs(durationMs)
      setScanDuplicateCount(duplicateCount)
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 扫描完成：发现 ${next.length} 条未处理碎片，用时 ${durationMs}ms${duplicateCount > 0 ? `，已过滤 ${duplicateCount} 条重复项` : ''}`,
        ...prev,
      ].slice(0, 8))
    } catch (err) {
      const message = readableError(err instanceof Error ? err.message : String(err))
      setScanError(message)
      setHasScanned(true)
      setLastScanAt(Date.now())
      setLastScanDurationMs(Math.round(performance.now() - startedAt))
      setActivityLog((prev) => [`${new Date().toLocaleTimeString('zh-CN')} 扫描失败：${message}`, ...prev].slice(0, 8))
    } finally {
      setScanning(false)
    }
  }

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllPending = () => {
    if (pending.length === 0) return

    setSelectedIds(new Set(pending.map((obs) => obs.id)))
    setViewFilter('pending')
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已选择 ${pending.length} 条未预览碎片`,
      ...prev,
    ].slice(0, 8))
  }

  const clearSelection = () => {
    setSelectedIds(new Set())
    setWriteConfirmed(false)
    setWriteConfirmCount('')
    setLowConfidenceConfirmed(false)
  }

  const deselectLowConfidence = () => {
    if (selectedLowConfidence.length === 0) return

    setSelectedIds((prev) => {
      const next = new Set(prev)
      selectedLowConfidence.forEach((obs) => next.delete(obs.id))
      return next
    })
    setLowConfidenceConfirmed(false)
    setWriteConfirmCount('')
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已排除 ${selectedLowConfidence.length} 条低置信预览`,
      ...prev,
    ].slice(0, 8))
  }

  const selectLowConfidence = () => {
    const lowConfidence = observations.filter((obs) => obs.status === 'previewed' && (obs.result?.confidence ?? 0) < 0.5)
    if (lowConfidence.length === 0) return

    setSelectedIds((prev) => {
      const next = new Set(prev)
      lowConfidence.forEach((obs) => next.add(obs.id))
      return next
    })
    setViewFilter('low-confidence')
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已选择 ${lowConfidence.length} 条低置信待写回项`,
      ...prev,
    ].slice(0, 8))
  }

  const selectMissingFields = () => {
    const missingFields = observations.filter((obs) => obs.status === 'previewed' && isMissingKeyFields(obs))
    if (missingFields.length === 0) return

    setSelectedIds((prev) => {
      const next = new Set(prev)
      missingFields.forEach((obs) => next.add(obs.id))
      return next
    })
    setViewFilter('missing-fields')
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已选择 ${missingFields.length} 条缺字段待写回项`,
      ...prev,
    ].slice(0, 8))
  }

  const selectReady = () => {
    const ready = observations.filter((obs) => obs.status === 'previewed')
    if (ready.length === 0) return

    setSelectedIds((prev) => {
      const next = new Set(prev)
      ready.forEach((obs) => next.add(obs.id))
      return next
    })
    setViewFilter('ready')
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已选择 ${ready.length} 条待写回项`,
      ...prev,
    ].slice(0, 8))
  }

  const selectSlow = () => {
    const slow = observations.filter((obs) => obs.status === 'previewed' && (isSlow(obs.previewDurationMs) || isSlow(obs.syncDurationMs)))
    if (slow.length === 0) return

    setSelectedIds((prev) => {
      const next = new Set(prev)
      slow.forEach((obs) => next.add(obs.id))
      return next
    })
    setViewFilter('slow')
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已选择 ${slow.length} 条慢请求待写回项`,
      ...prev,
    ].slice(0, 8))
  }

  const clearCompleted = () => {
    const completed = observations.filter((obs) => obs.status === 'done')
    if (completed.length === 0) return

    setObservations((prev) => prev.filter((obs) => obs.status !== 'done'))
    setSelectedIds((prev) => {
      const next = new Set(prev)
      completed.forEach((obs) => next.delete(obs.id))
      return next
    })
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已清理 ${completed.length} 条已完成项`,
      ...prev,
    ].slice(0, 8))
  }

  const copyPreview = async (obs: Observation) => {
    if (!obs.result) return

    const game = obs.result.dynamic_game_analysis
    const text = [
      `碎片 ID: ${compactId(obs.id)}`,
      `置信度: ${obs.result.confidence === undefined ? '未返回' : `${(obs.result.confidence * 100).toFixed(0)}%`}`,
      '',
      `事实提取:`,
      obs.result.fact_stripped || '未返回',
      '',
      `人话转译:`,
      obs.result.human_readable_analysis || '未返回',
      '',
      `博弈位置:`,
      game?.agent_positions?.join('\n') || '未返回',
      '',
      `预测反应:`,
      game?.predicted_reactions?.join('\n') || '未返回',
      '',
      `选项树:`,
      game?.option_tree?.join('\n') || '未返回',
    ].join('\n')

    try {
      await navigator.clipboard.writeText(text)
      setCopiedPreviewId(obs.id)
      window.setTimeout(() => setCopiedPreviewId(null), 1400)
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 已复制预览结果：${compactId(obs.id)}`,
        ...prev,
      ].slice(0, 8))
    } catch {
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 复制失败：${compactId(obs.id)}`,
        ...prev,
      ].slice(0, 8))
    }
  }

  const copySyncSummary = async () => {
    if (!lastSyncSummary) return

    const text = [
      `同步时间: ${new Date(lastSyncSummary.finishedAt).toLocaleString('zh-CN')}`,
      `成功: ${lastSyncSummary.successCount} 条`,
      `失败: ${lastSyncSummary.failCount} 条`,
      `总耗时: ${lastSyncSummary.durationMs}ms`,
      `当前失败项: ${errorCount} 条`,
      `当前低置信项: ${lowConfidenceCount} 条`,
    ].join('\n')

    try {
      await navigator.clipboard.writeText(text)
      setCopiedSummary(true)
      window.setTimeout(() => setCopiedSummary(false), 1400)
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 已复制同步摘要`,
        ...prev,
      ].slice(0, 8))
    } catch {
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 复制同步摘要失败`,
        ...prev,
      ].slice(0, 8))
    }
  }

  const copyRiskSummary = async () => {
    const text = [
      `待写回: ${selectedPreviewed.length} 条`,
      `低置信: ${selectedLowConfidence.length} 条`,
      `慢请求: ${selectedSlowCount} 条`,
      `缺少关键字段: ${selectedWithoutFacts} 条`,
      `字段完整: ${selectedCompleteCount} 条`,
      `当前失败项: ${errorCount} 条`,
      `确认状态: ${writeConfirmed ? '已勾选' : '未勾选'}`,
      `数量确认: ${writeCountConfirmed ? '已匹配' : '未匹配'}`,
      `低置信确认: ${selectedLowConfidence.length === 0 ? '无需确认' : lowConfidenceConfirmed ? '已确认' : '未确认'}`,
    ].join('\n')

    try {
      await navigator.clipboard.writeText(text)
      setCopiedRisk(true)
      window.setTimeout(() => setCopiedRisk(false), 1400)
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 已复制写回风险清单`,
        ...prev,
      ].slice(0, 8))
    } catch {
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 复制写回风险清单失败`,
        ...prev,
      ].slice(0, 8))
    }
  }

  const downloadRiskSummary = () => {
    const text = [
      `待写回: ${selectedPreviewed.length} 条`,
      `低置信: ${selectedLowConfidence.length} 条`,
      `慢请求: ${selectedSlowCount} 条`,
      `缺少关键字段: ${selectedWithoutFacts} 条`,
      `字段完整: ${selectedCompleteCount} 条`,
      `当前失败项: ${errorCount} 条`,
      `确认状态: ${writeConfirmed ? '已勾选' : '未勾选'}`,
      `数量确认: ${writeCountConfirmed ? '已匹配' : '未匹配'}`,
      `低置信确认: ${selectedLowConfidence.length === 0 ? '无需确认' : lowConfidenceConfirmed ? '已确认' : '未确认'}`,
    ].join('\n')

    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `yingzi-sync-risk-${stamp}.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已下载写回风险清单`,
      ...prev,
    ].slice(0, 8))
  }

  const copyActivityLog = async () => {
    if (activityLog.length === 0) return

    try {
      await navigator.clipboard.writeText(activityLog.join('\n'))
      setCopiedLog(true)
      window.setTimeout(() => setCopiedLog(false), 1400)
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 已复制操作日志`,
        ...prev,
      ].slice(0, 8))
    } catch {
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 复制操作日志失败`,
        ...prev,
      ].slice(0, 8))
    }
  }

  const downloadActivityLog = () => {
    if (activityLog.length === 0) return

    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const blob = new Blob([activityLog.join('\n')], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `yingzi-sync-log-${stamp}.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已下载操作日志`,
      ...prev,
    ].slice(0, 8))
  }

  const exportFailed = () => {
    const failed = observations.filter((obs) => obs.status === 'error')
    if (failed.length === 0) return

    const text = failed.map((obs, index) => [
      `#${index + 1} 碎片 ID: ${compactId(obs.id)}`,
      `错误类型: ${errorKind(obs.error)}`,
      `预览耗时: ${obs.previewDurationMs === undefined ? '未记录' : `${obs.previewDurationMs}ms`}`,
      `写回耗时: ${obs.syncDurationMs === undefined ? '未记录' : `${obs.syncDurationMs}ms`}`,
      '',
      '原始碎片:',
      obs.text,
      '',
      '错误详情:',
      obs.error || '未返回',
    ].join('\n')).join('\n\n---\n\n')

    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `yingzi-sync-errors-${stamp}.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已导出 ${failed.length} 条失败项`,
      ...prev,
    ].slice(0, 8))
  }

  const copyErrorDetail = async (obs: Observation) => {
    const text = [
      `碎片 ID: ${compactId(obs.id)}`,
      `错误类型: ${errorKind(obs.error)}`,
      `状态: ${obs.status}`,
      `预览耗时: ${obs.previewDurationMs === undefined ? '未记录' : `${obs.previewDurationMs}ms`}`,
      `写回耗时: ${obs.syncDurationMs === undefined ? '未记录' : `${obs.syncDurationMs}ms`}`,
      '',
      '原始碎片:',
      obs.text,
      '',
      '错误详情:',
      obs.error || '未返回',
    ].join('\n')

    try {
      await navigator.clipboard.writeText(text)
      setCopiedErrorId(obs.id)
      window.setTimeout(() => setCopiedErrorId(null), 1400)
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 已复制失败详情：${compactId(obs.id)}`,
        ...prev,
      ].slice(0, 8))
    } catch {
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 复制失败详情失败：${compactId(obs.id)}`,
        ...prev,
      ].slice(0, 8))
    }
  }

  const retryFailed = () => {
    const failed = observations.filter((obs) => obs.status === 'error')
    if (failed.length === 0) return

    setObservations((prev) =>
      prev.map((obs) =>
        obs.status === 'error'
          ? { ...obs, status: 'pending', error: undefined, result: undefined }
          : obs
      )
    )
    setSelectedIds(new Set(failed.map((obs) => obs.id)))
    setWriteConfirmed(false)
    setWriteConfirmCount('')
    setLowConfidenceConfirmed(false)
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已将 ${failed.length} 条失败项移回待处理`,
      ...prev,
    ].slice(0, 8))
  }

  const focusFirstError = () => {
    if (!firstErrorId) return

    setExpanded((prev) => ({ ...prev, [firstErrorId]: true }))
    window.setTimeout(() => {
      document.getElementById(`sync-card-${firstErrorId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
    }, 0)
  }

  const expandErrors = () => {
    const failed = observations.filter((obs) => obs.status === 'error')
    if (failed.length === 0) return

    setExpanded((prev) => {
      const next = { ...prev }
      failed.forEach((obs) => {
        next[obs.id] = true
      })
      return next
    })
    setViewFilter('error')
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已展开 ${failed.length} 条失败项`,
      ...prev,
    ].slice(0, 8))
  }

  const collapseAll = () => {
    setExpanded({})
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 已折叠全部碎片`,
      ...prev,
    ].slice(0, 8))
  }

  const previewObservation = async (obs: Observation) => {
    const startedAt = performance.now()
    setObservations((prev) =>
      prev.map((o) => (o.id === obs.id ? { ...o, status: 'previewing', error: undefined, previewDurationMs: undefined } : o))
    )
    try {
      const preview = await analyzePreview({ obs_id: obs.id, raw_text: obs.text })
      const durationMs = Math.round(performance.now() - startedAt)
      if (preview.status === 'success') {
        setObservations((prev) =>
          prev.map((o) =>
            o.id === obs.id
              ? { ...o, status: 'previewed', result: preview.result as Observation['result'], previewDurationMs: durationMs }
              : o
          )
        )
        setExpanded((prev) => ({ ...prev, [obs.id]: true }))
        setActivityLog((prev) => [
          `${new Date().toLocaleTimeString('zh-CN')} 预览完成：${compactId(obs.id)} · ${durationMs}ms`,
          ...prev,
        ].slice(0, 8))
      } else {
        const message = preview.error_msg || '预览结果不完整，建议重新预览或人工核对'
        setObservations((prev) =>
          prev.map((o) =>
            o.id === obs.id
              ? { ...o, status: 'error', error: message, result: preview.result as Observation['result'], previewDurationMs: durationMs }
              : o
          )
        )
        setExpanded((prev) => ({ ...prev, [obs.id]: true }))
        setActivityLog((prev) => [
          `${new Date().toLocaleTimeString('zh-CN')} 预览需复核：${compactId(obs.id)} · ${errorKind(message)} · ${durationMs}ms`,
          ...prev,
        ].slice(0, 8))
      }
    } catch (err) {
      const durationMs = Math.round(performance.now() - startedAt)
      const message = readableError(err instanceof Error ? err.message : String(err))
      setObservations((prev) =>
        prev.map((o) =>
          o.id === obs.id
            ? { ...o, status: 'error', error: message, previewDurationMs: durationMs }
            : o
        )
      )
      setExpanded((prev) => ({ ...prev, [obs.id]: true }))
      setActivityLog((prev) => [
        `${new Date().toLocaleTimeString('zh-CN')} 预览失败：${compactId(obs.id)} · ${errorKind(message)} · ${durationMs}ms`,
        ...prev,
      ].slice(0, 8))
    }
  }

  const previewOne = async (obs: Observation) => {
    if (loading || !['pending', 'previewed', 'error'].includes(obs.status)) return
    setLoading(true)
    setWriteConfirmed(false)
    setLowConfidenceConfirmed(false)
    setSelectedIds((prev) => {
      const next = new Set(prev)
      next.add(obs.id)
      return next
    })
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 开始单条预览：${compactId(obs.id)}`,
      ...prev,
    ].slice(0, 8))
    await previewObservation(obs)
    setLoading(false)
  }

  const previewSelected = async () => {
    if (selectedPending.length === 0) return
    setLoading(true)
    setWriteConfirmed(false)
    setLowConfidenceConfirmed(false)
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 开始预览 ${selectedPending.length} 条已选碎片`,
      ...prev,
    ].slice(0, 8))

    for (const obs of selectedPending) {
      await previewObservation(obs)
    }
    setLoading(false)
  }

  const runSync = async () => {
    if (!canWriteBack) return
    setLoading(true)
    const batchStartedAt = performance.now()
    let successCount = 0
    let failCount = 0
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 开始写回 ${selectedPreviewed.length} 条已预览碎片`,
      ...prev,
    ].slice(0, 8))
    for (const obs of selectedPreviewed) {
      const itemStartedAt = performance.now()
      setObservations((prev) =>
        prev.map((o) => (o.id === obs.id ? { ...o, status: 'processing', error: undefined, syncDurationMs: undefined } : o))
      )
      try {
        const result = await syncObservation({ obs_id: obs.id, raw_text: obs.text })
        const durationMs = Math.round(performance.now() - itemStartedAt)
        setObservations((prev) =>
          prev.map((o) =>
            o.id === obs.id
              ? { ...o, status: 'done', result: result.result as Observation['result'], syncDurationMs: durationMs }
              : o
          )
        )
        successCount += 1
        setExpanded((prev) => ({ ...prev, [obs.id]: true }))
        setActivityLog((prev) => [
          `${new Date().toLocaleTimeString('zh-CN')} 处理成功：${compactId(obs.id)} · ${durationMs}ms`,
          ...prev,
        ].slice(0, 8))
      } catch (err) {
        const durationMs = Math.round(performance.now() - itemStartedAt)
        const message = readableError(err instanceof Error ? err.message : String(err))
        setObservations((prev) =>
          prev.map((o) =>
            o.id === obs.id
              ? { ...o, status: 'error', error: message, syncDurationMs: durationMs }
              : o
          )
        )
        failCount += 1
        setExpanded((prev) => ({ ...prev, [obs.id]: true }))
        setActivityLog((prev) => [
          `${new Date().toLocaleTimeString('zh-CN')} 处理失败：${compactId(obs.id)} · ${errorKind(message)} · ${durationMs}ms`,
          ...prev,
        ].slice(0, 8))
      }
    }
    setSelectedIds(new Set())
    setWriteConfirmed(false)
    setWriteConfirmCount('')
    setLowConfidenceConfirmed(false)
    const batchDurationMs = Math.round(performance.now() - batchStartedAt)
    if (successCount > 0) setLastWriteAt(Date.now())
    setLastSyncSummary({
      successCount,
      failCount,
      durationMs: batchDurationMs,
      finishedAt: Date.now(),
    })
    setActivityLog((prev) => [
      `${new Date().toLocaleTimeString('zh-CN')} 写回结束：成功 ${successCount} 条，失败 ${failCount} 条，总用时 ${batchDurationMs}ms`,
      ...prev,
    ].slice(0, 8))
    setLoading(false)
  }

  const statusIcon = (status: Observation['status']) => {
    switch (status) {
      case 'done':
        return <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600" strokeWidth={2} />
      case 'error':
        return <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" strokeWidth={2} />
      case 'previewing':
        return <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-primary" strokeWidth={2} />
      case 'previewed':
        return <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600" strokeWidth={2} />
      case 'processing':
        return <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-primary" strokeWidth={2} />
      default:
        return <Circle className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={2} />
    }
  }

  const pipeline = [
    { label: '扫描', active: observations.length > 0 || scanning, done: observations.length > 0 },
    { label: '选择', active: selectedPending.length > 0, done: selectedPending.length > 0 },
    { label: '预览', active: previewedCount > 0 || observations.some((o) => o.status === 'previewing'), done: previewedCount > 0 },
    { label: '确认写回', active: writeConfirmed, done: writeConfirmed },
    { label: '同步', active: loading, done: doneCount > 0 },
  ]

  return (
    <div className="flex h-full min-h-0 w-full flex-col px-4 pb-5 pt-4 sm:px-6">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/70 bg-card/90 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.12)] backdrop-blur-md dark:shadow-[0_24px_64px_-16px_rgba(0,0,0,0.45)]">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-border/60 px-4 py-4 sm:px-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <SidebarTrigger variant="outline" size="icon" className="mt-0.5 size-9 shrink-0 rounded-xl shadow-sm" />
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">认知同步</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                先预览模型分析，再确认写回；处理结果会进入 Notion 与 RAG 记忆
              </p>
            </div>
          </div>
        </header>

        <div className="shrink-0 space-y-4 border-b border-border/60 bg-muted/20 px-4 py-4 sm:px-5">
          <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="grid gap-2 sm:grid-cols-5">
              {pipeline.map((step, index) => (
                <div
                  key={step.label}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-sm transition-colors',
                    step.active || step.done
                      ? 'border-primary/30 bg-primary/5 text-foreground'
                      : 'border-border/70 bg-background/60 text-muted-foreground'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold',
                        step.done ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                      )}
                    >
                      {index + 1}
                    </span>
                    <span className="font-medium">{step.label}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="rounded-xl shadow-sm" onClick={scan} disabled={scanning || loading}>
                <RefreshCw className={cn('mr-2 h-4 w-4', scanning && 'animate-spin')} />
                扫描传感器
              </Button>
              <Button
                variant="outline"
                className="rounded-xl shadow-sm"
                onClick={previewSelected}
                disabled={loading || selectedPending.length === 0}
              >
                <ShieldCheck className={cn('mr-2 h-4 w-4', loading && 'animate-pulse')} />
                预览已选
                {selectedPending.length > 0 && (
                  <Badge variant="secondary" className="ml-2 font-medium">
                    {selectedPending.length}
                  </Badge>
                )}
              </Button>
              <Button
                className="rounded-xl shadow-md shadow-primary/20"
                onClick={runSync}
                disabled={loading || !canWriteBack}
              >
                <Database className={cn('mr-2 h-4 w-4', loading && 'animate-pulse')} />
                写回已预览
                {selectedPreviewed.length > 0 && (
                  <Badge variant="secondary" className="ml-2 font-medium">
                    {selectedPreviewed.length}
                  </Badge>
                )}
              </Button>
              {doneCount > 0 && (
                <Button variant="ghost" className="rounded-xl" onClick={clearCompleted} disabled={loading}>
                  清理已完成
                  <Badge variant="secondary" className="ml-2 font-medium">
                    {doneCount}
                  </Badge>
                </Button>
              )}
              {errorCount > 0 && (
                <Button variant="outline" className="rounded-xl shadow-sm" onClick={retryFailed} disabled={loading}>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  重试失败项
                  <Badge variant="secondary" className="ml-2 font-medium">
                    {errorCount}
                  </Badge>
                </Button>
              )}
              {errorCount > 0 && (
                <Button variant="ghost" className="rounded-xl" onClick={focusFirstError} disabled={loading}>
                  <AlertTriangle className="mr-2 h-4 w-4" />
                  定位失败项
                </Button>
              )}
              {errorCount > 0 && (
                <Button variant="ghost" className="rounded-xl" onClick={expandErrors} disabled={loading}>
                  <ChevronDown className="mr-2 h-4 w-4" />
                  展开错误
                </Button>
              )}
              {observations.some((obs) => expanded[obs.id]) && (
                <Button variant="ghost" className="rounded-xl" onClick={collapseAll} disabled={loading}>
                  <ChevronUp className="mr-2 h-4 w-4" />
                  折叠全部
                </Button>
              )}
            </div>
          </div>

          {observations.length > 0 && writeDisabledReason && (
            <div className="rounded-xl border border-border/70 bg-background/65 px-3 py-2.5 text-xs text-muted-foreground">
              写回锁定：{writeDisabledReason}
            </div>
          )}

          {observations.length > 0 && (
            <div className="grid gap-3 xl:grid-cols-[1fr_auto] xl:items-center">
              <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                <span>
                  共 <span className="font-semibold text-foreground">{observations.length}</span> 条
                </span>
                {hideCompleted && doneCount > 0 && (
                  <>
                    <Separator orientation="vertical" className="h-4" />
                    <span>已隐藏 {doneCount} 已完成</span>
                  </>
                )}
                <Separator orientation="vertical" className="h-4" />
                <span>{selectedPending.length} 已选</span>
                <Separator orientation="vertical" className="h-4" />
                <span>{previewedCount} 已预览</span>
                <Separator orientation="vertical" className="h-4" />
                {selectedLowConfidence.length > 0 && (
                  <>
                    <span className="font-medium text-amber-700 dark:text-amber-400">{selectedLowConfidence.length} 低置信待确认</span>
                    <Separator orientation="vertical" className="h-4" />
                  </>
                )}
                <span className="font-medium text-emerald-700 dark:text-emerald-400">{doneCount} 已完成</span>
                {errorCount > 0 && (
                  <>
                    <Separator orientation="vertical" className="h-4" />
                    <span className="font-medium text-destructive">{errorCount} 失败</span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={viewFilter === 'all' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 rounded-lg"
                  onClick={() => setViewFilter('all')}
                  disabled={loading}
                >
                  全部
                </Button>
                <Button
                  variant={viewFilter === 'pending' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 rounded-lg"
                  onClick={() => setViewFilter('pending')}
                  disabled={loading || pending.length === 0}
                >
                  未预览
                  {pending.length > 0 && (
                    <Badge variant="secondary" className="ml-1 font-medium">
                      {pending.length}
                    </Badge>
                  )}
                </Button>
                <Button
                  variant={viewFilter === 'ready' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 rounded-lg text-primary hover:text-primary"
                  onClick={() => setViewFilter('ready')}
                  disabled={loading || readyCount === 0}
                >
                  待写回
                  {readyCount > 0 && (
                    <Badge variant="secondary" className="ml-1 font-medium">
                      {readyCount}
                    </Badge>
                  )}
                </Button>
                <Button
                  variant={viewFilter === 'low-confidence' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 rounded-lg text-amber-700 hover:text-amber-800 dark:text-amber-400"
                  onClick={() => setViewFilter('low-confidence')}
                  disabled={loading || lowConfidenceCount === 0}
                >
                  低置信
                  {lowConfidenceCount > 0 && (
                    <Badge variant="secondary" className="ml-1 font-medium">
                      {lowConfidenceCount}
                    </Badge>
                  )}
                </Button>
                <Button
                  variant={viewFilter === 'missing-fields' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 rounded-lg text-destructive hover:text-destructive"
                  onClick={() => setViewFilter('missing-fields')}
                  disabled={loading || missingFieldsCount === 0}
                >
                  缺字段
                  {missingFieldsCount > 0 && (
                    <Badge variant="secondary" className="ml-1 font-medium">
                      {missingFieldsCount}
                    </Badge>
                  )}
                </Button>
                <Button
                  variant={viewFilter === 'slow' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 rounded-lg text-amber-700 hover:text-amber-800 dark:text-amber-400"
                  onClick={() => setViewFilter('slow')}
                  disabled={loading || slowCount === 0}
                >
                  慢请求
                  {slowCount > 0 && (
                    <Badge variant="secondary" className="ml-1 font-medium">
                      {slowCount}
                    </Badge>
                  )}
                </Button>
                <Button
                  variant={viewFilter === 'error' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 rounded-lg text-destructive hover:text-destructive"
                  onClick={() => setViewFilter('error')}
                  disabled={loading || errorCount === 0}
                >
                  失败
                  {errorCount > 0 && (
                    <Badge variant="secondary" className="ml-1 font-medium">
                      {errorCount}
                    </Badge>
                  )}
                </Button>
                <Button variant="ghost" size="sm" className="h-8 rounded-lg" onClick={selectAllPending} disabled={loading}>
                  选择未预览
                </Button>
                {readyCount > 0 && (
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg text-primary hover:text-primary" onClick={selectReady} disabled={loading}>
                    选择待写回
                  </Button>
                )}
                {slowCount > 0 && (
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg text-amber-700 hover:text-amber-800 dark:text-amber-400" onClick={selectSlow} disabled={loading}>
                    选择慢请求
                  </Button>
                )}
                {errorCount > 0 && (
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg text-destructive hover:text-destructive" onClick={exportFailed} disabled={loading}>
                    导出失败项
                  </Button>
                )}
                {doneCount > 0 && (
                  <Button
                    variant={hideCompleted ? 'secondary' : 'ghost'}
                    size="sm"
                    className="h-8 rounded-lg"
                    onClick={() => setHideCompleted((value) => !value)}
                    disabled={loading}
                  >
                    {hideCompleted ? '显示已完成' : '隐藏已完成'}
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="h-8 rounded-lg" onClick={clearSelection} disabled={loading}>
                  清空选择
                </Button>
                {lowConfidenceCount > 0 && (
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg text-amber-700 hover:text-amber-800 dark:text-amber-400" onClick={selectLowConfidence} disabled={loading}>
                    选择低置信
                  </Button>
                )}
                {missingFieldsCount > 0 && (
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg text-destructive hover:text-destructive" onClick={selectMissingFields} disabled={loading}>
                    选择缺字段
                  </Button>
                )}
                {selectedLowConfidence.length > 0 && (
                  <Button variant="ghost" size="sm" className="h-8 rounded-lg text-amber-700 hover:text-amber-800 dark:text-amber-400" onClick={deselectLowConfidence} disabled={loading}>
                    排除低置信
                  </Button>
                )}
              </div>
            </div>
          )}

          {(hasScanned && lastScanAt) || lastWriteAt ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {hasScanned && lastScanAt && (
                <span>
                  最近扫描：{new Date(lastScanAt).toLocaleTimeString('zh-CN')}
                  {lastScanDurationMs !== null && ` · ${lastScanDurationMs}ms`}
                </span>
              )}
              {lastWriteAt && (
                <span>最近写回：{new Date(lastWriteAt).toLocaleTimeString('zh-CN')}</span>
              )}
            </div>
          ) : null}

          {scanDuplicateCount > 0 && (
            <div className="rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-100">
              本次扫描发现 {scanDuplicateCount} 条重复碎片，已按 Notion ID 自动过滤，避免重复预览和重复写回。
            </div>
          )}

          {lastSyncSummary && (
            <div className="grid gap-3 rounded-xl border border-border/70 bg-background/65 px-3 py-3 text-sm sm:grid-cols-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">最近同步</p>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                    onClick={copySyncSummary}
                  >
                    {copiedSummary ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedSummary ? '已复制' : '复制'}
                  </button>
                </div>
                <p className="mt-1 font-medium text-foreground">{new Date(lastSyncSummary.finishedAt).toLocaleTimeString('zh-CN')}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">成功</p>
                <p className="mt-1 font-medium text-emerald-700 dark:text-emerald-400">{lastSyncSummary.successCount} 条</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">失败</p>
                <p className={cn('mt-1 font-medium', lastSyncSummary.failCount > 0 ? 'text-destructive' : 'text-foreground')}>
                  {lastSyncSummary.failCount} 条
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">总耗时</p>
                <p className="mt-1 flex items-center gap-2 font-medium text-foreground">
                  {lastSyncSummary.durationMs}ms
                  {isSlow(lastSyncSummary.durationMs) && (
                    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
                      慢
                    </Badge>
                  )}
                </p>
              </div>
            </div>
          )}

          {observations.length > 0 && (
            <div className="space-y-2">
              <label className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-100">
                <input
                  type="checkbox"
                  checked={writeConfirmed}
                  onChange={(e) => setWriteConfirmed(e.target.checked)}
                  disabled={loading || selectedPreviewed.length === 0}
                  className="mt-1 h-4 w-4 accent-primary"
                />
                <span>
                  我已检查预览结果，确认将已预览碎片写回 Notion 与 RAG。
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-background/65 px-3 py-2.5 text-sm">
                <span className="text-muted-foreground">
                  本次将写回 <span className="font-semibold text-foreground">{selectedPreviewed.length}</span> 条；输入数量解锁写回。
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={writeConfirmCount}
                  onChange={(e) => setWriteConfirmCount(e.target.value)}
                  disabled={loading || selectedPreviewed.length === 0}
                  className="h-8 w-24 rounded-lg border border-border bg-background px-2 text-sm outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
                  aria-label="确认写回数量"
                />
                {selectedPreviewed.length > 0 && writeConfirmCount && !writeCountConfirmed && (
                  <span className="text-xs text-destructive">数量不一致，写回保持锁定。</span>
                )}
              </div>
              {selectedPreviewed.length > 0 && (
                <div className="grid gap-2 rounded-xl border border-border/70 bg-background/65 px-3 py-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <p className="text-muted-foreground">待写回</p>
                    <p className="mt-1 font-medium text-foreground">{selectedPreviewed.length} 条</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">低置信</p>
                    <p className={cn('mt-1 font-medium', selectedLowConfidence.length > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-foreground')}>
                      {selectedLowConfidence.length} 条
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">慢请求</p>
                    <p className={cn('mt-1 font-medium', selectedSlowCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-foreground')}>
                      {selectedSlowCount} 条
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">缺少关键字段</p>
                    <p className={cn('mt-1 font-medium', selectedWithoutFacts > 0 ? 'text-destructive' : 'text-foreground')}>
                      {selectedWithoutFacts} 条
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">字段完整</p>
                    <p className="mt-1 font-medium text-emerald-700 dark:text-emerald-400">{selectedCompleteCount} 条</p>
                  </div>
                  {selectedErrorCount > 0 && (
                    <p className="sm:col-span-2 lg:col-span-5 text-destructive">
                      当前选择中仍有失败项，建议先定位失败项并重试。
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 rounded-lg px-2.5 text-xs"
                      onClick={copyRiskSummary}
                    >
                      {copiedRisk ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedRisk ? '已复制风险清单' : '复制风险清单'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-lg px-2.5 text-xs"
                      onClick={downloadRiskSummary}
                    >
                      下载风险清单
                    </Button>
                  </div>
                </div>
              )}
              {selectedLowConfidence.length > 0 && (
                <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
                  <label className="flex min-w-0 flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={lowConfidenceConfirmed}
                      onChange={(e) => setLowConfidenceConfirmed(e.target.checked)}
                      disabled={loading || selectedPreviewed.length === 0}
                      className="mt-1 h-4 w-4 accent-destructive"
                    />
                    <span>
                      我确认仍要写回 {selectedLowConfidence.length} 条低置信预览结果；这些内容可能污染 Notion 和 RAG 记忆。
                    </span>
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 shrink-0 rounded-lg border-destructive/30 bg-background/70 px-2 text-xs text-destructive hover:text-destructive"
                    onClick={deselectLowConfidence}
                    disabled={loading}
                  >
                    排除这些
                  </Button>
                </div>
              )}
            </div>
          )}

          {scanError && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
              扫描失败：{scanError}
            </div>
          )}

          {activityLog.length > 0 && (
            <div className="rounded-xl border border-border/70 bg-background/65 px-3 py-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <ScrollText className="h-3.5 w-3.5" />
                  操作日志
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                    onClick={copyActivityLog}
                  >
                    {copiedLog ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedLog ? '已复制' : '复制日志'}
                  </button>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                    onClick={downloadActivityLog}
                  >
                    下载日志
                  </button>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                    onClick={() => setActivityLog([])}
                  >
                    清空日志
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                {activityLog.map((item, index) => (
                  <p
                    key={`${item}-${index}`}
                    className={cn('rounded-lg border px-2 py-1.5 text-xs leading-relaxed', logTone(item))}
                  >
                    {item}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="mx-auto max-w-4xl space-y-3 px-4 py-4 sm:px-6">
              {observations.length === 0 && !hasScanned && (
                <div className="flex min-h-[280px] flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border/80 bg-muted/20 py-16 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-card text-primary shadow-sm">
                    <Radar className="h-7 w-7" strokeWidth={1.75} />
                  </div>
                  <div className="max-w-md space-y-2">
                    <p className="text-sm font-medium text-foreground">等待扫描 Notion 碎片</p>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      扫描后先选择要处理的内容，再确认写回，避免把错误分析直接沉淀进记忆库。
                    </p>
                  </div>
                </div>
              )}

              {observations.length === 0 && hasScanned && !scanError && (
                <div className="flex min-h-[280px] flex-col items-center justify-center gap-4 rounded-xl border border-emerald-200/80 bg-emerald-50/70 py-16 text-center dark:border-emerald-900/40 dark:bg-emerald-950/15">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-200 bg-card text-emerald-600 shadow-sm dark:border-emerald-900/50">
                    <CheckCircle className="h-7 w-7" strokeWidth={1.75} />
                  </div>
                  <div className="max-w-md space-y-2">
                    <p className="text-sm font-medium text-foreground">没有待处理碎片</p>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      Notion 当前没有“处理状态 = 未处理”的记录。新增碎片后重新扫描即可。
                    </p>
                  </div>
                </div>
              )}

              {observations.length > 0 && visibleObservations.length === 0 && (
                <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/80 bg-muted/20 py-12 text-center">
                  <ShieldCheck className="h-8 w-8 text-muted-foreground" strokeWidth={1.75} />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">当前筛选没有结果</p>
                    <p className="text-sm text-muted-foreground">切回“全部”查看所有碎片。</p>
                  </div>
                </div>
              )}

              {visibleObservations.map((obs) => {
                const selected = selectedIds.has(obs.id)
                const confidence = obs.result?.confidence
                const lowConfidence = confidence !== undefined && confidence < 0.5
                const missingKeyFields = isMissingKeyFields(obs)
                return (
                  <Card
                    id={`sync-card-${obs.id}`}
                    key={obs.id}
                    className={cn(
                      'overflow-hidden rounded-xl border transition-shadow duration-200 hover:shadow-md',
                      selected && obs.status === 'pending' && 'border-primary/40 bg-primary/5 ring-1 ring-primary/10',
                      obs.status === 'processing' && 'border-primary/40 bg-primary/5 ring-1 ring-primary/10',
                      obs.status === 'done' && 'border-emerald-200/90 dark:border-emerald-900/40',
                      obs.status === 'error' && 'border-destructive/40 bg-destructive/5'
                    )}
                  >
                    <div className="flex items-start gap-3 px-4 py-3.5">
                      <button
                        type="button"
                        className="mt-0.5 text-primary disabled:text-muted-foreground"
                        disabled={loading || !['pending', 'previewed'].includes(obs.status)}
                        onClick={() => toggleSelected(obs.id)}
                        aria-label={selected ? '取消选择' : '选择碎片'}
                      >
                        {selected ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5" />}
                      </button>
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-start gap-3 text-left"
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
                    </div>

                    {expanded[obs.id] && (
                      <>
                        <Separator />
                        <CardContent className="space-y-4 px-4 py-4">
                          <div className="grid gap-3 md:grid-cols-3">
                            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
                              <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                                <FileText className="h-3.5 w-3.5" />
                                碎片 ID
                              </div>
                              <p className="font-mono text-xs text-foreground">{compactId(obs.id)}</p>
                            </div>
                            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
                              <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                写回状态
                              </div>
                              <p className="text-xs text-foreground">
                                {obs.status === 'done'
                                  ? '已写回 Notion / RAG'
                                  : obs.status === 'processing'
                                    ? '写回中'
                                    : obs.status === 'previewing'
                                      ? '预览中'
                                      : obs.status === 'previewed'
                                        ? '已预览，待确认写回'
                                    : obs.status === 'error'
                                      ? '未写回'
                                      : '等待预览'}
                              </p>
                            </div>
                            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
                              <div className="mb-2 text-xs font-medium text-muted-foreground">置信等级</div>
                              <Badge className={cn('border-0', confidenceTone(confidence))}>
                                {confidenceLabel(confidence)}
                                {confidence !== undefined && ` ${(confidence * 100).toFixed(0)}%`}
                              </Badge>
                            </div>
                          </div>

                          {obs.result && (
                            <div
                              className={cn(
                                'rounded-xl border px-3 py-2.5 text-xs leading-relaxed',
                                missingKeyFields
                                  ? 'border-destructive/30 bg-destructive/5 text-destructive'
                                  : 'border-emerald-200/80 bg-emerald-50 text-emerald-950 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-200'
                              )}
                            >
                              {missingKeyFields
                                ? '预览结果不完整：事实提取或人话转译缺失，建议重新预览或人工核对后再写回。'
                                : '预览结果完整：事实提取与人话转译均已返回。'}
                            </div>
                          )}

                          {(obs.previewDurationMs !== undefined || obs.syncDurationMs !== undefined) && (
                            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                              {obs.previewDurationMs !== undefined && (
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'rounded-lg bg-background/70',
                                    isSlow(obs.previewDurationMs) && 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200'
                                  )}
                                >
                                  预览 {obs.previewDurationMs}ms
                                  {isSlow(obs.previewDurationMs) && ' · 慢'}
                                </Badge>
                              )}
                              {obs.syncDurationMs !== undefined && (
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'rounded-lg bg-background/70',
                                    isSlow(obs.syncDurationMs) && 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200'
                                  )}
                                >
                                  写回 {obs.syncDurationMs}ms
                                  {isSlow(obs.syncDurationMs) && ' · 慢'}
                                </Badge>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap justify-end gap-2">
                            {['pending', 'previewed', 'error'].includes(obs.status) && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1.5 rounded-lg px-2.5 text-xs"
                                onClick={() => previewOne(obs)}
                                disabled={loading}
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                {obs.status === 'pending' || obs.status === 'error' ? '预览此条' : '重新预览'}
                              </Button>
                            )}
                            {obs.result && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1.5 rounded-lg px-2.5 text-xs"
                                onClick={() => copyPreview(obs)}
                              >
                                {copiedPreviewId === obs.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                {copiedPreviewId === obs.id ? '已复制' : '复制预览'}
                              </Button>
                            )}
                          </div>

                          {['done', 'previewed', 'error'].includes(obs.status) && obs.result && (
                            <div className="space-y-3">
                              {obs.status === 'previewed' && lowConfidence && (
                                <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-3 text-xs leading-relaxed text-destructive">
                                  低置信预览：写回前需要二次确认。建议先核对事实提取和人话转译是否成立。
                                </div>
                              )}
                              {obs.result.fact_stripped && (
                                <div>
                                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                    事实提取
                                  </span>
                                  <p className="mt-2 rounded-xl border border-border/70 bg-background/70 p-3 text-sm leading-relaxed">
                                    {obs.result.fact_stripped}
                                  </p>
                                </div>
                              )}
                              {obs.result.human_readable_analysis && (
                                <div>
                                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                    人话转译
                                  </span>
                                  <p className="mt-2 rounded-xl border border-border/70 bg-background/70 p-3 text-sm leading-relaxed">
                                    {obs.result.human_readable_analysis}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {obs.status === 'error' && (
                            <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-3 text-xs leading-relaxed text-destructive">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline" className="border-destructive/30 bg-background/70 text-destructive">
                                  {errorKind(obs.error)}
                                </Badge>
                                <span className="font-medium">可重新预览，或检查对应链路后重试。</span>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="ml-auto h-7 gap-1.5 rounded-lg border-destructive/30 bg-background/70 px-2 text-xs text-destructive hover:text-destructive"
                                  onClick={() => copyErrorDetail(obs)}
                                >
                                  {copiedErrorId === obs.id ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  {copiedErrorId === obs.id ? '已复制' : '复制失败详情'}
                                </Button>
                              </div>
                              <p className="font-mono">{obs.error}</p>
                            </div>
                          )}

                          {obs.status === 'pending' && (
                            <div className="rounded-xl border border-border/70 bg-muted/25 px-3 py-3 text-xs leading-relaxed text-muted-foreground">
                              这条碎片尚未预览。选中后先点「预览已选」，确认结果后再写回。
                            </div>
                          )}
                        </CardContent>
                      </>
                    )}
                  </Card>
                )
              })}
            </div>
          </ScrollArea>
        </div>
      </div>
    </div>
  )
}
