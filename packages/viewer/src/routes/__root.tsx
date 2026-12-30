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
import { useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { DevBar } from '#viewer/dev/bar.tsx'
import { activeLaunch } from '#viewer/shared/actions.ts'
import { factoryQuery, runsQuery } from '#viewer/src/api.ts'
import { Bernard } from '#viewer/src/components/bernard.tsx'
import { StrandedDialog } from '#viewer/src/components/home/launch.tsx'
import { useLanguage } from '#viewer/src/i18n/language.ts'
import { LANGUAGES } from '#viewer/src/i18n/languages.ts'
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
  const { t } = useTranslation()
  // Warning: a layout effect runs before the pages' effects, so a page's own title, such as a run's, wins.
  useLayoutEffect(() => {
    document.title = t('root.title')
  }, [t])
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
                <h1 className="font-semibold tracking-tight">{t('root.title')}</h1>
                <span className="hidden truncate text-foreground/80 text-xs sm:block">{t('root.tagline')}</span>
              </div>
            </Link>
            <nav
              aria-label={t('root.nav.label')}
              className="order-last flex w-full gap-1 pb-2 sm:order-none sm:ms-6 sm:w-auto sm:pb-0"
            >
              <NavLink to="/">{t('root.nav.features')}</NavLink>
              <NavLink to="/project">{t('root.nav.project')}</NavLink>
            </nav>
            <DocsLink />
            <LanguageSwitch />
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
  const { t } = useTranslation()
  return (
    <footer className="flex min-h-12 items-center px-5 py-3 text-muted text-xs">
      {factory?.version && (
        <p>
          {t('root.product')}{' '}
          <span className="font-mono tabular-nums">{t('root.version', { version: factory.version })}</span>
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
  const { t } = useTranslation()
  return (
    <Tooltip delay={300}>
      <Tooltip.Trigger aria-label={t('root.bernard.name')}>
        <Bernard className="bernard-calm -my-2 size-11" mood={working ? 'fired-up' : 'asleep'} working={working} />
      </Tooltip.Trigger>
      <Tooltip.Content>{working ? t('root.bernard.working') : t('root.bernard.waiting')}</Tooltip.Content>
    </Tooltip>
  )
}

/** The documentation site, which `bernard view` serves under /docs/ (IDR packaging-and-process): a page the router does not own. */
function DocsLink() {
  const { t } = useTranslation()
  return (
    <a
      aria-label={t('root.documentation')}
      className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'ms-auto' })}
      href="/docs/"
    >
      <Book />
      <span className="hidden sm:inline">{t('root.documentation')}</span>
    </a>
  )
}

const THEMES = [
  { id: 'system', labelKey: 'root.theme.system', icon: Display },
  { id: 'light', labelKey: 'root.theme.light', icon: Sun },
  { id: 'dark', labelKey: 'root.theme.dark', icon: Moon },
] as const satisfies { id: Theme; labelKey: string; icon: unknown }[]

function ThemeSwitch() {
  const { theme, setTheme } = useTheme()
  const { t } = useTranslation()
  return (
    <ToggleButtonGroup
      aria-label={t('root.theme.label')}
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
      {THEMES.map(({ id, labelKey, icon: Icon }, index) => (
        <ToggleButton aria-label={t(labelKey)} id={id} isIconOnly key={id}>
          {index > 0 && <ToggleButtonGroup.Separator />}
          <Icon />
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

function LanguageSwitch() {
  const { language, setLanguage } = useLanguage()
  const { t } = useTranslation()
  return (
    <ToggleButtonGroup
      aria-label={t('root.language.label')}
      disallowEmptySelection
      onSelectionChange={(keys) => {
        const picked = LANGUAGES.find(({ id }) => keys.has(id))
        if (picked) {
          setLanguage(picked.id)
        }
      }}
      selectedKeys={[language]}
      selectionMode="single"
      size="sm"
    >
      {LANGUAGES.map(({ id, name }, index) => (
        <ToggleButton aria-label={name} id={id} key={id} lang={id}>
          {index > 0 && <ToggleButtonGroup.Separator />}
          {id.toUpperCase()}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
