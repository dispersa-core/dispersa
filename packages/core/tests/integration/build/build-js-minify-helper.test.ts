/**
 * @fileoverview JS bundle with `generateHelper` + `minify` stays valid, working JS (#85)
 */

import { describe, expect, it } from 'vitest'

import { build, js } from '../../../src/index'
import type { ResolverDocument } from '../../../src/resolution/types'

const resolver: ResolverDocument = {
  version: '2025.10',
  sets: {
    base: {
      sources: [
        {
          color: { primary: { $type: 'number', $value: 1, $description: 'Dropped when minified' } },
        },
      ],
    },
  },
  modifiers: {
    theme: {
      default: 'light',
      contexts: {
        light: [],
        'high-contrast': [{ color: { primary: { $type: 'number', $value: 9 } } }],
      },
    },
  },
  resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
}

type BundleModule = {
  default: { tokens: Record<string, unknown> }
  getTokens: (modifiers?: Record<string, string>) => unknown
}

describe('JS bundle minify + generateHelper (#85)', () => {
  it.each([undefined, 'myDesignTokens'])(
    'emits a compact module whose getTokens() works (moduleName: %s)',
    async (moduleName) => {
      const result = await build({
        resolver,
        outputs: [
          js({
            name: 'tokens',
            preset: 'bundle',
            minify: true,
            generateHelper: true,
            ...(moduleName !== undefined && { moduleName }),
          }),
        ],
      })
      expect(result.success).toBe(true)
      const content = result.outputs[0]!.content

      expect(content).not.toMatch(/\n[ \t]/)
      expect(content).not.toContain('//')
      expect(content).toContain(`export default ${moduleName ?? 'tokenBundle'}`)

      const url = `data:text/javascript;base64,${Buffer.from(content).toString('base64')}`
      const mod = (await import(/* @vite-ignore */ url)) as BundleModule

      expect(mod.getTokens()).toBe(mod.default.tokens.light)
      expect(mod.getTokens({ theme: 'high-contrast' })).toBe(mod.default.tokens.highContrast)
      expect(mod.getTokens({ theme: 'high-contrast' })).toEqual({ color: { primary: 9 } })
    },
  )
})
