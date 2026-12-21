import type { Db } from '../db.ts'
import { badRequest, json, notFound, type Route } from '../http.ts'
import { findEmployee } from './repository.ts'

/** Parses a path id: a positive integer, or undefined. */
export function parseId(value: string | undefined): number | undefined {
  if (value === undefined || !/^[1-9]\d*$/.test(value)) {
    return undefined
  }
  return Number(value)
}

export function employeeRoutes(db: Db): Route[] {
  return [
    {
      method: 'GET',
      path: '/employees/:id',
      handle: async ({ params }) => {
        const id = parseId(params.id)
        if (id === undefined) {
          return badRequest('the employee id must be a positive integer')
        }
        const employee = await findEmployee(db, id)
        return employee === undefined ? notFound('no such employee') : json(200, employee)
      },
    },
  ]
}
