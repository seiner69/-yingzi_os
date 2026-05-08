import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router'
import { Routes, Route } from 'react-router'
import { lazy, Suspense } from 'react'
import { Toaster } from 'sonner'
import { MainLayout } from './layouts/MainLayout'
import './styles/globals.css'

const Chat = lazy(() => import('./pages/Chat'))
const Sync = lazy(() => import('./pages/Sync'))

export default function App() {
  return (
    <HashRouter>
      <Suspense
        fallback={
          <div className="loading-container">
            <div className="loading-spinner" />
          </div>
        }
      >
        <Routes>
          <Route element={<MainLayout />}>
            <Route path="/" element={<Chat />} />
            <Route path="/sync" element={<Sync />} />
          </Route>
        </Routes>
        <Toaster position="top-right" offset={{ top: '48px' }} />
      </Suspense>
    </HashRouter>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
