export type Problem = { message: string; path: string[] }

export const listed = (what: string, names: Iterable<string>): string =>
  `the ${what} are ${[...names].map((name) => `"${name}"`).join(', ')}`
