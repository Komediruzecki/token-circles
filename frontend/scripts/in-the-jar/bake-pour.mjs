#!/usr/bin/env node
/**
 * Dev-time physics baker for In the Jar: Core Sample.
 * Uses @dimforge/rapier3d-compat to settle three deterministic coin/note piles inside a
 * cylinder of inner radius 94 units, then writes compact base64 buffers to:
 *   frontend/src/features/inTheJar/column/pourData.ts
 *
 * Run: node frontend/scripts/in-the-jar/bake-pour.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '../../..')
const OUT_FILE = resolve(REPO_ROOT, 'frontend/src/features/inTheJar/column/pourData.ts')

const require = createRequire(import.meta.url)
let RAPIER
try {
  RAPIER = require('@dimforge/rapier3d-compat')
} catch {
  RAPIER = require(
    resolve(
      REPO_ROOT,
      'node_modules/.pnpm/@dimforge+rapier3d-compat@0.21.0/node_modules/@dimforge/rapier3d-compat/dist/rapier.cjs'
    )
  )
}

const INNER_R = 94.0
const COIN_R = 16.5
const COIN_H = 3.6
const COIN_HH = COIN_H / 2

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Octahedral normal encoding to two signed int8 bytes [-127, 127]. */
function encodeOctNormal(nx, ny, nz) {
  const len = Math.hypot(nx, ny, nz) || 1
  let x = nx / len
  let y = ny / len
  let z = nz / len
  const invL1 = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z))
  x *= invL1
  y *= invL1
  if (z < 0) {
    const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1)
    const oy = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)
    x = ox
    y = oy
  }
  const ix = Math.max(-127, Math.min(127, Math.round(x * 127)))
  const iy = Math.max(-127, Math.min(127, Math.round(y * 127)))
  return [ix, iy]
}

/** Rotate local +Y axis (coin face normal) by quaternion (x, y, z, w). */
function quatUp(q) {
  const { x, y, z, w } = q
  const nx = 2 * (x * y - w * z)
  const ny = 1 - 2 * (x * x + z * z)
  const nz = 2 * (y * z + w * x)
  return [nx, ny, nz]
}

/** Axis-angle quaternion helper. */
function eulerToQuat(rx, ry, rz) {
  const cx = Math.cos(rx * 0.5)
  const sx = Math.sin(rx * 0.5)
  const cy = Math.cos(ry * 0.5)
  const sy = Math.sin(ry * 0.5)
  const cz = Math.cos(rz * 0.5)
  const sz = Math.sin(rz * 0.5)
  return {
    x: sx * cy * cz - cx * sy * sz,
    y: cx * sy * cz + sx * cy * sz,
    z: cx * cy * sz - sx * sy * cz,
    w: cx * cy * cz + sx * sy * sz,
  }
}

/**
 * Compute exact radial and vertical half-extents of a coin of radius `COIN_R` and half-height
 * `COIN_HH` whose face normal is `(nx, ny, nz)`.
 */
function coinBounds(x, y, z, nx, ny, nz) {
  const sinY = Math.sqrt(Math.max(0, 1 - ny * ny))
  const halfY = COIN_R * sinY + COIN_HH * Math.abs(ny)
  const horizN = Math.hypot(nx, nz)
  // Max radial distance from cylinder axis: center distance + projection of coin disk along radial dir
  const rCenter = Math.hypot(x, z)
  let rExt = COIN_R
  if (rCenter > 0.001) {
    const ux = x / rCenter
    const uz = z / rCenter
    const nDotU = Math.abs(nx * ux + nz * uz)
    const sinU = Math.sqrt(Math.max(0, 1 - nDotU * nDotU))
    rExt = COIN_R * sinU + COIN_HH * nDotU
  } else if (horizN > 0.001) {
    rExt = COIN_R
  }
  return {
    top: y + halfY,
    bottom: y - halfY,
    maxR: rCenter + rExt,
  }
}

