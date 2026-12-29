import { isLive } from '@bernard/telemetry/runs/summary'
import { Book, Display, Moon, Sun } from '@gravity-ui/icons'
import { buttonVariants, RouterProvider, Toast, ToggleButton, ToggleButtonGroup, Tooltip } from '@heroui/react'
import { type QueryClient, useQuery } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  Link,
  type NavigateOptions,
  Outlet,
  type ToOptions,
  useRouter,
} from '@tanstack/react-router'
import { DevBar } from '#viewer/dev/bar.tsx'
import { activeLaunch } from '#viewer/shared/actions.ts'
import { factoryQuery, runsQuery } from '#viewer/src/api.ts'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { StrandedDialog } from '#viewer/src/components/home/launch.tsx'
import { LaunchesProvider, useLaunches } from '#viewer/src/run/launch.tsx'
import { type Theme, useTheme } from '#viewer/src/theme.ts'

// HeroUI's links, tabs and rows navigate with TanStack Router: their `href` is a route, typed like a <Link>'s.
declare module 'react-aria-components' {
  interface RouterConfig {
    href: ToOptions
    routerOptions: Omit<NavigateOptions, keyof ToOptions>
  }
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
})

function Root() {
  const router = useRouter()
  return (
    <RouterProvider
      navigate={(to, options) => router.navigate({ ...to, ...options })}
      useHref={(to) => router.buildLocation(to).href}
    >
      <LaunchesProvider>
        <div className="flex min-h-dvh flex-col">
          <header className="glass sticky top-3 z-20 [@media(max-height:30rem)]:static mx-3 mt-3 flex flex-wrap items-center gap-x-2 rounded-3xl px-3 sm:gap-x-3 sm:rounded-full sm:px-5">
            <Link
              className="flex min-h-13 min-w-0 items-center gap-2 sm:gap-3 rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
              to="/"
            >
              <Logo />
              <div className="flex min-w-0 flex-col leading-tight">
                <h1 className="font-semibold tracking-tight">Factory viewer</h1>
                <span className="hidden truncate text-foreground/80 text-xs sm:block">
                  les runs du projet, suivis par Bernard the taktician
                </span>
              </div>
            </Link>
            <nav
              aria-label="Main"
              className="order-last flex w-full gap-1 pb-2 sm:order-none sm:ms-6 sm:w-auto sm:pb-0"
            >
              <NavLink to="/">Features</NavLink>
              <NavLink to="/project">Project</NavLink>
            </nav>
            <DocsLink />
            <ThemeSwitch />
          </header>
          <main className="flex flex-1 flex-col">
            <Outlet />
          </main>
          <Footer />
          {import.meta.env.DEV && <DevBar />}
        </div>
        <StrandedDialog />
      </LaunchesProvider>
      <Toast.Provider placement="bottom end" />
    </RouterProvider>
  )
}

function NavLink({ to, children }: { to: '/' | '/project'; children: string }) {
  return (
    <Link
      activeOptions={{ exact: to === '/' }}
      activeProps={{
        'aria-current': 'page',
        className: 'glass-lens font-medium text-foreground',
      }}
      className="rounded-full px-3.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-foreground focus-visible:outline-offset-2"
      inactiveProps={{ className: 'text-foreground/80 hover:text-foreground' }}
      to={to}
    >
      {children}
    </Link>
  )
}

function Footer() {
  const { data: factory } = useQuery(factoryQuery)
  return (
    <footer className="flex min-h-12 items-center px-5 py-3 text-muted text-xs">
      {factory?.version && (
        <p>
          Bernard the taktician <span className="font-mono tabular-nums">v{factory.version}</span>
        </p>
      )}
    </footer>
  )
}

/** Bernard works while the factory runs a feature, whichever run the page shows. */
function Logo() {
  const { data: runs } = useQuery(runsQuery)
  const { launches } = useLaunches()
  const working = launches.some(activeLaunch) || (runs?.some((run) => isLive(run.status)) ?? false)
  return (
    <Tooltip delay={300}>
      <Tooltip.Trigger aria-label="Bernard">
        <Bernard className="bernard-calm -my-2 size-11" mood={working ? 'fired-up' : 'asleep'} working={working} />
      </Tooltip.Trigger>
      <Tooltip.Content>
        {working ? 'Bernard travaille : un run est en cours ou se prépare.' : 'Bernard attend le prochain run.'}
      </Tooltip.Content>
    </Tooltip>
  )
}

/** The documentation site, which `bernard view` serves under /docs/ (IDR packaging-and-process): a page the router does not own. */
function DocsLink() {
  return (
    <a
      aria-label="Documentation"
      className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'ms-auto' })}
      href="/docs/"
    >
      <Book />
      <span className="hidden sm:inline">Documentation</span>
    </a>
  )
}

const THEMES = [
  { id: 'system', label: 'Thème du système', icon: Display },
  { id: 'light', label: 'Thème clair', icon: Sun },
  { id: 'dark', label: 'Thème sombre', icon: Moon },
] as const satisfies { id: Theme; label: string; icon: unknown }[]

function ThemeSwitch() {
  const { theme, setTheme } = useTheme()
  return (
    <ToggleButtonGroup
      aria-label="Thème"
      disallowEmptySelection
      onSelectionChange={(keys) => {
        const picked = THEMES.find((t) => keys.has(t.id))
        if (picked) {
          setTheme(picked.id)
        }
      }}
      selectedKeys={[theme]}
      selectionMode="single"
      size="sm"
    >
      {THEMES.map(({ id, label, icon: Icon }, index) => (
        <ToggleButton aria-label={label} id={id} isIconOnly key={id}>
          {index > 0 && <ToggleButtonGroup.Separator />}
          <Icon />
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
