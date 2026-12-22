#!/usr/bin/env node
/**
 * Dev-time Rapier physics baker for Where It Went: Still Standing.
 * Simulates a 40-coin domino chain (radius 32, thickness 5.3) and samples coin 25's
 * normalized lean angle across 48 uniform steps from impact onset to shingled rest,
 * writing deterministic lookup data to:
 *   frontend/src/features/whereItWent/run/fall.ts
 *
 * Run: node frontend/scripts/mint/bake-domino.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '../../..')
const OUT_FILE = resolve(REPO_ROOT, 'frontend/src/features/whereItWent/run/fall.ts')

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

async function main() {
  await RAPIER.init()

  // Work in decimeters (1 unit = 100 card units) so Rapier default gravity/tolerances are ideal
  const SCALE = 0.01
  const r = 32 * SCALE
  const t = 5.3 * SCALE
  const spacing = 14.4 * SCALE // Gives ~21.5 deg shingle rest angle
  const COUNT = 40
  const PROBE_IDX = 25

  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.integrationParameters.dt = 1 / 240
  world.integrationParameters.numSolverIterations = 12

  // Ground plane with groove-like high friction so bottom edges pivot cleanly without sliding
  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const groundCol = RAPIER.ColliderDesc.cuboid(50, 0.2, 50)
    .setTranslation(0, -0.2, 0)
    .setFriction(1.2)
    .setRestitution(0.05)
  world.createCollider(groundCol, groundBody)

  // End stop wall behind coin 39 so chain settles stably
  const stopBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.2, 2.0, 2.0).setTranslation(COUNT * spacing + r * 0.6, 1.0, 0),
    stopBody
  )

  const bodies = []
  // Coin face normal lies along +X (axis of rotation is Z, falling toward +X)
  // Rapier cylinder has axis along Y; rotate +90 deg around Z so cylinder axis aligns with X
  const rotZ90 = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }
  for (let i = 0; i < COUNT; i++) {
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(i * spacing, r + 0.001, 0)
      .setRotation(rotZ90)
      .setLinearDamping(0.25)
      .setAngularDamping(0.35)
    const body = world.createRigidBody(desc)
    // Use thin flat-edged cylinder matching struck coin radius & thickness
    const col = RAPIER.ColliderDesc.cylinder(t * 0.5, r)
      .setFriction(0.65)
      .setRestitution(0.12)
      .setDensity(8.9) // Copper/bronze density
    world.createCollider(col, body)
    bodies.push(body)
  }

  // Let coins settle onto floor for 0.08s
  for (let s = 0; s < 20; s++) world.step()

  // Copper ball taps coin 0 at its upper rim, giving it an angular push toward +X (clockwise around -Z)
  bodies[0].applyTorqueImpulse({ x: 0, y: 0, z: -0.028 }, true)
  bodies[0].applyImpulse({ x: 0.045, y: 0, z: 0 }, true)

  const probe = bodies[PROBE_IDX]
  const rawAngles = [] // Angle from horizontal floor in degrees (90 = upright, ~21.5 = fallen)

  function getTiltFromFloorDeg(body) {
    const q = body.rotation()
    // Initial coin diameter-up vector in body local space is local -X (since rotZ90 maps local +Y -> world -X and local -X -> world -Y... let's compute from cylinder axis +Y!)
    // Cylinder axis (coin normal) in local space is (0, 1, 0):
    // Rotate (0, 1, 0) by q -> world normal N = (nx, ny, nz)
    const nx = 2 * (q.x * q.y - q.w * q.z)
    const ny = 1 - 2 * (q.x * q.x + q.z * q.z)
    // When upright: N is horizontal (~(-1, 0, 0)), ny = 0 -> tilt = 90 deg
    // When fallen flat: N points straight up (ny = +1) -> tilt = 0 deg
    const clamped = Math.max(-1, Math.min(1, ny))
    return (Math.acos(Math.abs(clamped)) * 180) / Math.PI
  }

  // Step up to 4.5s and record coin 25's angle
  const STEPS = 240 * 4.5
  for (let s = 0; s < STEPS; s++) {
    world.step()
    rawAngles.push(getTiltFromFloorDeg(probe))
  }

  const startAngle = rawAngles[0]
  const endAngle = rawAngles[rawAngles.length - 1]
  // Find first step where coin 25 tilts by > 0.35 deg (impact onset)
  let tStart = rawAngles.findIndex((a) => startAngle - a > 0.35)
  if (tStart < 0) tStart = 0
  // Find step where coin 25 comes within 0.4 deg of rest AND stays settled for 0.12s (28 steps)
  let tEnd = rawAngles.length - 1
  for (let i = tStart + 10; i < rawAngles.length - 28; i++) {
    let settled = true
    for (let j = 0; j < 28; j++) {
      if (Math.abs(rawAngles[i + j] - endAngle) > 0.45) {
        settled = false
        break
      }
    }
    if (settled) {
      tEnd = i
      break
    }
  }

  const SAMPLES = 48
  const curve = []
  const denom = Math.max(1e-4, startAngle - endAngle)
  for (let k = 0; k < SAMPLES; k++) {
    const f = (k / (SAMPLES - 1)) * (tEnd - tStart) + tStart
    const i0 = Math.floor(f)
    const i1 = Math.min(rawAngles.length - 1, i0 + 1)
    const frac = f - i0
    const ang = rawAngles[i0] * (1 - frac) + rawAngles[i1] * frac
    const norm = (startAngle - ang) / denom
    curve.push(Number(Math.max(0, Math.min(1.06, norm)).toFixed(4)))
  }
  curve[0] = 0
  curve[SAMPLES - 1] = 1

  const durMs = Math.round(((tEnd - tStart) / 240) * 1000)
  console.log(
    `[bake-domino] coin ${PROBE_IDX}: ${startAngle.toFixed(1)} deg -> ${endAngle.toFixed(1)} deg in ${durMs} ms (${SAMPLES} samples)`
  )
  console.log(`[bake-domino] peak overshoot: ${Math.max(...curve).toFixed(4)}`)

  mkdirSync(dirname(OUT_FILE), { recursive: true })
  const src = `/**
 * Deterministic 48-sample domino fall curve baked from a 40-coin Rapier3D chain
 * (coin 25, radius 32, thickness 5.3, settled rest ${endAngle.toFixed(1)} deg, duration ${durMs} ms).
 * Generated by frontend/scripts/mint/bake-domino.mjs.
 */

