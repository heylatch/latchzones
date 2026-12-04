import { useEffect, useLayoutEffect, useRef, type InputHTMLAttributes, type ReactNode } from 'react'

// Fields commit on the native change event (blur / Enter), never while typing. Like the hand-written page, every redraw
// puts the value from the state back into a field, except into the focused text or number field, which keeps what is
// being typed in it. Selects and checkboxes always show the state.

type Committable = HTMLInputElement | HTMLSelectElement

function useCommit<T extends Committable>(sync: (el: T) => void, onCommit: (el: T) => void) {
  const ref = useRef<T>(null)
  const commit = useRef(onCommit)
  useLayoutEffect(() => {
    commit.current = onCommit
    if (ref.current) sync(ref.current)
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const fn = () => commit.current(el)
    el.addEventListener('change', fn)
    return () => el.removeEventListener('change', fn)
  }, [])
  return ref
}

function syncValue(value: string, keepFocused: boolean) {
  return (el: Committable) => {
    if (keepFocused && el === document.activeElement) return
    if (el.value !== value) el.value = value
  }
}

export function Field(props: { label: string; id: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={props.id}>{props.label}</label>
      {props.children}
      {props.hint ? <span className="hint">{props.hint}</span> : null}
    </div>
  )
}

export function TextInput({ value, onCommit, ...attrs }: { value: string; onCommit: (value: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange'>) {
  const ref = useCommit<HTMLInputElement>(syncValue(value, true), (el) => onCommit(el.value))
  return <input ref={ref} {...attrs} />
}

export function NumInput(props: {
  id: string
  valueM: number | null | undefined
  onSet: (value: number | null) => void
  step?: string
  min?: string
  allowEmpty?: boolean
  placeholder?: string
}) {
  const value = props.valueM === null || props.valueM === undefined ? '' : String(props.valueM)
  const ref = useCommit<HTMLInputElement>(syncValue(value, true), (el) => {
    const v = el.value.trim()
    if (v === '' && props.allowEmpty) return props.onSet(null)
    const n = Number(v)
    if (Number.isFinite(n)) props.onSet(n)
  })
  return <input ref={ref} id={props.id} type="number" step={props.step || '0.1'} min={props.min} inputMode="decimal" placeholder={props.placeholder} />
}

export function SelectInput(props: { id: string; value: string; options: Array<[string, string]>; onCommit: (value: string) => void }) {
  const ref = useCommit<HTMLSelectElement>(syncValue(props.value, false), (el) => props.onCommit(el.value))
  return (
    <select ref={ref} id={props.id}>
      {props.options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  )
}

export function Checkbox(props: { id: string; checked: boolean; onCommit: (checked: boolean) => void }) {
  const ref = useCommit<HTMLInputElement>(
    (el) => {
      el.checked = props.checked
    },
    (el) => props.onCommit(el.checked),
  )
  return <input ref={ref} id={props.id} type="checkbox" />
}
