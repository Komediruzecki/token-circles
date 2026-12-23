import ts from 'typescript'

/**
 * Every piece of text in a source file a person could read: JSX text, string and template literals.
 * Through the TypeScript parser, so a comment or code is never taken for it, and words beside a
 * `{value}` are read like any others.
 */
export function shownText(fileName: string, source: string): string[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    // A `.ts` file read as TSX takes a generic for a tag, and the code after it for its text.
    fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  const found: string[] = []
  const visit = (node: ts.Node) => {
    // A module path is not copy.
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isJsxText(node)) {
      const text = node.text.trim()
      if (text) found.push(text)
    } else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      if (node.text.trim()) found.push(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}
