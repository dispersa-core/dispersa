/**
 * @fileoverview build() must honour validation.mode for inline resolvers
 *
 * resolveTokens() and lint() already skip the inline-resolver schema check
 * with `validation: { mode: 'off' }`; build() must honour validation.mode too.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { build, buildOrThrow, resolveTokens } from '../../../src/dispersa'
import { json } from '../../../src/index'
import type { ResolverDocument } from '../../../src/resolution/types'
import { SchemaValidator } from '../../../src/validation/validator'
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

describe('build() with inline resolvers', () => {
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
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Invalid resolver document'))
  })

  it('mode warn: escapes control characters in resolver warnings to keep a single log line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const multilineKey = resolverOf({
      'token\nforged\r\x1b[31m': { $type: 'color', $value: BLUE, bogus: 1 },
    })

    const result = await build(config(multilineKey, { mode: 'warn' }))

    expect(result.success).toBe(true)
    const resolverWarn = warn.mock.calls.find(
      ([msg]) => typeof msg === 'string' && msg.includes('Invalid resolver document'),
    )?.[0] as string | undefined
    expect(resolverWarn).toBeDefined()
    expect(resolverWarn).not.toMatch(/[\r\n\x1b]/)
  })

  it('mode off: does not invoke resolver schema validation', async () => {
    const schemaCheck = vi.spyOn(SchemaValidator.prototype, 'validateResolver')

    const result = await build(config(schemaInvalid, { mode: 'off' }))

    expect(result.success).toBe(true)
    expect(schemaCheck).not.toHaveBeenCalled()
  })

  it('mode error: rejects invalid inline resolver before onBuildStart with CONFIGURATION code', async () => {
    const onBuildStart = vi.fn()

    await expect(
      buildOrThrow({
        ...config(schemaInvalid, { mode: 'error' }),
        hooks: { onBuildStart },
      }),
    ).rejects.toThrow(/additional properties/i)
    expect(onBuildStart).not.toHaveBeenCalled()

    const result = await build(config(schemaInvalid, { mode: 'error' }))
    expect(result.success).toBe(false)
    expect(result.errors?.[0]?.code).toBe('CONFIGURATION')
  })

  it('default mode: rejects $root in $extends even in an unused inline set', async () => {
    const input = resolverOf({
      c: { $type: 'color', x: { $value: BLUE } },
    })
    input.sets!.unused = {
      sources: [
        {
          parent: { $root: { $type: 'color', $value: BLUE } },
          child: { $extends: '{parent.$root}' },
        },
      ],
    } as never

    const result = await build(config(input))

    expect(result.success).toBe(false)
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
    const parsed = JSON.parse(result.outputs[0]!.content) as Record<string, unknown>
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
