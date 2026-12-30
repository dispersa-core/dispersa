/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * @fileoverview Pipeline stage types and interfaces
 *
 * Defines explicit types for each stage of the token resolution pipeline.
 * This prevents temporal coupling by making the order explicit through types.
 */

import type { LintResult } from '@lint/types'
import type { PreAliasTokens } from '@resolution/pre-alias-tokens'
import type { ReferenceResolver } from '@resolution/reference-resolver'
import type { ResolutionEngine } from '@resolution/resolution-engine'
import type { ModifierInputs, ResolverDocument } from '@resolution/types'
import type { InternalResolvedTokens, InternalTokenDocument } from '@shared/token-types'

/**
 * Stage 1: Loaded resolver with base directory
 */
export type LoadedResolverStage = {
  resolverDoc: ResolverDocument
  baseDir: string
}

/**
 * Stage 2: Resolution engine ready to resolve tokens
 */
export type EngineReadyStage = LoadedResolverStage & {
  resolutionEngine: ResolutionEngine
  refResolver: ReferenceResolver
}

/**
 * Stage 3: Raw tokens resolved from the engine
 */
export type RawTokensStage = EngineReadyStage & {
  rawTokens: InternalTokenDocument
  modifierInputs: ModifierInputs
}

/**
 * Stage 4: Preprocessed tokens (after preprocessors applied)
 */
export type PreprocessedStage = Omit<RawTokensStage, 'rawTokens'> & {
  preprocessedTokens: InternalTokenDocument
}

/**
 * Stage 5: Extension-resolved tokens (after $extends group inheritance)
 */
export type ExtensionsResolvedStage = Omit<PreprocessedStage, 'preprocessedTokens'> & {
  extensionResolvedTokens: InternalTokenDocument
}

/**
 * Stage 6: Reference-resolved tokens (after $ref resolution)
 */
export type ReferenceResolvedStage = Omit<ExtensionsResolvedStage, 'extensionResolvedTokens'> & {
  referenceResolvedTokens: InternalTokenDocument
  referenceResolution: 'resolved' | 'skipped'
  referenceResolutionMessage?: string
}

/**
 * Stage 7: Flattened tokens (after parsing and flattening)
 */
export type FlattenedStage = Omit<ReferenceResolvedStage, 'referenceResolvedTokens'> & {
  flatTokens: PreAliasTokens
}

/**
 * Stage 8: Alias-resolved tokens
 */
export type AliasResolvedStage = Omit<FlattenedStage, 'flatTokens'> & {
  aliasResolvedTokens: InternalResolvedTokens
}

/**
 * Stage 9: Linted tokens (after lint rules applied)
 */
export type LintedStage = AliasResolvedStage & {
  lintResult?: LintResult
}

/**
 * Stage 10: Final tokens (after transforms applied)
 */
export type FinalStage = Omit<LintedStage, 'aliasResolvedTokens'> & {
  tokens: InternalResolvedTokens
}

/**
 * Pipeline stage marker to ensure operations happen in the correct order
 */
export type PipelineStage =
  | LoadedResolverStage
  | EngineReadyStage
  | RawTokensStage
  | PreprocessedStage
  | ExtensionsResolvedStage
  | ReferenceResolvedStage
  | FlattenedStage
  | AliasResolvedStage
  | LintedStage
  | FinalStage
