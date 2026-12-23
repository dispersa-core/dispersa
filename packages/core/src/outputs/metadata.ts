/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa Contributors
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * @fileoverview Shared utilities for consistent metadata formatting across renderers
 */

import type { ResolvedToken } from '@shared/token-types'

export type CommentFormat = 'css' | 'js' | 'swift' | 'kotlin' | 'tailwind'

const LINE_BREAK_RE = /\r?\n|\r|\u2028|\u2029/g

function sanitizeText(text: string, format: CommentFormat): string {
  switch (format) {
    case 'css':
    case 'tailwind':
      return text.replace(/\*\//g, '*\\/').replace(LINE_BREAK_RE, ' ').trim()
    case 'kotlin':
      return text.replace(/\*\//g, '* /').replace(LINE_BREAK_RE, ' ').trim()
    case 'js':
    case 'swift':
      return text.replace(LINE_BREAK_RE, ' ').trim()
    default:
      return text.trim()
  }
}

function escapeStringLiteral(text: string, format: 'swift' | 'kotlin'): string {
  const singleLine = text.replace(LINE_BREAK_RE, ' ').trim()
  const escaped = singleLine.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return format === 'kotlin' ? escaped.replace(/\$/g, '\\$') : escaped
}

function buildDeprecationText(token: ResolvedToken): string {
  if (token.$deprecated == null || token.$deprecated === false) {
    return ''
  }

  const msg = typeof token.$deprecated === 'string' ? token.$deprecated : ''
  return msg ? `DEPRECATED: ${msg}` : 'DEPRECATED'
}

export function buildTokenDescriptionComment(
  token: ResolvedToken,
  format: CommentFormat,
): string | undefined {
  if (!token.$description || token.$description === '') {
    return undefined
  }

  const text = sanitizeText(token.$description, format)

  switch (format) {
    case 'css':
    case 'tailwind':
      return `/* ${text} */`
    case 'js':
      return `// ${text}`
    case 'swift':
      return `/// ${text}`
    case 'kotlin':
      return `/** ${text} */`
    default:
      return undefined
  }
}

export function buildTokenDeprecationComment(
  token: ResolvedToken,
  format: CommentFormat,
): string | undefined {
  const text = buildDeprecationText(token)
  if (!text) {
    return undefined
  }

  const sanitized = sanitizeText(text, format)

  switch (format) {
    case 'css':
    case 'tailwind':
      return `/* ${sanitized} */`
    case 'js':
      return `// ${sanitized}`
    case 'swift':
      return `/// ${sanitized}`
    case 'kotlin':
      return `/** ${sanitized} */`
    default:
      return undefined
  }
}

export function buildBlockComment(key: string, description?: string): string {
  if (description) {
    return `/* ${key} */\n/* ${sanitizeText(description, 'css')} */`
  }
  return `/* ${key} */`
}

export function buildModifierComment(modifier: string, context: string): string {
  return `/* Modifier: ${modifier}=${context} */`
}

export function buildSwiftDeprecationAttribute(token: ResolvedToken): string | undefined {
  if (token.$deprecated == null || token.$deprecated === false) {
    return undefined
  }

  const msg =
    typeof token.$deprecated === 'string' ? escapeStringLiteral(token.$deprecated, 'swift') : ''
  if (msg) {
    return `@available(*, deprecated, message: "${msg}")`
  }
  return '@available(*, deprecated)'
}

export function buildKotlinDeprecationAnnotation(token: ResolvedToken): string | undefined {
  if (token.$deprecated == null || token.$deprecated === false) {
    return undefined
  }

  const msg =
    typeof token.$deprecated === 'string' ? escapeStringLiteral(token.$deprecated, 'kotlin') : ''
  if (msg) {
    return `@Deprecated(message = "${msg}")`
  }
  return '@Deprecated'
}