function createCylinderWorld(wallRadius = INNER_R - 0.8, wallHeight = 720) {
  const world = new RAPIER.World({ x: 0, y: -980.0, z: 0 })
  // Solid floor at y = 0
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(140, 10, 140)
      .setTranslation(0, -10, 0)
      .setFriction(0.65)
      .setRestitution(0.06)
  )
  // 28-sided polygonal cylinder wall inside wallRadius
  const sides = 28
  const wallThickness = 6
  const panelHalfW = wallRadius * Math.tan(Math.PI / sides) + 2.5
  for (let i = 0; i < sides; i++) {
    const angle = (i / sides) * Math.PI * 2
    const cx = Math.cos(angle) * (wallRadius + wallThickness)
    const cz = Math.sin(angle) * (wallRadius + wallThickness)
    const q = eulerToQuat(0, -angle, 0)
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(wallThickness, wallHeight * 0.5, panelHalfW)
        .setTranslation(cx, wallHeight * 0.5, cz)
        .setRotation(q)
        .setFriction(0.38)
        .setRestitution(0.05)
    )
  }
  return world
}

function settleCoinPile(targetHeight, seed, countEstimate) {
  const rng = mulberry32(seed)
  const world = createCylinderWorld(INNER_R - 1.0, targetHeight + 240)
  const bodies = []
  const frozen = new Set()
  const batchSize = 20
  const spawnMaxR = INNER_R - COIN_R - 3.5

  let spawned = 0
  let currentTop = 10

  while (spawned < countEstimate) {
    const batch = Math.min(batchSize, countEstimate - spawned)
    for (let i = 0; i < batch; i++) {
      // Bias slightly toward outer ring so wall-facing density is tight (0..2% gaps)
      const u = rng()
      const rad = spawnMaxR * Math.pow(u, 0.42)
      const theta = rng() * Math.PI * 2
      const x = Math.cos(theta) * rad
      const z = Math.sin(theta) * rad
      const y = currentTop + 20 + (i % 5) * 7.0 + rng() * 4

      // Mix mostly flat/tilted coins with occasional standing coins near wall for organic look
      const tiltMag = rad > spawnMaxR * 0.68 && rng() < 0.34 ? 0.55 + rng() * 0.85 : rng() * 0.48
      const tiltAxis = rng() * Math.PI * 2
      const rx = Math.cos(tiltAxis) * tiltMag
      const rz = Math.sin(tiltAxis) * tiltMag
      const ry = rng() * Math.PI * 2
      const q = eulerToQuat(rx, ry, rz)

      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(x, y, z)
          .setRotation(q)
          .setLinearDamping(1.3)
          .setAngularDamping(1.6)
      )
      world.createCollider(
        RAPIER.ColliderDesc.cylinder(COIN_HH, COIN_R)
          .setDensity(1.0)
          .setFriction(0.58)
          .setRestitution(0.04),
        rb
      )
      bodies.push(rb)
      spawned++
    }
    for (let s = 0; s < 14; s++) world.step()

    // Measure height from already-settled earlier coins and freeze deep layers for fast O(N) bake
    const settledEnd = Math.max(0, bodies.length - batchSize * 2)
    if (settledEnd >= 24) {
      let settledMax = 0
      const startIdx = Math.max(0, settledEnd - 80)
      for (let i = startIdx; i < settledEnd; i++) {
        const py = bodies[i].translation().y
        if (py > settledMax) settledMax = py
      }
      currentTop = Math.max(currentTop, settledMax)
      // Freeze deep coins well below the active pour frontier so active body count stays small
      const freezeBelow = currentTop - 75
      if (freezeBelow > 12) {
        for (let i = 0; i < settledEnd; i++) {
          if (frozen.has(i)) continue
          const rb = bodies[i]
          if (rb.translation().y < freezeBelow) {
            rb.setBodyType(RAPIER.RigidBodyType.Fixed, false)
            frozen.add(i)
          }
        }
      }
      if (settledMax >= targetHeight + 4) break
    } else {
      currentTop += 4
    }
  }

  // Final settle steps for the top active layer
  for (let s = 0; s < 120; s++) world.step()

  const pieces = []
  for (const rb of bodies) {
    const pos = rb.translation()
    const rot = rb.rotation()
    const [nx, ny, nz] = quatUp(rot)
    let x = pos.x
    let y = pos.y
    let z = pos.z
    const b = coinBounds(x, y, z, nx, ny, nz)
    // Clamp tiny solver penetration gracefully so every coin strictly satisfies bounds
    if (b.bottom < 0) {
      y += -b.bottom + 0.05
    }
    if (b.maxR > INNER_R - 0.15) {
      const rC = Math.hypot(x, z)
      if (rC > 0.001) {
        const pull = b.maxR - (INNER_R - 0.2)
        const scale = Math.max(0, (rC - pull) / rC)
        x *= scale
        z *= scale
      }
    }
    const finalB = coinBounds(x, y, z, nx, ny, nz)
    if (finalB.top > targetHeight + 12 || finalB.bottom < -0.01 || finalB.maxR > INNER_R) {
      continue
    }
    pieces.push({ x, y, z, nx, ny, nz, top: finalB.top })
  }

  world.free()
  pieces.sort((a, b) => a.top - b.top)
  return pieces
}

