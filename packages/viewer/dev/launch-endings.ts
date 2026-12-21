export const LAUNCH_ENDINGS = [
  { id: 'started', label: 'le run démarre' },
  { id: 'booting', label: 'reste en préparation' },
  { id: 'failed', label: 'le process échoue' },
  { id: 'refused', label: 'refusé : accès' },
  { id: 'driven', label: 'refusé : déjà pilotée' },
  { id: 'recorded', label: 'refusé : a un record' },
  { id: 'stranded', label: 'reprise : étape hors de portée' },
] as const

export type LaunchEnding = (typeof LAUNCH_ENDINGS)[number]['id']

export const ENDING_COOKIE = 'launch-ending'

export function endingOf(cookies: string | undefined): LaunchEnding {
  const picked = cookies
    ?.split('; ')
    .find((cookie) => cookie.startsWith(`${ENDING_COOKIE}=`))
    ?.slice(ENDING_COOKIE.length + 1)
  return LAUNCH_ENDINGS.find(({ id }) => id === picked)?.id ?? 'started'
}
