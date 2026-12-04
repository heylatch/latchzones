// Messages between the page and the client script. The client sends the whole editor state ("latchZones:state") and
// toasts ("latchZones:toast") as CustomEvents; the page sends actions back through callEvent ("latchZones:action").
import type { EditorState, ToastMessage } from './types'

export const EV_STATE = 'latchZones:state'
export const EV_TOAST = 'latchZones:toast'
export const EV_ACTION = 'latchZones:action'

declare global {
  interface Window {
    callEvent?: (name: string, payload: string) => void
  }
}

export const inGame = typeof window.callEvent === 'function'

export function send(action: string, payload?: Record<string, unknown>) {
  const msg = JSON.stringify({ action, payload: payload || {} })
  if (inGame) window.callEvent!(EV_ACTION, msg)
  else if (window.console) console.log('[demo] action', msg)
}

// --- Stores: the editor state and the toasts, read by the components through useSyncExternalStore ---

export interface Toast {
  id: number
  className: string
  text: string
}

let state: EditorState | null = null
let toasts: Toast[] = []
let toastId = 0
const stateListeners = new Set<() => void>()
const toastListeners = new Set<() => void>()

const subscribeTo = (set: Set<() => void>) => (fn: () => void) => {
  set.add(fn)
  return () => {
    set.delete(fn)
  }
}

export const subscribeState = subscribeTo(stateListeners)
export const getState = () => state
export const subscribeToasts = subscribeTo(toastListeners)
export const getToasts = () => toasts

function setToasts(next: Toast[]) {
  toasts = next
  toastListeners.forEach((fn) => fn())
}

function toast(t: ToastMessage | null | undefined) {
  if (!t || typeof t.text !== 'string') return
  const id = ++toastId
  setToasts([...toasts, { id, className: 'toast ' + (t.tone || 'info'), text: t.text }])
  setTimeout(
    () => {
      setToasts(toasts.filter((x) => x.id !== id))
    },
    t.tone === 'error' ? 6000 : 3500,
  )
}

// Listeners for the client's events and for keys pressed inside the page (cursor on).
export function listen() {
  document.addEventListener('keydown', (e) => {
    if (!state) return
    const key = String(e.key || '').toLowerCase()
    const cursorKey = String(state.keys.cursor || '').toLowerCase()
    const target = e.target as HTMLElement | null
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')
    if (key === 'escape') {
      e.preventDefault()
      if (typing) return target.blur()
      return send('cursor')
    }
    if (key === cursorKey && !typing) {
      e.preventDefault()
      send('cursor')
    }
  })

  window.addEventListener(EV_STATE, (e) => {
    state = (e as CustomEvent<EditorState>).detail
    stateListeners.forEach((fn) => fn())
  })
  window.addEventListener(EV_TOAST, (e) => {
    toast((e as CustomEvent<ToastMessage>).detail)
  })
}
