const PAGE_TITLE = /(<h1[^>]*>)[\s\S]*?(<a class="header-anchor"[\s\S]*?<\/h1>)/

/** What the search indexes of a page: all of it, but only the number and the title of an ADR. */
export function searchedHtml(html: string, { file, label }: { file: string; label: (file: string) => string }): string {
  if (!file.startsWith('docs/adr/')) {
    return html
  }
  const [, open, anchor] = PAGE_TITLE.exec(html) ?? []
  if (open === undefined || anchor === undefined) {
    throw new Error(`${file}: no \`#\` heading to index`)
  }
  // Warning: VitePress leaves out a heading that nothing follows: the line break stands for the text of the page.
  return `${open}${label(file)} ${anchor}\n`
}

/**
 * A term as the search indexes it and looks it up, or null for a word too common to find a page.
 * Warning: VitePress sends the source of this function to the browser, so it reads nothing from outside its body.
 */
export function indexedTerm(term: string): string | null {
  const common =
    ' a an and are as at be but by for from has have if in into is it its no not of on one or so that the their them then there they this to was what when where which who will with '
  const word = term.toLowerCase()
  return common.includes(` ${word} `) ? null : word
}
