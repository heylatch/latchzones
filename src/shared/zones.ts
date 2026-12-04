// Shared contract, geometry and validation. The server and the editor run the same rules, so the editor can show a
// problem before the server refuses it.

export const RESOURCE = 'latchZones'

// Server <-> client network events (payloads are JSON strings).
export const NET = {
  // server -> client: OpenPayload, open the editor (list, draw or view)
  open: 'latchZones:open',
  // server -> client: ZoneDef[], every zone while the editor is open (sent again on change)
  defs: 'latchZones:defs',
  // server -> client: HerePayload, once a second while the editor is open (only when it changed)
  here: 'latchZones:here',
  // server -> client: ResultPayload, outcome of a save or delete
  result: 'latchZones:result',
  // server -> client: { name, group, entered }, the local player crossed a zone (when clientEvents is on)
  crossing: 'latchZones:crossing',
  // client -> server: SavePayload
  save: 'latchZones:save',
  // client -> server: { name }
  remove: 'latchZones:remove',
  // client -> server: { open: boolean }, the editor was closed
  tool: 'latchZones:tool',
} as const

// Local events. On the server other resources listen with Events.on; on the client the same names carry the local
// player's own crossings.
export const EVENTS = {
  // server: ZoneCrossing; client: { name, group }
  enter: 'latchZones:enter',
  exit: 'latchZones:exit',
  // server: { names: string[] } zones were added, changed or removed
  changed: 'latchZones:changed',
} as const

export type ZoneKind = 'polygon' | 'box' | 'cylinder' | 'sphere'
export const ZONE_KINDS: readonly ZoneKind[] = ['polygon', 'box', 'cylinder', 'sphere']

export type Vec2 = { x: number; y: number }
export type Vec3 = { x: number; y: number; z: number }

export interface ZoneShapeFields {
  // polygon: 3-64 corners in order, edges not crossing (world cm)
  points?: Vec2[]
  // polygon: bottom and top of the prism (absolute cm)
  minZ?: number
  maxZ?: number
  // sphere and box: centre; cylinder: centre of its base
  center?: Vec3
  // box: full lengths along its own axes before yaw
  size?: Vec3
  // box: degrees about Z
  yaw?: number
  // sphere and cylinder
  radius?: number
  // cylinder: how far it reaches up from its base
  height?: number
}

export interface ZoneDef extends ZoneShapeFields {
  // unique "group:name", lower case
  name: string
  label: string
  group: string
  kind: ZoneKind
  // the map (player.location().areaId); '' for the shared open world
  map: string
  world: number
  updatedBy: string
  updatedAt: string
  // defined by another resource through the API and not saved to disk
  temporary?: boolean
}

export type ZoneInput = Omit<ZoneDef, 'group' | 'updatedBy' | 'updatedAt' | 'temporary'>

export interface EditorKeys {
  point: string
  undo: string
  remove: string
  cursor: string
  close: string
}

export interface OpenPayload {
  mode: 'list' | 'draw' | 'view'
  name?: string
  defs: ZoneDef[]
  keys: EditorKeys
  // fw:// address of the editor page (the resource folder may be renamed)
  page: string
  colors: Record<string, string>
}

export interface HerePayload {
  inside: Array<{ name: string; label: string }>
  map: string
  world: number
}

export type SavePayload = ZoneInput & { editing: string | null }

export interface ResultPayload {
  ok: boolean
  op?: 'save' | 'delete'
  name?: string
  error?: string
}

export const NAME_RE = /^[a-z0-9_-]{1,32}:[a-z0-9_:-]{1,63}$/
export const NAME_MAX = 64
export const LABEL_MAX = 96
export const POINTS_MAX = 64
// a polygon with no floor or ceiling uses these heights (cm)
export const UNBOUNDED_CM = 100_000
// world coordinates beyond this are refused (cm)
export const COORD_MAX = 10_000_000
export const SIZE_MAX = 500_000
export const MIN_SIZE_CM = 50

