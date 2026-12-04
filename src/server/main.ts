import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import {
  EVENTS,
  NET,
  NAME_RE,
  RESOURCE,
  ZONE_KINDS,
  engineShape,
  groupOf,
  insideZone,
  shapeFields,
  zoneProblem,
  type EditorKeys,
  type HerePayload,
  type OpenPayload,
  type ResultPayload,
  type SavePayload,
  type Vec3,
  type ZoneDef,
  type ZoneInput,
  type ZoneKind,
} from '../shared/zones'

// latchZones server: zones live in data/zones.json and are built as engine zones (Zone.create) so the server reports
// players crossing them. Editors draw zones in game; who may edit is decided here (config.json and the console).

export interface ZoneCrossing {
  name: string
  group: string
  // null when the player left by disconnecting
  player: Player | null
  playerId: number
}

interface Config {
  // chat command for editors and server console command
  command: string
  editors: {
    // account ids (player.accountId: 32 hex characters, proven by the server at connect) that may edit. Empty by default
    accounts: string[]
  }
  // allow "<command> grant <player id>" in the server console
  consoleGrant: boolean
  // tell each player's client when that player enters or leaves a zone
  clientEvents: boolean
  keys: EditorKeys
  // group -> #rrggbb colour in the editor; "default" for the rest
  groupColors: Record<string, string>
}

const DEFAULT_CONFIG: Config = {
  command: 'zones',
  editors: { accounts: [] },
  consoleGrant: true,
  clientEvents: true,
  keys: { point: 'e', undo: 'backspace', remove: 'delete', cursor: 'f5', close: 'escape' },
  groupColors: { default: '#e5e7eb' },
}

const KEY_PREFIX = `${RESOURCE}:`
const ACCOUNT_RE = /^[0-9a-fA-F]{32}$/
const HERE_MS = 1000
const log = (text: string) => console.log(`[${RESOURCE}] ${text}`)
const warn = (text: string) => console.warn(`[${RESOURCE}] ${text}`)
const errText = (error: unknown) => (error instanceof Error ? error.message : String(error))

// --- Files ---

// The resource folder: next to dist/ when the runtime gives __dirname, otherwise resources/<name> under the server
function resourceRoot(): string {
  const candidates: string[] = []
  if (typeof __dirname === 'string') candidates.push(resolve(__dirname, '..'))
  candidates.push(join(process.cwd(), 'resources', RESOURCE), process.cwd())
  for (const dir of candidates) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string }
      if (pkg.name === RESOURCE) return dir
    } catch {}
  }
  return candidates[0]!
}

const ROOT = resourceRoot()
const CONFIG_PATH = join(ROOT, 'config.json')
const DATA_PATH = join(ROOT, 'data', 'zones.json')

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const BLOCKED = new Set(['__proto__', 'constructor', 'prototype'])
function merge<T>(base: T, over: unknown): T {
  if (!plain(base) || !plain(over)) return base
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(over)) {
    if (BLOCKED.has(k) || !(k in out)) continue
    out[k] = plain(out[k]) && plain(v) && k !== 'groupColors' ? merge(out[k], v) : v
  }
  return out as T
}

function atomicWrite(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, path)
}

