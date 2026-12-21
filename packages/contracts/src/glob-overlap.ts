const WILDCARD = /[*?[{(]/

export function globsOverlap(glob: string, other: string): boolean {
  const left = glob.split('/').filter((segment) => segment !== '')
  const right = other.split('/').filter((segment) => segment !== '')
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const [one = '', two = ''] = [left[index], right[index]]
    if (WILDCARD.test(one) || WILDCARD.test(two)) {
      return true
    }
    if (one !== two) {
      return false
    }
  }
  return true
}
