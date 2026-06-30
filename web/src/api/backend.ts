const API_BASE = '/api'

async function apiError(res: Response, fallback: string) {
  const body = await res.text().catch(() => '')
  if (!body) return `${fallback}: ${res.status}`

  try {
    const parsed = JSON.parse(body)
    if (parsed?.detail) return `${fallback}: ${parsed.detail}`
    if (parsed?.message) return `${fallback}: ${parsed.message}`
  } catch {
    // Vite proxy / upstream errors may return plain text or HTML.
  }

  return `${fallback}: ${res.status} ${body.slice(0, 160)}`
}

export interface RagQueryRequest {
  query: string
  k?: number
  fatigue_mode?: boolean
}

export interface RagQueryResponse {
  response: string
  context: string
  sources?: Array<{ id: string; text: string; score: number }>
}

export interface SyncRequest {
  obs_id: string
  raw_text: string
}

export interface SyncResponse {
  obs_id: string
  result: {
    confidence?: number
    fact_stripped?: string
    human_readable_analysis?: string
    dynamic_game_analysis?: {
      agent_positions?: string[]
      predicted_reactions?: string[]
      option_tree?: string[]
    }
  }
  status: 'success' | 'error'
  message?: string
}

export interface AnalyzePreviewResponse extends Omit<SyncResponse, 'status'> {
  status: 'success' | 'needs_review'
  error_msg?: string | null
  retry_count: number
}

export interface HealthResponse {
  status: 'ok' | 'error'
  rag_ready: boolean
}

export interface SystemStatusResponse {
  status: 'ok' | 'starting' | 'error'
  rag_ready: boolean
  memory_count: number | null
  has_chain_anchor: boolean
}

// RAG 检索查询
export async function queryMemory(req: RagQueryRequest): Promise<RagQueryResponse> {
  const res = await fetch(`${API_BASE}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  if (!res.ok) throw new Error(await apiError(res, 'Query failed'))
  return res.json()
}

// 获取未处理的观察碎片列表
export async function fetchUnprocessed(): Promise<Array<{ id: string; text: string }>> {
  const res = await fetch(`${API_BASE}/observations/unprocessed`)
  if (!res.ok) throw new Error(await apiError(res, 'Fetch failed'))
  return res.json()
}

// 触发单条认知循环
export async function syncObservation(req: SyncRequest): Promise<SyncResponse> {
  const res = await fetch(`${API_BASE}/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  if (!res.ok) throw new Error(await apiError(res, 'Sync failed'))
  return res.json()
}

// 只分析不写回，用于安全预览
export async function analyzePreview(req: SyncRequest): Promise<AnalyzePreviewResponse> {
  const res = await fetch(`${API_BASE}/analyze-preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  if (!res.ok) throw new Error(await apiError(res, 'Analyze preview failed'))
  return res.json()
}

// 健康检查
export async function healthCheck(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/health`)
  if (!res.ok) throw new Error(await apiError(res, 'Health check failed'))
  return res.json()
}

// 轻量系统诊断，不触发 Notion 扫描
export async function systemStatus(): Promise<SystemStatusResponse> {
  const res = await fetch(`${API_BASE}/system/status`)
  if (!res.ok) throw new Error(await apiError(res, 'System status failed'))
  return res.json()
}
