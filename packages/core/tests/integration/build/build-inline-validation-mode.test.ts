/**
 * @fileoverview build() must honour validation.mode for inline resolvers (#81)
 *
 * resolveTokens() and lint() already skip the inline-resolver schema check
 * with `validation: { mode: 'off' }`; build() runs it unconditionally through
 * the BuildConfig schema (src/dispersa.ts validateBuildConfig).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { build, resolveTokens } from '../../../src/dispersa'
import { json } from '../../../src/index'
import type { ResolverDocument } from '../../../src/resolution/types'
import { cleanupTempDir, createTempDir } from '../../utils/test-helpers'

const BLUE = { colorSpace: 'srgb', components: [0, 0, 1] }

const resolverOf = (source: Record<string, unknown>): ResolverDocument =>
  ({
    version: '2025.10',
    sets: { a: { sources: [source] } },
    resolutionOrder: [{ $ref: '#/sets/a' }],
  }) as ResolverDocument

// `bogus` is not a DTCG token property: schema-invalid, resolvable.
const schemaInvalid = resolverOf({ c: { $type: 'color', x: { $value: BLUE, bogus: 1 } } })

const rootAlias = resolverOf({
  c: { b: { $root: { $type: 'color', $value: BLUE } } },
  x: { $type: 'color', $value: '{c.b.$root}' },
})

describe('build() with inline resolvers (#81)', () => {
  let buildPath: string

  beforeEach(async () => {
    buildPath = await createTempDir('dispersa-inline-validation-')
  })

  afterEach(async () => {
    await cleanupTempDir(buildPath)
    vi.restoreAllMocks()
  })

  const config = (
    resolver: ResolverDocument,
    validation?: { mode: 'error' | 'warn' | 'off' },
  ) => ({
    resolver,
    buildPath,
    validation,
    permutations: [{}],
    outputs: [
      json({
        name: 'json',
        file: 'tokens.json',
        preset: 'standalone',
        structure: 'flat',
        includeMetadata: false,
      }),
    ],
  })

  it('mode off: schema-invalid inline resolver builds without a schema error', async () => {
    const result = await build(config(schemaInvalid, { mode: 'off' }))

    expect(result.errors ?? []).toEqual([])
    expect(result.success).toBe(true)
  })

  it('reference: resolveTokens with mode off already accepts the same resolver', async () => {
    await expect(resolveTokens(schemaInvalid, {}, { mode: 'off' })).resolves.toHaveProperty('c.x')
  })

  it('mode warn: schema-invalid inline resolver warns instead of failing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const result = await build(config(schemaInvalid, { mode: 'warn' }))

    expect(result.errors ?? []).toEqual([])
    expect(result.success).toBe(true)
    expect(warn).toHaveBeenCalled()
  })

  it('guard: default mode still rejects a schema-invalid inline resolver', async () => {
    const result = await build(config(schemaInvalid))

    expect(result.success).toBe(false)
    expect(result.errors?.[0]?.message).toMatch(/bogus|additional properties/i)
  })

  it('guard: mode error still rejects a schema-invalid inline resolver', async () => {
    const result = await build(config(schemaInvalid, { mode: 'error' }))

    expect(result.success).toBe(false)
  })

  it('default mode: {c.b.$root} alias with an own $type builds and resolves to the $root value', async () => {
    const result = await build(config(rootAlias))

    expect(result.errors ?? []).toEqual([])
    expect(result.success).toBe(true)
    const parsed = JSON.parse(result.outputs[0]!.content) as Record<string, { $value: unknown }>
    expect(parsed['x']).toEqual(BLUE)
    expect(Object.keys(parsed).some((k) => k.includes('$root'))).toBe(false)
  })

  it('mode off: {c.b.$root} alias builds', async () => {
    const result = await build(config(rootAlias, { mode: 'off' }))

    expect(result.errors ?? []).toEqual([])
    expect(result.success).toBe(true)
  })

  it('guard: mode off still rejects non-resolver build-config errors', async () => {
    const emptyOutputs = await build({
      resolver: rootAlias,
      buildPath,
      validation: { mode: 'off' },
      outputs: [],
    })
    expect(emptyOutputs.success).toBe(false)
    expect(emptyOutputs.errors?.[0]?.message).toMatch(/Invalid build configuration.*outputs/i)

    const emptyResolver = await build({
      ...config(rootAlias, { mode: 'off' }),
      resolver: '',
    })
    expect(emptyResolver.success).toBe(false)
    expect(emptyResolver.errors?.[0]?.message).toMatch(/Invalid build configuration.*resolver/i)
  })
})