export const groupOf = (name: string) => name.split(':')[0] ?? ''

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const coord = (v: unknown): v is number => finite(v) && Math.abs(v) <= COORD_MAX
const vec3 = (v: unknown): v is Vec3 => !!v && typeof v === 'object' && coord((v as Vec3).x) && coord((v as Vec3).y) && coord((v as Vec3).z)

// --- Geometry ---

export function polygonArea(points: Vec2[]): number {
  let a = 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const q = points[(i + 1) % points.length]!
    a += p.x * q.y - q.x * p.y
  }
  return Math.abs(a) / 2
}

const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
function segmentsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const d1 = cross(c, d, a)
  const d2 = cross(c, d, b)
  const d3 = cross(a, b, c)
  const d4 = cross(a, b, d)
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true
  const on = (p: Vec2, q: Vec2, r: Vec2) => Math.min(p.x, q.x) <= r.x && r.x <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y)
  return (d1 === 0 && on(c, d, a)) || (d2 === 0 && on(c, d, b)) || (d3 === 0 && on(a, b, c)) || (d4 === 0 && on(a, b, d))
}

// Even-odd ray cast; a point on an edge may land either way
export function pointInPolygon(points: Vec2[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!
    const b = points[j]!
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function insidePolygonPrism(points: Vec2[], minZ: number, maxZ: number, p: Vec3): boolean {
  return p.z >= minZ && p.z <= maxZ && pointInPolygon(points, p.x, p.y)
}

export function insideBox(center: Vec3, size: Vec3, yawDeg: number, p: Vec3): boolean {
  const r = (-yawDeg * Math.PI) / 180
  const dx = p.x - center.x
  const dy = p.y - center.y
  const lx = dx * Math.cos(r) - dy * Math.sin(r)
  const ly = dx * Math.sin(r) + dy * Math.cos(r)
  return Math.abs(lx) <= size.x / 2 && Math.abs(ly) <= size.y / 2 && Math.abs(p.z - center.z) <= size.z / 2
}

export function insideCylinder(base: Vec3, radius: number, height: number, p: Vec3): boolean {
  return p.z >= base.z && p.z <= base.z + height && Math.hypot(p.x - base.x, p.y - base.y) <= radius
}

export function insideSphere(center: Vec3, radius: number, p: Vec3): boolean {
  return Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z) <= radius
}

// Whether a point is inside a valid zone (map and world are the caller's concern)
export function insideZone(d: Pick<ZoneDef, 'kind'> & ZoneShapeFields, p: Vec3): boolean {
  if (d.kind === 'polygon') return insidePolygonPrism(d.points ?? [], d.minZ ?? -UNBOUNDED_CM, d.maxZ ?? UNBOUNDED_CM, p)
  if (!d.center) return false
  if (d.kind === 'box') return !!d.size && insideBox(d.center, d.size, d.yaw ?? 0, p)
  if (d.kind === 'cylinder') return insideCylinder(d.center, d.radius ?? 0, d.height ?? 0, p)
  return insideSphere(d.center, d.radius ?? 0, p)
}

// --- Validation ---

export function polygonProblem(points: Vec2[]): string | null {
  if (points.length < 3) return 'A polygon needs at least 3 points.'
  if (points.length > POINTS_MAX) return `A polygon can have at most ${POINTS_MAX} points.`
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const q = points[(i + 1) % points.length]!
    if (Math.hypot(p.x - q.x, p.y - q.y) < 10) return `Points ${i + 1} and ${((i + 1) % points.length) + 1} are on top of each other.`
  }
  const n = points.length
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue
      if (segmentsCross(points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!)) return 'Edges cross each other.'
    }
  }
  if (polygonArea(points) < 10_000) return 'The area is too small (under 1 m²).'
  return null
}

