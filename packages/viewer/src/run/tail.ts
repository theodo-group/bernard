import { useEffect, useState } from 'react'
import { followTail, neverLast, type Tail } from './follow-tail.ts'

export function useTail<T>(
  url: string | undefined,
  { parse, isLast = neverLast }: { parse: (line: string) => T | undefined; isLast?: (item: T) => boolean },
): Tail<T> {
  const [tail, setTail] = useState<Tail<T>>({ items: [], connected: false })

  useEffect(() => {
    setTail({ items: [], connected: false })
    if (url === undefined) {
      return
    }
    return followTail(url, { parse, isLast, onChange: setTail })
  }, [url, parse, isLast])

  return tail
}
