/**
 * @fileoverview `{group.$root}` aliases through resolveTokens/lint with inline resolvers
 *
 * DTCG 2025.10 §6.7.2: an alias to a group's root token is `{group.$root}`.
 * Every structural position must resolve under the default validation mode,
 * without a schema error, to the `$root` value (output keys carry no `$root`).
 */

import { describe, expect, it } from 'vitest'

import { build, buildOrThrow, lint, resolveTokens } from '../../../src/dispersa'
import { json } from '../../../src/index'
import { TokenReferenceError } from '../../../src/shared/errors/index'
import type { ResolverDocument } from '../../../src/resolution/types'
import { cleanupTempDir, createTempDir, writeTempFile } from '../../utils/test-helpers'

const srgb = (r: number, g: number, b: number) => ({ colorSpace: 'srgb', components: [r, g, b] })
const BLUE = srgb(0, 0, 1)
const RED = srgb(1, 0, 0)
const px = { value: 4, unit: 'px' }

type Source = Record<string, unknown>

const resolverOf = (sets: Record<string, Source[]>): ResolverDocument =>
  ({
    version: '2025.10',
    sets: Object.fromEntries(Object.entries(sets).map(([k, sources]) => [k, { sources }])),
    resolutionOrder: Object.keys(sets).map((k) => ({ $ref: `#/sets/${k}` })),
  }) as ResolverDocument

const values = (tokens: Record<string, { $value?: unknown }>) =>
  Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, v.$value]))