/**
 * Generate loose curved Circle notes interleaved through a `some` pile (one every ~44 units),
 * hugging the front hemisphere inside radius 93 so corners peek cleanly through the glass.
 */
function generateLooseNotes(maxHeight, seed) {
  const rng = mulberry32(seed)
  const notes = []
  let y = 18
  let idx = 0
  while (y < maxHeight - 8) {
    const side = idx % 2 === 0 ? 1 : -1
    const yaw = side * (0.28 + rng() * 0.52)
    const pitch = (rng() - 0.5) * 0.34
    const roll = side * (0.16 + rng() * 0.28)
    const bend = 0.22 + rng() * 0.35
    const x = side * (8 + rng() * 14)
    const z = 14 + rng() * 18
    const halfH = 11 + Math.abs(Math.sin(roll)) * 18
    const top = Math.min(maxHeight, y + halfH)
    notes.push({
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      z: Number(z.toFixed(1)),
      yaw: Number(yaw.toFixed(3)),
      pitch: Number(pitch.toFixed(3)),
      roll: Number(roll.toFixed(3)),
      bend: Number(bend.toFixed(3)),
      top: Number(top.toFixed(1)),
    })
    y += 38 + rng() * 14
    idx++
  }
  notes.sort((a, b) => a.top - b.top)
  return notes
}

/**
 * Build the `notes` pile (packets of 5..9 stacked cream Circle notes with shallow wedges of
 * coins tucked between packets), matching the dense paper strata of 2024 in Mockup 4.
 */
function buildNotesPile(targetHeight, seed) {
  const rng = mulberry32(seed)
  const notes = []
  const coins = []

  let y = 1.6
  let packetIdx = 0
  while (y < targetHeight) {
    // Tight parallel stacks of 7..11 cotton-rag sheets with subtle yaw variation (no bow-tie gaps)
    const sheetCount = 7 + Math.floor(rng() * 5)
    const packetYaw = (rng() - 0.5) * 0.14
    const packetTilt = (rng() - 0.5) * 0.045
    const packetX = (rng() - 0.5) * 6
    const packetZ = 6 + (rng() - 0.5) * 6

    for (let s = 0; s < sheetCount && y < targetHeight; s++) {
      const sheetY = y + s * 1.75 + (rng() - 0.5) * 0.22
      const yaw = packetYaw + (rng() - 0.5) * 0.055
      const pitch = packetTilt + (rng() - 0.5) * 0.035
      const roll = (rng() - 0.5) * 0.04
      const bend = 0.05 + rng() * 0.1
      const x = packetX + (rng() - 0.5) * 4
      const z = packetZ + (rng() - 0.5) * 4
      notes.push({
        x: Number(x.toFixed(1)),
        y: Number(sheetY.toFixed(1)),
        z: Number(z.toFixed(1)),
        yaw: Number(yaw.toFixed(3)),
        pitch: Number(pitch.toFixed(3)),
        roll: Number(roll.toFixed(3)),
        bend: Number(bend.toFixed(3)),
        top: Number((sheetY + 2.6).toFixed(1)),
      })
    }

    y += sheetCount * 1.78 + 1.1

    // Shallow wedge of coins resting between packets (front-biased around the glass wall)
    const coinCount = 5 + Math.floor(rng() * 4)
    for (let c = 0; c < coinCount && y < targetHeight; c++) {
      const angle =
        -0.35 + (c / Math.max(1, coinCount - 1)) * (Math.PI + 0.7) + (rng() - 0.5) * 0.18
      const rad = 56 + rng() * 20 // well inside INNER_R - COIN_R = 77.5
      const cx = Math.cos(angle) * rad
      const cz = Math.sin(angle) * rad
      const cy = y + 1.4 + (rng() - 0.5) * 0.8
      const tilt = (rng() - 0.5) * 0.24
      const nx = Math.sin(tilt) * Math.cos(angle)
      const nz = Math.sin(tilt) * Math.sin(angle)
      const ny = Math.cos(tilt)
      const b = coinBounds(cx, cy, cz, nx, ny, nz)
      if (b.bottom >= 0 && b.maxR <= INNER_R - 0.2) {
        coins.push({ x: cx, y: cy, z: cz, nx, ny, nz, top: b.top })
      }
    }
    y += 3.2 + (packetIdx % 2) * 0.8
    packetIdx++
  }

  coins.sort((a, b) => a.top - b.top)
  notes.sort((a, b) => a.top - b.top)
  return { coins, notes }
}

