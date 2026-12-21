import { connect } from './db.ts'
import { migrate } from './migrate.ts'
import { createServer } from './server.ts'

const db = connect()
await migrate(db)
const port = Number(process.env.PORT ?? 3000)
createServer(db).listen(port, () => console.log(`listening on :${port}`))
