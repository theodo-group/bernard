const DATE_LENGTH = 'YYYY-MM-DD'.length

export const utcDay = (iso: string): string => iso.slice(0, DATE_LENGTH)
