import { send } from '../bridge'
import { dims, KIND_LABEL } from '../format'
import type { EditorState, ZoneDef } from '../types'

export function ZoneView({ state, d }: { state: EditorState; d: ZoneDef }) {
  const showing = state.showing.indexOf(d.name) >= 0
  const rows: Array<[string, string]> = [
    ['Name', d.name],
    ['Group', d.group],
    ['Shape', KIND_LABEL[d.kind] || d.kind],
    ['Size', dims(d)],
    ['Map', d.map || 'open world'],
    ['World', String(d.world)],
    ['Saved', d.temporary ? 'not saved (made by a script)' : (d.updatedBy || '?') + ', ' + String(d.updatedAt || '').replace('T', ' ').slice(0, 16)],
  ]
  return (
    <>
      <div className="card">
        <h2>{d.label}</h2>
        <dl className="details">
          {rows.map((r) => [
            <dt key={r[0] + ':t'}>{r[0]}</dt>,
            <dd key={r[0] + ':d'} className={r[0] === 'Name' ? 'mono' : undefined}>
              {r[1]}
            </dd>,
          ])}
        </dl>
      </div>
      <div className="actions">
        <button className="primary grow" type="button" onClick={() => send('edit', { name: d.name })}>
          Edit
        </button>
        <button type="button" aria-pressed={showing ? 'true' : 'false'} onClick={() => send(showing ? 'hide' : 'show', { name: d.name })}>
          {showing ? 'Hide' : 'Show'}
        </button>
        <button type="button" onClick={() => send('cancel')}>
          Back
        </button>
      </div>
    </>
  )
}
