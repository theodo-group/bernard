import type { Server } from 'node:http'
import type { Db } from './db.ts'
import { employeeRoutes } from './employees/routes.ts'
import { serve } from './http.ts'

/** The API: every module's routes, on one server. A new module adds its routes here. */
export function createServer(db: Db): Server {
  return serve([...employeeRoutes(db)])
}
