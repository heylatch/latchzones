import type { RefObject } from 'react'
import { send } from '../bridge'
import { colorOf, KIND_LABEL, KINDS } from '../format'
import type { EditorState } from '../types'
import { Field } from './fields'

export interface ListUi {
  filter: string
  setFilter: (v: string) => void
  newName: string
  setNewName: (v: string) => void
  newKind: string
  setNewKind: (v: string) => void
  confirmDelete: string
  setConfirmDelete: (v: string) => void
  confirmTimer: RefObject<ReturnType<typeof setTimeout> | undefined>
}

export function ListView({ state, ui }: { state: EditorState; ui: ListUi }) {
  const zones = state.zones || []
  const q = ui.filter.trim().toLowerCase()
  const shown = zones.filter((z) => !q || z.name.indexOf(q) >= 0 || z.label.toLowerCase().indexOf(q) >= 0)

  return (
    <>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault()
          send('new', { name: ui.newName.trim().toLowerCase(), kind: ui.newKind })
        }}
      >
        <h2>New zone</h2>
        <div className="row">
          <Field label="Name" id="new-name">
            <input
              id="new-name"
              className="mono"
              value={ui.newName}
              placeholder="group:name"
              autoComplete="off"
              spellCheck="false"
              onChange={(e) => ui.setNewName(e.target.value)}
            />
          </Field>
          <Field label="Shape" id="new-kind">
            <select id="new-kind" value={ui.newKind} onChange={(e) => ui.setNewKind(e.target.value)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <span className="hint">Lower case, e.g. safe:market or event:race_start. The part before ":" is the group.</span>
        <div className="actions" style={{ marginTop: '10px' }}>
          <button className="primary grow" type="submit">
            Start drawing
          </button>
        </div>
      </form>

      <section aria-label="Saved zones">
        <div className="row" style={{ alignItems: 'center', marginBottom: '8px' }}>
          <h2 style={{ margin: 0 }}>{'Zones (' + zones.length + ')'}</h2>
          <input id="filter" type="search" value={ui.filter} placeholder="Filter" aria-label="Filter zones" onChange={(e) => ui.setFilter(e.target.value)} />
        </div>
        {!shown.length ? (
          <p className="empty">{zones.length ? 'No zone matches the filter.' : 'No zones yet. Give one a name above and start drawing.'}</p>
        ) : (
          <ul className="zones">
            {shown.map((z) => {
              const showing = state.showing.indexOf(z.name) >= 0
              const confirming = ui.confirmDelete === z.name
              return (
                <li key={z.name} className="zone">
                  <div className="zone-top">
                    <span className="swatch" style={{ background: colorOf(state, z.group) }} aria-hidden="true" />
                    <div style={{ minWidth: 0 }}>
                      <div className="zone-title">{z.label}</div>
                      <div className="zone-name">{z.name}</div>
                    </div>
                    <span className={'badge' + (z.temporary ? ' temp' : '')}>{z.temporary ? 'Not saved' : KIND_LABEL[z.kind] || z.kind}</span>
                  </div>
                  <div className="actions">
                    <button className="small" type="button" aria-pressed={showing ? 'true' : 'false'} onClick={() => send(showing ? 'hide' : 'show', { name: z.name })}>
                      {showing ? 'Hide' : 'Show'}
                    </button>
                    <button className="small" type="button" onClick={() => send('view', { name: z.name })}>
                      Details
                    </button>
                    <button className="small" type="button" onClick={() => send('edit', { name: z.name })}>
                      Edit
                    </button>
                    <button
                      className={'small danger' + (confirming ? ' confirm' : '')}
                      type="button"
                      aria-label={confirming ? 'Confirm deleting ' + z.label : 'Delete ' + z.label}
                      onClick={() => {
                        if (confirming) {
                          ui.setConfirmDelete('')
                          send('delete', { name: z.name })
                        } else {
                          ui.setConfirmDelete(z.name)
                          clearTimeout(ui.confirmTimer.current)
                          ui.confirmTimer.current = setTimeout(() => ui.setConfirmDelete(''), 4000)
                        }
                      }}
                    >
                      {confirming ? 'Confirm delete' : 'Delete'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}
