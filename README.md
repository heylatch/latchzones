![latchZones](docs/cover.jpg)

# latchZones

Named zones for Arcane MP servers. Draw polygons, boxes, cylinders and spheres in the game, then let your scripts
ask "is this player inside?" or react when someone walks in or out.

- **In-game editor.** Walk to each corner and press a key; a live outline shows the zone as you draw it. Edit the
  name, shape, size and heights in a small side panel.
- **Four shapes.** Polygon prisms (3 to 64 corners, with a floor and a ceiling or no limit), rotated boxes,
  cylinders and spheres.
- **Enter and exit events** on the server, and optionally on each player's own client.
- **A small server API** to define, remove, list and query zones from other resources.
- **No database.** Zones are saved to `data/zones.json` with atomic writes.
- **Safe by default.** Nobody can edit until you allow them, by account or from the server console.

## Screenshots

![Editing a zone: the outline in the world and the details panel](docs/editor.jpg)

![Drawing a new zone corner by corner](docs/drawing.jpg)

## Installation

Get it one of two ways:

- **From Latch.** Add it for free at https://heylatch.app/explore/latch/latchzones, then download it from your
  Library or install it with `npx -y @heylatch/cli@latest pull latchzones --to <server>/resources`. Running
  `pull` again later installs new versions. The files are the same as here, and no license key is needed.
- **From this repository.** Download the code as a zip (or clone it) into your server's `resources` folder as
  `latchZones`. The built files are included, so there's nothing to build.

Then:

1. Start the resource as you start the others. On the first start, a default `config.json` is written next to
   `package.json`.
2. Give yourself editing rights. Either type `zones players` in the server console to see your account id and add it
   to `config.json` (see below), or type `zones grant <your player id>` in the console for this session only.
3. In game, type `/zones`.

The editor page is served from the resource folder (`fw://resources/<folder>/web/index.html`); renaming the folder
is fine.

## Configuration (`config.json`)

```json
{
  "command": "zones",
  "editors": { "accounts": [] },
  "consoleGrant": true,
  "clientEvents": true,
  "keys": { "point": "e", "undo": "backspace", "remove": "delete", "cursor": "f5", "close": "escape" },
  "groupColors": { "default": "#e5e7eb", "safe": "#4ade80" }
}
```

| Key | Meaning |
|---|---|
| `command` | Chat command for editors and the server console command. Default `zones`. |
| `editors.accounts` | Account ids allowed to edit (`player.accountId`, 32 hex characters). The server proves this id when the player connects, so it cannot be faked by a modified client. Empty by default: nobody can edit. |
| `consoleGrant` | Allow `zones grant <player id>` in the server console (rights last until the player disconnects). |
| `clientEvents` | Send each player's own enter and exit events to their client (see Events). |
| `keys` | Editor keys while the game has input. Any key name `Key.bind` accepts. |
| `groupColors` | Outline colour per group (`#rrggbb`) in the editor. Groups without a colour get a stable one from their name. |

Restart the resource after changing the file. A file that cannot be read falls back to the defaults, so editing stays
locked to the console.

## Editing zones

Zone names look like `group:name` in lower case, for example `safe:market` or `event:race_start`. The part before
the colon is the group, which you can filter on in scripts.

| Command | What it does |
|---|---|
| `/zones` | Opens the editor with the list of zones. |
| `/zones new <group:name>` | Starts drawing a new zone. |
| `/zones show <name>` | Opens a zone's details and draws its outline. |
| `/zones list [group]` | Lists zone names in chat. |
| `/zones delete <name>` | Deletes a zone. |

While the editor is open:

| Key | Action |
|---|---|
| `E` | Polygon: add a corner where you stand. Other shapes: move the centre to where you stand. |
| `Backspace` | Remove the last corner. |
| `Delete` | Remove the corner nearest to you. |
| `F5` | Show the cursor to use the panel; press again or `Esc` to go back to the game. |
| `Esc` | Cancel drawing, leave the details view, or close the editor. |

The panel shows what is wrong while you draw (too few corners, crossing edges, missing name). The server checks
everything again before saving. A new zone takes the virtual world and map you are standing in when you save it; an
edited zone keeps its own.

Polygon heights are absolute world heights. The first corner sets the floor 1 m below your feet and the ceiling 4 m
above; change them in the panel or tick "No limit".

## Server console

| Command | What it does |
|---|---|
| `zones players` | Lists online players with their id and account id. |
| `zones grant <player id>` | Lets that player edit until they disconnect. |
| `zones revoke <player id>` | Takes the session rights back. |
| `zones editors` | Lists editors who are online. |
| `zones list` | Lists zone names. |

## Events

### Server

