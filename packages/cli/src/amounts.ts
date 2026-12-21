const MICRO_USD = 1e6

export const roundMicro = (amount: number) => Math.round(amount * MICRO_USD) / MICRO_USD

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
