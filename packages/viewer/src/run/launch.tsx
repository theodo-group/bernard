import { toast } from '@heroui/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { activeLaunch, type Launch } from '#viewer/shared/actions.ts'
import { actionsQuery, dismissLaunch, launchesQuery, type Sent } from '#viewer/src/api.ts'
import { i18n } from '#viewer/src/i18n/i18n.ts'
import { guideUrl } from './guide.ts'

export type Refused = Extract<Sent, { refused: string }>

interface Asked {
  id: string
  command: Launch['command']
  feature: string
  at: string
  refused?: Refused
}

type Send = (launch: string, restartAttached: boolean) => Promise<Sent>

interface LaunchRequest {
  command: Launch['command']
  feature: string
  send: Send
  open: boolean
  toastRefusal?: boolean
  restartAttached?: boolean
}

interface StrandedLaunch extends LaunchRequest {
  refused: Refused
}

interface Launches {
  launches: Launch[]
  launchOf: (id: string) => { launch: Launch | undefined; refused: Refused | undefined }
  launch: (request: LaunchRequest) => Promise<Sent>
  dismiss: (id: string) => Promise<void>
  stranded: StrandedLaunch | undefined
  settleStranded: (choice: 'retry' | 'restart' | 'cancel') => Promise<void>
}

const LaunchesContext = createContext<Launches | undefined>(undefined)

export function useLaunches(): Launches {
  const launches = useContext(LaunchesContext)
  if (launches === undefined) {
    throw new Error('useLaunches outside a LaunchesProvider')
  }
  return launches
}

const askedLaunch = ({ id, command, feature, at }: Asked): Launch => ({
  id,
  command,
  feature,
  state: 'checking',
  at: { checking: at },
  log: [],
})

function toastRefused({ refused, guide }: Refused) {
  if (guide === undefined) {
    toast.danger(refused)
    return
  }
  toast.danger(refused, {
    timeout: 0,
    actionProps: {
      children: i18n.t('launch.toast.documentation'),
      onPress: () => {
        window.open(guideUrl(guide), '_blank', 'noopener')
      },
    },
  })
}

type Navigate = ReturnType<typeof useNavigate>

function toastLaunch(one: Launch, navigate: Navigate) {
  const { id, run, feature } = one
  if (one.state === 'started' && run !== undefined) {
    const key = toast.success(i18n.t('launch.toast.started', { feature }), {
      actionProps: {
        children: i18n.t('launch.toast.open'),
        onPress: () => {
          toast.close(key)
          void navigate({ to: '/features/$feature', params: { feature } })
        },
      },
    })
  } else if (one.state === 'failed') {
    const key = toast.danger(i18n.t('launch.toast.failed', { feature }), {
      timeout: 0,
      actionProps: {
        children: i18n.t('launch.toast.view'),
        onPress: () => {
          toast.close(key)
          void navigate({ to: '/launches/$launchId', params: { launchId: id } })
        },
      },
    })
  }
}

export function LaunchesProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const { data: pipelines } = useQuery(actionsQuery)
  const { data: listed = [] } = useQuery({ ...launchesQuery, enabled: pipelines !== undefined })
  const [asked, setAsked] = useState<Asked[]>([])
  const [stranded, setStranded] = useState<StrandedLaunch>()

  const forget = (id: string) => setAsked((all) => all.filter((one) => one.id !== id))
  const launches = [
    ...asked
      .filter(({ id, refused }) => refused === undefined && !listed.some((one) => one.id === id))
      .map(askedLaunch),
    ...listed,
  ]

  const launchOf = (id: string) => {
    const one = asked.find((each) => each.id === id)
    return {
      launch: launches.find((each) => each.id === id) ?? (one && askedLaunch(one)),
      refused: one?.refused,
    }
  }

  const own = useRef(new Set<string>())
  const told = useRef(new Set<string>())
  useEffect(() => {
    for (const one of listed) {
      if (activeLaunch(one) || told.current.has(one.id)) {
        continue
      }
      told.current.add(one.id)
      if (one.state === 'started') {
        void client.invalidateQueries({ queryKey: ['runs'] })
      }
      if (!own.current.has(one.id) || pathname === `/launches/${one.id}`) {
        continue
      }
      toastLaunch(one, navigate)
    }
  }, [listed, pathname, client, navigate])

  const settleRefused = (id: string, request: StrandedLaunch) => {
    const { refused } = request
    if (refused.why === 'stranded') {
      setStranded(request)
    }
    if (request.open) {
      setAsked((all) => all.map((one) => (one.id === id ? { ...one, refused } : one)))
      return
    }
    forget(id)
    if (request.toastRefusal && refused.why !== 'stranded') {
      toastRefused(refused)
    }
  }

  const launch = async ({
    command,
    feature,
    send,
    open,
    toastRefusal,
    restartAttached = false,
  }: LaunchRequest): Promise<Sent> => {
    const id = crypto.randomUUID()
    own.current.add(id)
    setAsked((all) => [...all, { id, command, feature, at: new Date().toISOString() }])
    if (open) {
      void navigate({ to: '/launches/$launchId', params: { launchId: id } })
    }
    const sent = await send(id, restartAttached).catch((error: unknown): Sent => ({ refused: String(error) }))
    if ('answered' in sent) {
      own.current.delete(id)
      forget(id)
      toast.success(i18n.t('launch.toast.answered', { feature }))
      await client.refetchQueries({
        predicate: ({ queryKey }) => queryKey[0] === 'runs' && queryKey[2] === 'snapshots',
      })
      return sent
    }
    if ('refused' in sent) {
      own.current.delete(id)
      settleRefused(id, { command, feature, send, open, toastRefusal, refused: sent })
    }
    await client.refetchQueries({ queryKey: launchesQuery.queryKey })
    if (!('refused' in sent)) {
      forget(id)
    }
    return sent
  }

  const dismiss = async (id: string) => {
    forget(id)
    await dismissLaunch(id)
    await client.refetchQueries({ queryKey: launchesQuery.queryKey })
  }

  const settleStranded = async (choice: 'retry' | 'restart' | 'cancel') => {
    setStranded(undefined)
    if (stranded === undefined || choice === 'cancel') {
      return
    }
    await launch({ ...stranded, restartAttached: choice === 'restart' })
  }

  return (
    <LaunchesContext.Provider value={{ launches, launchOf, launch, dismiss, stranded, settleStranded }}>
      {children}
    </LaunchesContext.Provider>
  )
}

export function useAct(feature?: string) {
  const { launch, launches } = useLaunches()
  const [posting, setPosting] = useState(false)

  const act = async ({
    command,
    target,
    send,
    open,
    toastRefusal,
  }: {
    command: Launch['command']
    target: string
    send: Send
    open: boolean
    toastRefusal?: boolean
  }): Promise<Sent> => {
    setPosting(true)
    try {
      return await launch({ command, feature: target, send, open, toastRefusal })
    } finally {
      setPosting(false)
    }
  }

  const booting =
    feature === undefined ? undefined : launches.find((one) => one.feature === feature && activeLaunch(one))
  return { act, pending: posting || booting !== undefined, booting }
}
