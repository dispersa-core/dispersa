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

export type CommentFormat = 'css' | 'js' | 'jsdoc' | 'swift' | 'kotlin' | 'tailwind'

/** Encodes metadata text for its source context without changing the token. */
function encodeMetadataText(
  text: string,
  syntax: CommentFormat | 'swift-message' | 'kotlin-message',
): string {
  const normalized =
    syntax === 'jsdoc'
      ? text.replace(/\r\n?|[\u2028\u2029]/g, '\n')
      : text.replace(/\r\n|[\p{Cc}\u2028\u2029]/gu, ' ').trim()

  switch (syntax) {
    case 'css':
    case 'jsdoc':
    case 'tailwind':
      return normalized.replace(/\*\//g, '*\\/')
    case 'kotlin':
      // KDoc nests; split even overlapping delimiters such as /*/.
      return normalized.replace(/\/(?=\*)|\*(?=\/)/g, '$& ')
    case 'js':
    case 'swift':
      return normalized
    case 'swift-message':
      return normalized.replace(/[\\"]/g, '\\$&')
    case 'kotlin-message':
      return normalized.replace(/[\\"$]/g, '\\$&')
  }
}

/** Undefined means not deprecated; an empty string means deprecated without a reason. */
function getDeprecationReason(token: ResolvedToken): string | undefined {
  if (token.$deprecated == null || token.$deprecated === false) {
    return undefined
  }
  return typeof token.$deprecated === 'string' ? token.$deprecated : ''
}

function formatComment(text: string, format: CommentFormat): string {
  const encoded = encodeMetadataText(text, format)
  switch (format) {
    case 'css':
    case 'tailwind':
      return `/* ${encoded} */`
    case 'js':
      return `// ${encoded}`
    case 'swift':
      return `/// ${encoded}`
    case 'jsdoc':
      return encoded.includes('\n')
        ? `/**\n * ${encoded.replaceAll('\n', '\n * ')}\n */`
        : `/** ${encoded} */`
    case 'kotlin':
      return `/** ${encoded} */`
  }
}

export function buildTokenDescriptionComment(
  token: ResolvedToken,
  format: CommentFormat,
): string | undefined {
  return token.$description ? formatComment(token.$description, format) : undefined
}

export function buildTokenDeprecationComment(
  token: ResolvedToken,
  format: CommentFormat,
): string | undefined {
  const reason = getDeprecationReason(token)
  if (reason === undefined) {
    return undefined
  }
  return formatComment(reason ? `DEPRECATED: ${reason}` : 'DEPRECATED', format)
}

export function buildBlockComment(key: string, description?: string): string {
  if (description) {
    return `/* ${key} */\n${formatComment(description, 'css')}`
  }
  return `/* ${key} */`
}

export function buildModifierComment(modifier: string, context: string): string {
  return `/* Modifier: ${modifier}=${context} */`
}

export function buildSwiftDeprecationAttribute(token: ResolvedToken): string | undefined {
  const reason = getDeprecationReason(token)
  if (reason === undefined) {
    return undefined
  }
  const message = encodeMetadataText(reason, 'swift-message')
  return message ? `@available(*, deprecated, message: "${message}")` : '@available(*, deprecated)'
}

export function buildKotlinDeprecationAnnotation(token: ResolvedToken): string | undefined {
  const reason = getDeprecationReason(token)
  if (reason === undefined) {
    return undefined
  }
  return `@Deprecated(message = "${encodeMetadataText(reason, 'kotlin-message')}")`
}
