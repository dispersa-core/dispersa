/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * @fileoverview Private token shape between TokenParser and the alias resolver.
 * Carries the group `$type` fallback so untyped whole-token aliases can take their
 * target's type first (DTCG 2025.10 §5.2.2). Never re-export from a public entry point.
 */

import type { InternalResolvedToken, TokenType } from '@shared/token-types/types'

/** Flattened token before alias resolution consumes the group type fallback. */
export type PreAliasToken = InternalResolvedToken & {
  _inheritedType?: TokenType
}

export type PreAliasTokens = Record<string, PreAliasToken>
