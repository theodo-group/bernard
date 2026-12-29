# Plan: Expense reports

Status: validated by the team.

## Goal

Employees declare the expenses they paid for the company, and see what they declared each month.

## Use cases

### UC1: Submit an expense

An employee declares one expense: its date, its category, its amount in euros and an optional label. They learn whether it is submitted or waits for a manager's approval.

- **Category**: `meal`, `travel`, `lodging` or `other`. Any other is refused.
- **Date**: a calendar date, from today minus 89 days to today, both included. An expense dated 90 days ago or more is refused, and so is one dated in the future. Only dates are compared, never times, and today is the date in the server's time zone.
- **Amount**: a number of euros, or a string of digits with at most one `,` or `.` followed by digits: `"12,5"` and `"12.5"` are the same amount. Any other string is refused, such as `"12,"`, `".5"`, `"+12"`, `"1e2"`, `" 12"` and `"12,5€"`.
- **Rounding**: an amount is kept to the cent, rounded half up: `"12,345"` is 12.35 €. The rounded amount must be positive: `"0,004"` is refused, `"0,005"` is one cent.
- **Ceiling**: meal 30 €, lodging 150 €, other 100 € per expense, and none for travel. An expense whose rounded amount is strictly above its ceiling is accepted as `needs_approval`. Any other is `submitted`, an expense exactly at its ceiling included.
- **Label**: a missing, `null`, empty or blank label becomes the category. Blank means only spaces, tabs, line feeds, carriage returns and vertical tabs: a non-breaking space is not blank, so JavaScript's `trim()` does not decide it. A label's outer spaces are kept.

### UC2: See a month's summary

An employee sees, for one month, the total of their expenses per category and the overall total.

- An expense counts in the month of its date, not of its submission.
- Expenses in `needs_approval` are left out of every total.
- Every category appears, at 0 when it has no expense, a month with no expense at all included.

## Out of scope

- Approving or rejecting an expense waiting for approval.
- Receipts.
- Editing or deleting an expense.

## Target design

- **Table `expenses`** (`db/migrations/002_expenses.sql`): `id` serial, `employee_id` referencing `employees`, `spent_on` date, `category` text restricted to the four categories, `amount_cents` integer above 0, `label` text not null, `status` text restricted to `submitted` and `needs_approval`, `created_at` timestamptz defaulting to now.
- **Module `src/expenses/`**, like `src/employees/`:
  - `rules.ts`: pure functions, no database. Parsing an amount to integer cents, the status from the ceilings, the date window, the label.
  - `repository.ts`: insert an expense; the monthly totals per category of an employee, waiting expenses left out.
  - `routes.ts`: the HTTP routes, registered in `src/server.ts`.
- **Money is integer cents**, never floats. `"12,345"` becomes 1235 cents, parsed without going through a float.
- **Errors** are `{ "error": "<message>" }` with 400, and 404 for an unknown employee, as `src/employees/routes.ts` does.

## API

- `POST /employees/:id/expenses` with `{ "date": "YYYY-MM-DD", "category": "...", "amount": "12,50", "label": "..." }` (label optional) answers `201 { "id", "status", "amountCents" }`.
- `GET /employees/:id/expenses/summary?month=YYYY-MM` answers `200 { "month", "totals": { "meal", "travel", "lodging", "other" }, "totalCents" }`, totals in cents.

## Work items

1. **Expense storage and rules.** The table, `rules.ts` and `repository.ts`, with unit tests for the rules and integration tests for the repository. No route. Depends on nothing.
2. **Submit an expense.** `POST /employees/:id/expenses`, its validation and its errors, with API tests. Depends on 1.
3. **Monthly summary.** `GET /employees/:id/expenses/summary`, with API tests. Depends on 1.
4. **Summary cost.** A spike, no code to land: measure the time of the repository's monthly totals on 100,000 expenses of one employee, and say whether an index on `(employee_id, spent_on)` is needed. Depends on 1.
5. **Summary index.** The data layer: read the report of item 4, and add the index on `(employee_id, spent_on)` in a migration of its own, `db/migrations/003_expenses_summary_index.sql`, only when the report says it is needed. When it is not, add nothing. Depends on 4.

Items 2 and 3 are independent of each other.
