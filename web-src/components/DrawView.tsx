import { send } from '../bridge'
import { fmt, KIND_LABEL, KINDS, m } from '../format'
import type { Draft, EditorState } from '../types'
import { Checkbox, Field, NumInput, SelectInput, TextInput } from './fields'

const KIND_OPTIONS = KINDS.map((k): [string, string] => [k, KIND_LABEL[k]!])

function set(key: string, value: unknown) {
  send('set', { key, value })
}

export function DrawView({ state, d }: { state: EditorState; d: Draft }) {
  return (
    <>
      <div className="card">
        <h2>{d.editing ? 'Edit zone' : 'New zone'}</h2>
        <Field label="Name" id="d-name" hint="group:name">
          <TextInput id="d-name" className="mono" autoComplete="off" spellCheck="false" value={d.name} onCommit={(v) => set('name', v)} />
        </Field>
        <Field label="Display name" id="d-label">
          <TextInput id="d-label" maxLength={96} placeholder="Shown to players and scripts" value={d.label} onCommit={(v) => set('label', v)} />
        </Field>
        <Field label="Shape" id="d-kind">
          <SelectInput id="d-kind" value={d.kind} options={KIND_OPTIONS} onCommit={(v) => set('kind', v)} />
        </Field>
      </div>

      <div className="card">{d.kind === 'polygon' ? <PolygonShape state={state} d={d} /> : <SolidShape d={d} />}</div>

      <div className="sticky">
        {d.valid ? (
          <div key="ok" className="status ok">
            <strong>Ready to save.</strong>
            {'Area ' + d.areaM2 + ' m².'}
          </div>
        ) : (
          <div key="bad" className="status bad" role="alert">
            <strong>Not ready:</strong>
            {d.problem || 'Something is missing.'}
          </div>
        )}
        <div className="actions">
          <button className="primary grow" type="button" disabled={!d.valid || state.saving} onClick={() => send('save')}>
            {state.saving ? 'Saving…' : d.editing ? 'Save changes' : 'Save zone'}
          </button>
          <button type="button" onClick={() => send('cancel')}>
            Cancel
          </button>
        </div>
      </div>
    </>
  )
}

function PolygonShape({ state, d }: { state: EditorState; d: Draft }) {
  return (
    <>
      <h2>{'Corners (' + d.points.length + ')'}</h2>
      <p className="hint" style={{ margin: '0 0 8px' }}>
        {'Walk to each corner and press ' + state.keys.point + '. Points go in order around the area.'}
      </p>
      {d.points.length ? (
        <ol className="points" aria-label="Corners">
          {d.points.map((p, i) => (
            <li key={i}>
              <span className="n">{String(i + 1)}</span>
              <span className="xy">{fmt(p.x) + ', ' + fmt(p.y)}</span>
              <button className="small" type="button" aria-label={'Remove corner ' + (i + 1)} onClick={() => send('removePoint', { index: i })}>
                Remove
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="actions" style={{ margin: '8px 0 12px' }}>
        <button className="small" type="button" onClick={() => send('point')}>
          Add corner here
        </button>
        <button className="small" type="button" disabled={!d.points.length} onClick={() => send('undo')}>
          Undo
        </button>
        <button className="small" type="button" disabled={!d.points.length} onClick={() => send('clear')}>
          Clear
        </button>
      </div>
      <HeightRow label="Floor" field="minZ" valueCm={d.minZ} feetCm={d.feetZ} offsetCm={-100} />
      <HeightRow label="Ceiling" field="maxZ" valueCm={d.maxZ} feetCm={d.feetZ} offsetCm={400} />
      <p className="hint" style={{ margin: 0 }}>
        {'Heights are absolute, in metres. Your feet are at ' + fmt(d.feetZ) + ' m.'}
      </p>
    </>
  )
}

function SolidShape({ d }: { d: Draft }) {
  const size = d.size || { x: 600, y: 600, z: 400 }
  const setSize = (axis: 'x' | 'y' | 'z') => (v: number | null) => {
    const next = { x: size.x, y: size.y, z: size.z }
    next[axis] = Math.round(v! * 100)
    set('size', next)
  }
  return (
    <>
      <h2>Centre and size</h2>
      <div className="actions" style={{ marginBottom: '10px', alignItems: 'center' }}>
        <button className="small" type="button" onClick={() => send('point')}>
          Set centre here
        </button>
        <span className="hint mono">{d.center ? fmt(d.center.x) + ', ' + fmt(d.center.y) + ', ' + fmt(d.center.z) : 'not set'}</span>
      </div>
      {d.kind === 'box' ? (
        <>
          <div className="row">
            <Field label="Length (m)" id="d-sx">
              <NumInput id="d-sx" valueM={m(size.x)} onSet={setSize('x')} min="0.5" />
            </Field>
            <Field label="Width (m)" id="d-sy">
              <NumInput id="d-sy" valueM={m(size.y)} onSet={setSize('y')} min="0.5" />
            </Field>
            <Field label="Height (m)" id="d-sz">
              <NumInput id="d-sz" valueM={m(size.z)} onSet={setSize('z')} min="0.5" />
            </Field>
          </div>
          <Field label="Rotation (degrees)" id="d-yaw">
            <NumInput id="d-yaw" valueM={d.yaw || 0} onSet={(v) => set('yaw', v)} step="1" />
          </Field>
        </>
      ) : (
        <div className="row">
          <Field label="Radius (m)" id="d-r">
            <NumInput id="d-r" valueM={d.radius === null ? null : m(d.radius)} onSet={(v) => set('radius', Math.round(v! * 100))} min="0.5" />
          </Field>
          {d.kind === 'cylinder' ? (
            <Field label="Height (m)" id="d-h">
              <NumInput id="d-h" valueM={d.height === null ? null : m(d.height)} onSet={(v) => set('height', Math.round(v! * 100))} min="0.5" />
            </Field>
          ) : null}
        </div>
      )}
    </>
  )
}

function HeightRow(props: { label: string; field: 'minZ' | 'maxZ'; valueCm: number | null; feetCm: number; offsetCm: number }) {
  const { label, field: key, valueCm, feetCm, offsetCm } = props
  const unbounded = valueCm === null
  const id = 'd-' + key
  return (
    <div className="row" style={{ alignItems: 'center', marginBottom: '10px' }}>
      <Field label={label + ' (m)'} id={id}>
        <NumInput id={id} valueM={unbounded ? null : m(valueCm)} onSet={(v) => set(key, v === null ? null : Math.round(v * 100))} allowEmpty placeholder="no limit" />
      </Field>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '18px' }}>
        <label className="check">
          <Checkbox id={id + '-none'} checked={unbounded} onCommit={(checked) => set(key, checked ? null : Math.round(feetCm + offsetCm))} />
          No limit
        </label>
        <button className="small" type="button" onClick={() => set(key, Math.round(feetCm + offsetCm))}>
          From my feet
        </button>
      </div>
    </div>
  )
}