describe('{group.$root} aliases with inline token sets', () => {
  describe('structural positions (default validation mode)', () => {
    it('nested group: {color.action.brand.$root} with an own $type', async () => {
      const resolver = resolverOf({
        a: [
          {
            color: {
              action: {
                brand: {
                  $root: { $type: 'color', $value: BLUE },
                  hover: { $type: 'color', $value: RED },
                },
              },
              button: { $type: 'color', $value: '{color.action.brand.$root}' },
            },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect(values(tokens)['color.button']).toEqual(BLUE)
      expect(tokens).toHaveProperty(['color.action.brand'])
      expect(Object.keys(tokens).some((k) => k.includes('$root'))).toBe(false)
    })

    it('top-level group: {brand.$root} with an own $type', async () => {
      const resolver = resolverOf({
        a: [
          {
            brand: { $root: { $type: 'color', $value: BLUE } },
            accent: { $type: 'color', $value: '{brand.$root}' },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect(values(tokens)['accent']).toEqual(BLUE)
    })

    it('chained: alias -> {g.$root} whose $root aliases a plain token', async () => {
      const resolver = resolverOf({
        a: [
          {
            palette: { blue: { $type: 'color', $value: BLUE } },
            g: { $root: { $type: 'color', $value: '{palette.blue}' } },
            x: { $type: 'color', $value: '{g.$root}' },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect(values(tokens)['x']).toEqual(BLUE)
      expect(values(tokens)['g']).toEqual(BLUE)
    })

    it('chained: {g.$root} whose $root aliases another {h.$root}', async () => {
      const resolver = resolverOf({
        a: [
          {
            h: { $root: { $type: 'color', $value: BLUE } },
            g: { $root: { $type: 'color', $value: '{h.$root}' } },
            x: { $type: 'color', $value: '{g.$root}' },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect(values(tokens)['x']).toEqual(BLUE)
      expect(values(tokens)['g']).toEqual(BLUE)
    })

    it('cross-source: inline set aliases a $root in another inline set', async () => {
      const resolver = resolverOf({
        a: [{ c: { b: { $root: { $type: 'color', $value: BLUE } } } }],
        b: [{ x: { $type: 'color', $value: '{c.b.$root}' } }],
      })

      const tokens = await resolveTokens(resolver)

      expect(values(tokens)['x']).toEqual(BLUE)
    })

    it('cross-source: inline set aliases a $root from a file $ref set', async () => {
      const dir = await createTempDir('dispersa-root-alias-')
      try {
        const file = await writeTempFile(
          dir,
          'f.json',
          JSON.stringify({ f: { $root: { $type: 'color', $value: RED } } }),
        )
        const resolver = resolverOf({
          a: [{ $ref: file }],
          b: [{ x: { $type: 'color', $value: '{f.$root}' } }],
        })

        const tokens = await resolveTokens(resolver)

        expect(values(tokens)['x']).toEqual(RED)
      } finally {
        await cleanupTempDir(dir)
      }
    })

    it('cross-source: file $ref set aliases a $root from an inline set (reverse)', async () => {
      const dir = await createTempDir('dispersa-root-alias-')
      try {
        const file = await writeTempFile(
          dir,
          'f.json',
          JSON.stringify({ f: { k: { $type: 'color', $value: '{c.b.$root}' } } }),
        )
        const resolver = resolverOf({
          a: [{ c: { b: { $root: { $type: 'color', $value: BLUE } } } }],
          b: [{ $ref: file }],
        })

        const tokens = await resolveTokens(resolver)

        expect(values(tokens)['f.k']).toEqual(BLUE)
      } finally {
        await cleanupTempDir(dir)
      }
    })

    it('composite: {g.$root} inside a shadow value', async () => {
      const resolver = resolverOf({
        a: [
          {
            c: { b: { $root: { $type: 'color', $value: BLUE } } },
            s: {
              $type: 'shadow',
              $value: { color: '{c.b.$root}', offsetX: px, offsetY: px, blur: px, spread: px },
            },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect((values(tokens)['s'] as { color: unknown }).color).toEqual(BLUE)
    })

    it('composite: {g.$root} inside a border value', async () => {
      const resolver = resolverOf({
        a: [
          {
            c: { b: { $root: { $type: 'color', $value: BLUE } } },
            s: { $type: 'border', $value: { color: '{c.b.$root}', width: px, style: 'solid' } },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect((values(tokens)['s'] as { color: unknown }).color).toEqual(BLUE)
    })

    it('composite: {g.$root} inside a gradient stop', async () => {
      const resolver = resolverOf({
        a: [
          {
            c: { b: { $root: { $type: 'color', $value: BLUE } } },
            s: { $type: 'gradient', $value: [{ color: '{c.b.$root}', position: 0 }] },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect((values(tokens)['s'] as Array<{ color: unknown }>)[0]?.color).toEqual(BLUE)
    })

    it('modifier context: inline modifier source aliases {g.$root}', async () => {
      const resolver = {
        version: '2025.10',
        modifiers: {
          theme: {
            contexts: {
              light: [
                {
                  c: { b: { $root: { $type: 'color', $value: BLUE } } },
                  x: { $type: 'color', $value: '{c.b.$root}' },
                },
              ],
              dark: [{}],
            },
            default: 'light',
          },
        },
        resolutionOrder: [{ $ref: '#/modifiers/theme' }],
      } as unknown as ResolverDocument

      const tokens = await resolveTokens(resolver, { theme: 'light' })

      expect(values(tokens)['x']).toEqual(BLUE)
    })

    it('guard: alias without an own $type (inherited) still resolves', async () => {
      const resolver = resolverOf({
        a: [
          {
            c: { $type: 'color', b: { $root: { $value: BLUE } } },
            x: { $value: '{c.b.$root}' },
          },
        ],
      })

      const tokens = await resolveTokens(resolver)

      expect(values(tokens)['x']).toEqual(BLUE)
    })
  })

  describe('lint() shares the inline schema path', () => {
    it('lint accepts {g.$root} with an own $type', async () => {
      const resolver = resolverOf({
        a: [
          {
            c: { b: { $root: { $type: 'color', $value: BLUE } } },
            x: { $type: 'color', $value: '{c.b.$root}' },
          },
        ],
      })

      const result = await lint({ resolver })

      expect(result.errorCount).toBe(0)
    })
  })

  describe('rootless alias {group} stays an error (spec-correct, not a defect)', () => {
    const rootless = resolverOf({
      a: [
        {
          c: {
            b: { $root: { $type: 'color', $value: BLUE }, hover: { $type: 'color', $value: RED } },
          },
          x: { $value: '{c.b}' },
        },
      ],
    })

    it('resolveTokens throws TokenReferenceError naming the group path', async () => {
      const attempt = resolveTokens(rootless)

      await expect(attempt).rejects.toBeInstanceOf(TokenReferenceError)
      await expect(attempt).rejects.toThrow("'c.b'")
    })

    it('lint throws TokenReferenceError as well', async () => {
      await expect(lint({ resolver: rootless })).rejects.toBeInstanceOf(TokenReferenceError)
    })

    it('build rejects with TokenReferenceError in default mode', async () => {
      const dir = await createTempDir('dispersa-rootless-build-')
      try {
        const buildConfig = {
          resolver: rootless,
          buildPath: dir,
          permutations: [{}],
          outputs: [
            json({
              name: 'json',
              file: 'tokens.json',
              preset: 'standalone',
              structure: 'flat',
            }),
          ],
        }

        await expect(buildOrThrow(buildConfig)).rejects.toBeInstanceOf(TokenReferenceError)

        const result = await build(buildConfig)
        expect(result.success).toBe(false)
        expect(result.errors?.[0]?.code).toBe('TOKEN_REFERENCE')
        expect(result.errors?.[0]?.message).toContain("'c.b'")
      } finally {
        await cleanupTempDir(dir)
      }
    })
  })
})
