/**
 * @fileoverview JS module output honours `minify` in every preset and structure (#85)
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
          color: {
            brand: {
              primary: { $type: 'number', $value: 1 },
              secondary: { $type: 'number', $value: 2 },
            },
          },
          size: { large: { value: { $type: 'number', $value: 4 } } },
        },
      ],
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

async function evaluateModule(content: string): Promise<unknown> {
  const url = `data:text/javascript;base64,${Buffer.from(content).toString('base64')}`
  const mod = (await import(/* @vite-ignore */ url)) as { default: unknown }
  return mod.default
}

/**
 * A minified module has no indentation and keeps the token object on one line,
 * so only statement separators remain (`const x = {...}` / `export default x`).
 */
function expectMinified(content: string): void {
  expect(content).not.toMatch(/\n[ \t]/)
  expect(content).not.toMatch(/[ \t]{2,}/)
  expect(content.trim().split('\n').length).toBeLessThanOrEqual(3)
}

describe('JS module output minify (#85)', () => {
  const presets = ['standalone', 'bundle'] as const
  const structures = ['nested', 'flat'] as const

  describe.each(presets)('preset: %s', (preset) => {
    describe.each(structures)('structure: %s', (structure) => {
      it('emits a minified module when minify is true', async () => {
        const contents = await buildJs({ preset, structure, minify: true })

        expect(contents.length).toBeGreaterThan(0)
        for (const content of contents) {
          expectMinified(content)
        }
      })

      it('minify only changes layout, not the exported data', async () => {
        const minified = await Promise.all(
          (await buildJs({ preset, structure, minify: true })).map(evaluateModule),
        )
        const pretty = await Promise.all(
          (await buildJs({ preset, structure, minify: false })).map(evaluateModule),
        )

        expect(minified).toEqual(pretty)
      })
    })
  })
})
