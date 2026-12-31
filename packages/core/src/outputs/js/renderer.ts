/**
 * @fileoverview JavaScript module renderer using Prettier for formatting
 */

import {
  assertFileRequired,
  buildInMemoryOutputKey,
  isBasePermutation,
  resolveFileName,
  stripInternalMetadata,
} from '../utils'
import { buildNestedTokenObject, getSortedTokenEntries } from '@shared/utils/token-utils'
import type { ResolvedToken, ResolvedTokens } from '@shared/token-types'
import prettier from 'prettier'

import { buildTokenDeprecationComment, buildTokenDescriptionComment } from '../metadata'
import { outputTree } from '../output-tree'
import type { JsModuleRendererOptions, RenderContext, RenderOutput, Renderer } from '../types'

type Layout = { indent: boolean; comments: boolean; separator: string }

const PRETTY_LAYOUT: Layout = { indent: true, comments: true, separator: ': ' }

export class JsModuleRenderer implements Renderer<JsModuleRendererOptions> {
  async format(context: RenderContext, options?: JsModuleRendererOptions): Promise<RenderOutput> {
    const opts: Required<JsModuleRendererOptions> = {
      preset: options?.preset ?? 'standalone',
      structure: options?.structure ?? 'nested',
      minify: options?.minify ?? false,
      moduleName: options?.moduleName ?? 'tokens',
      generateHelper: options?.generateHelper ?? false,
    }

    if (opts.preset === 'bundle') {
      const { bundleAsJsModule } = await import('./presets/bundle')
      const bundleData = context.permutations.map(({ tokens, modifierInputs }) => ({
        tokens: stripInternalMetadata(tokens),
        modifierInputs,
        isBase: isBasePermutation(modifierInputs, context.meta.defaults),
      }))

      // `moduleName` is passed as configured (not defaulted): the bundle falls back to `tokenBundle`.
      const configuredName = options?.moduleName === '' ? undefined : options?.moduleName
      const bundleOptions = { ...opts, moduleName: configuredName }
      return await bundleAsJsModule(bundleData, context.resolver, bundleOptions, async (tokens) => {
        return await this.formatTokens(tokens, opts)
      })
    }

    assertFileRequired(context.buildPath, context.output.file, context.output.name, 'JS module')

    const files: Record<string, string> = {}
    for (const { tokens, modifierInputs } of context.permutations) {
      const cleanTokens = stripInternalMetadata(tokens)
      const content = await this.formatTokens(cleanTokens, opts)
      const fileName = context.output.file
        ? resolveFileName(context.output.file, modifierInputs)
        : buildInMemoryOutputKey({
            outputName: context.output.name,
            extension: 'js',
            modifierInputs,
            resolver: context.resolver,
            defaults: context.meta.defaults,
          })
      files[fileName] = content
    }

    return outputTree(files)
  }

  private async formatTokens(
    tokens: ResolvedTokens,
    options: Required<JsModuleRendererOptions>,
  ): Promise<string> {
    if (options.minify) {
      return this.formatAsMinifiedModule(tokens, options)
    }

    const code = this.formatAsObject(tokens, options).join('\n')

    return await prettier.format(code, {
      parser: 'babel',
      printWidth: 80,
      tabWidth: 2,
      useTabs: false,
      semi: false,
      singleQuote: true,
      trailingComma: 'es5',
    })
  }

  /**
   * Minified module: no indentation, no comments (`//` comments cannot share a line with code),
   * object on a single line, one statement per line.
   */
  private formatAsMinifiedModule(
    tokens: ResolvedTokens,
    options: Required<JsModuleRendererOptions>,
  ): string {
    const varName = options.moduleName !== '' ? options.moduleName : 'tokens'
    const lines = this.buildObjectLines(tokens, options.structure, {
      indent: false,
      comments: false,
      separator: ':',
    })
    return `const ${varName} = {${lines.join('')}}\nexport default ${varName}\n`
  }

  private buildObjectLines(
    tokens: ResolvedTokens,
    structure: 'flat' | 'nested',
    layout: Layout,
  ): string[] {
    const lines: string[] = []
    if (structure === 'flat') {
      this.addFlatProperties(lines, tokens, 1, layout)
    } else {
      const tokenObj = this.tokensToPlainObject(tokens, 'nested')
      this.addNestedProperties(lines, tokenObj, this.buildTokenMap(tokens), [], 1, layout)
    }
    return lines
  }

