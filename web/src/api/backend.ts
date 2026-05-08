const API_BASE = '/api'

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
    confidence: number
    fact_stripped: string
    game_prediction: string
    // ... 其他字段
  }
  status: 'success' | 'error'
  message?: string
}

export interface HealthResponse {
  status: 'ok' | 'error'
  rag_ready: boolean
}

// RAG 检索查询
export async function queryMemory(req: RagQueryRequest): Promise<RagQueryResponse> {
  const res = await fetch(`${API_BASE}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  if (!res.ok) throw new Error(`Query failed: ${res.status}`)
  return res.json()
}

// 获取未处理的观察碎片列表
export async function fetchUnprocessed(): Promise<Array<{ id: string; text: string }>> {
  const res = await fetch(`${API_BASE}/observations/unprocessed`)
  if (!res.ok) throw new Error(`Fetch failed: ${res.status}`)
  return res.json()
}

// 触发单条认知循环
export async function syncObservation(req: SyncRequest): Promise<SyncResponse> {
  const res = await fetch(`${API_BASE}/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  if (!res.ok) throw new Error(`Sync failed: ${res.status}`)
  return res.json()
}

// 健康检查
export async function healthCheck(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/health`)
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`)
  return res.json()
}
