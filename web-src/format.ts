import type { EditorState, ZoneDef } from './types'

export const KIND_LABEL: Record<string, string> = { polygon: 'Polygon', box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere' }
export const KINDS = Object.keys(KIND_LABEL)
const UNBOUNDED = 100000

// cm -> m
export function m(cm: number) {
  return Math.round(cm) / 100
}
export function fmt(cm: number) {
  const v = m(cm)
  return (Math.round(v * 100) / 100).toFixed(2)
}

export function colorOf(state: EditorState, group: string) {
  const hex = state.colors && state.colors[group]
  if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) return hex
  let n = 0
  for (let i = 0; i < group.length; i++) n = (n * 31 + group.charCodeAt(i)) >>> 0
  return 'hsl(' + (n % 360) + ', 70%, 65%)'
}

export function dims(d: ZoneDef) {
  if (d.kind === 'polygon') {
    const low = Math.abs(d.minZ!) >= UNBOUNDED ? 'no floor' : fmt(d.minZ!) + ' m'
    const high = Math.abs(d.maxZ!) >= UNBOUNDED ? 'no ceiling' : fmt(d.maxZ!) + ' m'
    return (d.points ? d.points.length : 0) + ' points · ' + low + ' to ' + high
  }
  if (d.kind === 'box') return fmt(d.size!.x) + ' × ' + fmt(d.size!.y) + ' × ' + fmt(d.size!.z) + ' m · ' + (d.yaw || 0) + '°'
  if (d.kind === 'cylinder') return 'radius ' + fmt(d.radius!) + ' m · height ' + fmt(d.height!) + ' m'
  return 'radius ' + fmt(d.radius!) + ' m'
}
