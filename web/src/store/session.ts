import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  timestamp: number
  context?: string
}

interface FatigueState {
  queryTimestamps: number[]
  fatigueMode: boolean
}

interface SessionState {
  messages: ChatMessage[]
  fatigue: FatigueState
  addMessage: (msg: ChatMessage) => void
  setFatigue: (timestamps: number[]) => void
  clearMessages: () => void
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      messages: [
        {
          role: 'assistant',
          content: 'INTJ 架构师就位。请指示。',
          timestamp: Date.now(),
        },
      ],
      fatigue: {
        queryTimestamps: [],
        fatigueMode: false,
      },
      addMessage: (msg) =>
        set((state) => ({
          messages: [...state.messages, msg],
        })),
      setFatigue: (timestamps) => {
        const now = Date.now()
        const recent = timestamps.filter((ts) => now - ts < 120_000)
        set({
          fatigue: {
            queryTimestamps: recent,
            fatigueMode: recent.length > 5,
          },
        })
      },
      clearMessages: () =>
        set({
          messages: [{ role: 'assistant', content: 'INTJ 架构师就位。请指示。', timestamp: Date.now() }],
          fatigue: {
            queryTimestamps: [],
            fatigueMode: false,
          },
        }),
    }),
    {
      name: 'yingzi-session',
      partialize: (state) => ({
        messages: state.messages,
        fatigue: state.fatigue,
      }),
    }
  )
)
