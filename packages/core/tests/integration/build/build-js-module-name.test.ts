/**
 * @fileoverview JS module output honours `moduleName` in every preset (#85)
 */

import { describe, expect, it } from 'vitest'

import { build, js } from '../../../src/index'
import type { ResolverDocument } from '../../../src/resolution/types'

const resolver: ResolverDocument = {
  version: '2025.10',
  sets: {
    base: {
      sources: [{ color: { brand: { primary: { $type: 'number', $value: 1 } } } }],
    },
  },
  modifiers: {
    theme: {
      default: 'light',
      contexts: {
        light: [],
        dark: [{ color: { brand: { primary: { $type: 'number', $value: 9 } } } }],
      },
    },
  },
  resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
}

type JsOptions = Omit<Parameters<typeof js>[0], 'name'>

async function buildJs(options: JsOptions): Promise<string[]> {
  const result = await build({ resolver, outputs: [js({ name: 'tokens', ...options })] })
  expect(result.errors).toBeUndefined()
  expect(result.success).toBe(true)
  return result.outputs.map((output) => output.content)
}

type TokenBundleModule = {
  default: { _meta: unknown; tokens: Record<string, unknown> }
  getTokens?: (modifiers?: Record<string, string>) => unknown
}

async function importModule(content: string): Promise<TokenBundleModule> {
  const url = `data:text/javascript;base64,${Buffer.from(content).toString('base64')}`
  return (await import(/* @vite-ignore */ url)) as TokenBundleModule
}

describe('JS module output moduleName (#85)', () => {
  describe('bundle preset', () => {
    it.each(['nested', 'flat'] as const)(
      'declares and exports the configured moduleName (structure: %s)',
      async (structure) => {
        const [content] = await buildJs({
          preset: 'bundle',
          structure,
          moduleName: 'myDesignTokens',
        })

        expect(content).toContain('const myDesignTokens = {')
        expect(content).toContain('export default myDesignTokens')
        expect(content).not.toContain('tokenBundle')
      },
    )

    it('keeps the generated getTokens helper working under the configured moduleName', async () => {
      const [content] = await buildJs({
        preset: 'bundle',
        moduleName: 'myDesignTokens',
        generateHelper: true,
      })

      expect(content).not.toContain('tokenBundle')
      const mod = await importModule(content!)

      expect(mod.getTokens).toBeTypeOf('function')
      expect(mod.getTokens!({ theme: 'dark' })).toBe(mod.default.tokens.dark)
      expect(mod.getTokens!()).toBe(mod.default.tokens.light)
    })

    it('keeps `tokenBundle` when no moduleName is configured (not breaking)', async () => {
      const [content] = await buildJs({ preset: 'bundle', generateHelper: true })

      expect(content).toContain('const tokenBundle = {')
      expect(content).toContain('export default tokenBundle')
      const mod = await importModule(content!)
      expect(mod.getTokens!({ theme: 'dark' })).toBe(mod.default.tokens.dark)
    })
  })

  describe('standalone preset', () => {
    it('declares and exports the configured moduleName', async () => {
      const contents = await buildJs({ preset: 'standalone', moduleName: 'myDesignTokens' })

      expect(contents.length).toBeGreaterThan(0)
      for (const content of contents) {
        expect(content).toContain('const myDesignTokens = {')
        expect(content).toContain('export default myDesignTokens')
      }
    })
  })
})