export const DOMINO_FALL_CURVE: readonly number[] = [
  ${curve.join(', ')},
]

export const DOMINO_BAKE_MS = ${durMs}

/**
 * Sample normalized fall progress (0 = upright 90 deg, 1 = resting shingled angle)
 * for normalized time \`u\` in [0, 1]. Preserves the physical acceleration and contact settle.
 */
export function sampleDominoFall(u: number): number {
  if (u <= 0) return 0
  if (u >= 1) return 1
  const n = DOMINO_FALL_CURVE.length - 1
  const pos = u * n
  const i0 = Math.floor(pos)
  const i1 = Math.min(n, i0 + 1)
  const f = pos - i0
  return DOMINO_FALL_CURVE[i0]! * (1 - f) + DOMINO_FALL_CURVE[i1]! * f
}

/**
 * Damped 7-degree rock of the first standing kept coin when struck by the last fallen spent coin.
 * Returns signed tilt offset in degrees (0 at u = 0 and u = 1).
 */
export function sampleKeptRockDeg(u: number, peakDeg = 7.0): number {
  if (u <= 0 || u >= 1) return 0
  // Fast impact push toward clockwise, damped 1.5-cycle wobble back to upright 90 deg
  const env = Math.exp(-3.6 * u) * (1 - u)
  return -peakDeg * 1.48 * Math.sin(u * Math.PI * 2.5) * env
}
`
  writeFileSync(OUT_FILE, src, 'utf8')
  console.log(`[bake-domino] wrote ${OUT_FILE}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
