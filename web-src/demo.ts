// Sample data for a plain browser: open web/index.html with ?demo=list, ?demo=draw, ?demo=view or ?demo=invalid.
import { EV_STATE } from './bridge'

export function runDemo() {
  // a dark backdrop stands in for the game behind the panel
  document.body.style.background = 'radial-gradient(circle at 30% 40%, #3b4a3a 0%, #1d2620 45%, #0c0f0d 100%)'
  const mode = (/[?&]demo=(\w+)/.exec(location.search) || [])[1] || 'list'
  const zones = [
    { name: 'safe:market', label: 'Market square', group: 'safe', kind: 'polygon', temporary: false },
    { name: 'safe:inn_yard', label: 'Inn yard', group: 'safe', kind: 'box', temporary: false },
    { name: 'event:race_start', label: 'Race start', group: 'event', kind: 'cylinder', temporary: false },
    { name: 'noflight:old_tower', label: 'Old tower no-flight area', group: 'noflight', kind: 'sphere', temporary: true },
  ]
  const viewing = {
    name: 'safe:market',
    label: 'Market square',
    group: 'safe',
    kind: 'polygon',
    points: [
      { x: 1, y: 2 },
      { x: 3, y: 4 },
      { x: 5, y: 1 },
      { x: 2, y: -3 },
      { x: 0, y: 0 },
    ],
    minZ: -1250,
    maxZ: -650,
    map: '',
    world: 0,
    updatedBy: '#12 Ada',
    updatedAt: '2026-12-04T10:21:00.000Z',
  }
  const draft = {
    name: 'safe:market',
    label: 'Market square',
    group: 'safe',
    kind: 'polygon',
    points: [
      { x: 245310, y: -451220 },
      { x: 246120, y: -451080 },
      { x: 246390, y: -452210 },
      { x: 245520, y: -452600 },
    ],
    minZ: -9120,
    maxZ: -8620,
    feetZ: -9020,
    areaM2: 98.6,
    valid: true,
    problem: null as string | null,
    editing: 'safe:market' as string | null,
    center: null,
    size: null,
    yaw: 0,
    radius: null,
    height: null,
  }
  if (mode === 'invalid') {
    draft.points = draft.points.slice(0, 2)
    draft.valid = false
    draft.problem = 'A polygon needs at least 3 points.'
    draft.editing = null
  }
  const demo = {
    mode: mode === 'invalid' ? 'draw' : mode,
    zones,
    draft: mode === 'draw' || mode === 'invalid' ? draft : null,
    viewing: mode === 'view' ? viewing : null,
    showing: ['safe:market'],
    keys: { point: 'E', undo: 'Backspace', remove: 'Delete', cursor: 'F5', close: 'Esc' },
    here: { inside: [{ name: 'safe:market', label: 'Market square' }], map: '', world: 0 },
    colors: { safe: '#4ade80', event: '#c084fc' },
    cursor: true,
    saving: false,
  }
  window.dispatchEvent(new CustomEvent(EV_STATE, { detail: demo }))
}
