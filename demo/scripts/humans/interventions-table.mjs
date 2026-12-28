// Prints the use case × step table of an HTML export of the human interventions, `bernard interventions export
// --format html`: one line per use case, one column per step, then the unknown step. Fails when the page holds no table.
import { readFileSync } from 'node:fs'

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }

const [file] = process.argv.slice(2)
const html = readFileSync(file, 'utf8')
const table = /<table>(.*?)<\/table>/s.exec(html)?.[1]
if (table === undefined) {
  const empty = /<p>(No use case[^<]*)<\/p>/.exec(html)?.[1]
  console.error(`✗ the HTML holds no use case × step table${empty === undefined ? '' : `: ${empty}`}`)
  process.exit(1)
}
const text = (cell) => cell.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity])
const rows = [...table.matchAll(/<tr>(.*?)<\/tr>/gs)].map(([, row]) =>
  [...row.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)].map(([, cell]) => text(cell)),
)
const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => (row[column] ?? '').length)))
for (const row of rows) {
  console.log(
    row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]) : cell.padStart(widths[column]))).join('  '),
  )
}
