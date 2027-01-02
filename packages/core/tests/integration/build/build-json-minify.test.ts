/**
 * @fileoverview JSON output honours `minify` in every preset (#85)
 */

import { describe, expect, it } from 'vitest'

import { build, json } from '../../../src/index'
import type { ResolverDocument } from '../../../src/resolution/types'

const resolver: ResolverDocument = {
  version: '2025.10',
  sets: {
    base: {
      sources: [
        {
          color: {
            brand: {
              primary: { $type: 'number', $value: 1, $description: 'Primary' },
              secondary: { $type: 'number', $value: 2 },
            },
          },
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

type JsonOptions = Omit<Parameters<typeof json>[0], 'name'>

async function buildJson(options: JsonOptions): Promise<string[]> {
  const result = await build({ resolver, outputs: [json({ name: 'tokens', ...options })] })
  expect(result.errors).toBeUndefined()
  expect(result.success).toBe(true)
  return result.outputs.map((output) => output.content)
}

describe('JSON output minify (#85)', () => {
  const structures = ['nested', 'flat'] as const
  const presets = ['standalone', 'bundle'] as const

  describe.each(presets)('preset: %s', (preset) => {
    describe.each(structures)('structure: %s', (structure) => {
      it('emits single-line JSON when minify is true', async () => {
        const contents = await buildJson({ preset, structure, minify: true })

        expect(contents.length).toBeGreaterThan(0)
        for (const content of contents) {
          const parsed: unknown = JSON.parse(content)
          expect(content).toBe(JSON.stringify(parsed))
        }
      })

      it('minify only changes layout, not the data', async () => {
        const minified = (await buildJson({ preset, structure, minify: true })).map(
          (content) => JSON.parse(content) as unknown,
        )
        const pretty = (await buildJson({ preset, structure, minify: false })).map(
          (content) => JSON.parse(content) as unknown,
        )

        expect(minified).toEqual(pretty)
      })
    })
  })
})
