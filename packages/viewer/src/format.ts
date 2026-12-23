import { ActorRef } from '@bernard/contracts/actor-ref'
import type { ActorSummary } from '@bernard/telemetry/runs/summary'
import { useEffect, useState } from 'react'
import { utcDay } from '#viewer/shared/day.ts'

export const actorName = (actor: string) => ActorRef.ticketOfActor(actor) ?? actor

export const clock = (iso: string | undefined) => (iso ? new Date(iso).toLocaleTimeString('fr-FR') : '')

export const day = (iso: string | undefined) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''

export const NONE = '–'

export const orNone = (text: string) => text || NONE

export const percent = (rate: number) => `${Math.round(rate * 100)} %`

export const utcDayOf = (iso: string | undefined) => (iso ? utcDay(iso) : '')

export const utcMinuteOf = (iso: string) => iso.slice(0, 'YYYY-MM-DDTHH:MM'.length).replace('T', ' ')

/** How long from `from` to `to`, or to `now` while it goes on. */
export function duration({ from, to }: { from: string | undefined; to: string | undefined }, now: number): string {
  if (!from) {
    return ''
  }
  const seconds = Math.max(0, Math.round(((to ? new Date(to).getTime() : now) - new Date(from).getTime()) / 1000))
  if (seconds < 60) {
    return `${seconds} s`
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')}`
  }
  return `${Math.floor(seconds / 3600)} h ${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}`
}

export const money = (value: number | undefined) => (value === undefined ? '' : `$${value.toFixed(2)}`)

export const aiCredits = (value: number | undefined) => (value === undefined ? '' : `${value.toFixed(2)} AIC`)

export const tokens = (value: number | undefined) => (value === undefined ? '' : `${Math.round(value / 1000)}k tok`)

/** A duration in milliseconds, as `duration` words it. */
export const durationOfMs = (ms: number) => {
  const from = new Date(0).toISOString()
  return duration({ from, to: new Date(ms).toISOString() }, 0)
}

export const cpuTime = (ms: number | undefined) => (ms === undefined ? '' : `${durationOfMs(ms)} CPU`)

export function memory(bytes: number | undefined): string {
  if (bytes === undefined) {
    return ''
  }
  const megabytes = Math.round(bytes / 1_000_000)
  return megabytes < 1000 ? `${megabytes} MB` : `${(bytes / 1_000_000_000).toFixed(1)} GB`
}

/** The current time, ticking every second while `ticking`: for what still runs. */
export function useNow(ticking: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ticking) {
      return
    }
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  return now
}

function ago(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (seconds < 60) {
    return `${seconds} s`
  }
  return seconds < 3600 ? `${Math.floor(seconds / 60)} min` : `${Math.floor(seconds / 3600)} h`
}

export function activityLabel(attempt: NonNullable<ActorSummary['attempt']>, now: number): string | undefined {
  const { waitingOn, lastActivityAt } = attempt
  if (waitingOn) {
    return `attend ${waitingOn.tool} · ${ago(waitingOn.at, now)}`
  }
  return lastActivityAt === undefined ? undefined : `dernière activité il y a ${ago(lastActivityAt, now)}`
}
