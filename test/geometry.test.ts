// Pure geometry and validation checks (no game needed): node build.mjs test
import assert from 'node:assert/strict'
import { insideBox, insideCylinder, insidePolygonPrism, insideSphere, insideZone, pointInPolygon, polygonArea, polygonProblem, zoneProblem, type ZoneInput } from '../src/shared/zones'

let passed = 0
function test(name: string, run: () => void) {
  run()
  passed++
  console.log(`ok - ${name}`)
}

const square = [
  { x: 0, y: 0 },
  { x: 1000, y: 0 },
  { x: 1000, y: 1000 },
  { x: 0, y: 1000 },
]
// an L shape: the notch (750, 750) is outside
const ell = [
  { x: 0, y: 0 },
  { x: 1000, y: 0 },
  { x: 1000, y: 500 },
  { x: 500, y: 500 },
  { x: 500, y: 1000 },
  { x: 0, y: 1000 },
]

test('point in polygon: square inside and outside', () => {
  assert.equal(pointInPolygon(square, 500, 500), true)
  assert.equal(pointInPolygon(square, 1500, 500), false)
  assert.equal(pointInPolygon(square, -1, 500), false)
})

test('point in polygon: concave L shape', () => {
  assert.equal(pointInPolygon(ell, 250, 750), true)
  assert.equal(pointInPolygon(ell, 750, 250), true)
  assert.equal(pointInPolygon(ell, 750, 750), false)
})

test('polygon prism respects floor and ceiling', () => {
  assert.equal(insidePolygonPrism(square, 0, 300, { x: 500, y: 500, z: 150 }), true)
  assert.equal(insidePolygonPrism(square, 0, 300, { x: 500, y: 500, z: 301 }), false)
  assert.equal(insidePolygonPrism(square, 0, 300, { x: 500, y: 500, z: -1 }), false)
})

test('box without rotation', () => {
  const c = { x: 100, y: 100, z: 100 }
  const s = { x: 400, y: 200, z: 200 }
  assert.equal(insideBox(c, s, 0, { x: 290, y: 100, z: 100 }), true)
  assert.equal(insideBox(c, s, 0, { x: 100, y: 210, z: 100 }), false)
  assert.equal(insideBox(c, s, 0, { x: 100, y: 100, z: 201 }), false)
})

test('box rotated 90 degrees swaps its axes', () => {
  const c = { x: 0, y: 0, z: 0 }
  const s = { x: 400, y: 100, z: 100 }
  assert.equal(insideBox(c, s, 0, { x: 150, y: 0, z: 0 }), true)
  assert.equal(insideBox(c, s, 90, { x: 150, y: 0, z: 0 }), false)
  assert.equal(insideBox(c, s, 90, { x: 0, y: 150, z: 0 }), true)
})

test('box rotated 45 degrees', () => {
  const c = { x: 0, y: 0, z: 0 }
  const s = { x: 400, y: 100, z: 100 }
  assert.equal(insideBox(c, s, 45, { x: 120, y: 120, z: 0 }), true)
  assert.equal(insideBox(c, s, 45, { x: 120, y: -120, z: 0 }), false)
})

test('cylinder: radius and height from its base', () => {
  const b = { x: 0, y: 0, z: 100 }
  assert.equal(insideCylinder(b, 300, 200, { x: 200, y: 200, z: 150 }), true)
  assert.equal(insideCylinder(b, 300, 200, { x: 250, y: 250, z: 150 }), false)
  assert.equal(insideCylinder(b, 300, 200, { x: 0, y: 0, z: 99 }), false)
  assert.equal(insideCylinder(b, 300, 200, { x: 0, y: 0, z: 301 }), false)
})

test('sphere', () => {
  const c = { x: 10, y: 10, z: 10 }
  assert.equal(insideSphere(c, 100, { x: 70, y: 70, z: 50 }), true)
  assert.equal(insideSphere(c, 100, { x: 80, y: 80, z: 60 }), false)
})

test('insideZone dispatches on kind', () => {
  assert.equal(insideZone({ kind: 'polygon', points: square, minZ: 0, maxZ: 300 }, { x: 10, y: 10, z: 10 }), true)
  assert.equal(insideZone({ kind: 'sphere', center: { x: 0, y: 0, z: 0 }, radius: 100 }, { x: 0, y: 0, z: 99 }), true)
  assert.equal(insideZone({ kind: 'box' }, { x: 0, y: 0, z: 0 }), false)
})

test('polygon area and problems', () => {
  assert.equal(polygonArea(square), 1_000_000)
  assert.equal(polygonProblem(square), null)
  assert.match(polygonProblem(square.slice(0, 2)) ?? '', /at least 3/)
  const bow = [
    { x: 0, y: 0 },
    { x: 1000, y: 1000 },
    { x: 1000, y: 0 },
    { x: 0, y: 1000 },
  ]
  assert.match(polygonProblem(bow) ?? '', /cross/)
  assert.match(polygonProblem([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }]) ?? '', /too small/)
})

test('zone validation', () => {
  const base: ZoneInput = { name: 'safe:market', label: 'Market', kind: 'polygon', points: square, minZ: 0, maxZ: 300, map: '', world: 0 }
  assert.equal(zoneProblem(base), null)
  assert.match(zoneProblem({ ...base, name: 'Market' }) ?? '', /group:name/)
  assert.match(zoneProblem({ ...base, name: 'safe:<b>' }) ?? '', /group:name/)
  assert.match(zoneProblem({ ...base, label: ' ' }) ?? '', /display name/)
  assert.match(zoneProblem({ ...base, maxZ: 10 }) ?? '', /ceiling/)
  assert.match(zoneProblem({ ...base, world: -1 }) ?? '', /world/)
  assert.match(zoneProblem({ ...base, points: [{ x: Number.NaN, y: 0 }, ...square.slice(1)] }) ?? '', /points/i)
  assert.match(zoneProblem({ ...base, points: Array.from({ length: 65 }, (_, i) => ({ x: Math.cos(i / 10) * 5000, y: Math.sin(i / 10) * 5000 })) }) ?? '', /at most 64/)
  assert.equal(zoneProblem({ name: 'event:start', label: 'Start', kind: 'cylinder', center: { x: 0, y: 0, z: 0 }, radius: 300, height: 200, map: '', world: 0 }), null)
  assert.match(zoneProblem({ name: 'event:start', label: 'Start', kind: 'cylinder', center: { x: 0, y: 0, z: 0 }, radius: 10, height: 200, map: '', world: 0 }) ?? '', /radius/)
  assert.match(zoneProblem({ name: 'event:box', label: 'Box', kind: 'box', center: { x: 0, y: 0, z: 0 }, size: { x: 100, y: 1e9, z: 100 }, map: '', world: 0 }) ?? '', /side/)
  assert.match(zoneProblem({ name: 'event:ball', label: 'Ball', kind: 'sphere', radius: 100, map: '', world: 0 }) ?? '', /centre/)
})

console.log(`${passed} tests passed`)