/** Pack coins to 6 bytes each: int8 x, int8 z, uint16 y*100, int8 octX, int8 octY. */
function packCoins(coins) {
  const buf = Buffer.alloc(coins.length * 6)
  for (let i = 0; i < coins.length; i++) {
    const c = coins[i]
    const off = i * 6
    const qx = Math.max(-127, Math.min(127, Math.round((c.x / INNER_R) * 127)))
    const qz = Math.max(-127, Math.min(127, Math.round((c.z / INNER_R) * 127)))
    const qy = Math.max(0, Math.min(65535, Math.round(c.y * 100)))
    const [ox, oy] = encodeOctNormal(c.nx, c.ny, c.nz)
    buf.writeInt8(qx, off)
    buf.writeInt8(qz, off + 1)
    buf.writeUInt16LE(qy, off + 2)
    buf.writeInt8(ox, off + 4)
    buf.writeInt8(oy, off + 5)
  }
  return buf.toString('base64')
}

async function main() {
  await RAPIER.init()

  console.log('Settling coins pile (height 94)...')
  const coinsOnly = settleCoinPile(94, 0x50415449, 600)
  console.log(`  coins: ${coinsOnly.length} coins, maxTop=${coinsOnly.at(-1)?.top.toFixed(1)}`)

  console.log('Settling some pile (height 565)...')
  const someCoins = settleCoinPile(565, 0x4a415232, 3200)
  const someNotes = generateLooseNotes(560, 0x4e4f5432)
  console.log(
    `  some: ${someCoins.length} coins (maxTop=${someCoins.at(-1)?.top.toFixed(1)}), ${someNotes.length} notes`
  )

  console.log('Building notes pile (height 505)...')
  const notesPile = buildNotesPile(505, 0x4e4f5433)
  console.log(
    `  notes: ${notesPile.coins.length} coins, ${notesPile.notes.length} notes (maxTop=${notesPile.notes.at(-1)?.top.toFixed(1)})`
  )

  const coinsB64 = packCoins(coinsOnly)
  const someB64 = packCoins(someCoins)
  const notesCoinsB64 = packCoins(notesPile.coins)

  // Compact note tuples: [x, y, z, yaw, pitch, roll, bend, top]
  const packNotes = (arr) => arr.map((n) => [n.x, n.y, n.z, n.yaw, n.pitch, n.roll, n.bend, n.top])

  const output = `/**
 * Pre-settled Core Sample coin and note piles baked at dev time by:
 *   node frontend/scripts/in-the-jar/bake-pour.mjs
 *
 * Coin format: 6 bytes per coin (int8 x, int8 z, uint16LE y*100, int8 octX, int8 octY),
 * sorted ascending by top height. Every piece sits strictly inside inner radius 94 and y >= 0.
 */

export type PackedNoteTuple = readonly [
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  roll: number,
  bend: number,
  top: number,
]

export const POUR_COIN_RADIUS = ${COIN_R}
export const POUR_COIN_HEIGHT = ${COIN_H}
export const POUR_INNER_RADIUS = ${INNER_R}

export const POUR_PILES = {
  coins: {
    coinsB64: '${coinsB64}',
    notes: [] as readonly PackedNoteTuple[],
  },
  some: {
    coinsB64: '${someB64}',
    notes: ${JSON.stringify(packNotes(someNotes))} as readonly PackedNoteTuple[],
  },
  notes: {
    coinsB64: '${notesCoinsB64}',
    notes: ${JSON.stringify(packNotes(notesPile.notes))} as readonly PackedNoteTuple[],
  },
} as const
`

  mkdirSync(dirname(OUT_FILE), { recursive: true })
  writeFileSync(OUT_FILE, output, 'utf8')
  const gz = gzipSync(Buffer.from(output, 'utf8')).length
  console.log(`Wrote ${OUT_FILE}`)
  console.log(
    `Raw size: ${(output.length / 1024).toFixed(1)} kB, Gzip size: ${(gz / 1024).toFixed(1)} kB`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
