// The texts a component writes instead of reading them from the catalogues.
import {
  type JsxText,
  type Node,
  type NoSubstitutionTemplateLiteral,
  type SourceFile,
  type StringLiteral,
  SyntaxKind,
  type TemplateExpression,
} from 'typescript/unstable/ast'
import {
  isBinaryExpression,
  isCallExpression,
  isConditionalExpression,
  isIdentifier,
  isJsxAttribute,
  isJsxExpression,
  isJsxText,
  isNewExpression,
  isNoSubstitutionTemplateLiteral,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isStringLiteral,
  isTemplateExpression,
} from 'typescript/unstable/ast/is'
import { createVirtualFileSystem } from 'typescript/unstable/fs'
import { API } from 'typescript/unstable/sync'

export type Sources = Record<string, string>

export const read = (path: string) =>
  path.startsWith('src/') && /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && !path.endsWith('.gen.ts')

const ROOT = '/viewer-texts'
const LETTER = /\p{L}/u
const WORDS = /\p{L} +\p{L}/u
const ATTRIBUTES = new Set(['aria-label', 'title', 'placeholder', 'label', 'description', 'alt', 'children'])
const CLASS_ATTRIBUTES = new Set(['className', 'class'])
const FILE_NAME = /^[\w.-]+\.[a-z]+$/
const CLASS = /^[\w!:/.[\]%#&>*@()-]+$/
const UTILITIES = new Set([
  'absolute',
  'block',
  'border',
  'capitalize',
  'contents',
  'fixed',
  'flex',
  'grid',
  'grow',
  'hidden',
  'inline',
  'invisible',
  'italic',
  'lowercase',
  'outline',
  'relative',
  'ring',
  'rounded',
  'shadow',
  'shrink',
  'static',
  'sticky',
  'transition',
  'truncate',
  'underline',
  'uppercase',
])
const EITHER = new Set<SyntaxKind>([SyntaxKind.BarBarToken, SyntaxKind.QuestionQuestionToken, SyntaxKind.PlusToken])
const EQUALITY = new Set<SyntaxKind>([
  SyntaxKind.EqualsEqualsEqualsToken,
  SyntaxKind.ExclamationEqualsEqualsToken,
  SyntaxKind.EqualsEqualsToken,
  SyntaxKind.ExclamationEqualsToken,
])
const SPACED = /^src\/(run\/|components\/|format\.ts$)/
const MOVE = 'write it in the catalogue of each language, and read it with t()'

type Literal = StringLiteral | NoSubstitutionTemplateLiteral | TemplateExpression | JsxText

const translates = (node: Node) => {
  if (!isCallExpression(node)) {
    return false
  }
  const callee = node.expression
  return (
    (isIdentifier(callee) && callee.text === 't') || (isPropertyAccessExpression(callee) && callee.name.text === 't')
  )
}

const isLiteral = (node: Node) =>
  isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node) || isTemplateExpression(node)

function literalsOf(node: Node | undefined): Literal[] {
  if (node === undefined) {
    return []
  }
  if (isLiteral(node)) {
    return [node]
  }
  if (isJsxExpression(node) || isParenthesizedExpression(node)) {
    return literalsOf(node.expression)
  }
  if (isConditionalExpression(node)) {
    return [...literalsOf(node.whenTrue), ...literalsOf(node.whenFalse)]
  }
  if (isBinaryExpression(node)) {
    const operator = node.operatorToken.kind
    return [
      ...(EITHER.has(operator) ? literalsOf(node.left) : []),
      ...(EITHER.has(operator) || operator === SyntaxKind.AmpersandAmpersandToken ? literalsOf(node.right) : []),
    ]
  }
  return []
}

const textOf = (literal: Literal) =>
  isTemplateExpression(literal)
    ? [literal.head.text, ...literal.templateSpans.map((span) => span.literal.text)].join('{}')
    : literal.text

type Finding = { node: Literal; what: string }

const isText = (text: string) => LETTER.test(text) && !FILE_NAME.test(text.trim())

