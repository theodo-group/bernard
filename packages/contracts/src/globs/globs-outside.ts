export function globsOutside(folders: string[]): string[] {
  const leading = new Map<string, Set<string>>()
  for (const folder of folders) {
    const segments = folder.replace(/\/\*\*$/, '').split('/')
    for (const [depth, segment] of segments.entries()) {
      const level = segments
        .slice(0, depth)
        .map((parent) => `${parent}/`)
        .join('')
      leading.set(level, (leading.get(level) ?? new Set()).add(segment))
    }
  }
  return [...leading].flatMap(([level, names]) => {
    const others = `${level}!(${[...names].join('|')})`
    return [others, `${others}/**`]
  })
}
