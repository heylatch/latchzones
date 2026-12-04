(() => {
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
  function engineShape(d) {
    if (d.kind === "polygon") return { type: "polygon", points: d.points ?? [], minZ: d.minZ ?? 0, maxZ: d.maxZ ?? 0 };
    if (d.kind === "box") return { type: "box", center: d.center, size: d.size, yaw: d.yaw ?? 0 };
    if (d.kind === "cylinder") return { type: "cylinder", center: d.center, radius: d.radius, height: d.height };
    return { type: "sphere", center: d.center, radius: d.radius };
  }

  // src/client/main.ts
  var TICK_MS = 150;
  var MENU_RELEASE_MS = 400;
  var HALF_HEIGHT_CM = 88;
  var FIRST_BELOW_CM = 100;
  var FIRST_ABOVE_CM = 400;
  var PREVIEW = "draft";
  var OK = { r: 0.45, g: 0.95, b: 0.55 };
  var BAD = { r: 1, g: 0.4, b: 0.35 };
  var PAGE = { state: "latchZones:state", toast: "latchZones:toast", action: "latchZones:action" };
  var log = (text) => console.log(`[${RESOURCE}] ${text}`);
  var warn = (text) => console.warn(`[${RESOURCE}] ${text}`);
  var send = (name, payload) => Events.emitServer(name, JSON.stringify(payload));
  var parse = (raw) => {
    try {
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      return void 0;
    }
  };
  function step(name, work) {
    try {
      work();
    } catch (error) {
      warn(`${name} failed: ${String(error)}`);
    }
  }
  var open = false;
  var view = -1;
  var pageUrl = "";
  var pageReady = false;
  var keys = { point: "e", undo: "backspace", remove: "delete", cursor: "f5", close: "escape" };
  var defs = /* @__PURE__ */ new Map();
  var draftZ = [];
  var heightTouched = false;
  var menuRelease = null;
  var loop = null;
  var lastFeet = 0;
  var locked = false;
  var state = {
    mode: "list",
    zones: [],
    draft: null,
    viewing: null,
    showing: [],
    keys: { point: "E", undo: "Backspace", remove: "Delete", cursor: "F5", close: "Esc" },
    here: null,
    colors: {},
    cursor: false,
    saving: false
  };
  function keyLabel(key) {
    try {
      return Key.getLabel(key);
    } catch {
      return key.toUpperCase();
    }
  }
  var push = () => {
    if (open && view >= 0 && pageReady) step("page state", () => Web.emit(view, PAGE.state, state));
  };
  var toast = (tone, text) => {
    if (open && view >= 0 && pageReady) step("page toast", () => Web.emit(view, PAGE.toast, { tone, text }));
    else Game.notify(`[Zones] ${text}`);
  };
  function listFromDefs() {
    const all = [...defs.values()].sort((a, b) => a.name.localeCompare(b.name));
    state.zones = all.map((d) => ({ name: d.name, label: d.label, group: d.group, kind: d.kind, temporary: d.temporary === true }));
    state.showing = state.showing.filter((n) => defs.has(n));
    if (state.viewing) state.viewing = defs.get(state.viewing.name) ?? null;
  }
  function feet() {
    let p = null;
    try {
      p = LocalPlayer.getPosition();
    } catch {
    }
    if (!p) return null;
    try {
      const hit = World.lineTrace({ x: p.x, y: p.y, z: p.z }, { x: p.x, y: p.y, z: p.z - 300 }, { objectTypes: ["worldStatic", "worldDynamic"] });
      if (hit && !hit.startPenetrating) return { x: p.x, y: p.y, z: hit.location.z };
    } catch {
    }
    return { x: p.x, y: p.y, z: p.z - HALF_HEIGHT_CM };
  }
  function draftInput() {
    const d = state.draft;
    if (!d) return null;
    const base = { name: d.name, label: d.label, kind: d.kind, map: "", world: 0 };
    if (d.kind === "polygon") return { ...base, points: d.points, minZ: d.minZ ?? -UNBOUNDED_CM, maxZ: d.maxZ ?? UNBOUNDED_CM };
    const center = d.center ?? void 0;
    if (d.kind === "box") return { ...base, center, size: d.size ?? void 0, yaw: d.yaw };
    if (d.kind === "cylinder") return { ...base, center, radius: d.radius ?? void 0, height: d.height ?? void 0 };
    return { ...base, center, radius: d.radius ?? void 0 };
  }
  function validate() {
    const d = state.draft;
    if (!d) return;
    const input = draftInput();
    d.problem = (d.kind === "polygon" ? polygonProblem(d.points) : null) ?? zoneProblem(input);
    d.valid = d.problem === null;
    let cm2 = 0;
    if (d.kind === "polygon") cm2 = d.points.length >= 3 ? polygonArea(d.points) : 0;
    else if (d.kind === "box") cm2 = d.size ? d.size.x * d.size.y : 0;
    else cm2 = d.radius ? Math.PI * d.radius * d.radius : 0;
    d.areaM2 = Math.round(cm2 / 1e3) / 10;
  }
  function newDraft(name, kind = "polygon") {
    const f = feet();
    draftZ = [];
    heightTouched = false;
    state.mode = "draw";
    state.viewing = null;
    state.draft = {
      name,
      label: "",
      group: groupOf(name),
      kind,
      points: [],
      minZ: null,
      maxZ: null,
      feetZ: Math.round(f?.z ?? 0),
      areaM2: 0,
      valid: false,
      problem: null,
      editing: null,
      center: f ? { x: Math.round(f.x), y: Math.round(f.y), z: Math.round(f.z) } : null,
      size: { x: 600, y: 600, z: 400 },
      yaw: 0,
      radius: 500,
      height: 400
    };
    validate();
    redraw();
    push();
  }
  function editDraft(name) {
    const def = defs.get(name);
    if (!def) return;
    const f = feet();
    draftZ = (def.points ?? []).map(() => def.minZ ?? 0);
    heightTouched = true;
    state.mode = "draw";
    state.viewing = null;
    const bounded = (v) => v === void 0 || Math.abs(v) >= UNBOUNDED_CM ? null : v;
    state.draft = {
      name: def.name,
      label: def.label,
      group: def.group,
      kind: def.kind,
      points: (def.points ?? []).map((p) => ({ x: p.x, y: p.y })),
      minZ: bounded(def.minZ),
      maxZ: bounded(def.maxZ),
      feetZ: Math.round(f?.z ?? 0),
      areaM2: 0,
      valid: false,
      problem: null,
      editing: def.name,
      center: def.center ?? null,
      size: def.size ?? null,
      yaw: def.yaw ?? 0,
      radius: def.radius ?? null,
      height: def.height ?? null
    };
    hide(def.name);
    validate();
    redraw();
    push();
  }
  function addPoint() {
    const d = state.draft;
    if (!d || d.kind !== "polygon") return;
    if (d.points.length >= POINTS_MAX) return toast("error", `A polygon can have at most ${POINTS_MAX} points.`);
    const f = feet();
    if (!f) return;
    d.points.push({ x: Math.round(f.x), y: Math.round(f.y) });
    draftZ.push(f.z);
    if (!heightTouched && d.points.length === 1) {
      d.minZ = Math.round(f.z - FIRST_BELOW_CM);
      d.maxZ = Math.round(f.z + FIRST_ABOVE_CM);
    }
    validate();
    redraw();
    push();
  }
  function removeAt(index) {
    const d = state.draft;
    if (!d || !Number.isInteger(index) || index < 0 || index >= d.points.length) return;
    d.points.splice(index, 1);
    draftZ.splice(index, 1);
    validate();
    redraw();
    push();
  }
  function removeNearest() {
    const d = state.draft;
    const f = feet();
    if (!d || !f || !d.points.length) return;
    let best = 0;
    let bestD = Infinity;
    d.points.forEach((p, i) => {
      const dist = Math.hypot(p.x - f.x, p.y - f.y);
      if (dist < bestD) {
        bestD = dist;
        best = i;
      }
    });
    removeAt(best);
  }
  function setField(key, value) {
    const d = state.draft;
    if (!d) return;
    const num = (v) => typeof v === "number" && Number.isFinite(v) ? v : Number.NaN;
    switch (key) {
      case "name": {
        const v = String(value ?? "").trim().toLowerCase().slice(0, 64);
        d.name = v;
        d.group = groupOf(v);
        break;
      }
      case "label":
        d.label = String(value ?? "").slice(0, 96);
        break;
      case "kind":
        if (!ZONE_KINDS.includes(value)) return;
        d.kind = value;
        break;
      case "minZ":
      case "maxZ": {
        heightTouched = true;
        if (value === null) d[key] = null;
        else {
          const v = num(value);
          if (Number.isNaN(v)) return;
          d[key] = Math.round(v);
        }
        break;
      }
      case "center": {
        const f = value === "here" ? feet() : null;
        if (!f) return;
        const lift = d.kind === "box" ? (d.size?.z ?? 0) / 2 : 0;
        d.center = { x: Math.round(f.x), y: Math.round(f.y), z: Math.round(f.z + lift) };
        break;
      }
      case "size": {
        const s = value;
        if (!s || ![s.x, s.y, s.z].every((v) => typeof v === "number" && Number.isFinite(v) && v > 0)) return;
        d.size = { x: Math.round(s.x), y: Math.round(s.y), z: Math.round(s.z) };
        break;
      }
      case "yaw": {
        const v = num(value);
        if (Number.isNaN(v)) return;
        d.yaw = ((Math.round(v) + 180) % 360 + 360) % 360 - 180;
        break;
      }
      case "radius":
      case "height": {
        const v = num(value);
        if (Number.isNaN(v) || v <= 0) return;
        d[key] = Math.round(v);
        break;
      }
      default:
        return;
    }
    validate();
    redraw();
    push();
  }
  function save() {
    const d = state.draft;
    if (!d || state.saving) return;
    validate();
    if (!d.valid) {
      push();
      return toast("error", d.problem ?? "This zone cannot be saved.");
    }
    const payload = { ...draftInput(), editing: d.editing };
    state.saving = true;
    push();
    send(NET.save, payload);
  }
  function cancelDraft() {
    if (!state.draft) {
      if (state.mode !== "view") return;
      state.mode = "list";
      state.viewing = null;
      return push();
    }
    const editing = state.draft.editing;
    state.draft = null;
    state.mode = "list";
    clearPreview();
    if (editing) show(editing);
    push();
  }
  var previewKeys = /* @__PURE__ */ new Set();
  function shape(key, opts) {
    try {
      Shapes.create(key, opts);
      previewKeys.add(key);
    } catch (error) {
      warn(`shape ${key} failed: ${String(error)}`);
    }
  }
  function clearPreview() {
    for (const key of [...previewKeys]) {
      if (!key.startsWith(`${PREVIEW}:`)) continue;
      try {
        Shapes.destroy(key);
      } catch {
      }
      previewKeys.delete(key);
    }
  }
  function colorOf(group, a = 1) {
    const hex = state.colors[group] ?? "";
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) return { r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255, a };
    let h = 0;
    for (const c of group) h = h * 31 + c.charCodeAt(0) >>> 0;
    const hue = h % 360 / 60;
    const x = 1 - Math.abs(hue % 2 - 1);
    const [r, g, b] = hue < 1 ? [1, x, 0] : hue < 2 ? [x, 1, 0] : hue < 3 ? [0, 1, x] : hue < 4 ? [0, x, 1] : hue < 5 ? [x, 0, 1] : [1, 0, x];
    return { r: 0.35 + r * 0.6, g: 0.35 + g * 0.6, b: 0.35 + b * 0.6, a };
  }
  function redraw() {
    clearPreview();
    const d = state.draft;
    if (!d || !open) return;
    const c = d.valid ? OK : BAD;
    const line = { ...c, a: 1 };
    const fill = { ...c, a: 0.12 };
    if (d.kind === "polygon") {
      const f = feet();
      const low = d.minZ ?? (draftZ.length ? Math.min(...draftZ) : f?.z ?? 0);
      const high = d.maxZ ?? low + FIRST_ABOVE_CM;
      const floor = d.minZ === null ? f?.z ?? low : low;
      const top = d.maxZ === null ? floor + FIRST_ABOVE_CM : high;
      d.points.forEach((p, i) => {
        shape(`${PREVIEW}:post:${i}`, { type: "line", from: { x: p.x, y: p.y, z: floor }, to: { x: p.x, y: p.y, z: top }, color: line, thickness: 6 });
        shape(`${PREVIEW}:dot:${i}`, { type: "ring", center: { x: p.x, y: p.y, z: (draftZ[i] ?? floor) + 3 }, radius: 25, color: line, thickness: 6 });
        if (i > 0) {
          const q = d.points[i - 1];
          shape(`${PREVIEW}:edge:${i}`, { type: "line", from: { x: q.x, y: q.y, z: floor + 5 }, to: { x: p.x, y: p.y, z: floor + 5 }, color: line, thickness: 8 });
        }
      });
      if (d.points.length >= 3 && polygonProblem(d.points) === null) shape(`${PREVIEW}:body`, { type: "polygon", points: d.points, minZ: floor, maxZ: top, color: line, fill, thickness: 6 });
      return;
    }
    const input = draftInput();
    if (!input?.center) return;
    try {
      shape(`${PREVIEW}:body`, { ...engineShape(input), color: line, fill, thickness: 8 });
    } catch {
    }
  }
  function guide() {
    const d = state.draft;
    if (!d || d.kind !== "polygon" || !d.points.length) return;
    const f = feet();
    if (!f) return;
    const z = (d.minZ === null ? f.z : d.minZ) + 5;
    const last = d.points[d.points.length - 1];
    shape(`${PREVIEW}:next`, { type: "line", from: { x: last.x, y: last.y, z }, to: { x: f.x, y: f.y, z }, color: { r: 1, g: 1, b: 1, a: 0.7 }, thickness: 4 });
    if (d.points.length >= 2) {
      const first = d.points[0];
      shape(`${PREVIEW}:close`, { type: "line", from: { x: f.x, y: f.y, z }, to: { x: first.x, y: first.y, z }, color: { r: 1, g: 1, b: 1, a: 0.35 }, thickness: 3 });
    }
  }
  function show(name) {
    const def = defs.get(name);
    if (!def) return;
    try {
      const s = engineShape(def);
      if (s.type === "polygon" && (Math.abs(s.minZ ?? 0) >= UNBOUNDED_CM || Math.abs(s.maxZ ?? 0) >= UNBOUNDED_CM)) {
        const z = feet()?.z ?? 0;
        if (Math.abs(s.minZ ?? 0) >= UNBOUNDED_CM) s.minZ = z - 50;
        if (Math.abs(s.maxZ ?? 0) >= UNBOUNDED_CM) s.maxZ = (s.minZ ?? z) + 600;
      }
      Shapes.create(`show:${name}`, { ...s, color: colorOf(def.group), fill: colorOf(def.group, 0.1), thickness: 8 });
      if (!state.showing.includes(name)) state.showing.push(name);
    } catch (error) {
      warn(`show ${name} failed: ${String(error)}`);
    }
  }
  function hide(name) {
    try {
      Shapes.destroy(`show:${name}`);
    } catch {
    }
    state.showing = state.showing.filter((n) => n !== name);
  }
  function setCursor(on) {
    if (view < 0) return;
    state.cursor = on;
    step("focus", () => Web.focusView(view, on));
    if (on !== locked) {
      locked = on;
      step("controls", () => Game.lockControls(on));
    }
    push();
  }
  function ensureView() {
    if (view >= 0) return true;
    if (!pageUrl) return false;
    try {
      view = Web.createView(pageUrl, { visible: true, focus: false, zIndex: 50 });
    } catch (error) {
      view = -1;
      warn(`editor page could not be created: ${String(error)}`);
      return false;
    }
    pageReady = false;
    Web.on(view, PAGE.action, (raw) => onPage(parse(raw)));
    return true;
  }
  function holdMenu(on) {
    if (menuRelease) clearTimeout(menuRelease);
    menuRelease = null;
    if (on) return step("pause menu hold", () => Game.setPauseMenuEnabled(false));
    menuRelease = setTimeout(() => {
      menuRelease = null;
      step("pause menu release", () => Game.setPauseMenuEnabled(true));
    }, MENU_RELEASE_MS);
  }
  function tick() {
    const d = state.draft;
    if (!open || !d) return;
    const f = feet();
    if (!f) return;
    guide();
    if (Math.abs(f.z - lastFeet) >= 10) {
      lastFeet = f.z;
      d.feetZ = Math.round(f.z);
      push();
    }
  }
  function openTool(o) {
    defs = new Map(o.defs.map((d) => [d.name, d]));
    if (o.keys) keys = { ...keys, ...o.keys };
    state.keys = { point: keyLabel(keys.point), undo: keyLabel(keys.undo), remove: keyLabel(keys.remove), cursor: keyLabel(keys.cursor), close: keyLabel(keys.close) };
    state.colors = o.colors ?? {};
    if (typeof o.page === "string" && o.page.startsWith("fw://resources/")) pageUrl = o.page;
    listFromDefs();
    const first = !open;
    open = true;
    if (first) {
      if (!ensureView()) {
        open = false;
        return Game.notify("[Zones] The editor page could not be opened.");
      }
      step("show page", () => Web.showView(view));
      holdMenu(true);
      if (loop) clearInterval(loop);
      loop = setInterval(() => step("tick", tick), TICK_MS);
    }
    if (o.mode === "draw" && o.name) newDraft(o.name);
    else if (o.mode === "view" && o.name && defs.has(o.name)) {
      state.mode = "view";
      state.viewing = defs.get(o.name);
      show(o.name);
    } else if (!state.draft) state.mode = "list";
    push();
    log(`editor open (${defs.size} zones)`);
  }
  function closeTool() {
    if (!open) return;
    open = false;
    if (loop) clearInterval(loop);
    loop = null;
    setCursor(false);
    state.draft = null;
    state.viewing = null;
    state.mode = "list";
    state.here = null;
    state.saving = false;
    step("shapes", () => Shapes.destroyAll());
    previewKeys.clear();
    state.showing = [];
    if (view >= 0) step("hide page", () => Web.hideView(view));
    holdMenu(false);
    send(NET.tool, { open: false });
  }
  var BACK_DEDUP_MS = 300;
  var backAt = 0;
  var back = () => {
    const now = Date.now();
    if (now - backAt < BACK_DEDUP_MS) return false;
    backAt = now;
    return true;
  };
  function onPage(msg) {
    if (!msg || typeof msg.action !== "string") return;
    const action = msg.action;
    if (action === "ready") {
      pageReady = true;
      return push();
    }
    if (!open) return;
    if ((action === "cancel" || action === "close") && !back()) return;
    const d = msg.payload ?? {};
    const name = typeof d.name === "string" ? d.name.trim().toLowerCase() : "";
    switch (action) {
      case "new": {
        if (!NAME_RE.test(name)) return toast("error", 'The name must look like "group:name", e.g. safe:market.');
        if (defs.has(name)) return editDraft(name);
        newDraft(name, ZONE_KINDS.includes(d.kind) ? d.kind : "polygon");
        if (typeof d.label === "string" && d.label.trim()) setField("label", d.label);
        return;
      }
      case "edit":
        return editDraft(name);
      case "show":
        show(name);
        return push();
      case "hide":
        hide(name);
        return push();
      case "view":
        if (!defs.has(name)) return;
        state.mode = "view";
        state.viewing = defs.get(name);
        show(name);
        return push();
      case "delete":
        if (defs.has(name)) send(NET.remove, { name });
        return;
      case "point":
        return state.draft?.kind === "polygon" ? addPoint() : setField("center", "here");
      case "undo":
        return removeAt((state.draft?.points.length ?? 0) - 1);
      case "clear":
        if (!state.draft) return;
        state.draft.points = [];
        draftZ = [];
        validate();
        redraw();
        return push();
      case "removePoint":
        return removeAt(Number(d.index));
      case "set":
        if (typeof d.key === "string") setField(d.key, d.value);
        return;
      case "save":
        return save();
      case "cancel":
        return cancelDraft();
      case "close":
        return closeTool();
      case "cursor":
        return setCursor(!state.cursor);
    }
  }
  function bindKeys() {
    const bind = (which, handler) => {
      try {
        Key.bind(keys[which], "down", () => {
          if (open && !state.cursor) handler();
        });
      } catch (error) {
        warn(`key ${keys[which]} could not be bound: ${String(error)}`);
      }
    };
    bind("point", () => state.draft && (state.draft.kind === "polygon" ? addPoint() : setField("center", "here")));
    bind("undo", () => state.draft && removeAt(state.draft.points.length - 1));
    bind("remove", () => state.draft && removeNearest());
    bind("cursor", () => setCursor(true));
    bind("close", () => back() && (state.draft || state.mode === "view" ? cancelDraft() : closeTool()));
  }
  var bound = false;
  Events.on(NET.open, (raw) => {
    const o = parse(raw);
    if (!o || !Array.isArray(o.defs)) return;
    openTool(o);
    if (!bound) {
      bound = true;
      bindKeys();
    }
  });
  Events.on(NET.defs, (raw) => {
    const list = parse(raw);
    if (!Array.isArray(list) || !open) return;
    defs = new Map(list.map((d) => [d.name, d]));
    listFromDefs();
    for (const n of [...state.showing]) show(n);
    push();
  });
  Events.on(NET.here, (raw) => {
    const here = parse(raw);
    if (!here || !open) return;
    state.here = here;
    push();
  });
  Events.on(NET.result, (raw) => {
    const r = parse(raw);
    state.saving = false;
    if (!r) return push();
    if (!r.ok) {
      push();
      return toast("error", r.error ?? "That did not work.");
    }
    if (r.op === "delete") {
      if (r.name) hide(r.name);
      if (state.viewing?.name === r.name) {
        state.viewing = null;
        state.mode = "list";
      }
      toast("info", `${r.name} deleted.`);
      return push();
    }
    if (state.draft) {
      state.draft = null;
      state.mode = "list";
      clearPreview();
      if (r.name) show(r.name);
    }
    toast("success", `${r.name ?? "Zone"} saved.`);
    push();
  });
  Events.on(NET.crossing, (raw) => {
    const c = parse(raw);
    if (!c || typeof c.name !== "string") return;
    void Events.emit(c.entered === true ? EVENTS.enter : EVENTS.exit, { name: c.name, group: typeof c.group === "string" ? c.group : groupOf(c.name) });
  });
  try {
    Events.on("resourceStop", (...args) => {
      if (args[0] && args[0] !== RESOURCE) return;
      closeTool();
      if (menuRelease) clearTimeout(menuRelease);
      step("pause menu release", () => Game.setPauseMenuEnabled(true));
    });
  } catch {
  }
})();
