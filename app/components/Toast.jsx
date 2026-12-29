'use client'

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

const ToastContext = createContext(null)

// Toasts replace every native alert(). A toast with an action (like Undo)
// stays a little longer; onExpire runs only if the action wasn't used, which
// is how deletes are made undoable.
export function ToastProvider({ children }) {
  const [toasts, setToastsState] = useState([])
  const toastsRef = useRef([])
  const timers = useRef(new Map())
  const setToasts = useCallback((fn) => {
    toastsRef.current = fn(toastsRef.current)
    setToastsState(toastsRef.current)
  }, [])

  const dismiss = useCallback((id, { expired = false } = {}) => {
    const t = toastsRef.current.find((x) => x.id === id)
    setToasts((list) => list.filter((x) => x.id !== id))
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    if (t && expired && t.onExpire) t.onExpire()
  }, [setToasts])

  const show = useCallback(
    (message, { actionLabel, onAction, onExpire, duration } = {}) => {
      const id = Math.random().toString(36).slice(2)
      // Only three fit. One pushed out early still has to finish its work
      // (a delete with Undo runs when its toast goes away).
      toastsRef.current.slice(0, -2).forEach((t) => dismiss(t.id, { expired: true }))
      setToasts((list) => [...list, { id, message, actionLabel, onAction, onExpire }])
      const ms = duration ?? (actionLabel ? 6000 : 3500)
      timers.current.set(id, setTimeout(() => dismiss(id, { expired: true }), ms))
      return id
    },
    [dismiss, setToasts]
  )

  // Pending "undo" windows must still run if the page is closed.
  useEffect(() => {
    const flush = () => {
      const pending = toastsRef.current
      setToasts(() => [])
      pending.forEach((t) => t.onExpire && t.onExpire())
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [setToasts])

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.message}</span>
            {t.actionLabel && (
              <button
                type="button"
                onClick={() => {
                  t.onAction?.()
                  // Don't run onExpire: the action replaced it.
                  setToasts((list) => list.filter((x) => x.id !== t.id))
                  clearTimeout(timers.current.get(t.id))
                }}
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const show = useContext(ToastContext)
  return show || (() => {})
}
