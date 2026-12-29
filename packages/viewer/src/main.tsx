import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { I18nProvider } from 'react-aria-components'
import { createRoot } from 'react-dom/client'
import { ErrorPage } from './components/error-page.tsx'
import './i18n/i18n.ts'
import { useLanguage } from './i18n/language.ts'
import { pauseMotionWhenHidden } from './motion.ts'
import { routeTree } from './routeTree.gen.ts'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
})

const router = createRouter({
  routeTree,
  defaultErrorComponent: ErrorPage,
  context: { queryClient },
  defaultPreload: 'intent',
  scrollRestoration: true,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

pauseMotionWhenHidden()

function App() {
  const { language } = useLanguage()
  return (
    <I18nProvider locale={language}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nProvider>
  )
}

const root = document.getElementById('root')
if (!root) {
  throw new Error('index.html has no #root')
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