// The problem with a zone, or null when it can be saved
export function zoneProblem(d: ZoneInput): string | null {
  if (typeof d.name !== 'string' || d.name.length > NAME_MAX || !NAME_RE.test(d.name)) return 'The name must look like "group:name": lower case letters, digits, _ - and : (64 at most).'
  if (typeof d.label !== 'string' || !d.label.trim() || d.label.length > LABEL_MAX) return `A display name is required (${LABEL_MAX} characters at most).`
  if (!ZONE_KINDS.includes(d.kind)) return 'Unknown shape.'
  if (!finite(d.world) || d.world < 0 || d.world > 2_147_483_647 || !Number.isInteger(d.world)) return 'Invalid virtual world.'
  if (typeof d.map !== 'string' || d.map.length > 64) return 'Invalid map.'
  if (d.kind === 'polygon') {
    if (!Array.isArray(d.points) || !d.points.every((p) => p && coord(p.x) && coord(p.y))) return 'Invalid points.'
    const problem = polygonProblem(d.points)
    if (problem) return problem
    if (!finite(d.minZ) || !finite(d.maxZ) || Math.abs(d.minZ) > UNBOUNDED_CM || Math.abs(d.maxZ) > UNBOUNDED_CM) return 'A floor and a ceiling height are required.'
    if (d.maxZ - d.minZ < MIN_SIZE_CM) return 'The ceiling must be at least 0.5 m above the floor.'
    return null
  }
  if (!vec3(d.center)) return 'A centre is required: stand on the spot and set the centre.'
  if (d.kind === 'box') {
    if (!vec3(d.size) || [d.size.x, d.size.y, d.size.z].some((v) => v < MIN_SIZE_CM || v > SIZE_MAX)) return 'Each side of the box must be 0.5 m to 5 km.'
    if (d.yaw !== undefined && (!finite(d.yaw) || Math.abs(d.yaw) > 360)) return 'Invalid rotation.'
    return null
  }
  if (!finite(d.radius) || d.radius < MIN_SIZE_CM || d.radius > SIZE_MAX) return 'The radius must be 0.5 m to 5 km.'
  if (d.kind === 'cylinder' && (!finite(d.height) || d.height < MIN_SIZE_CM || d.height > SIZE_MAX)) return 'The height must be 0.5 m to 5 km.'
  return null
}

// Only the fields that belong to the shape (anything else from a client is dropped)
export function shapeFields(d: ZoneShapeFields & { kind: ZoneKind }): ZoneShapeFields {
  if (d.kind === 'polygon') return { points: (d.points ?? []).map((p) => ({ x: Number(p.x), y: Number(p.y) })), minZ: d.minZ, maxZ: d.maxZ }
  const center = d.center ? { x: Number(d.center.x), y: Number(d.center.y), z: Number(d.center.z) } : undefined
  if (d.kind === 'box') return { center, size: d.size ? { x: Number(d.size.x), y: Number(d.size.y), z: Number(d.size.z) } : undefined, yaw: d.yaw ?? 0 }
  if (d.kind === 'cylinder') return { center, radius: d.radius, height: d.height }
  return { center, radius: d.radius }
}

// The engine's shape (Zone.create and Shapes.create take the same fields)
export function engineShape(d: Pick<ZoneDef, 'kind'> & ZoneShapeFields) {
  if (d.kind === 'polygon') return { type: 'polygon' as const, points: d.points ?? [], minZ: d.minZ ?? 0, maxZ: d.maxZ ?? 0 }
  if (d.kind === 'box') return { type: 'box' as const, center: d.center!, size: d.size!, yaw: d.yaw ?? 0 }
  if (d.kind === 'cylinder') return { type: 'cylinder' as const, center: d.center!, radius: d.radius!, height: d.height! }
  return { type: 'sphere' as const, center: d.center!, radius: d.radius! }
}

export function centerOf(d: ZoneDef): Vec3 | null {
  if (d.center) return d.center
  const pts = d.points ?? []
  if (!pts.length) return null
  return { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length, z: d.minZ !== undefined && Math.abs(d.minZ) < UNBOUNDED_CM ? d.minZ : 0 }
}
