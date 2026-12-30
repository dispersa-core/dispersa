/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { InternalResolvedToken, TokenType } from '@shared/token-types/types'

/** Flattened token before alias resolution consumes the group type fallback. */
export type PreAliasToken = InternalResolvedToken & {
  _inheritedType?: TokenType
}

export type PreAliasTokens = Record<string, PreAliasToken>
