// Types for production-entry.mjs, for the TypeScript test that imports it
// (src/__tests__/productionEntry.test.ts).

export type Kind = 'js' | 'css'

/** A string to look for, where it lives, and what it is in the source. */
export interface Marker {
  readonly kind: Kind
  readonly text: string
  readonly what: string
}

/** File paths in the build (pageLoads), or file contents (checkEntry), by kind. */
export interface Files {
  js: string[]
  css: string[]
}

/** A marker held to the source file it names (`file`, from the frontend folder). */
export interface SourceMarker extends Marker {
  readonly file: string
}

export const RAIL_MARKERS: readonly Marker[]
export const FAILED_COLUMN_MARKERS: readonly SourceMarker[]
export const FAN_MARKERS: readonly SourceMarker[]
export const GATE_ONLY_MARKERS: readonly SourceMarker[]
export const ENTRY_CONTROLS: readonly Marker[]
export const OVERRIDE_MARKERS: readonly string[]
/** The attribute of the template that names the gate-open chunks; a closed page has none. */
export const GATE_CHUNKS_MARK: string

/**
 * What a built page loads before the app starts, in page order, as paths in the build; not what a
 * `<template>` holds, which the browser never loads.
 */
export function pageLoads(html: string): Files

/** The problems with a build, none when its entry is free of the rail, the fan and gate-only code. */
export function checkEntry(build: { html: string; entry: Files; rest: Files }): string[]