Listen from any resource with `Events.on`:

```ts
Events.on('latchZones:enter', (e) => {
  // e = { name, group, player, playerId }
  if (e.group === 'safe') Chat.sendToPlayer(e.player, 'You are in a safe area.')
})

Events.on('latchZones:exit', (e) => {
  // e.player is null when the player left by disconnecting; e.playerId is always set
})

Events.on('latchZones:changed', (e) => {
  // e = { names: string[] } zones that were added, changed or removed
})
```

Crossings come from the engine's own zone checks (ten times a second). Entering and leaving between two checks
raises enter and exit back to back.

### Client

With `clientEvents` on, each player's client gets its own crossings as local events:

```ts
Events.on('latchZones:enter', (e) => {
  // e = { name, group }
  if (e.name === 'event:race_start') Game.notify('Get ready!')
})
Events.on('latchZones:exit', (e) => {})
```

## Server API

```ts
const zones = Imports.get('latchZones')
```

| Function | Returns |
|---|---|
| `define(zone, options?)` | `{ ok, name }` or `{ ok: false, error }`. Adds or replaces a zone. |
| `remove(name)` | `true` when a zone was removed. |
| `get(name)` | The zone, or `null`. |
| `list(group?)` | All zones, or the zones of one group. |
| `contains(name, playerOrPoint)` | `true` when the player (in the zone's world and map) or the point is inside. |
| `zonesAt(playerOrPoint)` | Names of every zone that contains the player or point. |
| `playersIn(name)` | Players the engine reports inside the zone. |
| `setEditor(player, on)` | Grants or takes editing rights for this session (for your own permission system). |
| `isEditor(player)` | Whether the player may edit. |

### Defining zones from a script

```ts
const zones = Imports.get('latchZones')

const result = zones.define({
  name: 'event:arena',
  label: 'Arena',
  kind: 'cylinder',
  center: { x: 245000, y: -451000, z: -9000 }, // base of the cylinder, in cm
  radius: 2500,
  height: 1200,
})
if (!result.ok) console.warn(result.error)

// polygon: corners in order, floor and ceiling in absolute cm
zones.define({
  name: 'safe:market',
  label: 'Market square',
  kind: 'polygon',
  points: [
    { x: 245310, y: -451220 },
    { x: 246120, y: -451080 },
    { x: 246390, y: -452210 },
  ],
  minZ: -9200,
  maxZ: -8600,
})

// box: centre of the box, full lengths before rotation, rotation in degrees about Z
zones.define({ name: 'safe:inn_yard', label: 'Inn yard', kind: 'box', center: { x: 0, y: 0, z: 100 }, size: { x: 800, y: 500, z: 400 }, yaw: 30 })
```

Zones defined by a script are temporary: they are not written to `data/zones.json` and disappear when the server
restarts. Pass `{ persist: true }` as the second argument to save them. A temporary zone never replaces a saved zone of
the same name. `options.world` and `options.map` set the virtual world and map (default: world 0, the open world).

### Checking players

```ts
const zones = Imports.get('latchZones')

if (zones.contains('safe:market', player)) {
  // the player is inside the market and in its world and map
}

for (const name of zones.zonesAt(player)) console.log(`${name}`)
```

All positions are world coordinates in centimetres, as the rest of the Arcane MP API uses.

## Limits and checks

- Names: `group:name`, lower case letters, digits, `_`, `-` and `:`, 64 characters at most. Display names up to 96.
- Polygons: 3 to 64 corners, edges must not cross, at least 1 m² of area, ceiling at least 0.5 m above the floor.
- Boxes, cylinders and spheres: every size from 0.5 m to 5 km.
- Every message from a client is size-checked, rate-limited and validated again on the server, and editing rights are
  checked on every message, not only when the editor opens.

## Data

`data/zones.json` holds the saved zones. It is written to a temporary file first and then renamed, so a crash never
leaves half a file. If the file cannot be read at start, it is moved aside as `zones.json.broken-<time>` and the
resource starts empty instead of overwriting it.

## Building from source

```
npm install
npm run check   # typecheck, build and the geometry tests
npm run build   # builds dist/server.js, dist/client.js and the editor page
```

The editor page is written in React and TypeScript under `web-src/` and built into `web/index.html` and one minified
`web/app.js`; `web/style.css` and `web/fonts/` are used as they are. Open `web/index.html?demo=list` (or `draw`, `view`,
`invalid`) in a browser to see the page with sample data.

`dist/` and `web/` are included in the package, so a server needs no build step.

## License

MIT, see [LICENSE](LICENSE). The Geist fonts in `web/fonts/` are under the SIL Open Font License ([OFL.txt](web/fonts/OFL.txt)).
