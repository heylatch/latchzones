var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/server/main.ts
var main_exports = {};
module.exports = __toCommonJS(main_exports);
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");

// src/shared/zones.ts
var RESOURCE = "latchZones";
var NET = {
  // server -> client: OpenPayload, open the editor (list, draw or view)
  open: "latchZones:open",
  // server -> client: ZoneDef[], every zone while the editor is open (sent again on change)
  defs: "latchZones:defs",
  // server -> client: HerePayload, once a second while the editor is open (only when it changed)
  here: "latchZones:here",
  // server -> client: ResultPayload, outcome of a save or delete
  result: "latchZones:result",
  // server -> client: { name, group, entered }, the local player crossed a zone (when clientEvents is on)
  crossing: "latchZones:crossing",
  // client -> server: SavePayload
  save: "latchZones:save",
  // client -> server: { name }
  remove: "latchZones:remove",
  // client -> server: { open: boolean }, the editor was closed
  tool: "latchZones:tool"
};
var EVENTS = {
  // server: ZoneCrossing; client: { name, group }
  enter: "latchZones:enter",
  exit: "latchZones:exit",
  // server: { names: string[] } zones were added, changed or removed
  changed: "latchZones:changed"
};
var ZONE_KINDS = ["polygon", "box", "cylinder", "sphere"];
var NAME_RE = /^[a-z0-9_-]{1,32}:[a-z0-9_:-]{1,63}$/;
var NAME_MAX = 64;
var LABEL_MAX = 96;
var POINTS_MAX = 64;
var UNBOUNDED_CM = 1e5;
var COORD_MAX = 1e7;
var SIZE_MAX = 5e5;
var MIN_SIZE_CM = 50;
var groupOf = (name) => name.split(":")[0] ?? "";
var finite = (v) => typeof v === "number" && Number.isFinite(v);
var coord = (v) => finite(v) && Math.abs(v) <= COORD_MAX;
var vec3 = (v) => !!v && typeof v === "object" && coord(v.x) && coord(v.y) && coord(v.z);
function polygonArea(points) {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}
var cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
function segmentsCross(a, b, c, d) {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if ((d1 > 0 && d2 < 0 || d1 < 0 && d2 > 0) && (d3 > 0 && d4 < 0 || d3 < 0 && d4 > 0)) return true;
  const on = (p, q, r) => Math.min(p.x, q.x) <= r.x && r.x <= Math.max(p.x, q.x) && Math.min(p.y, q.y) <= r.y && r.y <= Math.max(p.y, q.y);
  return d1 === 0 && on(c, d, a) || d2 === 0 && on(c, d, b) || d3 === 0 && on(a, b, c) || d4 === 0 && on(a, b, d);
}
function pointInPolygon(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.y > y !== b.y > y && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function insidePolygonPrism(points, minZ, maxZ, p) {
  return p.z >= minZ && p.z <= maxZ && pointInPolygon(points, p.x, p.y);
}
function insideBox(center, size, yawDeg, p) {
  const r = -yawDeg * Math.PI / 180;
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  const lx = dx * Math.cos(r) - dy * Math.sin(r);
  const ly = dx * Math.sin(r) + dy * Math.cos(r);
  return Math.abs(lx) <= size.x / 2 && Math.abs(ly) <= size.y / 2 && Math.abs(p.z - center.z) <= size.z / 2;
}
function insideCylinder(base, radius, height, p) {
  return p.z >= base.z && p.z <= base.z + height && Math.hypot(p.x - base.x, p.y - base.y) <= radius;
}
function insideSphere(center, radius, p) {
  return Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z) <= radius;
}
function insideZone(d, p) {
  if (d.kind === "polygon") return insidePolygonPrism(d.points ?? [], d.minZ ?? -UNBOUNDED_CM, d.maxZ ?? UNBOUNDED_CM, p);
  if (!d.center) return false;
  if (d.kind === "box") return !!d.size && insideBox(d.center, d.size, d.yaw ?? 0, p);
  if (d.kind === "cylinder") return insideCylinder(d.center, d.radius ?? 0, d.height ?? 0, p);
  return insideSphere(d.center, d.radius ?? 0, p);
}
function polygonProblem(points) {
  if (points.length < 3) return "A polygon needs at least 3 points.";
  if (points.length > POINTS_MAX) return `A polygon can have at most ${POINTS_MAX} points.`;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    if (Math.hypot(p.x - q.x, p.y - q.y) < 10) return `Points ${i + 1} and ${(i + 1) % points.length + 1} are on top of each other.`;
  }
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || i === 0 && j === n - 1) continue;
      if (segmentsCross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return "Edges cross each other.";
    }
  }
  if (polygonArea(points) < 1e4) return "The area is too small (under 1 m²).";
  return null;
}
function zoneProblem(d) {
  if (typeof d.name !== "string" || d.name.length > NAME_MAX || !NAME_RE.test(d.name)) return 'The name must look like "group:name": lower case letters, digits, _ - and : (64 at most).';
  if (typeof d.label !== "string" || !d.label.trim() || d.label.length > LABEL_MAX) return `A display name is required (${LABEL_MAX} characters at most).`;
  if (!ZONE_KINDS.includes(d.kind)) return "Unknown shape.";
  if (!finite(d.world) || d.world < 0 || d.world > 2147483647 || !Number.isInteger(d.world)) return "Invalid virtual world.";
  if (typeof d.map !== "string" || d.map.length > 64) return "Invalid map.";
  if (d.kind === "polygon") {
    if (!Array.isArray(d.points) || !d.points.every((p) => p && coord(p.x) && coord(p.y))) return "Invalid points.";
    const problem = polygonProblem(d.points);
    if (problem) return problem;
    if (!finite(d.minZ) || !finite(d.maxZ) || Math.abs(d.minZ) > UNBOUNDED_CM || Math.abs(d.maxZ) > UNBOUNDED_CM) return "A floor and a ceiling height are required.";
    if (d.maxZ - d.minZ < MIN_SIZE_CM) return "The ceiling must be at least 0.5 m above the floor.";
    return null;
  }
  if (!vec3(d.center)) return "A centre is required: stand on the spot and set the centre.";
  if (d.kind === "box") {
    if (!vec3(d.size) || [d.size.x, d.size.y, d.size.z].some((v) => v < MIN_SIZE_CM || v > SIZE_MAX)) return "Each side of the box must be 0.5 m to 5 km.";
    if (d.yaw !== void 0 && (!finite(d.yaw) || Math.abs(d.yaw) > 360)) return "Invalid rotation.";
    return null;
  }
  if (!finite(d.radius) || d.radius < MIN_SIZE_CM || d.radius > SIZE_MAX) return "The radius must be 0.5 m to 5 km.";
  if (d.kind === "cylinder" && (!finite(d.height) || d.height < MIN_SIZE_CM || d.height > SIZE_MAX)) return "The height must be 0.5 m to 5 km.";
  return null;
}
function shapeFields(d) {
  if (d.kind === "polygon") return { points: (d.points ?? []).map((p) => ({ x: Number(p.x), y: Number(p.y) })), minZ: d.minZ, maxZ: d.maxZ };
  const center = d.center ? { x: Number(d.center.x), y: Number(d.center.y), z: Number(d.center.z) } : void 0;
  if (d.kind === "box") return { center, size: d.size ? { x: Number(d.size.x), y: Number(d.size.y), z: Number(d.size.z) } : void 0, yaw: d.yaw ?? 0 };
  if (d.kind === "cylinder") return { center, radius: d.radius, height: d.height };
  return { center, radius: d.radius };
}
function engineShape(d) {
  if (d.kind === "polygon") return { type: "polygon", points: d.points ?? [], minZ: d.minZ ?? 0, maxZ: d.maxZ ?? 0 };
  if (d.kind === "box") return { type: "box", center: d.center, size: d.size, yaw: d.yaw ?? 0 };
  if (d.kind === "cylinder") return { type: "cylinder", center: d.center, radius: d.radius, height: d.height };
  return { type: "sphere", center: d.center, radius: d.radius };
}

