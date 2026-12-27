/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expect, it } from 'vitest'

import type { CommentFormat } from '@outputs/metadata'
import type { ResolvedToken } from '@shared/token-types'
import {
  buildBlockComment,
  buildKotlinDeprecationAnnotation,
  buildModifierComment,
  buildSwiftDeprecationAttribute,
  buildTokenDeprecationComment,
  buildTokenDescriptionComment,
} from '@outputs/metadata'

describe('metadata utilities', () => {
  it('emits valid comment and annotation syntax for every target with arbitrary metadata text', () => {
    const cssComment = /^\/\* (?:(?!\*\/).)* \*\/$/
    const commentSyntax = {
      css: cssComment,
      tailwind: cssComment,
      js: /^\/\/ .*$/,
      jsdoc: /^\/\*\*(?: (?:(?!\*\/).)* |(?:\n \* (?:(?!\*\/).)*)+\n )\*\/$/,
      swift: /^\/\/\/ .*$/,
      kotlin: /^\/\*\* (?:(?!\/\*|\*\/).)* \*\/$/,
    } satisfies Record<CommentFormat, RegExp>
    const swiftAttribute = /^@available\(\*, deprecated, message: "(?:[^"\\]|\\["\\])*"\)$/
    const kotlinAnnotation = /^@Deprecated\(message = "(?:[^"\\$]|\\["\\$])*"\)$/
    const singleLine = /^[^\p{Cc}\u2028\u2029]*$/u
    const reasons = [
      '',
      ' \r\n\t ',
      true,
      false,
      undefined,
      'Use /* new */ token.',
      'overlap /*/ and */*',
      'quotes " and backslash \\ and Swift \\(value) and Kotlin $value ${value}',
      'a\rb\nc\r\nd\u2028e\u2029f\u0000g\u000Ch\u007Fi',
    ]

    for (const reason of reasons) {
      const deprecated = reason !== undefined && reason !== false
      const description = typeof reason === 'string' ? reason : undefined
      const token: ResolvedToken = {
        $value: 4,
        originalValue: 4,
        name: 'legacy.size',
        path: ['legacy', 'size'],
        $deprecated: reason,
        $description: description,
      }
      const label = JSON.stringify(reason)

      const check = (
        marker: string | undefined,
        syntax: RegExp,
        kind: string,
        multiline = false,
      ) => {
        expect.soft(marker, `${kind}, reason ${label}`).toMatch(syntax)
        if (!multiline) expect.soft(marker, `${kind}, reason ${label}`).toMatch(singleLine)
      }

      for (const format of Object.keys(commentSyntax) as CommentFormat[]) {
        const deprecationComment = buildTokenDeprecationComment(token, format)
        if (deprecated) {
          check(
            deprecationComment,
            commentSyntax[format],
            `${format} deprecation comment`,
            format === 'jsdoc',
          )
        } else {
          expect.soft(deprecationComment).toBeUndefined()
        }

        const descriptionComment = buildTokenDescriptionComment(token, format)
        if (description) {
          check(
            descriptionComment,
            commentSyntax[format],
            `${format} description comment`,
            format === 'jsdoc',
          )
        } else {
          expect.soft(descriptionComment).toBeUndefined()
        }
      }

      const kotlin = buildKotlinDeprecationAnnotation(token)
      const swift = buildSwiftDeprecationAttribute(token)
      if (deprecated) {
        check(kotlin, kotlinAnnotation, 'Kotlin annotation')
        if (typeof reason === 'string' && reason.trim() !== '') {
          check(swift, swiftAttribute, 'Swift attribute')
        } else {
          expect.soft(swift).toBe('@available(*, deprecated)')
        }
      } else {
        expect.soft(kotlin).toBeUndefined()
        expect.soft(swift).toBeUndefined()
      }
    }
  })

  describe('buildTokenDescriptionComment', () => {
    it('returns undefined when token has no description', () => {
      const token = { $value: 'red', name: 'color.primary' } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'css')).toBeUndefined()
      expect(buildTokenDescriptionComment(token, 'js')).toBeUndefined()
      expect(buildTokenDescriptionComment(token, 'swift')).toBeUndefined()
      expect(buildTokenDescriptionComment(token, 'kotlin')).toBeUndefined()
    })

    it('returns CSS comment format', () => {
      const token = {
        $value: 'red',
        $description: 'Primary color',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'css')).toBe('/* Primary color */')
      expect(buildTokenDescriptionComment(token, 'tailwind')).toBe('/* Primary color */')
    })

    it('returns JS comment format', () => {
      const token = {
        $value: 'red',
        $description: 'Primary color',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'js')).toBe('// Primary color')
    })

    it('returns Swift doc comment format', () => {
      const token = {
        $value: 'red',
        $description: 'Primary color',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'swift')).toBe('/// Primary color')
    })

    it('returns Kotlin KDoc comment format', () => {
      const token = {
        $value: 'red',
        $description: 'Primary color',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'kotlin')).toBe('/** Primary color */')
    })

    it('sanitizes multi-line descriptions', () => {
      const token = {
        $value: 'red',
        $description: 'Primary\ncolor',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'js')).toBe('// Primary color')
    })

    it('sanitizes carriage returns and Unicode line separators in descriptions', () => {
      const token = {
        $value: 'red',
        $description: 'Line 1\rLine 2\u2028Line 3\u2029Line 4',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'js')).toBe('// Line 1 Line 2 Line 3 Line 4')
    })

    it('escapes CSS comment terminators', () => {
      const token = {
        $value: 'red',
        $description: 'Test */ end',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDescriptionComment(token, 'css')).toBe('/* Test *\\/ end */')
    })
  })

  describe('buildTokenDeprecationComment', () => {
    it('returns undefined when token is not deprecated', () => {
      const token = { $value: 'red', name: 'color.primary' } as unknown as ResolvedToken
      expect(buildTokenDeprecationComment(token, 'css')).toBeUndefined()
      expect(buildTokenDeprecationComment(token, 'js')).toBeUndefined()
    })

    it('returns DEPRECATED for boolean deprecation', () => {
      const token = {
        $value: 'red',
        $deprecated: true,
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDeprecationComment(token, 'css')).toBe('/* DEPRECATED */')
      expect(buildTokenDeprecationComment(token, 'js')).toBe('// DEPRECATED')
      expect(buildTokenDeprecationComment(token, 'tailwind')).toBe('/* DEPRECATED */')
    })

    it('returns DEPRECATED: message for string deprecation', () => {
      const token = {
        $value: 'red',
        $deprecated: 'Use color.primary instead',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDeprecationComment(token, 'css')).toBe(
        '/* DEPRECATED: Use color.primary instead */',
      )
      expect(buildTokenDeprecationComment(token, 'js')).toBe(
        '// DEPRECATED: Use color.primary instead',
      )
      expect(buildTokenDeprecationComment(token, 'tailwind')).toBe(
        '/* DEPRECATED: Use color.primary instead */',
      )
      expect(buildTokenDeprecationComment(token, 'swift')).toBe(
        '/// DEPRECATED: Use color.primary instead',
      )
      expect(buildTokenDeprecationComment(token, 'kotlin')).toBe(
        '/** DEPRECATED: Use color.primary instead */',
      )
    })

    it('handles false deprecation as not deprecated', () => {
      const token = {
        $value: 'red',
        $deprecated: false,
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDeprecationComment(token, 'css')).toBeUndefined()
    })

    it('sanitizes comment terminators and newlines in deprecation comments', () => {
      const token = {
        $value: 'red',
        $deprecated: 'Use /* new */ token.\nSee guide.',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildTokenDeprecationComment(token, 'css')).toBe(
        '/* DEPRECATED: Use /* new *\\/ token. See guide. */',
      )
      expect(buildTokenDeprecationComment(token, 'tailwind')).toBe(
        '/* DEPRECATED: Use /* new *\\/ token. See guide. */',
      )
      expect(buildTokenDeprecationComment(token, 'js')).toBe(
        '// DEPRECATED: Use /* new */ token. See guide.',
      )
      expect(buildTokenDeprecationComment(token, 'swift')).toBe(
        '/// DEPRECATED: Use /* new */ token. See guide.',
      )
      expect(buildTokenDeprecationComment(token, 'kotlin')).toBe(
        '/** DEPRECATED: Use / * new * / token. See guide. */',
      )
    })
  })

  describe('buildBlockComment', () => {
    it('returns key only when no description', () => {
      expect(buildBlockComment('Set: colors')).toBe('/* Set: colors */')
    })

    it('includes description when provided', () => {
      expect(buildBlockComment('Set: colors', 'Color palette')).toBe(
        '/* Set: colors */\n/* Color palette */',
      )
    })

    it('escapes */ in the description so the comment cannot be closed early', () => {
      expect(buildBlockComment('Set: colors', 'Glob: src/**/*.tokens.json')).toBe(
        '/* Set: colors */\n/* Glob: src/**\\/*.tokens.json */',
      )
    })
  })

  describe('buildModifierComment', () => {
    it('returns modifier context format', () => {
      expect(buildModifierComment('theme', 'dark')).toBe('/* Modifier: theme=dark */')
    })
  })

  describe('buildSwiftDeprecationAttribute', () => {
    it('returns undefined when not deprecated', () => {
      const token = { $value: 'red', name: 'color.primary' } as unknown as ResolvedToken
      expect(buildSwiftDeprecationAttribute(token)).toBeUndefined()
    })

    it('returns @available for boolean deprecation', () => {
      const token = {
        $value: 'red',
        $deprecated: true,
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildSwiftDeprecationAttribute(token)).toBe('@available(*, deprecated)')
    })

    it('returns @available with message for string deprecation', () => {
      const token = {
        $value: 'red',
        $deprecated: 'Use color.primary instead',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildSwiftDeprecationAttribute(token)).toBe(
        '@available(*, deprecated, message: "Use color.primary instead")',
      )
    })

    it('escapes quotes, backslashes, and newlines in Swift message literal', () => {
      const token = {
        $value: 'red',
        $deprecated: 'Use "semantic" (\\(foo))\ninstead',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildSwiftDeprecationAttribute(token)).toBe(
        String.raw`@available(*, deprecated, message: "Use \"semantic\" (\\(foo)) instead")`,
      )
    })
  })

  describe('buildKotlinDeprecationAnnotation', () => {
    it('returns undefined when not deprecated', () => {
      const token = { $value: 'red', name: 'color.primary' } as unknown as ResolvedToken
      expect(buildKotlinDeprecationAnnotation(token)).toBeUndefined()
    })

    it('supplies the required message for boolean deprecation', () => {
      const token = {
        $value: 'red',
        $deprecated: true,
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildKotlinDeprecationAnnotation(token)).toBe('@Deprecated(message = "")')
    })

    it('returns @Deprecated with message for string deprecation', () => {
      const token = {
        $value: 'red',
        $deprecated: 'Use color.primary instead',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildKotlinDeprecationAnnotation(token)).toBe(
        '@Deprecated(message = "Use color.primary instead")',
      )
    })

    it('escapes quotes, backslashes, dollar signs, and newlines in Kotlin message literal', () => {
      const token = {
        $value: 'red',
        $deprecated: 'Use "semantic" \\ $value\ninstead',
        name: 'color.primary',
      } as unknown as ResolvedToken
      expect(buildKotlinDeprecationAnnotation(token)).toBe(
        String.raw`@Deprecated(message = "Use \"semantic\" \\ \$value instead")`,
      )
    })
  })
})
