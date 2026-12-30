/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * @fileoverview Group-level `$deprecated` propagation through the public API
 *
 * DTCG 2025.10 §6.3.1: a group's `$deprecated` "extends to all child tokens within the group
 * unless explicitly overridden" (`false` = "NOT deprecated (may override parent group
 * defaults)"). §6.4.3: `$extends` inherits "all tokens and properties" of the target group.
 */

import prettier from 'prettier'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import {
  android,
  build,
  css,
  ios,
  js,
  json,
  lint,
  renderTypes,
  resolveTokens,
  tailwind,
} from '../../../src'
import { recommendedConfig } from '../../../src/lint'
import type { OutputConfig } from '@outputs/types'
import type { ResolverDocument } from '../../../src/resolution/types'
import type { ResolvedToken } from '@shared/token-types'
import { cleanupTempDir, createTempDir } from '../../utils/test-helpers'

const BLUE = { colorSpace: 'srgb', components: [0, 0.4, 0.8] }
const RED = { colorSpace: 'srgb', components: [0.86, 0.15, 0.15] }
const GREEN = { colorSpace: 'srgb', components: [0, 0.6, 0.2] }

const inlineResolver = (...sources: Array<Record<string, unknown>>): ResolverDocument => ({
  version: '2025.10',
  sets: { main: { sources } },
  resolutionOrder: [{ $ref: '#/sets/main' }],
})

/** One set per entry, applied in order (later sets override earlier ones). */
const multiSetResolver = (...sets: Array<Record<string, unknown>>): ResolverDocument => ({
  version: '2025.10',
  sets: Object.fromEntries(sets.map((source, i) => [`set${i}`, { sources: [source] }])),
  resolutionOrder: sets.map((_, i) => ({ $ref: `#/sets/set${i}` })),
})

const tokenAt = (tokens: Record<string, ResolvedToken>, name: string): ResolvedToken => {
  expect(Object.keys(tokens), `token "${name}" is missing`).toContain(name)
  return tokens[name]!
}

/** DTCG: `false`/absent both mean "not deprecated". */
const isDeprecated = (token: ResolvedToken): boolean =>
  token.$deprecated != null && token.$deprecated !== false

function expectParseableScript(file: string, content: string) {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.ESNext)
  const { parseDiagnostics } = source as ts.SourceFile & {
    parseDiagnostics: readonly ts.Diagnostic[]
  }
  expect(
    parseDiagnostics.map((d) => d.messageText),
    file,
  ).toEqual([])
}

