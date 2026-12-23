/**
 * App Store — shared reactive state using SolidJS createStore
 * Extracts centralized state from App.tsx to enable component-level access
 * without prop drilling.
 */
import { createStore } from 'solid-js/store'
import { profileReadScope } from './apiProfileScope'
import type { PageName, Profile } from '../types/models'

export interface AppState {
  page: PageName
  loading: boolean
  profiles: Profile[]
  currentProfile: Profile | null
  isAuthenticated: boolean
  showDropdown: boolean
  isProfileModalOpen: boolean
  isQuickAddOpen: boolean
  sidebarCollapsed: boolean
  profileVersion: number
  tagsVersion: number
}

const initialState: AppState = {
  page: 'dashboard',
  loading: true,
  profiles: [],
  currentProfile: null,
  isAuthenticated: false,
  showDropdown: false,
  isProfileModalOpen: false,
  isQuickAddOpen: false,
  sidebarCollapsed: true,
  profileVersion: 0,
  tagsVersion: 0,
}

const [state, setState] = createStore<AppState>(initialState)

// ── Selectors ──────────────────────────────────────────────────────────────────

export function useAppState() {
  return state
}

// ── Page ──

export function getPage() {
  return state.page
}

export function setPage(page: PageName) {
  setState('page', page)
}

// ── Loading ──

export function getLoading() {
  return state.loading
}

export function setLoading(loading: boolean) {
  setState('loading', loading)
}

// ── Auth ──

export function getIsAuthenticated() {
  return state.isAuthenticated
}

export function setIsAuthenticated(auth: boolean) {
  setState('isAuthenticated', auth)
}

// ── Profiles ──

export function getProfiles() {
  return state.profiles
}

export function setProfiles(profiles: Profile[]) {
  setState('profiles', profiles)
}

/** The base currency just saved for the open profile, or for every one of this browser's own. */
export function setProfileCurrency(currency: string, every: boolean) {
  setState('profiles', (p) => every || p.id === state.currentProfile?.id, 'currency', currency)
}

export function getCurrentProfile() {
  return state.currentProfile
}

export function setCurrentProfile(profile: Profile | null) {
  // Solid's setState shallow-MERGES an object value into the existing object at the path.
  // Callers historically passed `profiles()[i]` here, so state.currentProfile ALIASED an
  // entry of state.profiles — and the next merge wrote the new profile's fields straight
  // into that array entry, turning it into a duplicate the dropdown then dedup-dropped
  // (the long-standing "profile disappears after switching" bug). Null out first to force
  // REPLACE semantics, and store our own shallow copy so no store path ever aliases a
  // caller-owned (or store-owned) object.
  setState('currentProfile', null)
  if (profile) setState('currentProfile', { ...profile })
}

// ── Modals ──

export function getShowDropdown() {
  return state.showDropdown
}

export function setShowDropdown(show: boolean) {
  setState('showDropdown', show)
}

export function toggleDropdown() {
  setState('showDropdown', (v) => !v)
}

export function getIsProfileModalOpen() {
  return state.isProfileModalOpen
}

export function setIsProfileModalOpen(open: boolean) {
  setState('isProfileModalOpen', open)
}

export function getIsQuickAddOpen() {
  return state.isQuickAddOpen
}

export function setIsQuickAddOpen(open: boolean) {
  setState('isQuickAddOpen', open)
}

// ── Sidebar ──

export function getSidebarCollapsed() {
  return state.sidebarCollapsed
}

export function setSidebarCollapsed(collapsed: boolean) {
  setState('sidebarCollapsed', collapsed)
}

export function toggleSidebar() {
  setState('sidebarCollapsed', (v) => !v)
}

// ── Profile version (incremented on selection change, pages watch to reload data) ──

export function getProfileVersion() {
  return state.profileVersion
}

export function bumpProfileVersion() {
  setState('profileVersion', (v) => v + 1)
}

/**
 * Follow which profile is open, in a memo or an effect. The profile itself is core/apiProfileScope's,
 * which is no signal: this moves with every profile notice, and when a profile just created is shown
 * without one.
 */
export function followOpenProfile(): void {
  getProfileVersion()
  getCurrentProfile()
}

/**
 * The profiles read for now (core/apiProfileScope.ts), as something to follow and compare. A quick
 * entry and a changed setting move profileVersion as well: they leave this the same.
 */
export function openScope(): string {
  followOpenProfile()
  return profileReadScope()
}

// ── Tag version ───────────────────────────────────────────────────────────────
// Tags are created on the Tags page but consumed on the Transactions page (the filter bar and
// the bulk-tag modal). Pages stay mounted once visited, so Transactions' tag list would still
// hold whatever existed at ITS first mount — a tag created afterwards left the bulk-tag modal
// saying "No tags yet". Bump this on every tag mutation; Transactions tracks it and refetches.

export function getTagsVersion() {
  return state.tagsVersion
}

export function bumpTagsVersion() {
  setState('tagsVersion', (v) => v + 1)
}