const isClassList = (text: string) =>
  text
    .trim()
    .split(/\s+/)
    .every((word) => (/[-:/[\d]/.test(word) ? CLASS.test(word) : UTILITIES.has(word)))

const isId = (node: Node) => {
  const parent = node.parent
  return (
    parent.kind === SyntaxKind.LiteralType ||
    parent.kind === SyntaxKind.CaseClause ||
    parent.kind === SyntaxKind.ElementAccessExpression ||
    (isPropertyAssignment(parent) && parent.name === node) ||
    (isBinaryExpression(parent) && EQUALITY.has(parent.operatorToken.kind))
  )
}

const lettered = (nodes: Literal[]) => nodes.filter((node) => isText(textOf(node)))

function jsxTexts(node: Node): Finding[] {
  if (isJsxText(node)) {
    return !node.containsOnlyTriviaWhiteSpaces && isText(node.text) ? [{ node, what: 'the JSX text' }] : []
  }
  const parent = node.parent?.kind
  const child = isJsxExpression(node) && (parent === SyntaxKind.JsxElement || parent === SyntaxKind.JsxFragment)
  return child ? lettered(literalsOf(node)).map((literal) => ({ node: literal, what: 'the JSX text' })) : []
}

function attributeTexts(node: Node, file: SourceFile): Finding[] {
  if (!isJsxAttribute(node)) {
    return []
  }
  const name = node.name.getText(file)
  return ATTRIBUTES.has(name)
    ? lettered(literalsOf(node.initializer)).map((literal) => ({ node: literal, what: `the \`${name}\`` }))
    : []
}

function spacedStrings(node: Node, path: string): Finding[] {
  return SPACED.test(path) && isLiteral(node) && WORDS.test(textOf(node)) && !isClassList(textOf(node)) && !isId(node)
    ? [{ node, what: 'the string' }]
    : []
}

const skipped = (node: Node, file: SourceFile) =>
  translates(node) ||
  (isNewExpression(node) && isIdentifier(node.expression) && node.expression.text === 'Error') ||
  node.kind === SyntaxKind.ImportDeclaration ||
  node.kind === SyntaxKind.ExportDeclaration ||
  (isJsxAttribute(node) && CLASS_ATTRIBUTES.has(node.name.getText(file)))

const writtenTexts = (file: SourceFile, path: string) => {
  const found = new Map<number, string>()
  function visit(node: Node): void {
    if (skipped(node, file)) {
      return
    }
    for (const { node: text, what } of [
      ...jsxTexts(node),
      ...attributeTexts(node, file),
      ...spacedStrings(node, path),
    ]) {
      const start = text.getStart(file)
      const line = file.getLineAndCharacterOfPosition(start).line + 1
      found.set(
        start,
        found.get(start) ?? `${path}:${line}: ${what} "${textOf(text).trim()}" is written in the component: ${MOVE}`,
      )
    }
    node.forEachChild(visit)
  }
  visit(file)
  return [...found.values()]
}

export const writtenProblems = (sources: Sources) => {
  const paths = Object.keys(sources).filter(read).sort()
  const files = Object.fromEntries(
    Object.entries(sources)
      .filter(([path]) => read(path))
      .map(([path, text]) => [`${ROOT}/${path}`, text]),
  )
  const config = { compilerOptions: { jsx: 'preserve', noLib: true, noResolve: true, types: [] }, files: paths }
  const api = new API({
    cwd: ROOT,
    fs: createVirtualFileSystem({ ...files, [`${ROOT}/tsconfig.json`]: JSON.stringify(config) }),
  })
  try {
    const [project] = api.updateSnapshot({ openProjects: [`${ROOT}/tsconfig.json`] }).getProjects()
    return paths.flatMap((path) => {
      const file = project?.program.getSourceFile(`${ROOT}/${path}`)
      if (file === undefined) {
        throw new Error(`TypeScript did not load ${path}, which its project lists`)
      }
      return writtenTexts(file, path)
    })
  } finally {
    api.close()
  }
}