function expectAttachedMarkers(
  file: string,
  content: string,
  declaration: string,
  markers: string[],
) {
  const lines = content.split('\n')
  const index = lines.findIndex((line) => line.trimStart().startsWith(declaration))
  expect(index, `${file}: missing ${declaration}`).toBeGreaterThanOrEqual(0)
  const indent = lines[index]!.match(/^\s*/)?.[0] ?? ''
  expect(
    lines.slice(index - markers.length, index),
    `${file}: markers above ${declaration}`,
  ).toEqual(markers.map((marker) => indent + marker))
  expect(
    lines[index - markers.length - 1]?.trimStart() ?? '',
    `${file}: unexpected extra marker`,
  ).not.toMatch(/^(?:\/\*|\/\/|@available\(|@Deprecated\b)/)
}

describe('group $deprecated propagation (#83, DTCG 2025.10 §6.3.1)', () => {
  describe('document root / top-level group', () => {
    it.each([true, 'Use semantic', false])(
      'inherits document-root $deprecated: %j',
      async ($deprecated) => {
        const tokens = await resolveTokens(
          inlineResolver({
            $deprecated,
            brand: { $type: 'color', $value: BLUE },
            nested: { $type: 'color', accent: { $value: RED } },
          }),
        )

        expect(tokenAt(tokens, 'brand').$deprecated).toBe($deprecated)
        expect(tokenAt(tokens, 'nested.accent').$deprecated).toBe($deprecated)
      },
    )

    it('honors group and token deprecation overrides below the document root', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          $deprecated: 'root reason',
          $type: 'color',
          inherited: { $type: 'color', $value: BLUE },
          nested: {
            $type: 'color',
            $deprecated: 'group reason',
            inherited: { $value: RED },
            renewed: { $value: GREEN, $deprecated: false },
          },
          renewed: { $type: 'color', $value: GREEN, $deprecated: false },
          active: { $type: 'color', $deprecated: false, leaf: { $value: BLUE } },
        }),
      )

      expect(tokenAt(tokens, 'inherited').$deprecated).toBe('root reason')
      expect(tokenAt(tokens, 'nested.inherited').$deprecated).toBe('group reason')
      expect(tokenAt(tokens, 'nested.renewed').$deprecated).toBe(false)
      expect(tokenAt(tokens, 'renewed').$deprecated).toBe(false)
      expect(isDeprecated(tokenAt(tokens, 'active.leaf'))).toBe(false)
    })

    it('applies merged document-root defaults across sources in one resolver set', async () => {
      const tokens = await resolveTokens(
        inlineResolver(
          { $type: 'number', $deprecated: true, first: { $value: 1 } },
          { $deprecated: 'merged reason', second: { $value: 2 } },
        ),
      )

      expect(tokenAt(tokens, 'first')).toMatchObject({
        $type: 'number',
        $deprecated: 'merged reason',
      })
      expect(tokenAt(tokens, 'second')).toMatchObject({
        $type: 'number',
        $deprecated: 'merged reason',
      })
    })

    it('RED: string on a top-level group reaches its child token (reported case)', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: { $type: 'color', $deprecated: 'Use semantic', brand: { $value: BLUE } },
        }),
      )

      expect(tokenAt(tokens, 'legacy.brand').$deprecated).toBe('Use semantic')
    })

    it('RED: boolean `true` on a top-level group reaches every child token', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: {
            $type: 'color',
            $deprecated: true,
            brand: { $value: BLUE },
            accent: { $value: RED },
          },
        }),
      )

      expect(tokenAt(tokens, 'legacy.brand').$deprecated).toBe(true)
      expect(tokenAt(tokens, 'legacy.accent').$deprecated).toBe(true)
    })

    it('RED: `$root` token inside a deprecated group is deprecated too', async () => {
      // §6.2: `$root` is a token of the group, so §6.3.1 "all child tokens" covers it.
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: {
            $type: 'color',
            $deprecated: 'Use semantic',
            $root: { $value: BLUE },
            brand: { $value: RED },
          },
        }),
      )

      // `$root` is stripped from the name by the pipeline
      expect(tokenAt(tokens, 'legacy').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'legacy.brand').$deprecated).toBe('Use semantic')
    })

    it('GREEN guard: tokens outside the deprecated group stay not deprecated', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: { $type: 'color', $deprecated: 'Use semantic', brand: { $value: BLUE } },
          current: { $type: 'color', brand: { $value: RED } },
          loose: { $type: 'color', $value: GREEN },
        }),
      )

      expect(isDeprecated(tokenAt(tokens, 'current.brand'))).toBe(false)
      expect(isDeprecated(tokenAt(tokens, 'loose'))).toBe(false)
    })

    it('RED: `$extends` at the document root inherits the base group `$deprecated` (like `$type`)', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          $extends: '{base}',
          base: { $type: 'color', $deprecated: 'Use semantic', brand: { $value: BLUE } },
        }),
      )

      expect(tokenAt(tokens, 'base.brand').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'brand').$deprecated).toBe('Use semantic')
    })
  })

  describe('nested groups', () => {
    it('RED: deprecated grandparent reaches a token two levels down', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: {
            $type: 'color',
            $deprecated: 'Use semantic',
            brand: { primary: { $value: BLUE } },
          },
        }),
      )

      expect(tokenAt(tokens, 'legacy.brand.primary').$deprecated).toBe('Use semantic')
    })

    it('RED: deprecated group nested inside a plain group reaches its tokens', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          color: {
            $type: 'color',
            fresh: { $value: GREEN },
            old: { $deprecated: true, deep: { brand: { $value: BLUE } } },
          },
        }),
      )

      expect(tokenAt(tokens, 'color.old.deep.brand').$deprecated).toBe(true)
      expect(isDeprecated(tokenAt(tokens, 'color.fresh'))).toBe(false)
    })
  })

  describe('chained groups and token overrides', () => {
    it('RED: an intermediate group string overrides the grandparent string', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          outer: {
            $type: 'color',
            $deprecated: 'outer reason',
            direct: { $value: BLUE },
            mid: { $deprecated: 'mid reason', leaf: { $value: RED } },
          },
        }),
      )

      expect(tokenAt(tokens, 'outer.direct').$deprecated).toBe('outer reason')
      expect(tokenAt(tokens, 'outer.mid.leaf').$deprecated).toBe('mid reason')
    })

    it('RED: a group deprecated again below an un-deprecating group wins again', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          a: {
            $type: 'color',
            $deprecated: 'a reason',
            b: { $deprecated: false, c: { $deprecated: 'c reason', leaf: { $value: BLUE } } },
          },
        }),
      )

      expect(tokenAt(tokens, 'a.b.c.leaf').$deprecated).toBe('c reason')
    })

    it('GREEN guard: intermediate `$deprecated: false` un-deprecates its tokens', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          outer: {
            $type: 'color',
            $deprecated: 'outer reason',
            mid: { $deprecated: false, leaf: { $value: RED }, deeper: { leaf: { $value: GREEN } } },
          },
        }),
      )

      // Not deprecated: `false` or absent are both valid readings of §6.3.1
      expect(isDeprecated(tokenAt(tokens, 'outer.mid.leaf'))).toBe(false)
      expect(isDeprecated(tokenAt(tokens, 'outer.mid.deeper.leaf'))).toBe(false)
    })

    it('RED: sibling of an un-deprecating group is still deprecated by the outer group', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          outer: {
            $type: 'color',
            $deprecated: 'outer reason',
            keep: { $value: BLUE },
            mid: { $deprecated: false, leaf: { $value: RED } },
          },
        }),
      )

      expect(tokenAt(tokens, 'outer.keep').$deprecated).toBe('outer reason')
      expect(isDeprecated(tokenAt(tokens, 'outer.mid.leaf'))).toBe(false)
    })

    it('GREEN guard: token-level `$deprecated: false` wins over a deprecated group', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: {
            $type: 'color',
            $deprecated: 'Use semantic',
            revived: { $deprecated: false, $value: BLUE },
          },
        }),
      )

      expect(tokenAt(tokens, 'legacy.revived').$deprecated).toBe(false)
    })

    it('GREEN guard: token-level string wins over a deprecated group', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: {
            $type: 'color',
            $deprecated: 'group reason',
            special: { $deprecated: 'token reason', $value: BLUE },
          },
        }),
      )

      expect(tokenAt(tokens, 'legacy.special').$deprecated).toBe('token reason')
    })

    it('RED: only the overriding token differs, its siblings still inherit', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          legacy: {
            $type: 'color',
            $deprecated: 'group reason',
            revived: { $deprecated: false, $value: BLUE },
            plain: { $value: RED },
          },
        }),
      )

      expect(tokenAt(tokens, 'legacy.revived').$deprecated).toBe(false)
      expect(tokenAt(tokens, 'legacy.plain').$deprecated).toBe('group reason')
    })

    it('GREEN guard: `$deprecated: false` on a group leaves its tokens not deprecated', async () => {
      const tokens = await resolveTokens(
        inlineResolver({ fresh: { $type: 'color', $deprecated: false, brand: { $value: BLUE } } }),
      )

      expect(isDeprecated(tokenAt(tokens, 'fresh.brand'))).toBe(false)
    })
  })

  describe('cross-source (group metadata and tokens from different sources)', () => {
    it('RED: tokens added to a deprecated group by a later source in the same set', async () => {
      const resolver = inlineResolver(
        { legacy: { $type: 'color', $deprecated: 'Use semantic', first: { $value: BLUE } } },
        { legacy: { second: { $type: 'color', $value: RED } } },
      )

      const tokens = await resolveTokens(resolver)

      expect(tokenAt(tokens, 'legacy.first').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'legacy.second').$deprecated).toBe('Use semantic')
    })

    it('RED: tokens added to a deprecated group by a later set', async () => {
      const tokens = await resolveTokens(
        multiSetResolver(
          { legacy: { $type: 'color', $deprecated: 'Use semantic', first: { $value: BLUE } } },
          { legacy: { second: { $type: 'color', $value: RED } } },
        ),
      )

      expect(tokenAt(tokens, 'legacy.second').$deprecated).toBe('Use semantic')
    })

    it('RED: group deprecated in a later set reaches tokens defined by an earlier set', async () => {
      const tokens = await resolveTokens(
        multiSetResolver(
          { legacy: { $type: 'color', first: { $value: BLUE } } },
          { legacy: { $deprecated: 'Now deprecated' } },
        ),
      )

      expect(tokenAt(tokens, 'legacy.first').$deprecated).toBe('Now deprecated')
    })

    it('RED: later set replaces the group reason, the new one reaches earlier tokens', async () => {
      const tokens = await resolveTokens(
        multiSetResolver(
          { legacy: { $type: 'color', $deprecated: 'old reason', first: { $value: BLUE } } },
          { legacy: { $deprecated: 'new reason' } },
        ),
      )

      expect(tokenAt(tokens, 'legacy.first').$deprecated).toBe('new reason')
    })

    it('GREEN guard: later set un-deprecates the group with `$deprecated: false`', async () => {
      const tokens = await resolveTokens(
        multiSetResolver(
          { legacy: { $type: 'color', $deprecated: 'old reason', first: { $value: BLUE } } },
          { legacy: { $deprecated: false, second: { $type: 'color', $value: RED } } },
        ),
      )

      expect(isDeprecated(tokenAt(tokens, 'legacy.first'))).toBe(false)
      expect(isDeprecated(tokenAt(tokens, 'legacy.second'))).toBe(false)
    })

    it('RED: a modifier context adds a token to a group deprecated by the base set', async () => {
      const resolver: ResolverDocument = {
        version: '2025.10',
        sets: {
          base: {
            sources: [
              { legacy: { $type: 'color', $deprecated: 'Use semantic', first: { $value: BLUE } } },
            ],
          },
        },
        modifiers: {
          theme: {
            default: 'light',
            contexts: {
              light: [{}],
              dark: [{ legacy: { themed: { $type: 'color', $value: RED } } }],
            },
          },
        },
        resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
      }

      const dark = await resolveTokens(resolver, { theme: 'dark' })
      const light = await resolveTokens(resolver, { theme: 'light' })

      expect(tokenAt(dark, 'legacy.themed').$deprecated).toBe('Use semantic')
      expect(tokenAt(dark, 'legacy.first').$deprecated).toBe('Use semantic')
      expect(tokenAt(light, 'legacy.first').$deprecated).toBe('Use semantic')
    })

    it('RED: a modifier context deprecates a group of the base set', async () => {
      const resolver: ResolverDocument = {
        version: '2025.10',
        sets: { base: { sources: [{ legacy: { $type: 'color', first: { $value: BLUE } } }] } },
        modifiers: {
          theme: {
            default: 'light',
            contexts: { light: [{}], dark: [{ legacy: { $deprecated: 'dark only' } }] },
          },
        },
        resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
      }

      const dark = await resolveTokens(resolver, { theme: 'dark' })
      const light = await resolveTokens(resolver, { theme: 'light' })

      expect(tokenAt(dark, 'legacy.first').$deprecated).toBe('dark only')
      expect(isDeprecated(tokenAt(light, 'legacy.first'))).toBe(false)
    })
  })

  describe('$extends-inherited groups (DTCG 2025.10 §6.4.3: "all tokens and properties")', () => {
    const base = {
      $type: 'color',
      $deprecated: 'Use semantic',
      brand: { $value: BLUE },
    }

    it('RED: a token inherited via $extends is deprecated, in base and in the extending group', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base,
          derived: { $extends: '{base}', extra: { $type: 'color', $value: RED } },
        }),
      )

      expect(tokenAt(tokens, 'base.brand').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'derived.brand').$deprecated).toBe('Use semantic')
    })

    it('RED: the extending group inherits the base group `$deprecated` property for its own tokens', async () => {
      // §6.4.3 "All tokens and properties from the referenced group are inherited"
      const tokens = await resolveTokens(
        inlineResolver({
          base,
          derived: { $extends: '{base}', extra: { $type: 'color', $value: RED } },
        }),
      )

      expect(tokenAt(tokens, 'derived.extra').$deprecated).toBe('Use semantic')
    })

    it('RED: a local group string overrides the inherited one for inherited and local tokens', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base,
          derived: {
            $extends: '{base}',
            $deprecated: 'derived reason',
            extra: { $type: 'color', $value: RED },
          },
        }),
      )

      expect(tokenAt(tokens, 'base.brand').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'derived.brand').$deprecated).toBe('derived reason')
      expect(tokenAt(tokens, 'derived.extra').$deprecated).toBe('derived reason')
    })

    it('RED: a local `$deprecated: false` un-deprecates the extending group only', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base,
          derived: {
            $extends: '{base}',
            $deprecated: false,
            extra: { $type: 'color', $value: RED },
          },
        }),
      )

      expect(tokenAt(tokens, 'base.brand').$deprecated).toBe('Use semantic')
      expect(isDeprecated(tokenAt(tokens, 'derived.brand'))).toBe(false)
      expect(isDeprecated(tokenAt(tokens, 'derived.extra'))).toBe(false)
    })

    it('RED: chained $extends (a → b → c) carries the deprecation down the chain', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          c: base,
          b: { $extends: '{c}', fromB: { $type: 'color', $value: RED } },
          a: { $extends: '{b}', fromA: { $type: 'color', $value: GREEN } },
        }),
      )

      expect(tokenAt(tokens, 'a.brand').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'a.fromB').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'a.fromA').$deprecated).toBe('Use semantic')
    })

    it('RED: deprecation carries over when the base group is defined in another set', async () => {
      const tokens = await resolveTokens(
        multiSetResolver(
          { base },
          { derived: { $extends: '{base}', extra: { $type: 'color', $value: RED } } },
        ),
      )

      expect(tokenAt(tokens, 'derived.brand').$deprecated).toBe('Use semantic')
      expect(tokenAt(tokens, 'derived.extra').$deprecated).toBe('Use semantic')
    })

    it('GREEN guard: a token-level override in the base is inherited as a whole (§6.4.3)', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base: { ...base, revived: { $deprecated: false, $value: GREEN } },
          derived: { $extends: '{base}' },
        }),
      )

      expect(tokenAt(tokens, 'derived.revived').$deprecated).toBe(false)
    })

    it('a copied subgroup inside an $extends target keeps its own `$deprecated` reason over the target and extending group', async () => {
      const tokens = await resolveTokens(
        inlineResolver({
          base: {
            $type: 'color',
            $deprecated: 'base reason',
            brand: { $value: BLUE },
            nested: {
              $deprecated: 'nested reason',
              accent: { $value: GREEN },
            },
          },
          derived: {
            $extends: '{base}',
            $deprecated: 'derived reason',
            extra: { $type: 'color', $value: RED },
          },
        }),
      )

      expect(tokenAt(tokens, 'base.nested.accent').$deprecated).toBe('nested reason')
      expect(tokenAt(tokens, 'derived.brand').$deprecated).toBe('derived reason')
      expect(tokenAt(tokens, 'derived.extra').$deprecated).toBe('derived reason')
      expect(tokenAt(tokens, 'derived.nested.accent').$deprecated).toBe('nested reason')
    })
  })

  describe('knock-on: no-deprecated-usage lint rule', () => {
    const lintOptions = {
      plugins: { dispersa: recommendedConfig.plugins!.dispersa! },
      rules: { 'dispersa/no-deprecated-usage': 'warn' as const },
      failOnError: false,
    }

    it('GREEN guard: reports a reference to a token-level deprecated token (rule wiring works)', async () => {
      const result = await lint({
        ...lintOptions,
        resolver: inlineResolver({
          legacy: { $type: 'color', brand: { $deprecated: 'Use semantic', $value: BLUE } },
          button: { $type: 'color', $value: '{legacy.brand}' },
        }),
      })

      expect(result.issues.map((issue) => issue.tokenName)).toEqual(['button'])
    })

    it('RED: reports a reference to a token deprecated through its group', async () => {
      const result = await lint({
        ...lintOptions,
        resolver: inlineResolver({
          legacy: { $type: 'color', $deprecated: 'Use semantic', brand: { $value: BLUE } },
          button: { $type: 'color', $value: '{legacy.brand}' },
        }),
      })

      expect(result.issues).toHaveLength(1)
      expect(result.issues[0]).toMatchObject({ tokenName: 'button' })
      expect(result.issues[0]!.message).toContain('legacy.brand')
      expect(result.issues[0]!.message).toContain('Use semantic')
    })

    it('reports a reference to a token deprecated with an empty string', async () => {
      const resolver = inlineResolver({
        legacy: { $type: 'color', $deprecated: '', brand: { $value: BLUE } },
        button: { $type: 'color', $value: '{legacy.brand}' },
      })
      const tokens = await resolveTokens(resolver)
      expect(tokenAt(tokens, 'legacy.brand').$deprecated).toBe('')

      const result = await lint({
        ...lintOptions,
        resolver,
      })

      expect(result.issues.map((issue) => issue.tokenName)).toEqual(['button'])
    })
  })

  describe('knock-on: deprecation markers in rendered outputs', () => {
    type Case = { name: string; output: (file: string) => OutputConfig; marker: string }
    const cases: Case[] = [
      {
        name: 'css',
        output: (file) => css({ name: 'out', file, preset: 'standalone' }),
        marker: '/* DEPRECATED: Use semantic */',
      },
      {
        name: 'js',
        // flat: the nested structure looks tokens up by leaf key and drops comments (separate bug)
        output: (file) => js({ name: 'out', file, preset: 'standalone', structure: 'flat' }),
        marker: 'DEPRECATED: Use semantic',
      },
      {
        name: 'tailwind',
        output: (file) => tailwind({ name: 'out', file, preset: 'standalone' }),
        marker: 'DEPRECATED: Use semantic',
      },
      {
        name: 'ios',
        output: (file) => ios({ name: 'out', file, preset: 'standalone' }),
        marker: '@available(*, deprecated, message: "Use semantic")',
      },
      {
        name: 'android',
        output: (file) =>
          android({ name: 'out', file, preset: 'standalone', packageName: 'com.example' }),
        marker: '@Deprecated(message = "Use semantic")',
      },
      {
        name: 'json (includeMetadata)',
        output: (file) =>
          json({
            name: 'out',
            file,
            preset: 'standalone',
            structure: 'flat',
            includeMetadata: true,
          }),
        marker: '"$deprecated": "Use semantic"',
      },
    ]

    const render = async (output: OutputConfig, source: Record<string, unknown>) => {
      const tempDir = await createTempDir('dispersa-group-deprecated-')
      try {
        const result = await build({
          resolver: inlineResolver(source),
          buildPath: tempDir,
          outputs: [output],
          permutations: [{}],
        })
        expect(result.errors ?? [], 'build must not fail').toEqual([])
        expect(result.success).toBe(true)
        return result.outputs[0]!.content
      } finally {
        await cleanupTempDir(tempDir)
      }
    }

    const FILES: Record<string, string> = {
      css: 'tokens.css',
      js: 'tokens.js',
      tailwind: 'tokens.css',
      ios: 'Tokens.swift',
      android: 'Tokens.kt',
      'json (includeMetadata)': 'tokens.json',
    }

    describe.each(cases)('$name', ({ name, output, marker }) => {
      const file = FILES[name]!

      it('GREEN guard: marks a token that carries its own `$deprecated` (marker wiring works)', async () => {
        const content = await render(output(file), {
          legacy: { $type: 'color', brand: { $deprecated: 'Use semantic', $value: BLUE } },
        })

        expect(content).toContain(marker)
      })

      it('RED: marks a token deprecated through its group', async () => {
        const content = await render(output(file), {
          legacy: { $type: 'color', $deprecated: 'Use semantic', brand: { $value: BLUE } },
        })

        expect(content).toContain(marker)
      })
    })

    describe('output boundary escaping for group `$deprecated` reasons', () => {
      const hostileReasons: {
        kind: string
        reason: string | boolean | undefined
        description?: string
        plain?: string
        block?: string
        kdoc?: string
        swiftMessage?: string
        kotlinMessage?: string
        jsdocLines?: string[]
      }[] = [
        { kind: 'empty', reason: '' },
        { kind: 'whitespace only', reason: ' \r\n\t ', plain: '', jsdocLines: [' ', '\t '] },
        { kind: 'boolean true', reason: true },
        { kind: 'description without deprecation', reason: false, description: 'Supported token.' },
        { kind: 'absent', reason: undefined },
        {
          kind: 'balanced comment delimiters',
          reason: 'Use /* new */ token.',
          block: String.raw`Use /* new *\/ token.`,
          kdoc: 'Use / * new * / token.',
        },
        {
          kind: 'overlapping comment delimiters',
          reason: 'Use /*/ and */* notation.',
          block: String.raw`Use /*\/ and *\/* notation.`,
          kdoc: 'Use / * / and * / * notation.',
        },
        {
          kind: 'quotes, backslashes and interpolation',
          reason: 'Use "quotes", \\(value), $value and ${value}.',
          swiftMessage: 'Use \\"quotes\\", \\\\(value), $value and ${value}.',
          kotlinMessage: 'Use \\"quotes\\", \\\\(value), \\$value and \\${value}.',
        },
        {
          kind: 'line separators and controls',
          reason: 'a\rb\nc\r\n\r\nd\u2028e\u2029  f\u0000g\u000ch\u007fi */',
          plain: 'a b c  d e   f g h i */',
          block: String.raw`a b c  d e   f g h i *\/`,
          kdoc: 'a b c  d e   f g h i * /',
          jsdocLines: ['a', 'b', 'c', '', 'd', 'e', '  f\u0000g\u000ch\u007fi *\\/'],
        },
      ]

      it.each(hostileReasons)('renders attached, valid metadata for $kind', async (entry) => {
        const { reason } = entry
        const description = entry.description ?? (typeof reason === 'string' ? reason : undefined)
        const resolver = inlineResolver({
          legacy: {
            $type: 'number',
            $deprecated: reason,
            size: { $value: 4, $description: description },
          },
        })
        const standalone = { preset: 'standalone' } as const
        const kotlin = { ...standalone, packageName: 'com.example' }
        const result = await build({
          resolver,
          permutations: [{}],
          outputs: [
            css({ name: 'css', ...standalone }),
            tailwind({ name: 'tailwind', ...standalone }),
            js({ name: 'js', ...standalone, structure: 'flat' }),
            ios({ name: 'ios', ...standalone }),
            android({ name: 'android', ...kotlin }),
            android({ name: 'android-flat', ...kotlin, structure: 'flat' }),
            json({ name: 'json', ...standalone, structure: 'flat', includeMetadata: true }),
          ],
        })
        expect(result.errors ?? []).toEqual([])
        expect(result.success).toBe(true)
        const rendered = Object.fromEntries(
          result.outputs.map(({ name, content }) => [name, content]),
        )
        const deprecated = reason !== undefined && reason !== false
        const plain = entry.plain ?? description ?? ''
        const block = entry.block ?? plain
        const kdoc = entry.kdoc ?? plain
        const label = (text: string) =>
          reason === true || reason === ''
            ? 'DEPRECATED'
            : text
              ? `DEPRECATED: ${text}`
              : 'DEPRECATED:'
        const commentMarkers = (comment: (text: string) => string, text: string) => [
          ...(deprecated ? [comment(label(text))] : []),
          ...(description ? [comment(text)] : []),
        ]

        for (const [target, declaration] of [
          ['css', '--legacy-size: 4;'],
          ['tailwind', '--number-legacy-size: 4;'],
        ] as const) {
          const content = rendered[target]!
          await expect(prettier.format(content, { parser: 'css' })).resolves.toContain(declaration)
          expectAttachedMarkers(
            target,
            content,
            declaration,
            commentMarkers((text) => `/* ${text} */`, block),
          )
        }

        expectParseableScript('tokens.js', rendered.js!)
        expectAttachedMarkers(
          'tokens.js',
          rendered.js!,
          "'legacy.size': 4",
          commentMarkers((text) => `// ${text}`.trimEnd(), plain),
        )

        const swiftMessage = entry.swiftMessage ?? plain
        const swiftAttribute = swiftMessage
          ? `@available(*, deprecated, message: "${swiftMessage}")`
          : '@available(*, deprecated)'
        expectAttachedMarkers('Tokens.swift', rendered.ios!, 'public static let size', [
          ...(description ? [`/// ${plain}`] : []),
          ...(deprecated ? [swiftAttribute] : []),
        ])

        const kotlinMessage = entry.kotlinMessage ?? plain
        const kotlinMarkers = [
          ...(description ? [`/** ${kdoc} */`] : []),
          ...(deprecated ? [`@Deprecated(message = "${kotlinMessage}")`] : []),
        ]
        for (const target of ['android', 'android-flat']) {
          expectAttachedMarkers(target, rendered[target]!, 'val size:', kotlinMarkers)
        }

        const tokens = await resolveTokens(resolver)
        const token = tokenAt(tokens, 'legacy.size')
        const parsed = JSON.parse(rendered.json!) as Record<
          string,
          { $deprecated?: unknown; $description?: unknown }
        >
        expect(token.$description).toBe(description)
        expect(isDeprecated(token)).toBe(deprecated)
        if (deprecated) expect(token.$deprecated).toBe(reason)
        expect(parsed['legacy.size']).toMatchObject({ $value: 4 })
        expect(parsed['legacy.size']?.$deprecated).toBe(deprecated ? reason : undefined)
        expect(parsed['legacy.size']?.$description).toBe(description || undefined)

        const types = renderTypes(tokens, { includeValues: true })
        expectParseableScript('tokens.d.ts', types)
        const jsdocMarkers = entry.jsdocLines
          ? ['/**', ...entry.jsdocLines.map((line) => ` * ${line}`), ' */']
          : description
            ? [`/** ${block} */`]
            : []
        for (const declaration of ['"legacy.size": number', 'size: number']) {
          expectAttachedMarkers('tokens.d.ts', types, declaration, jsdocMarkers)
        }
      })

      it('preserves the original reason verbatim on resolved tokens and JSON metadata', async () => {
        const reason = 'Use "semantic" /* note */\nSee $docs'
        const source = { legacy: { $type: 'color', $deprecated: reason, brand: { $value: BLUE } } }

        const tokens = await resolveTokens(inlineResolver(source))
        expect(tokenAt(tokens, 'legacy.brand').$deprecated).toBe(reason)

        const jsonContent = await render(
          json({
            name: 'out',
            file: 'tokens.json',
            preset: 'standalone',
            structure: 'flat',
            includeMetadata: true,
          }),
          source,
        )
        const parsed = JSON.parse(jsonContent) as Record<string, { $deprecated?: unknown }>
        expect(parsed['legacy.brand']?.$deprecated).toBe(reason)
      })

      it('Swift escapes quotes in the deprecation message literal', async () => {
        const content = await render(
          ios({ name: 'out', file: 'Tokens.swift', preset: 'standalone' }),
          {
            legacy: {
              $type: 'number',
              $deprecated: 'Use "semantic" instead',
              size: { $value: 4 },
            },
          },
        )

        expect(content).not.toContain('message: "Use "semantic" instead"')
        expect(content).toContain(String.raw`message: "Use \"semantic\" instead"`)
      })

      it('Kotlin escapes quotes and template sigils in the deprecation message literal', async () => {
        const content = await render(
          android({
            name: 'out',
            file: 'Tokens.kt',
            preset: 'standalone',
            packageName: 'com.example',
          }),
          {
            legacy: {
              $type: 'number',
              $deprecated: 'Use "semantic" ($value) instead',
              size: { $value: 4 },
            },
          },
        )

        expect(content).not.toContain('message = "Use "semantic"')
        expect(content).toContain(String.raw`message = "Use \"semantic\" (\$value) instead"`)
      })

      it.each([
        { kind: 'whitespace only', reason: ' \n\t ' },
        { kind: 'empty string', reason: '' },
        { kind: 'boolean true', reason: true },
      ])(
        'Kotlin supplies a required message when the group reason is $kind',
        async ({ reason }) => {
          const content = await render(
            android({
              name: 'out',
              file: 'Tokens.kt',
              preset: 'standalone',
              packageName: 'com.example',
            }),
            {
              legacy: { $type: 'number', $deprecated: reason, size: { $value: 4 } },
            },
          )

          expect(content).toContain('@Deprecated(message = "")')
        },
      )

      it('JavaScript flattens multiline deprecation reasons into valid JS', async () => {
        const content = await render(
          js({ name: 'out', file: 'tokens.js', preset: 'standalone', structure: 'flat' }),
          {
            legacy: {
              $type: 'number',
              $deprecated: 'Use semantic tokens.\nSee the migration guide.',
              size: { $value: 4 },
            },
          },
        )

        expectParseableScript('tokens.js', content)
      })

      it('CSS escapes comment terminators in deprecation reasons to produce valid CSS', async () => {
        const content = await render(
          css({ name: 'out', file: 'tokens.css', preset: 'standalone' }),
          {
            legacy: {
              $type: 'number',
              $deprecated: 'Use normal /* comment */ notation instead.',
              size: { $value: 4 },
            },
          },
        )

        await expect(prettier.format(content, { parser: 'css' })).resolves.toContain(
          '--legacy-size: 4',
        )
      })

      it('Tailwind escapes comment terminators in deprecation reasons to produce valid CSS', async () => {
        const content = await render(
          tailwind({ name: 'out', file: 'theme.css', preset: 'standalone' }),
          {
            legacy: {
              $type: 'color',
              $deprecated: 'Use normal /* comment */ notation instead.',
              brand: { $value: BLUE },
            },
          },
        )

        await expect(prettier.format(content, { parser: 'css' })).resolves.toContain(
          '--color-legacy-brand:',
        )
      })
    })
  })
})
