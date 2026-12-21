/** Where the documentation site, served under `/docs/`, shows a markdown page of the repository. */
export const guideUrl = (page: string) => `/docs/${page.replace(/\.md(?=#|$)/, '.html')}`
