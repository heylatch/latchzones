import { useRef, useState, useSyncExternalStore } from 'react'
import { getState, getToasts, send, subscribeState, subscribeToasts } from '../bridge'
import type { EditorState } from '../types'
import { DrawView } from './DrawView'
import { ListView, type ListUi } from './ListView'
import { ZoneView } from './ZoneView'

// Everything shown comes from the state, so a reload of the page loses nothing. What is typed into the list's own
// fields (new zone, filter) and a pending delete confirmation live here, so they survive a switch to another mode.
export function App() {
  const state = useSyncExternalStore(subscribeState, getState)
  const [filter, setFilter] = useState('')
  const [newName, setNewName] = useState('')
  const [newKind, setNewKind] = useState('polygon')
  const [confirmDelete, setConfirmDelete] = useState('')
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const ui: ListUi = { filter, setFilter, newName, setNewName, newKind, setNewKind, confirmDelete, setConfirmDelete, confirmTimer }

  return (
    <aside id="panel" className={state && !state.cursor ? 'panel inactive' : 'panel'} aria-label="Zone editor" hidden={!state}>
      <header className="panel-head">
        <h1>Zones</h1>
        <span id="cursor-pill" className={state && state.cursor ? 'pill on' : 'pill'}>
          {state ? (state.cursor ? 'Cursor on · Esc returns to the game' : 'Press ' + state.keys.cursor + ' to use the panel') : null}
        </span>
        <button id="close" className="icon-btn" type="button" aria-label="Close the zone editor" title="Close" onClick={() => send('close')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>
      <section id="here" className="here" aria-label="Where you are">
        {state ? <Here state={state} /> : null}
      </section>
      <main id="body" className="body">
        {state ? (
          state.mode === 'draw' && state.draft ? (
            <DrawView state={state} d={state.draft} />
          ) : state.mode === 'view' && state.viewing ? (
            <ZoneView state={state} d={state.viewing} />
          ) : (
            <ListView state={state} ui={ui} />
          )
        ) : null}
      </main>
      <footer id="keys" className="keys">
        {state ? <Keys state={state} /> : null}
      </footer>
      <Toasts />
    </aside>
  )
}

function Here({ state }: { state: EditorState }) {
  const hp = state.here
  if (!hp) return <span className="where">Checking where you are…</span>
  const where = 'World ' + hp.world + (hp.map ? ' · map ' + hp.map : ' · open world')
  if (!hp.inside.length) {
    return (
      <div>
        {'You are not inside any zone. '}
        <span className="where">{where}</span>
      </div>
    )
  }
  return (
    <>
      <div>
        {'You are inside '}
        <span className="where">{'(' + where + ')'}</span>
      </div>
      <div className="chips">
        {hp.inside.map((z, i) => (
          <span key={i} className="chip" title={z.name}>
            {z.label}
          </span>
        ))}
      </div>
    </>
  )
}

function Keys({ state }: { state: EditorState }) {
  const k = state.keys
  const list: Array<[string, string]> =
    state.mode === 'draw'
      ? [
          [k.point, state.draft && state.draft.kind === 'polygon' ? 'add point' : 'set centre'],
          [k.undo, 'undo'],
          [k.remove, 'remove nearest'],
          [k.cursor, 'cursor'],
          [k.close, 'cancel'],
        ]
      : [
          [k.cursor, 'cursor'],
          [k.close, state.mode === 'view' ? 'back' : 'close'],
        ]
  return (
    <>
      {list.map((pair, i) => (
        <span key={i}>
          <kbd>{pair[0]}</kbd>
          {' ' + pair[1]}
        </span>
      ))}
    </>
  )
}

function Toasts() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts)
  return (
    <div id="toasts" className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={t.className}>
          {t.text}
        </div>
      ))}
    </div>
  )
}
