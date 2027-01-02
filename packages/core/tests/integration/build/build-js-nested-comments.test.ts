/**
 * @fileoverview JS module output emits $description / $deprecated comments for nested tokens (#85)
 *
 * The flat structure already emits the comments and is the reference behaviour.
 * The nested structure must emit the same comments for the same token, matched by its full path.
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
          // Root token whose name is the leaf segment of two deeper tokens.
          base: {
            $type: 'number',
            $value: 1,
            $description: 'Root base description',
            $deprecated: 'Use root-replacement',
          },
          color: {
            brand: {
              // Same leaf name as the root token, own metadata (boolean $deprecated).
              base: {
                $type: 'number',
                $value: 2,
                $description: 'Deep base description',
                $deprecated: true,
              },
              // No metadata, unique leaf name.
              plain: { $type: 'number', $value: 3 },
              // Composite ($value is an object), depth 3, string $deprecated.
              primary: {
                $type: 'color',
                $value: { colorSpace: 'srgb', components: [0, 0.5, 1] },
                $description: 'Composite description',
                $deprecated: 'Use color.brand.base',
              },
            },
            accent: {
              // No metadata, but its leaf name collides with the root token that has some.
              base: { $type: 'number', $value: 5 },
            },
          },
          size: {
            large: {
              // Unique leaf name: no other token is called `value`.
              value: {
                $type: 'number',
                $value: 4,
                $description: 'Large value description',
                $deprecated: 'Use size.xl.value',
              },
            },
          },
        },
      ],
    },
  },
  modifiers: { theme: { default: 'light', contexts: { light: [], dark: [] } } },
  resolutionOrder: [{ $ref: '#/sets/base' }, { $ref: '#/modifiers/theme' }],
}

const EXPECTED_COMMENTS: Record<string, string[]> = {
  base: ['DEPRECATED: Use root-replacement', 'Root base description'],
  'color.brand.base': ['DEPRECATED', 'Deep base description'],
  'color.brand.plain': [],
  'color.brand.primary': ['DEPRECATED: Use color.brand.base', 'Composite description'],
  'color.accent.base': [],
  'size.large.value': ['DEPRECATED: Use size.xl.value', 'Large value description'],
}

type JsOptions = Omit<Parameters<typeof js>[0], 'name'>

async function buildJs(options: JsOptions): Promise<string> {
  const result = await build({ resolver, outputs: [js({ name: 'tokens', ...options })] })
  expect(result.errors).toBeUndefined()
  expect(result.success).toBe(true)
  // The first output is the default (light) permutation; a bundle has a single output.
  return result.outputs[0]!.content
}

function record(
  result: Record<string, string[]>,
  path: string,
  comments: string[],
  stripPrefix: string,
): void {
  result[path.startsWith(stripPrefix) ? path.slice(stripPrefix.length) : path] = comments
}

/**
 * Maps the full dotted path of every leaf property line to the `//` comments directly
 * above it. Works on the formatted output of both structures: nested keys are tracked
 * with a brace stack, flat keys are already dotted.
 */
function collectLeafComments(content: string, stripPrefix = ''): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  const stack: string[] = []
  let pending: string[] = []

  for (const raw of content.split('\n')) {
    const line = raw.trim()
    const comment = /^\/\/\s?(.*)$/.exec(line)
    if (comment) {
      pending.push(comment[1]!)
      continue
    }
    const open = /^(?<key>['"]?[\w$.-]+['"]?):\s*\{$/.exec(line)
    if (open?.groups) {
      stack.push(open.groups.key!.replace(/^['"]|['"]$/g, ''))
      // A composite token ($value is an object) is printed as an object literal too.
      record(result, stack.join('.'), pending, stripPrefix)
      pending = []
      continue
    }
    if (/^\}/.test(line)) {
      stack.pop()
      pending = []
      continue
    }
    const leaf = /^(?<key>['"]?[\w$.-]+['"]?):\s*\S/.exec(line)
    if (leaf?.groups) {
      const path = [...stack, leaf.groups.key!.replace(/^['"]|['"]$/g, '')].join('.')
      record(result, path, pending, stripPrefix)
    }
    pending = []
  }

  return result
}

function pick(
  comments: Record<string, string[]>,
  paths: string[],
): Record<string, string[] | undefined> {
  return Object.fromEntries(paths.map((path) => [path, comments[path]?.slice().sort()]))
}

function expected(paths: string[]): Record<string, string[]> {
  return Object.fromEntries(paths.map((path) => [path, EXPECTED_COMMENTS[path]!.slice().sort()]))
}

const ALL_PATHS = Object.keys(EXPECTED_COMMENTS)

describe('JS module output nested comments (#85)', () => {
  it('flat structure emits $description and $deprecated for every token (reference)', async () => {
    const content = await buildJs({ preset: 'standalone', structure: 'flat' })

    expect(pick(collectLeafComments(content), ALL_PATHS)).toEqual(expected(ALL_PATHS))
  })

  describe.each([
    ['standalone', ''],
    ['bundle', 'tokens.light.'],
  ] as const)('nested structure, preset: %s', (preset, pathPrefix) => {
    const comments = async (): Promise<Record<string, string[]>> => {
      const content = await buildJs({ preset, structure: 'nested' })
      // The bundle wraps each permutation in `tokens: { <key>: { ... } }`.
      return collectLeafComments(content, pathPrefix)
    }

    it('emits comments at depth >= 2 whose leaf segment has no top-level token', async () => {
      const paths = ['size.large.value']

      expect(pick(await comments(), paths)).toEqual(expected(paths))
    })

    it('emits the comments of the token at the full path, not of a same-named root token', async () => {
      const paths = ['base', 'color.brand.base']

      expect(pick(await comments(), paths)).toEqual(expected(paths))
    })

    it('emits no comments for a token without metadata whose leaf name collides', async () => {
      const paths = ['color.brand.plain', 'color.accent.base']

      expect(pick(await comments(), paths)).toEqual(expected(paths))
    })

    it('emits comments for a composite-valued token (object $value)', async () => {
      const paths = ['color.brand.primary']

      expect(pick(await comments(), paths)).toEqual(expected(paths))
    })
  })
})
