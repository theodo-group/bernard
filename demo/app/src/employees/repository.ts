import type { Db } from '../db.ts'

export interface Employee {
  id: number
  name: string
  email: string
}

export async function findEmployee(db: Db, id: number): Promise<Employee | undefined> {
  const result = await db.query<Employee>('select id, name, email from employees where id = $1', [id])
  return result.rows[0]
}

export async function createEmployee(db: Db, employee: Omit<Employee, 'id'>): Promise<Employee> {
  const result = await db.query<Employee>(
    'insert into employees (name, email) values ($1, $2) returning id, name, email',
    [employee.name, employee.email],
  )
  const created = result.rows[0]
  if (created === undefined) {
    throw new Error('the insert returned no row')
  }
  return created
}
