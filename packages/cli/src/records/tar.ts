const BLOCK = 512

export interface TarFile {
  path: string
  content: Buffer
}

const textAt = (block: Buffer, { from, length }: { from: number; length: number }) =>
  block.toString('utf8', from, from + length).replace(/\0.*$/s, '')

const pathOfPax = (data: Buffer): string | undefined => {
  let offset = 0
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset)
    const length = space === -1 ? Number.NaN : Number.parseInt(data.toString('utf8', offset, space), 10)
    if (!(length > space - offset)) {
      throw new Error('a pax header of the archive has a record of a wrong length')
    }
    const record = data.toString('utf8', space + 1, offset + length - 1)
    const [key, value] = record.split(/=(.*)/s)
    if (key === 'path') {
      return value
    }
    offset += length
  }
  return undefined
}

const pathOfHeader = (header: Buffer) => {
  const prefix = textAt(header, { from: 345, length: 155 })
  return `${prefix === '' ? '' : `${prefix}/`}${textAt(header, { from: 0, length: 100 })}`
}

interface Entry {
  header: Buffer
  type: string
  data: Buffer
  next: number
}

const entryAt = (archive: Buffer, offset: number): Entry | undefined => {
  const header = archive.subarray(offset, offset + BLOCK)
  if (header.length < BLOCK || header.every((byte) => byte === 0)) {
    return undefined
  }
  const size = Number.parseInt(textAt(header, { from: 124, length: 12 }).trim() || '0', 8)
  return {
    header,
    type: textAt(header, { from: 156, length: 1 }),
    data: archive.subarray(offset + BLOCK, offset + BLOCK + size),
    next: offset + BLOCK + Math.ceil(size / BLOCK) * BLOCK,
  }
}

/** The regular files of a tar archive held in memory: ustar, with the GNU and pax records that carry a long path. */
export function readTar(archive: Buffer): TarFile[] {
  const files: TarFile[] = []
  let longPath: string | undefined
  for (let entry = entryAt(archive, 0); entry !== undefined; entry = entryAt(archive, entry.next)) {
    const { header, type, data } = entry
    if (type === 'L') {
      longPath = textAt(data, { from: 0, length: data.length })
    } else if (type === 'x') {
      longPath = pathOfPax(data) ?? longPath
    } else {
      if (type === '0' || type === '') {
        files.push({ path: (longPath ?? pathOfHeader(header)).replace(/^(\.\/)+/, ''), content: Buffer.from(data) })
      }
      longPath = undefined
    }
  }
  return files
}
