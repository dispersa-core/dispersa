import ts from 'typescript'
import { expect, it } from 'vitest'

import { renderTypes } from '../../../../src'

it('preserves the line breaks of a valid JSDoc example in generated declarations', () => {
  const example = '// First obtain the token\nconst size = 4'
  const output = renderTypes(
    {
      'legacy.size': {
        name: 'legacy.size',
        path: ['legacy', 'size'],
        $type: 'number',
        $value: 4,
        originalValue: 4,
        $description: `Size.\n@example\n${example}`,
      },
    },
    { includeValues: true },
  )
  const source = ts.createSourceFile('tokens.d.ts', output, ts.ScriptTarget.ESNext, true)
  const examples: (string | undefined)[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isPropertySignature(node)) {
      for (const tag of ts.getJSDocTags(node)) {
        if (tag.tagName.text === 'example') examples.push(ts.getTextOfJSDocComment(tag.comment))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  expect(examples).toEqual([example, example])
})