// src/server/main.ts
var DEFAULT_CONFIG = {
  command: "zones",
  editors: { accounts: [] },
  consoleGrant: true,
  clientEvents: true,
  keys: { point: "e", undo: "backspace", remove: "delete", cursor: "f5", close: "escape" },
  groupColors: { default: "#e5e7eb" }
};
var KEY_PREFIX = `${RESOURCE}:`;
var ACCOUNT_RE = /^[0-9a-fA-F]{32}$/;
var HERE_MS = 1e3;
var log = (text) => console.log(`[${RESOURCE}] ${text}`);
var warn = (text) => console.warn(`[${RESOURCE}] ${text}`);
var errText = (error) => error instanceof Error ? error.message : String(error);
function resourceRoot() {
  const candidates = [];
  if (typeof __dirname === "string") candidates.push((0, import_node_path.resolve)(__dirname, ".."));
  candidates.push((0, import_node_path.join)(process.cwd(), "resources", RESOURCE), process.cwd());
  for (const dir of candidates) {
    try {
      const pkg = JSON.parse((0, import_node_fs.readFileSync)((0, import_node_path.join)(dir, "package.json"), "utf8"));
      if (pkg.name === RESOURCE) return dir;
    } catch {
    }
  }
  return candidates[0];
}
var ROOT = resourceRoot();
var CONFIG_PATH = (0, import_node_path.join)(ROOT, "config.json");
var DATA_PATH = (0, import_node_path.join)(ROOT, "data", "zones.json");
var plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var BLOCKED = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function merge(base, over) {
  if (!plain(base) || !plain(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (BLOCKED.has(k) || !(k in out)) continue;
    out[k] = plain(out[k]) && plain(v) && k !== "groupColors" ? merge(out[k], v) : v;
  }
  return out;
}
function atomicWrite(path, text) {
  (0, import_node_fs.mkdirSync)((0, import_node_path.dirname)(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  (0, import_node_fs.writeFileSync)(tmp, text, "utf8");
  (0, import_node_fs.renameSync)(tmp, path);
}
function loadConfig() {
  if (!(0, import_node_fs.existsSync)(CONFIG_PATH)) {
    try {
      atomicWrite(CONFIG_PATH, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}
`);
      log(`Wrote a default config.json to ${CONFIG_PATH}`);
    } catch (error) {
      warn(`Could not write a default config.json: ${errText(error)}`);
    }
    return structuredClone(DEFAULT_CONFIG);
  }
  try {
    const raw = JSON.parse((0, import_node_fs.readFileSync)(CONFIG_PATH, "utf8").replace(/^﻿/, ""));
    const c = merge(structuredClone(DEFAULT_CONFIG), raw);
    if (typeof c.command !== "string" || !/^[a-z][a-z0-9_-]{0,23}$/.test(c.command)) c.command = DEFAULT_CONFIG.command;
    if (!Array.isArray(c.editors?.accounts)) c.editors = { accounts: [] };
    c.editors.accounts = c.editors.accounts.filter((a) => typeof a === "string" && ACCOUNT_RE.test(a.trim())).map((a) => a.trim().toLowerCase());
    c.consoleGrant = c.consoleGrant !== false;
    c.clientEvents = c.clientEvents !== false;
    for (const k of Object.keys(DEFAULT_CONFIG.keys)) if (typeof c.keys[k] !== "string" || !c.keys[k]) c.keys[k] = DEFAULT_CONFIG.keys[k];
    if (!plain(c.groupColors)) c.groupColors = { ...DEFAULT_CONFIG.groupColors };
    for (const [k, v] of Object.entries(c.groupColors)) if (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v)) delete c.groupColors[k];
    return c;
  } catch (error) {
    warn(`config.json could not be read (${errText(error)}); using defaults, editing only through the console`);
    return structuredClone(DEFAULT_CONFIG);
  }
}
var config = loadConfig();
var defs = /* @__PURE__ */ new Map();
var live = /* @__PURE__ */ new Map();
function install(def) {
  try {
    const zone = Zone.create(`${KEY_PREFIX}${def.name}`, engineShape(def), { virtualWorld: def.world, ...def.map ? { map: def.map } : {}, track: ["player"] });
    live.set(def.name, zone);
    return true;
  } catch (error) {
    warn(`Zone ${def.name} could not be created: ${errText(error)}`);
    return false;
  }
}
function uninstall(name) {
  live.delete(name);
  try {
    Zone.destroy(`${KEY_PREFIX}${name}`);
  } catch {
  }
}
var sorted = () => [...defs.values()].sort((a, b) => a.name.localeCompare(b.name));
var changed = (names) => void Events.emit(EVENTS.changed, { names });
function persist() {
  const zones = sorted().filter((d) => !d.temporary);
  atomicWrite(DATA_PATH, `${JSON.stringify({ version: 1, zones }, null, 2)}
`);
}
function clean(input, meta) {
  if (!plain(input)) throw new Error("A zone must be an object.");
  const name = String(input.name ?? "").trim().toLowerCase();
  const kind = String(input.kind ?? "");
  if (!ZONE_KINDS.includes(kind)) throw new Error("Unknown shape.");
  const base = {
    name,
    label: String(input.label ?? "").trim(),
    kind,
    ...shapeFields(input),
    map: meta.map,
    world: meta.world
  };
  const problem = zoneProblem(base);
  if (problem) throw new Error(problem);
  return { ...base, group: groupOf(name), updatedBy: meta.by.slice(0, 64), updatedAt: (/* @__PURE__ */ new Date()).toISOString(), ...meta.temporary ? { temporary: true } : {} };
}
function loadZones() {
  if (!(0, import_node_fs.existsSync)(DATA_PATH)) return log(`No data/zones.json yet; it is created on the first save`);
  let list = [];
  try {
    const raw = JSON.parse((0, import_node_fs.readFileSync)(DATA_PATH, "utf8").replace(/^﻿/, ""));
    list = Array.isArray(raw?.zones) ? raw.zones : [];
  } catch (error) {
    const backup = `${DATA_PATH}.broken-${Date.now()}`;
    try {
      (0, import_node_fs.renameSync)(DATA_PATH, backup);
    } catch {
    }
    return warn(`data/zones.json could not be read (${errText(error)}); moved it to ${(0, import_node_path.basename)(backup)} and started empty`);
  }
  let ok = 0;
  for (const item of list) {
    try {
      const r = item;
      const def = clean(r, { map: typeof r.map === "string" ? r.map : "", world: Number(r.world) || 0, by: String(r.updatedBy ?? "") });
      if (typeof r.updatedAt === "string") def.updatedAt = r.updatedAt;
      if (defs.has(def.name)) continue;
      defs.set(def.name, def);
      if (install(def)) ok++;
    } catch (error) {
      warn(`A saved zone was skipped: ${errText(error)}`);
    }
  }
  log(`Loaded ${ok} zones from ${DATA_PATH}`);
}
function nameOfZone(zone) {
  const key = zone?.key ?? "";
  return key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : null;
}
var accountOf = (player) => {
  try {
    return String(player.accountId ?? "").toLowerCase();
  } catch {
    return "";
  }
};
var who = (player) => {
  let nick = "";
  try {
    nick = String(player.nickname ?? "");
  } catch {
  }
  return `#${player.id}${nick ? ` ${nick}` : ""}`;
};
var isPlayer = (v) => !!v && typeof v.emit === "function" && typeof v.id === "number";
function tellClient(player, name, entered) {
  if (!config.clientEvents) return;
  try {
    player.emit(NET.crossing, JSON.stringify({ name, group: groupOf(name), entered }));
  } catch {
  }
}
Events.on("zoneEntered", (...args) => {
  const name = nameOfZone(args[0]);
  const p = args[1];
  if (!name || !isPlayer(p)) return;
  const e = { name, group: groupOf(name), player: p, playerId: p.id };
  void Events.emit(EVENTS.enter, e);
  tellClient(p, name, true);
});
Events.on("zoneExited", (...args) => {
  const name = nameOfZone(args[0]);
  if (!name) return;
  const p = isPlayer(args[1]) ? args[1] : null;
  const playerId = Number(args[3]) || p?.id || 0;
  if (!p && !playerId) return;
  const e = { name, group: groupOf(name), player: p, playerId };
  void Events.emit(EVENTS.exit, e);
  if (p) tellClient(p, name, false);
});
var pointOf = (at) => {
  try {
    const p = isPlayer(at) ? at.position : at;
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) ? { x: p.x, y: p.y, z: p.z } : null;
  } catch {
    return null;
  }
};
var mapOfPlayer = (player) => {
  try {
    const area = player.location()?.areaId ?? "";
    return area === "Overland" ? "" : area;
  } catch {
    return "";
  }
};
function contains(name, at) {
  const def = defs.get(String(name));
  if (!def || !at) return false;
  const p = pointOf(at);
  if (!p) return false;
  if (isPlayer(at)) {
    try {
      if (at.virtualWorld !== def.world) return false;
    } catch {
      return false;
    }
    if (def.map && def.map !== mapOfPlayer(at)) return false;
  }
  return insideZone(def, p);
}
function zonesAt(at) {
  const out = [];
  for (const name of defs.keys()) if (contains(name, at)) out.push(name);
  return out.sort();
}
var granted = /* @__PURE__ */ new Set();
var editors = /* @__PURE__ */ new Set();
var lastHere = /* @__PURE__ */ new Map();
function isEditor(player) {
  if (!isPlayer(player)) return false;
  if (granted.has(player.id)) return true;
  return config.editors.accounts.includes(accountOf(player));
}
function setEditor(player, on) {
  if (!isPlayer(player)) return false;
  if (on) granted.add(player.id);
  else {
    granted.delete(player.id);
    if (!isEditor(player)) closeFor(player);
  }
  return true;
}
var send = (player, name, payload) => {
  try {
    player.emit(name, JSON.stringify(payload));
  } catch {
  }
};
var reply = (player, text) => {
  try {
    Chat.sendToPlayer(player, text, { author: "Zones" });
  } catch {
  }
};
function closeFor(player) {
  editors.delete(player.id);
  lastHere.delete(player.id);
}
function broadcast() {
  const list = sorted();
  for (const id of [...editors]) {
    const p = PlayerManager.getById(id);
    if (!p || !isEditor(p)) {
      editors.delete(id);
      continue;
    }
    send(p, NET.defs, list);
  }
}
function openTool(player, mode, name) {
  editors.add(player.id);
  lastHere.delete(player.id);
  const payload = { mode, ...name ? { name } : {}, defs: sorted(), keys: config.keys, page: `fw://resources/${(0, import_node_path.basename)(ROOT)}/web/index.html`, colors: config.groupColors };
  send(player, NET.open, payload);
}
setInterval(() => {
  if (!editors.size) return;
  for (const id of [...editors]) {
    const p = PlayerManager.getById(id);
    if (!p || !isEditor(p)) {
      editors.delete(id);
      continue;
    }
    try {
      const here = { inside: zonesAt(p).map((n) => ({ name: n, label: defs.get(n)?.label ?? n })), map: mapOfPlayer(p), world: p.virtualWorld };
      const key = JSON.stringify(here);
      if (lastHere.get(id) === key) continue;
      lastHere.set(id, key);
      send(p, NET.here, here);
    } catch {
    }
  }
}, HERE_MS);
function saveZone(def, editing) {
  const before = new Map(defs);
  if (editing && editing !== def.name) defs.delete(editing);
  defs.set(def.name, def);
  try {
    persist();
  } catch (error) {
    defs.clear();
    for (const [k, v] of before) defs.set(k, v);
    throw new Error(`The zone could not be written to disk: ${errText(error)}`);
  }
  if (editing && editing !== def.name) uninstall(editing);
  install(def);
  broadcast();
  changed(editing && editing !== def.name ? [editing, def.name] : [def.name]);
}
function removeZone(name) {
  const def = defs.get(name);
  if (!def) return false;
  defs.delete(name);
  if (!def.temporary) {
    try {
      persist();
    } catch (error) {
      defs.set(name, def);
      throw new Error(`The change could not be written to disk: ${errText(error)}`);
    }
  }
  uninstall(name);
  broadcast();
  changed([name]);
  return true;
}
var hits = /* @__PURE__ */ new Map();
function allow(player, what, limit, windowMs) {
  const key = `${player.id}:${what}`;
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  return true;
}
var parse = (raw) => {
  try {
    const v = typeof raw === "string" ? raw.length > 64e3 ? null : JSON.parse(raw) : raw;
    return plain(v) ? v : null;
  } catch {
    return null;
  }
};
var result = (player, r) => send(player, NET.result, r);
Events.onClient(NET.save, (player, raw) => {
  if (!isEditor(player) || !allow(player, "save", 6, 5e3)) return;
  const d = parse(raw);
  if (!d) return result(player, { ok: false, error: "The zone could not be read." });
  try {
    const editing = typeof d.editing === "string" && defs.has(d.editing) ? d.editing : null;
    const old = editing ? defs.get(editing) : null;
    const def = clean(d, { map: old ? old.map : mapOfPlayer(player), world: old ? old.world : player.virtualWorld, by: who(player) });
    if (def.name !== editing && defs.has(def.name)) throw new Error(`A zone named "${def.name}" already exists.`);
    saveZone(def, editing);
    log(`${editing ? "Updated" : "Created"} zone ${def.name} (${def.kind}) by ${def.updatedBy}`);
    result(player, { ok: true, op: "save", name: def.name });
  } catch (error) {
    result(player, { ok: false, error: errText(error).slice(0, 300) });
  }
});
Events.onClient(NET.remove, (player, raw) => {
  if (!isEditor(player) || !allow(player, "remove", 6, 5e3)) return;
  const name = String(parse(raw)?.name ?? "").slice(0, 64);
  try {
    if (!removeZone(name)) return result(player, { ok: false, error: "There is no such zone." });
    log(`Deleted zone ${name} by ${who(player)}`);
    result(player, { ok: true, op: "delete", name });
  } catch (error) {
    result(player, { ok: false, error: errText(error).slice(0, 300) });
  }
});
Events.onClient(NET.tool, (player, raw) => {
  if (!allow(player, "tool", 10, 5e3)) return;
  if (parse(raw)?.open !== true) closeFor(player);
});
Events.on("playerDisconnected", (...args) => {
  const p = args[0];
  if (!isPlayer(p)) return;
  granted.delete(p.id);
  closeFor(p);
  for (const key of [...hits.keys()]) if (key.startsWith(`${p.id}:`)) hits.delete(key);
});
var HELP = (c) => `/${c} (list) · /${c} new <group:name> · /${c} show <name> · /${c} list [group] · /${c} delete <name>`;
Events.on("chatCommand", (...args) => {
  const [player, , command, rest] = args;
  if (!isPlayer(player) || String(command).toLowerCase() !== config.command) return;
  if (!isEditor(player)) return reply(player, "You are not allowed to edit zones.");
  if (!allow(player, "cmd", 8, 5e3)) return;
  const words = Array.isArray(rest) ? rest.map(String) : [];
  const sub = (words[0] ?? "").toLowerCase();
  const name = (words[1] ?? "").trim().toLowerCase();
  if (!sub) return openTool(player, "list");
  if (sub === "new") {
    if (!NAME_RE.test(name)) return reply(player, `The name must look like "group:name", e.g. /${config.command} new safe:market`);
    if (defs.has(name)) return reply(player, `"${name}" already exists; open it from the list to edit.`);
    return openTool(player, "draw", name);
  }
  if (sub === "show") {
    if (!defs.has(name)) return reply(player, `There is no such zone. /${config.command} list`);
    return openTool(player, "view", name);
  }
  if (sub === "list") {
    const list = sorted().filter((d) => !name || d.group === name);
    if (!list.length) return reply(player, name ? `No zones in "${name}".` : "No zones yet.");
    return reply(player, `${list.length} zones: ${list.map((d) => d.name).join(", ")}`.slice(0, 900));
  }
  if (sub === "delete") {
    try {
      if (!removeZone(name)) return reply(player, "There is no such zone.");
      log(`Deleted zone ${name} by ${who(player)}`);
      return reply(player, `"${name}" deleted.`);
    } catch (error) {
      return reply(player, errText(error));
    }
  }
  reply(player, HELP(config.command));
});
Events.on("consoleCommand", (...args) => {
  const [command, rest] = args;
  if (String(command).toLowerCase() !== config.command) return;
  const words = Array.isArray(rest) ? rest.map(String) : [];
  const sub = (words[0] ?? "").toLowerCase();
  if (sub === "grant" || sub === "revoke") {
    if (!config.consoleGrant) return log("Console grants are off (config.json consoleGrant)");
    const p = PlayerManager.getById(Number(words[1]));
    if (!p) return log(`No connected player with id ${words[1] ?? "?"}`);
    setEditor(p, sub === "grant");
    if (sub === "grant") reply(p, `You can edit zones until you disconnect: /${config.command}`);
    return log(`${sub === "grant" ? "Granted" : "Revoked"} zone editing for ${who(p)} until they disconnect (account ${accountOf(p) || "?"}; add it to config.json editors.accounts to make it permanent)`);
  }
  if (sub === "editors") {
    const list = PlayerManager.getAll().filter(isEditor);
    return log(list.length ? `Editors online: ${list.map((p) => `${who(p)} (account ${accountOf(p) || "?"})`).join(", ")}` : "No editors online");
  }
  if (sub === "players") {
    const all = PlayerManager.getAll();
    return log(all.length ? `Online: ${all.map((p) => `${who(p)} (account ${accountOf(p) || "?"})${isEditor(p) ? " [editor]" : ""}`).join(", ")}` : "Nobody is online");
  }
  if (sub === "list") return log(defs.size ? `${defs.size} zones: ${sorted().map((d) => d.name).join(", ")}` : "No zones");
  log(`Console: ${config.command} players · ${config.command} grant <player id> · ${config.command} revoke <player id> · ${config.command} editors · ${config.command} list`);
});
Exports.register("define", (input, options) => {
  try {
    const o = plain(options) ? options : {};
    const persistIt = o.persist === true;
    const world = Number.isInteger(o.world) && o.world >= 0 ? o.world : 0;
    const map = typeof o.map === "string" ? o.map.slice(0, 64) : "";
    const def = clean(input, { map, world, by: "api", temporary: !persistIt });
    const old = defs.get(def.name);
    if (old && !old.temporary && !persistIt) throw new Error(`A saved zone named "${def.name}" exists; pass { persist: true } to replace it.`);
    saveZone(def, old ? def.name : null);
    return { ok: true, name: def.name };
  } catch (error) {
    return { ok: false, error: errText(error) };
  }
});
Exports.register("remove", (name) => {
  try {
    return removeZone(String(name));
  } catch {
    return false;
  }
});
Exports.register("get", (name) => {
  const d = defs.get(String(name));
  return d ? structuredClone(d) : null;
});
Exports.register("list", (group) => sorted().filter((d) => !group || d.group === String(group)).map((d) => structuredClone(d)));
Exports.register("contains", (name, at) => contains(name, at));
Exports.register("zonesAt", (at) => zonesAt(at));
Exports.register("playersIn", (name) => {
  const zone = live.get(String(name));
  try {
    return zone?.valid ? zone.getPlayers() : [];
  } catch {
    return [];
  }
});
Exports.register("setEditor", (player, on) => setEditor(player, on === true));
Exports.register("isEditor", (player) => isEditor(player));
loadZones();
changed([...defs.keys()]);
log(`Ready: ${defs.size} zones, command /${config.command}, ${config.editors.accounts.length} editor accounts, console grant ${config.consoleGrant ? "on" : "off"}`);
Events.on("resourceStop", (...args) => {
  if (args[0] && args[0] !== RESOURCE && args[0] !== (0, import_node_path.basename)(ROOT)) return;
  for (const name of [...live.keys()]) uninstall(name);
});