  private formatAsObject(
    tokens: ResolvedTokens,
    options: Required<JsModuleRendererOptions>,
  ): string[] {
    const varName = options.moduleName !== '' ? options.moduleName : 'tokens'
    const lines: string[] = [`const ${varName} = {`]
    lines.push(...this.buildObjectLines(tokens, options.structure, PRETTY_LAYOUT))
    lines.push('}')

    lines.push('')
    lines.push(`export default ${varName}`)

    return lines
  }

  private buildTokenMap(tokens: ResolvedTokens): Map<string, ResolvedToken> {
    const map = new Map<string, ResolvedToken>()
    for (const token of Object.values(tokens)) {
      map.set(token.path.join('.'), token)
    }
    return map
  }

  private addFlatProperties(
    lines: string[],
    tokens: ResolvedTokens,
    indent: number,
    layout: Layout,
  ): void {
    const indentStr = layout.indent ? '  '.repeat(indent) : ''
    const sortedEntries = getSortedTokenEntries(tokens)

    for (let i = 0; i < sortedEntries.length; i++) {
      const [name, token] = sortedEntries[i]!
      const isLast = i === sortedEntries.length - 1

      if (layout.comments) {
        this.pushTokenComments(lines, token, indentStr)
      }

      lines.push(
        `${indentStr}${this.quoteKey(name)}${layout.separator}${JSON.stringify(token.$value)}${isLast ? '' : ','}`,
      )
    }
  }

  private pushTokenComments(lines: string[], token: ResolvedToken, indent: string): void {
    const deprecationComment = buildTokenDeprecationComment(token, 'js')
    if (deprecationComment) {
      lines.push(`${indent}${deprecationComment}`)
    }

    const descriptionComment = buildTokenDescriptionComment(token, 'js')
    if (descriptionComment) {
      lines.push(`${indent}${descriptionComment}`)
    }
  }

  private tokensToPlainObject(
    tokens: ResolvedTokens,
    structure: 'flat' | 'nested',
  ): Record<string, unknown> {
    if (structure === 'nested') {
      return buildNestedTokenObject(tokens, (token) => token.$value)
    }

    const result: Record<string, unknown> = {}
    for (const [name, token] of getSortedTokenEntries(tokens)) {
      result[name] = token.$value
    }
    return result
  }

  private addNestedProperties(
    lines: string[],
    obj: Record<string, unknown>,
    tokenMap: Map<string, ResolvedToken>,
    parentPath: string[],
    indent: number,
    layout: Layout,
  ): void {
    const indentStr = layout.indent ? '  '.repeat(indent) : ''
    const entries = Object.entries(obj).sort(([keyA], [keyB]) => keyA.localeCompare(keyB))

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]
      if (entry == null) {
        continue
      }
      const [key, value] = entry
      const isLast = i === entries.length - 1
      const path = [...parentPath, key]
      const token = tokenMap.get(path.join('.'))
      const isObject = typeof value === 'object' && value !== null && !Array.isArray(value)

      // A composite token (object $value) keeps its object layout but carries its own comments.
      if (token && layout.comments) {
        this.pushTokenComments(lines, token, indentStr)
      }

      if (!isObject) {
        lines.push(
          `${indentStr}${this.quoteKey(key)}${layout.separator}${JSON.stringify(value)}${isLast ? '' : ','}`,
        )
        continue
      }

      lines.push(`${indentStr}${this.quoteKey(key)}${layout.separator}{`)
      this.addNestedProperties(
        lines,
        value as Record<string, unknown>,
        tokenMap,
        path,
        indent + 1,
        layout,
      )
      lines.push(`${indentStr}}${isLast ? '' : ','}`)
    }
  }

  private quoteKey(key: string): string {
    if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key)) {
      return key
    }
    return `"${key}"`
  }
}

export function jsRenderer(): Renderer<JsModuleRendererOptions> {
  const rendererInstance = new JsModuleRenderer()
  return {
    format: (context, options) =>
      rendererInstance.format(
        context,
        options ?? (context.output.options as JsModuleRendererOptions | undefined),
      ),
  }
}