function loadConfig(): Config {
  if (!existsSync(CONFIG_PATH)) {
    try {
      atomicWrite(CONFIG_PATH, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`)
      log(`Wrote a default config.json to ${CONFIG_PATH}`)
    } catch (error) {
      warn(`Could not write a default config.json: ${errText(error)}`)
    }
    return structuredClone(DEFAULT_CONFIG)
  }
  try {
    const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8').replace(/^﻿/, '')) as unknown
    const c = merge(structuredClone(DEFAULT_CONFIG), raw)
    // anything malformed falls back to the safe default
    if (typeof c.command !== 'string' || !/^[a-z][a-z0-9_-]{0,23}$/.test(c.command)) c.command = DEFAULT_CONFIG.command
    if (!Array.isArray(c.editors?.accounts)) c.editors = { accounts: [] }
    c.editors.accounts = c.editors.accounts.filter((a): a is string => typeof a === 'string' && ACCOUNT_RE.test(a.trim())).map((a) => a.trim().toLowerCase())
    c.consoleGrant = c.consoleGrant !== false
    c.clientEvents = c.clientEvents !== false
    for (const k of Object.keys(DEFAULT_CONFIG.keys) as Array<keyof EditorKeys>) if (typeof c.keys[k] !== 'string' || !c.keys[k]) c.keys[k] = DEFAULT_CONFIG.keys[k]
    if (!plain(c.groupColors)) c.groupColors = { ...DEFAULT_CONFIG.groupColors }
    for (const [k, v] of Object.entries(c.groupColors)) if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) delete c.groupColors[k]
    return c
  } catch (error) {
    warn(`config.json could not be read (${errText(error)}); using defaults, editing only through the console`)
    return structuredClone(DEFAULT_CONFIG)
  }
}

const config = loadConfig()

// --- Zones ---

const defs = new Map<string, ZoneDef>()
const live = new Map<string, Zone>()

function install(def: ZoneDef): boolean {
  try {
    const zone = Zone.create(`${KEY_PREFIX}${def.name}`, engineShape(def) as ZoneShape, { virtualWorld: def.world, ...(def.map ? { map: def.map } : {}), track: ['player'] })
    live.set(def.name, zone)
    return true
  } catch (error) {
    warn(`Zone ${def.name} could not be created: ${errText(error)}`)
    return false
  }
}

function uninstall(name: string) {
  live.delete(name)
  try {
    Zone.destroy(`${KEY_PREFIX}${name}`)
  } catch {}
}

const sorted = () => [...defs.values()].sort((a, b) => a.name.localeCompare(b.name))
const changed = (names: string[]) => void Events.emit(EVENTS.changed, { names })

function persist() {
  const zones = sorted().filter((d) => !d.temporary)
  atomicWrite(DATA_PATH, `${JSON.stringify({ version: 1, zones }, null, 2)}\n`)
}

// Builds a clean definition from untrusted input; throws with a readable reason
function clean(input: unknown, meta: { map: string; world: number; by: string; temporary?: boolean }): ZoneDef {
  if (!plain(input)) throw new Error('A zone must be an object.')
  const name = String(input.name ?? '').trim().toLowerCase()
  const kind = String(input.kind ?? '') as ZoneKind
  if (!ZONE_KINDS.includes(kind)) throw new Error('Unknown shape.')
  const base: ZoneInput = {
    name,
    label: String(input.label ?? '').trim(),
    kind,
    ...shapeFields(input as ZoneInput),
    map: meta.map,
    world: meta.world,
  }
  const problem = zoneProblem(base)
  if (problem) throw new Error(problem)
  return { ...base, group: groupOf(name), updatedBy: meta.by.slice(0, 64), updatedAt: new Date().toISOString(), ...(meta.temporary ? { temporary: true } : {}) }
}

function loadZones() {
  if (!existsSync(DATA_PATH)) return log(`No data/zones.json yet; it is created on the first save`)
  let list: unknown[] = []
  try {
    const raw = JSON.parse(readFileSync(DATA_PATH, 'utf8').replace(/^﻿/, '')) as { zones?: unknown }
    list = Array.isArray(raw?.zones) ? raw.zones : []
  } catch (error) {
    // keep the broken file: saving would overwrite it
    const backup = `${DATA_PATH}.broken-${Date.now()}`
    try {
      renameSync(DATA_PATH, backup)
    } catch {}
    return warn(`data/zones.json could not be read (${errText(error)}); moved it to ${basename(backup)} and started empty`)
  }
  let ok = 0
  for (const item of list) {
    try {
      const r = item as Record<string, unknown>
      const def = clean(r, { map: typeof r.map === 'string' ? r.map : '', world: Number(r.world) || 0, by: String(r.updatedBy ?? '') })
      if (typeof r.updatedAt === 'string') def.updatedAt = r.updatedAt
      if (defs.has(def.name)) continue
      defs.set(def.name, def)
      if (install(def)) ok++
    } catch (error) {
      warn(`A saved zone was skipped: ${errText(error)}`)
    }
  }
  log(`Loaded ${ok} zones from ${DATA_PATH}`)
}

// --- Crossings ---

function nameOfZone(zone: Zone | undefined): string | null {
  const key = zone?.key ?? ''
  return key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : null
}
const accountOf = (player: Player) => {
  try {
    return String(player.accountId ?? '').toLowerCase()
  } catch {
    return ''
  }
}
const who = (player: Player) => {
  let nick = ''
  try {
    nick = String(player.nickname ?? '')
  } catch {}
  return `#${player.id}${nick ? ` ${nick}` : ''}`
}
const isPlayer = (v: unknown): v is Player => !!v && typeof (v as Player).emit === 'function' && typeof (v as Player).id === 'number'

function tellClient(player: Player, name: string, entered: boolean) {
  if (!config.clientEvents) return
  try {
    player.emit(NET.crossing, JSON.stringify({ name, group: groupOf(name), entered }))
  } catch {}
}

Events.on('zoneEntered', (...args: unknown[]) => {
  const name = nameOfZone(args[0] as Zone)
  const p = args[1]
  if (!name || !isPlayer(p)) return
  const e: ZoneCrossing = { name, group: groupOf(name), player: p, playerId: p.id }
  void Events.emit(EVENTS.enter, e)
  tellClient(p, name, true)
})
Events.on('zoneExited', (...args: unknown[]) => {
  const name = nameOfZone(args[0] as Zone)
  if (!name) return
  const p = isPlayer(args[1]) ? args[1] : null
  const playerId = Number(args[3]) || p?.id || 0
  if (!p && !playerId) return
  const e: ZoneCrossing = { name, group: groupOf(name), player: p, playerId }
  void Events.emit(EVENTS.exit, e)
  if (p) tellClient(p, name, false)
})

// --- Queries ---

type At = Player | Vec3
const pointOf = (at: At): Vec3 | null => {
  try {
    const p = isPlayer(at) ? at.position : at
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) ? { x: p.x, y: p.y, z: p.z } : null
  } catch {
    return null
  }
}
const mapOfPlayer = (player: Player) => {
  try {
    const area = player.location()?.areaId ?? ''
    return area === 'Overland' ? '' : area
  } catch {
    return ''
  }
}

// A player is only inside zones of their own virtual world and map; a bare point is checked against the shape alone
function contains(name: string, at: At): boolean {
  const def = defs.get(String(name))
  if (!def || !at) return false
  const p = pointOf(at)
  if (!p) return false
  if (isPlayer(at)) {
    try {
      if (at.virtualWorld !== def.world) return false
    } catch {
      return false
    }
    if (def.map && def.map !== mapOfPlayer(at)) return false
  }
  return insideZone(def, p)
}

function zonesAt(at: At): string[] {
  const out: string[] = []
  for (const name of defs.keys()) if (contains(name, at)) out.push(name)
  return out.sort()
}

// --- Editors ---

const granted = new Set<number>()
const editors = new Set<number>()
const lastHere = new Map<number, string>()

function isEditor(player: Player): boolean {
  if (!isPlayer(player)) return false
  if (granted.has(player.id)) return true
  return config.editors.accounts.includes(accountOf(player))
}

function setEditor(player: Player, on: boolean): boolean {
  if (!isPlayer(player)) return false
  if (on) granted.add(player.id)
  else {
    granted.delete(player.id)
    if (!isEditor(player)) closeFor(player)
  }
  return true
}

const send = (player: Player, name: string, payload: unknown) => {
  try {
    player.emit(name, JSON.stringify(payload))
  } catch {}
}
const reply = (player: Player, text: string) => {
  try {
    Chat.sendToPlayer(player, text, { author: 'Zones' })
  } catch {}
}

function closeFor(player: Player) {
  editors.delete(player.id)
  lastHere.delete(player.id)
}

function broadcast() {
  const list = sorted()
  for (const id of [...editors]) {
    const p = PlayerManager.getById(id)
    if (!p || !isEditor(p)) {
      editors.delete(id)
      continue
    }
    send(p, NET.defs, list)
  }
}

function openTool(player: Player, mode: OpenPayload['mode'], name?: string) {
  editors.add(player.id)
  lastHere.delete(player.id)
  const payload: OpenPayload = { mode, ...(name ? { name } : {}), defs: sorted(), keys: config.keys, page: `fw://resources/${basename(ROOT)}/web/index.html`, colors: config.groupColors }
  send(player, NET.open, payload)
}

setInterval(() => {
  if (!editors.size) return
  for (const id of [...editors]) {
    const p = PlayerManager.getById(id)
    if (!p || !isEditor(p)) {
      editors.delete(id)
      continue
    }
    try {
      const here: HerePayload = { inside: zonesAt(p).map((n) => ({ name: n, label: defs.get(n)?.label ?? n })), map: mapOfPlayer(p), world: p.virtualWorld }
      const key = JSON.stringify(here)
      if (lastHere.get(id) === key) continue
      lastHere.set(id, key)
      send(p, NET.here, here)
    } catch {}
  }
}, HERE_MS)

// --- Changes ---

function saveZone(def: ZoneDef, editing: string | null) {
  const before = new Map(defs)
  if (editing && editing !== def.name) defs.delete(editing)
  defs.set(def.name, def)
  try {
    persist()
  } catch (error) {
    defs.clear()
    for (const [k, v] of before) defs.set(k, v)
    throw new Error(`The zone could not be written to disk: ${errText(error)}`)
  }
  if (editing && editing !== def.name) uninstall(editing)
  install(def)
  broadcast()
  changed(editing && editing !== def.name ? [editing, def.name] : [def.name])
}

function removeZone(name: string): boolean {
  const def = defs.get(name)
  if (!def) return false
  defs.delete(name)
  if (!def.temporary) {
    try {
      persist()
    } catch (error) {
      defs.set(name, def)
      throw new Error(`The change could not be written to disk: ${errText(error)}`)
    }
  }
  uninstall(name)
  broadcast()
  changed([name])
  return true
}

// --- Network (every payload is checked; editors are checked again on each message) ---

const hits = new Map<string, number[]>()
function allow(player: Player, what: string, limit: number, windowMs: number): boolean {
  const key = `${player.id}:${what}`
  const now = Date.now()
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  if (list.length >= limit) {
    hits.set(key, list)
    return false
  }
  list.push(now)
  hits.set(key, list)
  return true
}
const parse = (raw: unknown): Record<string, unknown> | null => {
  try {
    const v = typeof raw === 'string' ? (raw.length > 64_000 ? null : JSON.parse(raw)) : raw
    return plain(v) ? v : null
  } catch {
    return null
  }
}
const result = (player: Player, r: ResultPayload) => send(player, NET.result, r)

Events.onClient(NET.save, (player, raw) => {
  if (!isEditor(player) || !allow(player, 'save', 6, 5000)) return
  const d = parse(raw)
  if (!d) return result(player, { ok: false, error: 'The zone could not be read.' })
  try {
    const editing = typeof d.editing === 'string' && defs.has(d.editing) ? d.editing : null
    const old = editing ? defs.get(editing)! : null
    // a new zone takes the editor's map and world; an edited one keeps its own (never the client's word)
    const def = clean(d, { map: old ? old.map : mapOfPlayer(player), world: old ? old.world : player.virtualWorld, by: who(player) })
    if (def.name !== editing && defs.has(def.name)) throw new Error(`A zone named "${def.name}" already exists.`)
    saveZone(def, editing)
    log(`${editing ? 'Updated' : 'Created'} zone ${def.name} (${def.kind}) by ${def.updatedBy}`)
    result(player, { ok: true, op: 'save', name: def.name })
  } catch (error) {
    result(player, { ok: false, error: errText(error).slice(0, 300) })
  }
})

Events.onClient(NET.remove, (player, raw) => {
  if (!isEditor(player) || !allow(player, 'remove', 6, 5000)) return
  const name = String(parse(raw)?.name ?? '').slice(0, 64)
  try {
    if (!removeZone(name)) return result(player, { ok: false, error: 'There is no such zone.' })
    log(`Deleted zone ${name} by ${who(player)}`)
    result(player, { ok: true, op: 'delete', name })
  } catch (error) {
    result(player, { ok: false, error: errText(error).slice(0, 300) })
  }
})

Events.onClient(NET.tool, (player, raw) => {
  if (!allow(player, 'tool', 10, 5000)) return
  if (parse(raw)?.open !== true) closeFor(player)
})

Events.on('playerDisconnected', (...args: unknown[]) => {
  const p = args[0]
  if (!isPlayer(p)) return
  granted.delete(p.id)
  closeFor(p)
  for (const key of [...hits.keys()]) if (key.startsWith(`${p.id}:`)) hits.delete(key)
})

// --- Chat command (editors only) ---

const HELP = (c: string) => `/${c} (list) · /${c} new <group:name> · /${c} show <name> · /${c} list [group] · /${c} delete <name>`

Events.on('chatCommand', (...args: unknown[]) => {
  const [player, , command, rest] = args as [Player, string, string, string[]]
  if (!isPlayer(player) || String(command).toLowerCase() !== config.command) return
  if (!isEditor(player)) return reply(player, 'You are not allowed to edit zones.')
  if (!allow(player, 'cmd', 8, 5000)) return
  const words = Array.isArray(rest) ? rest.map(String) : []
  const sub = (words[0] ?? '').toLowerCase()
  const name = (words[1] ?? '').trim().toLowerCase()
  if (!sub) return openTool(player, 'list')
  if (sub === 'new') {
    if (!NAME_RE.test(name)) return reply(player, `The name must look like "group:name", e.g. /${config.command} new safe:market`)
    if (defs.has(name)) return reply(player, `"${name}" already exists; open it from the list to edit.`)
    return openTool(player, 'draw', name)
  }
  if (sub === 'show') {
    if (!defs.has(name)) return reply(player, `There is no such zone. /${config.command} list`)
    return openTool(player, 'view', name)
  }
  if (sub === 'list') {
    const list = sorted().filter((d) => !name || d.group === name)
    if (!list.length) return reply(player, name ? `No zones in "${name}".` : 'No zones yet.')
    return reply(player, `${list.length} zones: ${list.map((d) => d.name).join(', ')}`.slice(0, 900))
  }
  if (sub === 'delete') {
    try {
      if (!removeZone(name)) return reply(player, 'There is no such zone.')
      log(`Deleted zone ${name} by ${who(player)}`)
      return reply(player, `"${name}" deleted.`)
    } catch (error) {
      return reply(player, errText(error))
    }
  }
  reply(player, HELP(config.command))
})

// --- Server console ---

Events.on('consoleCommand', (...args: unknown[]) => {
  const [command, rest] = args as [string, string[]]
  if (String(command).toLowerCase() !== config.command) return
  const words = Array.isArray(rest) ? rest.map(String) : []
  const sub = (words[0] ?? '').toLowerCase()
  if (sub === 'grant' || sub === 'revoke') {
    if (!config.consoleGrant) return log('Console grants are off (config.json consoleGrant)')
    const p = PlayerManager.getById(Number(words[1]))
    if (!p) return log(`No connected player with id ${words[1] ?? '?'}`)
    setEditor(p, sub === 'grant')
    if (sub === 'grant') reply(p, `You can edit zones until you disconnect: /${config.command}`)
    return log(`${sub === 'grant' ? 'Granted' : 'Revoked'} zone editing for ${who(p)} until they disconnect (account ${accountOf(p) || '?'}; add it to config.json editors.accounts to make it permanent)`)
  }
  if (sub === 'editors') {
    const list = PlayerManager.getAll().filter(isEditor)
    return log(list.length ? `Editors online: ${list.map((p) => `${who(p)} (account ${accountOf(p) || '?'})`).join(', ')}` : 'No editors online')
  }
  if (sub === 'players') {
    const all = PlayerManager.getAll()
    return log(all.length ? `Online: ${all.map((p) => `${who(p)} (account ${accountOf(p) || '?'})${isEditor(p) ? ' [editor]' : ''}`).join(', ')}` : 'Nobody is online')
  }
  if (sub === 'list') return log(defs.size ? `${defs.size} zones: ${sorted().map((d) => d.name).join(', ')}` : 'No zones')
  log(`Console: ${config.command} players · ${config.command} grant <player id> · ${config.command} revoke <player id> · ${config.command} editors · ${config.command} list`)
})

// --- Exports ---

Exports.register('define', (input: unknown, options?: { persist?: boolean; world?: number; map?: string }) => {
  try {
    const o = plain(options) ? options : {}
    const persistIt = o.persist === true
    const world = Number.isInteger(o.world) && (o.world as number) >= 0 ? (o.world as number) : 0
    const map = typeof o.map === 'string' ? o.map.slice(0, 64) : ''
    const def = clean(input, { map, world, by: 'api', temporary: !persistIt })
    const old = defs.get(def.name)
    // a temporary definition never replaces a saved zone (it would drop it from data/zones.json)
    if (old && !old.temporary && !persistIt) throw new Error(`A saved zone named "${def.name}" exists; pass { persist: true } to replace it.`)
    saveZone(def, old ? def.name : null)
    return { ok: true, name: def.name }
  } catch (error) {
    return { ok: false, error: errText(error) }
  }
})
Exports.register('remove', (name: string) => {
  try {
    return removeZone(String(name))
  } catch {
    return false
  }
})
Exports.register('get', (name: string) => {
  const d = defs.get(String(name))
  return d ? structuredClone(d) : null
})
Exports.register('list', (group?: string) => sorted().filter((d) => !group || d.group === String(group)).map((d) => structuredClone(d)))
Exports.register('contains', (name: string, at: At) => contains(name, at))
Exports.register('zonesAt', (at: At) => zonesAt(at))
Exports.register('playersIn', (name: string) => {
  const zone = live.get(String(name))
  try {
    return zone?.valid ? zone.getPlayers() : []
  } catch {
    return []
  }
})
Exports.register('setEditor', (player: Player, on: boolean) => setEditor(player, on === true))
Exports.register('isEditor', (player: Player) => isEditor(player))

loadZones()
changed([...defs.keys()])
log(`Ready: ${defs.size} zones, command /${config.command}, ${config.editors.accounts.length} editor accounts, console grant ${config.consoleGrant ? 'on' : 'off'}`)

Events.on('resourceStop', (...args: unknown[]) => {
  if (args[0] && args[0] !== RESOURCE && args[0] !== basename(ROOT)) return
  for (const name of [...live.keys()]) uninstall(name)
})
