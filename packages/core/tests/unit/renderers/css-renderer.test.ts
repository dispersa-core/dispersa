import * as path from 'node:path'

import { beforeEach, describe, expect, it } from 'vitest'

import { ResolvedToken, ResolvedTokens } from '../../../src'
import { ResolverParser } from '../../../src/adapters/filesystem/resolver-parser'
import type { ResolverDocument } from '../../../src/resolution/types'
import type { OutputConfig, RenderContext } from '@outputs/types'
import { isOutputTree } from '@outputs'
import { CssRenderer } from '@outputs/css'
import { ReferenceResolver, ResolutionEngine } from '../../../src/resolution'
import { AliasResolver } from '../../../src/resolution/alias-resolver'
import { TokenParser } from '../../../src/engine/token-parser'
import { getFixturePath } from '../../utils/test-helpers'

describe('CSS Renderer', () => {
  let lightTokens: ResolvedTokens
  let darkTokens: ResolvedTokens
  let renderer: CssRenderer
  let resolverDocument: ResolverDocument

  beforeEach(async () => {
    const parser = new ResolverParser()
    const tokenParser = new TokenParser()
    const aliasResolver = new AliasResolver()
    const resolverPath = getFixturePath('tokens.resolver.json')
    const fixturesDir = path.dirname(resolverPath)
    const refResolver = new ReferenceResolver(fixturesDir)
    resolverDocument = await parser.parseFile(resolverPath)
    const engine = new ResolutionEngine(resolverDocument, refResolver)

    // Resolve and alias resolve for both themes
    const lightRaw = await engine.resolve({ theme: 'light', scale: 'tablet' })
    const lightFlat = tokenParser.flatten(lightRaw)
    lightTokens = aliasResolver.resolve(lightFlat)

    const darkRaw = await engine.resolve({ theme: 'dark', scale: 'tablet' })
    const darkFlat = tokenParser.flatten(darkRaw)
    darkTokens = aliasResolver.resolve(darkFlat)

    renderer = new CssRenderer()
  })

  const buildContext = (
    tokens: ResolvedTokens,
    options: Record<string, unknown>,
    modifierInputs: Record<string, string> = { theme: 'light', scale: 'tablet' },
  ): RenderContext => {
    const output: OutputConfig = {
      name: 'css',
      renderer,
      file: 'tokens.css',
      options,
    }

    return {
      permutations: [{ tokens, modifierInputs }],
      output,
      resolver: resolverDocument,
      meta: {
        dimensions: ['theme', 'scale'],
        defaults: { theme: 'light', scale: 'tablet' },
        basePermutation: { theme: 'light', scale: 'tablet' },
      },
    }
  }

  const renderCss = async (
    tokens: ResolvedTokens,
    options: Record<string, unknown>,
    modifierInputs?: Record<string, string>,
  ): Promise<string> => {
    const context = buildContext(tokens, options, modifierInputs)
    const result = await renderer.format(context, context.output.options)
    if (isOutputTree(result)) {
      return Object.values(result.files)[0] ?? ''
    }
    return result
  }

  it('should generate CSS with :root selector', async () => {
    const output = await renderCss(lightTokens, {
      preset: 'standalone',
      selector: ':root',
      minify: false,
    })

    expect(output).toContain(':root {')
    expect(output).toContain('--color.primitive.red: #ff0000;')
    expect(output).toContain('--color.base.background: #ffffff;')
    expect(output).toMatchSnapshot()
  })

  it('should generate CSS with theme selectors', async () => {
    // Create both theme outputs
    const lightOutput = await renderCss(
      lightTokens,
      { preset: 'standalone', selector: '[data-theme="light"]', minify: false },
      { theme: 'light', scale: 'tablet' },
    )

    const darkOutput = await renderCss(
      darkTokens,
      { preset: 'standalone', selector: '[data-theme="dark"]', minify: false },
      { theme: 'dark', scale: 'tablet' },
    )

    expect(lightOutput).toContain('[data-theme="light"] {')
    expect(lightOutput).toContain('--color.base.background: #ffffff;')

    expect(darkOutput).toContain('[data-theme="dark"] {')
    expect(darkOutput).toContain('--color.base.background: #111827;')

    expect(lightOutput).toMatchSnapshot()
    expect(darkOutput).toMatchSnapshot()
  })

  it('should generate minified CSS', async () => {
    const output = await renderCss(lightTokens, {
      preset: 'standalone',
      selector: ':root',
      minify: true,
    })

    expect(output).not.toContain('\n  ')
    expect(output).toContain(':root{')
    expect(output).toMatchSnapshot()
  })

  it('should use token name as-is with CSS variable prefix', async () => {
    // Create tokens with kebab-case names (as if transformed)
    const transformedTokens = Object.entries(lightTokens).reduce(
      (acc, [key, token]: [string, ResolvedToken]) => {
        acc[key] = { ...token, name: token.name.replace(/\./g, '-').toLowerCase() }
        return acc
      },
      {} as typeof lightTokens,
    )

    const output = await renderCss(transformedTokens, {
      preset: 'standalone',
      selector: ':root',
      minify: false,
    })

    expect(output).toContain('--color-primitive-red:')
    expect(output).toContain('--color-base-background:')
    expect(output).toMatchSnapshot()
  })

  it('should format all token types correctly', async () => {
    const output = await renderCss(lightTokens, {
      preset: 'standalone',
      selector: ':root',
      minify: false,
    })

    // Colors
    expect(output).toContain('--color.primitive.red: #ff0000;')

    // Dimensions
    expect(output).toContain('--dimension.base.4: 1rem;')

    // Font families (arrays become comma-separated)
    expect(output).toContain('--font.family.sans:')
    expect(output).toContain('Inter')

    // Numbers
    expect(output).toContain('--font.lineHeight.normal: 1.5;')

    // Shadows
    expect(output).toContain('--shadow.elevation.sm-color:')

    expect(output).toMatchSnapshot()
  })

  it('should handle shadow arrays', async () => {
    const output = await renderCss(lightTokens, {
      preset: 'standalone',
      selector: ':root',
      minify: false,
    })

    // Multiple shadow layers should be expanded
    expect(output).toContain('--shadow.elevation.xl-0-color:')

    expect(output).toMatchSnapshot()
  })

  it('should handle string-based selector (backward compatibility)', async () => {
    const output = await renderCss(lightTokens, {
      preset: 'standalone',
      selector: '[data-theme="light"]',
      minify: false,
    })

    expect(output).toContain('[data-theme="light"] {')
    expect(output).not.toContain(':root {')
  })

  it('should handle string-based media query (backward compatibility)', async () => {
    const output = await renderCss(lightTokens, {
      preset: 'standalone',
      selector: ':root',
      mediaQuery: '(max-width: 768px)',
      minify: false,
    })

    expect(output).toContain('@media (max-width: 768px)')
    expect(output).toContain(':root {')
  })

  it('should use transformed names for modifier references', async () => {
    const baseToken: ResolvedToken = {
      $value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 1 },
      $type: 'color',
      name: 'color-base-black',
      path: ['color', 'base', 'black'],
      originalValue: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 1 },
    }
    const aliasToken: ResolvedToken = {
      $value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 1 },
      $type: 'color',
      name: 'color-alias-background',
      path: ['color', 'alias', 'background'],
      originalValue: '{color.base.black}',
    }

    const baseTokens: ResolvedTokens = {
      'color.base.black': { ...baseToken, _sourceModifier: 'base' } as ResolvedToken,
    }
    const darkTokens: ResolvedTokens = {
      'color.base.black': { ...baseToken, _sourceModifier: 'base' } as ResolvedToken,
      'color.alias.background': {
        ...aliasToken,
        _sourceModifier: 'theme-dark',
      } as ResolvedToken,
    }

    const output: OutputConfig = {
      name: 'css',
      renderer,
      file: 'tokens.css',
      options: {
        preset: 'bundle',
        preserveReferences: true,
        minify: false,
      },
    }

    const context: RenderContext = {
      permutations: [
        { tokens: baseTokens, modifierInputs: { theme: 'light', scale: 'tablet' } },
        { tokens: darkTokens, modifierInputs: { theme: 'dark', scale: 'tablet' } },
      ],
      output,
      resolver: resolverDocument,
      meta: {
        dimensions: ['theme', 'scale'],
        defaults: { theme: 'light', scale: 'tablet' },
        basePermutation: { theme: 'light', scale: 'tablet' },
      },
    }

    const result = await renderer.format(context, context.output.options)
    const content = typeof result === 'string' ? result : (Object.values(result.files)[0] ?? '')

    expect(content).toContain('--color-alias-background: var(--color-base-black);')
  })

  it('should use default selector when none provided', async () => {
    const output = await renderCss(lightTokens, {
      preset: 'standalone',
      minify: false,
    })

    // Default selector is :root
    expect(output).toContain(':root {')
  })

  it('should preserve pure and composite leaf references when enabled', async () => {
    const referencedColor: ResolvedToken = {
      $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
      $type: 'color',
      name: 'color.base.background',
      path: ['color', 'base', 'background'],
      originalValue: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
    }

    const shadowToken: ResolvedToken = {
      $value: {
        color: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
        offsetX: { value: 1, unit: 'px' },
        offsetY: { value: 2, unit: 'px' },
        blur: { value: 3, unit: 'px' },
        spread: { value: 0, unit: 'px' },
      },
      $type: 'shadow',
      name: 'shadow.elevation.sm',
      path: ['shadow', 'elevation', 'sm'],
      originalValue: {
        color: '{color.base.background}',
        offsetX: { value: 1, unit: 'px' },
        offsetY: { value: 2, unit: 'px' },
        blur: { value: 3, unit: 'px' },
        spread: { value: 0, unit: 'px' },
      },
    }

    const tokens: ResolvedTokens = {
      'color.base.background': referencedColor,
      'shadow.elevation.sm': shadowToken,
    }

    const output = await renderCss(tokens, {
      preset: 'standalone',
      selector: ':root',
      minify: false,
      preserveReferences: true,
    })

    expect(output).toContain('--color.base.background: #ff0000;')
    expect(output).toContain('--shadow.elevation.sm-color: var(--color.base.background);')
  })

  describe('gradient tokens', () => {
    const makeGradientToken = (
      stops: Array<{ color: Record<string, unknown>; position: number }>,
      originalValue: unknown,
    ): ResolvedToken => ({
      $value: stops as unknown as ResolvedToken['$value'],
      $type: 'gradient',
      name: 'gradient.brand',
      path: ['gradient', 'brand'],
      originalValue: originalValue as ResolvedToken['originalValue'],
    })

    const blueStop = { color: { colorSpace: 'srgb', components: [0, 0, 1], alpha: 1 }, position: 0 }
    const redStop = {
      color: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
      position: 1 / 3,
    }

    it('should emit linear-gradient whole value with percentage leaf vars', async () => {
      const tokens: ResolvedTokens = {
        'gradient.brand': makeGradientToken([blueStop, redStop], [blueStop, redStop]),
      }

      const output = await renderCss(tokens, {
        preset: 'standalone',
        selector: ':root',
        minify: false,
      })

      expect(output).toContain('--gradient.brand: linear-gradient(#0000ff 0%, #ff0000 33.33%);')
      expect(output).toContain('--gradient.brand-0-color: #0000ff;')
      expect(output).toContain('--gradient.brand-0-position: 0%;')
      expect(output).toContain('--gradient.brand-1-color: #ff0000;')
      expect(output).toContain('--gradient.brand-1-position: 33.33%;')
    })

    it('should chain var() references when preserving references', async () => {
      const referencedColor: ResolvedToken = {
        $value: { colorSpace: 'srgb', components: [0, 0, 1], alpha: 1 },
        $type: 'color',
        name: 'color.base.blue',
        path: ['color', 'base', 'blue'],
        originalValue: { colorSpace: 'srgb', components: [0, 0, 1], alpha: 1 },
      }
      const gradientToken = makeGradientToken(
        [blueStop, redStop],
        [
          { color: '{color.base.blue}', position: 0 },
          { color: '{color.base.blue}', position: 1 / 3 },
        ],
      )
      const tokens: ResolvedTokens = {
        'color.base.blue': referencedColor,
        'gradient.brand': gradientToken,
      }

      const output = await renderCss(tokens, {
        preset: 'standalone',
        selector: ':root',
        minify: true,
        preserveReferences: true,
      })

      expect(output).toContain(
        '--gradient.brand:linear-gradient(var(--gradient.brand-0-color) ' +
          'var(--gradient.brand-0-position), var(--gradient.brand-1-color) ' +
          'var(--gradient.brand-1-position));',
      )
      expect(output).toContain('--gradient.brand-0-color:var(--color.base.blue);')
      expect(output).toContain('--gradient.brand-0-position:0%;')
      expect(output).toContain('--gradient.brand-1-position:33.33%;')
    })

    it('should clamp out-of-range positions to [0, 1]', async () => {
      const tokens: ResolvedTokens = {
        'gradient.brand': makeGradientToken(
          [
            {
              color: { colorSpace: 'srgb', components: [0, 0, 1], alpha: 1 },
              position: -0.5,
            },
            {
              color: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
              position: 1.5,
            },
          ],
          [
            {
              color: { colorSpace: 'srgb', components: [0, 0, 1], alpha: 1 },
              position: -0.5,
            },
            {
              color: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 1 },
              position: 1.5,
            },
          ],
        ),
      }

      const output = await renderCss(tokens, {
        preset: 'standalone',
        selector: ':root',
        minify: false,
      })

      expect(output).toContain('--gradient.brand: linear-gradient(#0000ff 0%, #ff0000 100%);')
      expect(output).toContain('--gradient.brand-0-position: 0%;')
      expect(output).toContain('--gradient.brand-1-position: 100%;')
    })
  })

  describe('modifier preset base file', () => {
    const createModifierContext = (
      setTokens: ResolvedTokens,
      lightModifierTokens: ResolvedTokens,
      darkModifierTokens: ResolvedTokens,
      options: Record<string, unknown> = {},
    ): RenderContext => {
      const modifierResolver: ResolverDocument = {
        name: 'Test',
        version: '2025.10',
        sets: {
          colors: {
            description: 'Color primitives',
            sources: [],
          },
          spacing: {
            description: 'Spacing scale',
            sources: [],
          },
        },
        modifiers: {
          theme: {
            description: 'Theme variations',
            default: 'light',
            contexts: {
              light: [],
              dark: [],
            },
          },
        },
        resolutionOrder: [
          { $ref: '#/sets/colors' },
          { $ref: '#/sets/spacing' },
          { $ref: '#/modifiers/theme' },
        ],
      }

      const lightPermTokens: ResolvedTokens = { ...setTokens, ...lightModifierTokens }
      const darkPermTokens: ResolvedTokens = { ...setTokens, ...darkModifierTokens }

      const output: OutputConfig = {
        name: 'css-themes',
        renderer,
        file: '{theme}/tokens.css',
        options: { preset: 'modifier', ...options },
      }

      return {
        permutations: [
          { tokens: lightPermTokens, modifierInputs: { theme: 'light' } },
          { tokens: darkPermTokens, modifierInputs: { theme: 'dark' } },
        ],
        output,
        resolver: modifierResolver,
        meta: {
          dimensions: ['theme'],
          defaults: { theme: 'light' },
          basePermutation: { theme: 'light' },
        },
      }
    }

    it('should emit a base file with set tokens', async () => {
      const setTokens: ResolvedTokens = {
        'color.base.red': {
          $value: { colorSpace: 'srgb', components: [1, 0, 0] },
          $type: 'color',
          name: 'color-base-red',
          path: ['color', 'base', 'red'],
          originalValue: '#ff0000',
          _sourceSet: 'colors',
        } as ResolvedToken,
        'spacing.sm': {
          $value: { value: 0.5, unit: 'rem' },
          $type: 'dimension',
          name: 'spacing-sm',
          path: ['spacing', 'sm'],
          originalValue: '0.5rem',
          _sourceSet: 'spacing',
        } as ResolvedToken,
      }
      const lightModTokens: ResolvedTokens = {
        'color.semantic.bg': {
          $value: { colorSpace: 'srgb', components: [1, 1, 1] },
          $type: 'color',
          name: 'color-semantic-bg',
          path: ['color', 'semantic', 'bg'],
          originalValue: '#ffffff',
          _sourceModifier: 'theme-light',
        } as ResolvedToken,
      }
      const darkModTokens: ResolvedTokens = {
        'color.semantic.bg': {
          $value: { colorSpace: 'srgb', components: [0.067, 0.067, 0.067] },
          $type: 'color',
          name: 'color-semantic-bg',
          path: ['color', 'semantic', 'bg'],
          originalValue: '#111111',
          _sourceModifier: 'theme-dark',
        } as ResolvedToken,
      }

      const context = createModifierContext(setTokens, lightModTokens, darkModTokens)
      const result = await renderer.format(context, context.output.options)

      expect(isOutputTree(result)).toBe(true)
      if (!isOutputTree(result)) return

      expect(result.files).toHaveProperty('base/tokens.css')
      expect(result.files).toHaveProperty('light/tokens.css')
      expect(result.files).toHaveProperty('dark/tokens.css')

      const baseFile = result.files['base/tokens.css']!
      expect(baseFile).toContain('--color-base-red:')
      expect(baseFile).toContain('--spacing-sm:')
      expect(baseFile).not.toContain('--color-semantic-bg:')
    })

    it('should group base file tokens by set with comments', async () => {
      const setTokens: ResolvedTokens = {
        'color.base.red': {
          $value: { colorSpace: 'srgb', components: [1, 0, 0] },
          $type: 'color',
          name: 'color-base-red',
          path: ['color', 'base', 'red'],
          originalValue: '#ff0000',
          _sourceSet: 'colors',
        } as ResolvedToken,
        'spacing.sm': {
          $value: { value: 0.5, unit: 'rem' },
          $type: 'dimension',
          name: 'spacing-sm',
          path: ['spacing', 'sm'],
          originalValue: '0.5rem',
          _sourceSet: 'spacing',
        } as ResolvedToken,
      }

      const context = createModifierContext(setTokens, {}, {})
      const result = await renderer.format(context, context.output.options)

      expect(isOutputTree(result)).toBe(true)
      if (!isOutputTree(result)) return

      const baseFile = result.files['base/tokens.css']!
      expect(baseFile).toContain('/* Set: colors */')
      expect(baseFile).toContain('/* Color primitives */')
      expect(baseFile).toContain('/* Set: spacing */')
      expect(baseFile).toContain('/* Spacing scale */')
    })

    it('should escape */ in set descriptions so the comment cannot be closed early', async () => {
      const setTokens: ResolvedTokens = {
        'color.base.red': {
          $value: { colorSpace: 'srgb', components: [1, 0, 0] },
          $type: 'color',
          name: 'color-base-red',
          path: ['color', 'base', 'red'],
          originalValue: '#ff0000',
          _sourceSet: 'colors',
        } as ResolvedToken,
      }

      const maliciousResolver: ResolverDocument = {
        name: 'Test',
        version: '2025.10',
        sets: {
          colors: {
            description: 'Glob: src/**/*.tokens.json',
            sources: [],
          },
        },
        modifiers: {
          theme: {
            description: 'Theme variations',
            default: 'light',
            contexts: { light: [], dark: [] },
          },
        },
        resolutionOrder: [{ $ref: '#/sets/colors' }, { $ref: '#/modifiers/theme' }],
      }

      const output: OutputConfig = {
        name: 'css-themes',
        renderer,
        file: '{theme}/tokens.css',
        options: { preset: 'modifier' },
      }

      const context: RenderContext = {
        permutations: [
          { tokens: setTokens, modifierInputs: { theme: 'light' } },
          { tokens: setTokens, modifierInputs: { theme: 'dark' } },
        ],
        output,
        resolver: maliciousResolver,
        meta: {
          dimensions: ['theme'],
          defaults: { theme: 'light' },
          basePermutation: { theme: 'light' },
        },
      }

      const result = await renderer.format(context, context.output.options)

      expect(isOutputTree(result)).toBe(true)
      if (!isOutputTree(result)) return

      const baseFile = result.files['base/tokens.css']!

      // The description must be escaped as a single, unbroken comment.
      expect(baseFile).toContain('/* Glob: src/**\\/*.tokens.json */')

      // The raw, unescaped form must not appear (it would close the comment
      // early and leak "*.tokens.json */" as garbage CSS).
      expect(baseFile).not.toContain('/* Glob: src/**/*.tokens.json */')
    })

    it('should not emit base file when there are no set tokens', async () => {
      const lightModTokens: ResolvedTokens = {
        'color.semantic.bg': {
          $value: { colorSpace: 'srgb', components: [1, 1, 1] },
          $type: 'color',
          name: 'color-semantic-bg',
          path: ['color', 'semantic', 'bg'],
          originalValue: '#ffffff',
          _sourceModifier: 'theme-light',
        } as ResolvedToken,
      }
      const darkModTokens: ResolvedTokens = {
        'color.semantic.bg': {
          $value: { colorSpace: 'srgb', components: [0.067, 0.067, 0.067] },
          $type: 'color',
          name: 'color-semantic-bg',
          path: ['color', 'semantic', 'bg'],
          originalValue: '#111111',
          _sourceModifier: 'theme-dark',
        } as ResolvedToken,
      }

      const context = createModifierContext({}, lightModTokens, darkModTokens)
      const result = await renderer.format(context, context.output.options)

      expect(isOutputTree(result)).toBe(true)
      if (!isOutputTree(result)) return

      expect(result.files).not.toHaveProperty('base/tokens.css')
      expect(result.files).toHaveProperty('light/tokens.css')
      expect(result.files).toHaveProperty('dark/tokens.css')
    })

    it('should use :root selector for base file by default', async () => {
      const setTokens: ResolvedTokens = {
        'color.base.red': {
          $value: { colorSpace: 'srgb', components: [1, 0, 0] },
          $type: 'color',
          name: 'color-base-red',
          path: ['color', 'base', 'red'],
          originalValue: '#ff0000',
          _sourceSet: 'colors',
        } as ResolvedToken,
      }

      const context = createModifierContext(setTokens, {}, {})
      const result = await renderer.format(context, context.output.options)

      expect(isOutputTree(result)).toBe(true)
      if (!isOutputTree(result)) return

      const baseFile = result.files['base/tokens.css']!
      expect(baseFile).toContain(':root {')
    })

    it('should resolve custom selector function for base file', async () => {
      const setTokens: ResolvedTokens = {
        'color.base.red': {
          $value: { colorSpace: 'srgb', components: [1, 0, 0] },
          $type: 'color',
          name: 'color-base-red',
          path: ['color', 'base', 'red'],
          originalValue: '#ff0000',
          _sourceSet: 'colors',
        } as ResolvedToken,
      }

      const selectorFn = (_mod: string, _ctx: string, isBase: boolean) =>
        isBase ? '.base' : `.theme-${_ctx}`

      const context = createModifierContext(setTokens, {}, {}, { selector: selectorFn })
      const result = await renderer.format(context, context.output.options)

      expect(isOutputTree(result)).toBe(true)
      if (!isOutputTree(result)) return

      const baseFile = result.files['base/tokens.css']!
      expect(baseFile).toContain('.base {')
    })

    it('should generate in-memory key when no file pattern is set', async () => {
      const setTokens: ResolvedTokens = {
        'color.base.red': {
          $value: { colorSpace: 'srgb', components: [1, 0, 0] },
          $type: 'color',
          name: 'color-base-red',
          path: ['color', 'base', 'red'],
          originalValue: '#ff0000',
          _sourceSet: 'colors',
        } as ResolvedToken,
      }
      const lightModTokens: ResolvedTokens = {
        'color.semantic.bg': {
          $value: { colorSpace: 'srgb', components: [1, 1, 1] },
          $type: 'color',
          name: 'color-semantic-bg',
          path: ['color', 'semantic', 'bg'],
          originalValue: '#ffffff',
          _sourceModifier: 'theme-light',
        } as ResolvedToken,
      }

      const context = createModifierContext(setTokens, lightModTokens, {})
      context.output.file = undefined

      const result = await renderer.format(context, context.output.options)

      expect(isOutputTree(result)).toBe(true)
      if (!isOutputTree(result)) return

      const fileNames = Object.keys(result.files)
      const baseFileName = fileNames.find((f) => f.includes('base'))
      expect(baseFileName).toBeDefined()
    })
  })
})
