// The editor state the client script sends with "latchZones:state" (see src/client/main.ts, EditorState).
import type { EditorKeys, HerePayload, Vec2, Vec3, ZoneDef, ZoneKind } from '../src/shared/zones'

export interface Draft {
  name: string
  label: string
  group: string
  kind: ZoneKind
  points: Vec2[]
  // absolute cm; null = no limit
  minZ: number | null
  maxZ: number | null
  feetZ: number
  areaM2: number
  valid: boolean
  problem: string | null
  editing: string | null
  center: Vec3 | null
  size: Vec3 | null
  yaw: number
  radius: number | null
  height: number | null
}

export interface ZoneRow {
  name: string
  label: string
  group: string
  kind: ZoneKind
  temporary: boolean
}

export interface EditorState {
  mode: 'list' | 'draw' | 'view'
  zones: ZoneRow[]
  draft: Draft | null
  viewing: ZoneDef | null
  showing: string[]
  keys: EditorKeys
  here: HerePayload | null
  colors: Record<string, string>
  cursor: boolean
  saving: boolean
}

export interface ToastMessage {
  tone?: string
  text: string
}

export type { ZoneDef, ZoneKind }
