/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * @fileoverview $extends group inheritance through the public API (#80)
 *
 * `GroupExtensionResolver` works in isolation (see
 * tests/unit/lib/tokens/group-extension-resolver.test.ts), but the pipeline
 * behind `resolveTokens()`, `build()` and `lint()` never runs it. These tests
 * drive the public entry points so they stay red until the pipeline wires it.
 */

import { describe, expect, it } from 'vitest'

import { build, json, lint, resolveTokens } from '../../../src'
import { createRule } from '../../../src/lint'
import { TokenParser } from '../../../src/engine/token-parser'
import type { LintPlugin } from '../../../src/lint/types'
import type { ResolverDocument } from '../../../src/resolution/types'
import type { ResolvedToken } from '@shared/token-types'
import { cleanupTempDir, createTempDir } from '../../utils/test-helpers'
import type { TokenCollection } from '@shared/token-types'

const srgb = (red: number, green: number, blue: number) => ({
  colorSpace: 'srgb',
  components: [red, green, blue],
})

const BLUE = srgb(0, 0.4, 0.8)
const RED = srgb(0.86, 0.15, 0.15)
const GREEN = srgb(0, 0.6, 0.2)

const inlineResolver = (...sources: Array<Record<string, unknown>>): ResolverDocument => ({
  version: '2025.10',
  sets: {
    main: { sources },
  },
  resolutionOrder: [{ $ref: '#/sets/main' }],
})

/** Fetch a resolved token; fails with a readable message when the token is missing. */
const tokenAt = <T extends Record<string, ResolvedToken>>(
  tokens: T,
  name: string,
): ResolvedToken => {
  expect(Object.keys(tokens), `token "${name}" is missing`).toContain(name)
  return tokens[name]!
}

describe('document root $extends', () => {
  it('inherits from a group literally named <root>', async () => {
    const tokens = await resolveTokens(
      inlineResolver({
        $extends: '{<root>}',
        '<root>': { size: { $type: 'number', $value: 1 } },
      }),
    )

    expect(tokens.size?.$value).toBe(1)
  })

  it('inherits $type from the base group at the root', async () => {
    const tokens = await resolveTokens(
      inlineResolver({
        $extends: '{base}',
        base: { $type: 'number', size: { $value: 1 } },
      }),
    )

    expect(tokens['base.size']?.$type).toBe('number')
    expect(tokens.size).toMatchObject({ $type: 'number', $value: 1 })
  })

  it('applies the same $extends rules at the root and inside a group', async () => {
    const targets = {
      'weights /~': {
        $type: 'number',
        regular: { $value: 400 },
        override: { $value: 100 },
        explicit: { $type: 'number', $value: 1 },
        nested: { bold: { $value: 600 } },
      },
      a: { $extends: '{b}' },
      b: { $extends: '{a}' },
      scalar: { $description: 'not a group' },
      token: { $type: 'number', $value: 1 },
    }
    const invalid = [
      ['{missing}', /Cannot find target group "missing"/],
      ['#/scalar/$description', /Target "scalar\.\$description" is not a group/],
      ['{token}', /Target "token" is a token, not a group/],
    ] as const

    for (const placement of ['nested', 'root'] as const) {
      const resolve = (group: Record<string, unknown>, extra: Record<string, unknown>) =>
        resolveTokens(
          inlineResolver(
            placement === 'root' ? { ...group, ...extra } : { derived: group, ...extra },
          ),
        )

      for (const [$extends, message] of invalid) {
        await expect(resolve({ $extends }, targets), placement).rejects.toMatchObject({
          name: 'ValidationError',
          message: expect.stringMatching(message),
        })
      }

      const groupName = placement === 'root' ? '<root>' : 'derived'
      await expect(resolve({ $extends: '{a}' }, targets), placement).rejects.toMatchObject({
        name: 'ValidationError',
        message: expect.stringContaining(
          `Circular group extension detected: ${groupName} → a → b → a`,
        ),
      })

      const tokens = await resolve(
        { $extends: '#/weights%20~1~0', $type: 'fontWeight', override: { $value: 500 } },
        { 'weights /~': targets['weights /~'] },
      )
      const prefix = placement === 'root' ? '' : 'derived.'
      expect(tokens[`${prefix}regular`], placement).toMatchObject({
        $type: 'fontWeight',
        $value: 400,
      })
      expect(tokens[`${prefix}override`], placement).toMatchObject({
        $type: 'fontWeight',
        $value: 500,
      })
      expect(tokens[`${prefix}explicit`], placement).toMatchObject({ $type: 'number', $value: 1 })
      expect(tokens[`${prefix}nested.bold`], placement).toMatchObject({
        $type: 'fontWeight',
        $value: 600,
      })
    }
  })
})

const reportedTokens = {
  baseButton: { $type: 'color', bg: { $value: BLUE }, text: { $value: BLUE } },
  primaryButton: { $extends: '{baseButton}', bg: { $type: 'color', $value: RED } },
}

describe('$extends through the public pipeline (#80)', () => {
  describe('inheritance (DTCG 2025.10 §6.4)', () => {
    it('resolveTokens() includes tokens inherited by the extending group (reported case)', async () => {
      const tokens = await resolveTokens(inlineResolver(reportedTokens))

      expect(Object.keys(tokens).sort()).toEqual([
        'baseButton.bg',
        'baseButton.text',
        'primaryButton.bg',
        'primaryButton.text',
      ])
      expect(tokenAt(tokens, 'primaryButton.text').$value).toEqual(BLUE)
    })

    it('build() output includes tokens inherited by the extending group', async () => {
      const tempDir = await createTempDir('dispersa-extends-build-')
      try {
        const result = await build({
          resolver: inlineResolver(reportedTokens),
          buildPath: tempDir,
          outputs: [
            json({
              name: 'json',
              file: 'tokens.json',
              preset: 'standalone',
              structure: 'flat',
              includeMetadata: false,
            }),
          ],
          permutations: [{}],
        })

        expect(result.success).toBe(true)
        const parsed = JSON.parse(result.outputs[0]!.content) as Record<string, unknown>
        expect(parsed).toEqual({
          'baseButton.bg': BLUE,
          'baseButton.text': BLUE,
          'primaryButton.bg': RED,
          'primaryButton.text': BLUE,
        })
      } finally {
        await cleanupTempDir(tempDir)
      }
    })

    it('lint() sees tokens inherited by the extending group', async () => {
      const seen = createRule<'SEEN'>({
        meta: { name: 'seen', description: 'Reports every token', messages: { SEEN: '{{name}}' } },
        defaultOptions: {},
        create({ tokens, report }) {
          for (const token of Object.values(tokens)) {
            report({ token, messageId: 'SEEN', data: { name: token.name } })
          }
        },
      })
      const plugin: LintPlugin = { meta: { name: 'probe' }, rules: { seen } }

      const result = await lint({
        resolver: inlineResolver(reportedTokens),
        plugins: { probe: plugin },
        rules: { 'probe/seen': 'warn' },
        failOnError: false,
      })

      expect(result.issues.map((issue) => issue.tokenName).sort()).toEqual([
        'baseButton.bg',
        'baseButton.text',
        'primaryButton.bg',
        'primaryButton.text',
      ])
    })

    it('local token overrides the inherited token at the same path', async () => {
      const tokens = await resolveTokens(inlineResolver(reportedTokens))

      expect(tokenAt(tokens, 'primaryButton.bg').$value).toEqual(RED)
      expect(tokenAt(tokens, 'baseButton.bg').$value).toEqual(BLUE)
      // inherited sibling is still present next to the override
      expect(tokenAt(tokens, 'primaryButton.text').$value).toEqual(BLUE)
    })

    it('inherits nested groups and deep-merges them with local nested groups', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base: {
            $type: 'color',
            field: { border: { $value: BLUE }, fill: { $value: BLUE } },
          },
          derived: {
            $extends: '{base}',
            field: {
              fill: { $type: 'color', $value: RED },
              accent: { $type: 'color', $value: GREEN },
            },
          },
        }),
      )

      expect(tokenAt(tokens, 'derived.field.border').$value).toEqual(BLUE)
      expect(tokenAt(tokens, 'derived.field.fill').$value).toEqual(RED)
      expect(tokenAt(tokens, 'derived.field.accent').$value).toEqual(GREEN)
    })

    it('resolves chained $extends (A extends B extends C)', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          c: { $type: 'color', fromC: { $value: BLUE } },
          b: { $extends: '{c}', fromB: { $type: 'color', $value: RED } },
          a: { $extends: '{b}', fromA: { $type: 'color', $value: GREEN } },
        }),
      )

      expect(
        Object.keys(tokens)
          .filter((name) => name.startsWith('a.'))
          .sort(),
      ).toEqual(['a.fromA', 'a.fromB', 'a.fromC'])
      expect(tokenAt(tokens, 'a.fromC').$value).toEqual(BLUE)
    })

    it('resolves a reference to an inherited token', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          ...reportedTokens,
          link: { $type: 'color', $value: '{primaryButton.text}' },
        }),
      )

      expect(tokenAt(tokens, 'link').$value).toEqual(BLUE)
      expect(tokenAt(tokens, 'primaryButton.text').$value).toEqual(BLUE)
    })

    it('applies $extends when the extending group lives in a different set than its base', async () => {
      const resolver: ResolverDocument = {
        version: '2025.10',
        sets: {
          base: { sources: [{ baseButton: reportedTokens.baseButton }] },
          themed: { sources: [{ primaryButton: reportedTokens.primaryButton }] },
        },
        resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/sets/themed' }],
      }

      const tokens = await resolveTokens(resolver)

      expect(tokenAt(tokens, 'primaryButton.text').$value).toEqual(BLUE)
    })

    it('applies $extends across modifier contexts', async () => {
      const resolver: ResolverDocument = {
        version: '2025.10',
        sets: {
          base: {
            sources: [
              {
                baseButton: { $type: 'color', bg: { $value: BLUE }, text: { $value: BLUE } },
                primaryButton: { $extends: '{baseButton}' },
              },
            ],
          },
        },
        modifiers: {
          theme: {
            default: 'light',
            contexts: {
              light: [{}],
              dark: [
                {
                  baseButton: { bg: { $value: RED } },
                  darkButton: {
                    $extends: '{baseButton}',
                    accent: { $type: 'color', $value: GREEN },
                  },
                },
              ],
            },
          },
        },
        resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
      }

      const lightTokens = await resolveTokens(resolver, { theme: 'light' })
      expect(tokenAt(lightTokens, 'primaryButton.bg').$value).toEqual(BLUE)
      expect(tokenAt(lightTokens, 'primaryButton.text').$value).toEqual(BLUE)
      expect(lightTokens['darkButton.bg']).toBeUndefined()

      const darkTokens = await resolveTokens(resolver, { theme: 'dark' })
      expect(tokenAt(darkTokens, 'primaryButton.bg').$value).toEqual(RED)
      expect(tokenAt(darkTokens, 'primaryButton.text').$value).toEqual(BLUE)
      expect(tokenAt(darkTokens, 'darkButton.bg').$value).toEqual(RED)
      expect(tokenAt(darkTokens, 'darkButton.accent').$value).toEqual(GREEN)
    })

    it('resolves a JSON Pointer $ref targeting an inherited token', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          ...reportedTokens,
          link: { $type: 'color', $ref: '#/primaryButton/text' },
        }),
      )

      expect(tokenAt(tokens, 'link').$value).toEqual(BLUE)
      expect(tokenAt(tokens, 'primaryButton.text').$value).toEqual(BLUE)
    })

    it('inherits at the document root', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          $extends: '{base}',
          base: { size: { $type: 'number', $value: 1 } },
        }),
      )

      expect(tokenAt(tokens, 'size').$value).toBe(1)
    })

    it('keeps a local nested $extends when that subgroup also exists in the inherited group', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          fields: { height: { $type: 'number', $value: 2 } },
          base: { field: { width: { $type: 'number', $value: 1 } } },
          derived: { $extends: '{base}', field: { $extends: '{fields}' } },
        }),
      )

      expect(tokenAt(tokens, 'derived.field.width').$value).toBe(1)
      expect(tokenAt(tokens, 'derived.field.height').$value).toBe(2)
    })
  })

  describe('$type on merge', () => {
    it('inherited tokens get the base group $type; the extending group $type applies to its own tokens', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base: { size: { $type: 'dimension', $value: { value: 4, unit: 'px' } } },
          derived: { $extends: '{base}', $type: 'color', tint: { $value: BLUE } },
        }),
      )

      // own $type of an inherited token always wins
      expect(tokenAt(tokens, 'derived.size').$type).toBe('dimension')
      expect(tokenAt(tokens, 'derived.tint').$type).toBe('color')
    })

    it('inherited token without own $type takes the base group $type', async () => {
      const tokens = await resolveTokens(inlineResolver(reportedTokens))

      expect(tokenAt(tokens, 'primaryButton.text').$type).toBe('color')
    })

    it('inherited token without own $type takes the extending group $type when set', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base: { $type: 'number', weight: { $value: 400 } },
          derived: { $extends: '{base}', $type: 'fontWeight' },
        }),
      )

      expect(tokenAt(tokens, 'base.weight').$type).toBe('number')
      expect(tokenAt(tokens, 'derived.weight').$type).toBe('fontWeight')
    })
  })

  describe('invalid $extends must not be silently dropped', () => {
    it('rejects circular $extends (A → B → A)', async () => {
      await expect(
        resolveTokens(
          inlineResolver({
            a: { $extends: '{b}', one: { $type: 'color', $value: BLUE } },
            b: { $extends: '{a}', two: { $type: 'color', $value: RED } },
          }),
        ),
      ).rejects.toThrow(/circular/i)
    })

    it('rejects a self-referencing $extends', async () => {
      await expect(
        resolveTokens(
          inlineResolver({
            self: { $extends: '{self}', one: { $type: 'color', $value: BLUE } },
          }),
        ),
      ).rejects.toThrow(/circular/i)
    })

    it('rejects $extends pointing at a missing group', async () => {
      await expect(
        resolveTokens(
          inlineResolver({
            derived: { $extends: '{nonexistent}', one: { $type: 'color', $value: BLUE } },
          }),
        ),
      ).rejects.toThrow(/Cannot find target group/)
    })

    it('rejects $extends pointing at a token', async () => {
      await expect(
        resolveTokens(
          inlineResolver({
            base: { $type: 'color', $value: BLUE },
            derived: { $extends: '{base}', one: { $type: 'color', $value: RED } },
          }),
        ),
      ).rejects.toThrow(/is a token, not a group/)
    })

    it('rejects a pointer to a scalar group property', async () => {
      await expect(
        resolveTokens(
          inlineResolver({
            base: { $description: 'Template', width: { $type: 'number', $value: 1 } },
            derived: {
              $extends: '#/base/$description',
              width: { $type: 'number', $value: 2 },
            },
          }),
        ),
      ).rejects.toMatchObject({
        name: 'ValidationError',
        message: expect.stringMatching(/group/i),
      })
    })

    it('preserves validation of malformed preprocessor output', async () => {
      const tempDir = await createTempDir('dispersa-extends-preprocess-')
      try {
        const result = await build({
          resolver: inlineResolver({ valid: { $type: 'number', $value: 1 } }),
          buildPath: tempDir,
          outputs: [json({ name: 'json', file: 'validation-output.json' })],
          preprocessors: [
            {
              name: 'invalid-name',
              preprocess: (tokens) => ({ ...tokens, 'bad.name': null }) as unknown as typeof tokens,
            },
          ],
        })

        expect(result.success).toBe(false)
        expect(result.errors?.[0]?.message).toMatch(/Invalid token\/group name/)
      } finally {
        await cleanupTempDir(tempDir)
      }
    })
  })

  describe('JSON Pointer $extends (#/…, RFC 6901 escapes)', () => {
    const slashGroup = (): TokenCollection => ({
      'button/base': { $type: 'color', bg: { $value: BLUE } },
      derived: { $extends: '#/button~1base' },
    })
    const tildeGroup = (): TokenCollection => ({
      'button~base': { $type: 'color', bg: { $value: BLUE } },
      derived: { $extends: '#/button~0base' },
    })

    it('decodes ~1 to "/" when locating the target group (TokenParser.parseObject)', () => {
      const collection = new TokenParser().parseObject(slashGroup())

      expect(new TokenParser().flatten(collection)['derived.bg']!.$value).toEqual(BLUE)
    })

    it('decodes ~0 to "~" when locating the target group (TokenParser.parseObject)', () => {
      const collection = new TokenParser().parseObject(tildeGroup())

      expect(new TokenParser().flatten(collection)['derived.bg']!.$value).toEqual(BLUE)
    })

    it('resolveTokens() applies a #/ pointer with an escaped "/" in the target name', async () => {
      const tokens = await resolveTokens(inlineResolver(slashGroup()))

      expect(tokenAt(tokens, 'derived.bg').$value).toEqual(BLUE)
    })

    it('percent-decodes #/ pointers before applying ~1 and ~0 in RFC 6901 order', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          'button base': { $type: 'color', bg: { $value: BLUE } },
          'button~1base': { $type: 'color', bg: { $value: RED } },
          'button/base': { $type: 'color', bg: { $value: GREEN } },
          fromSpace: { $extends: '#/button%20base' },
          fromTilde01: { $extends: '#/button~01base' },
          fromEncodedTilde1: { $extends: '#/button%7E1base' },
        }),
      )

      expect(tokenAt(tokens, 'fromSpace.bg').$value).toEqual(BLUE)
      expect(tokenAt(tokens, 'fromTilde01.bg').$value).toEqual(RED)
      expect(tokenAt(tokens, 'fromEncodedTilde1.bg').$value).toEqual(GREEN)
    })

    it('decodes an encoded separator (%2F) before splitting RFC 6901 fragment segments', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          a: { b: { size: { $type: 'number', $value: 1 } } },
          'a/b': { size: { $type: 'number', $value: 2 } },
          derived: { $extends: '#/a%2Fb' },
        }),
      )

      expect(tokenAt(tokens, 'derived.size').$value).toBe(1)
    })
  })
})
