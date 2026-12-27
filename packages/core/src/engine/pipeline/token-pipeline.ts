/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

/**
 * @fileoverview Token resolution pipeline
 * Handles the flow: parse resolver → resolve tokens → preprocess → resolve $extends → resolve $ref → flatten → resolve aliases → strip $root → apply filters → apply transforms
 *
 * Pipeline stages are explicitly typed to prevent temporal coupling and ensure
 * operations happen in the correct order.
 */

import { ResolverLoader } from '@adapters/filesystem/resolver-loader'
import { LintRunner } from '@lint/lint-runner'
import type { LintBuildConfig, LintResult } from '@lint/types'
import { applyFilters, applyTransforms } from '@processing/apply'
import type { Filter } from '@processing/filters/types'
import type { Preprocessor } from '@processing/preprocessors/types'
import type { Transform } from '@processing/transforms/types'
import { AliasResolver } from '@resolution/alias-resolver'
import { ReferenceResolver } from '@resolution/reference-resolver'
import { ResolutionEngine } from '@resolution/resolution-engine'
import type { ModifierInputs, ResolverDocument } from '@resolution/types'
import { LintError } from '@shared/errors'
import type { ValidationOptions } from '@shared/types/validation'
import { rewriteRootReferences } from '@shared/utils/token-utils'
import { ValidationHandler } from '@shared/utils/validation-handler'
import { GroupExtensionResolver } from '@engine/group-extension-resolver'
import { TokenParser } from '@engine/token-parser'
import type { InternalResolvedTokens, InternalTokenDocument } from '@shared/token-types'
import type {
  AliasResolvedStage,
  EngineReadyStage,
  ExtensionsResolvedStage,
  FinalStage,
  FlattenedStage,
  LoadedResolverStage,
  PreprocessedStage,
  RawTokensStage,
  ReferenceResolvedStage,
} from './pipeline-stages'

export type TokenPipelineOptions = {
  validation?: ValidationOptions
}

export type TokenPipelineResult = {
  tokens: InternalResolvedTokens
  resolutionEngine: ResolutionEngine
  modifierInputs: ModifierInputs
}

export class TokenPipeline {
  private options: TokenPipelineOptions
  private validationHandler: ValidationHandler
  private resolverLoader: ResolverLoader
  private groupExtensionResolver: GroupExtensionResolver
  private tokenParser: TokenParser
  private aliasResolver: AliasResolver

  constructor(options: TokenPipelineOptions = {}) {
    this.options = options
    this.validationHandler = new ValidationHandler(options.validation)
    this.resolverLoader = new ResolverLoader({ validation: options.validation })
    this.groupExtensionResolver = new GroupExtensionResolver()
    this.tokenParser = new TokenParser({ validation: options.validation })
    this.aliasResolver = new AliasResolver({ validation: options.validation })
  }
  /**
   * Execute the complete token resolution pipeline
   *
   * The pipeline executes in the following explicit stages:
   * 1. Load resolver document
   * 2. Create resolution engine
   * 3. Resolve tokens using modifier inputs
   * 4. Apply preprocessors (if provided)
   * 5. Resolve $extends group inheritance
   * 6. Resolve JSON Pointer references
   * 7. Parse and flatten token structure
   * 8. Resolve alias references
   * 9. Strip $root from token names/paths (DTCG structural mechanism, transparent in output)
   * 10. Apply filters (if provided) — runs first to remove tokens before transforms
   * 11. Apply transforms (if provided) — runs on the already-filtered token set
   *
   * Each stage is explicitly typed to ensure correct order and prevent temporal coupling.
   *
   * Note: Linting is handled separately via runLintOnPermutations() to enable
   * deduplication across multiple permutations.
   *
   * @param resolver - Either a file path (string) or an inline ResolverDocument object
   * @param modifierInputs - Modifier values for this permutation
   * @param transformList - Optional transforms to apply
   * @param preprocessorList - Optional preprocessors to apply
   * @param filterList - Optional filters to apply before transforms
   * @returns Final tokens and resolution engine
   */
  async resolve(
    resolver: string | ResolverDocument,
    modifierInputs: ModifierInputs,
    transformList?: Transform[],
    preprocessorList?: Preprocessor[],
    filterList?: Filter[],
  ): Promise<TokenPipelineResult> {
    const stage1 = await this.loadResolver(resolver)
    const engine = this.createEngine(stage1)
    const result = await this.runPipelineStages(
      engine,
      modifierInputs,
      preprocessorList,
      filterList,
      transformList,
    )

    return {
      tokens: result.tokens,
      resolutionEngine: result.resolutionEngine,
      modifierInputs: result.modifierInputs,
    }
  }

  /**
   * Run pipeline stages 3-11 on a pre-created engine
   *
   * Shared by both `resolve()` (single permutation) and
   * `resolveAllPermutations()` (parallel permutations) to keep the
   * stage sequence defined in exactly one place.
   */
  private async runPipelineStages(
    engine: EngineReadyStage,
    modifierInputs: ModifierInputs,
    preprocessorList?: Preprocessor[],
    filterList?: Filter[],
    transformList?: Transform[],
  ): Promise<FinalStage> {
    const rawTokens = await this.resolveTokens(engine, modifierInputs)
    const preprocessed = await this.preprocessTokens(rawTokens, preprocessorList)
    const extensionsResolved = this.resolveGroupExtensions(preprocessed)
    const refResolved = await this.resolveReferences(extensionsResolved)
    const flattened = this.flattenTokens(refResolved)
    const aliasResolved = this.resolveAliases(flattened)
    const rootStripped = this.stripRootTokenNames(aliasResolved)
    const filtered = this.applyFilterStage(rootStripped, filterList)
    return this.applyTransformStage(filtered, transformList)
  }

  /**
   * Stage 1: Load and parse resolver document
   */
  private async loadResolver(resolver: string | ResolverDocument): Promise<LoadedResolverStage> {
    return await this.resolverLoader.load(resolver)
  }

  /**
   * Stage 2: Create resolution engine
   *
   * @param stage - Loaded resolver stage
   * @param sharedCache - Optional shared file cache for parallel-safe instantiation.
   *   When provided, the ReferenceResolver shares this cache with other instances
   *   while keeping an independent `visited` set for circular-reference detection.
   */
  private createEngine(
    stage: LoadedResolverStage,
    sharedCache?: Map<string, unknown>,
  ): EngineReadyStage {
    const refResolver = new ReferenceResolver(stage.baseDir, {
      validation: this.options.validation,
      cache: sharedCache,
    })
    const resolutionEngine = new ResolutionEngine(stage.resolverDoc, refResolver, {
      validation: this.options.validation,
    })
    return { ...stage, resolutionEngine, refResolver }
  }

  /**
   * Stage 3: Resolve tokens using modifier inputs
   */
  private async resolveTokens(
    stage: EngineReadyStage,
    modifierInputs: ModifierInputs,
  ): Promise<RawTokensStage> {
    const result = await stage.resolutionEngine.resolveWithInputs(modifierInputs)
    return {
      ...stage,
      rawTokens: result.tokens,
      modifierInputs: result.modifierInputs,
    }
  }

  /**
   * Stage 4: Apply preprocessors to raw tokens
   */
  private async preprocessTokens(
    stage: RawTokensStage,
    preprocessorList?: Preprocessor[],
  ): Promise<PreprocessedStage> {
    let preprocessedTokens = stage.rawTokens

    if (preprocessorList !== undefined && preprocessorList.length > 0) {
      preprocessedTokens = await this.applyPreprocessors(stage.rawTokens, preprocessorList)
    }

    const { rawTokens: _rawTokens, ...rest } = stage
    return { ...rest, preprocessedTokens }
  }

  /**
   * Stage 5: Resolve $extends group inheritance
   */
  private resolveGroupExtensions(stage: PreprocessedStage): ExtensionsResolvedStage {
    const { preprocessedTokens, ...rest } = stage
    const extensionResolvedTokens = this.groupExtensionResolver.resolveExtensions(
      preprocessedTokens,
    ) as InternalTokenDocument

    return { ...rest, extensionResolvedTokens }
  }

  /**
   * Stage 6: Resolve JSON Pointer references
   */
  private async resolveReferences(stage: ExtensionsResolvedStage): Promise<ReferenceResolvedStage> {
    try {
      const resolved = await stage.refResolver.resolveDeepTokenDocument(
        stage.extensionResolvedTokens,
        stage.extensionResolvedTokens,
      )
      const { extensionResolvedTokens: _extensionResolvedTokens, ...rest } = stage
      return {
        ...rest,
        referenceResolvedTokens: resolved as InternalTokenDocument,
        referenceResolution: 'resolved',
      }
    } catch (error) {
      return this.handleReferenceResolutionError(stage, error)
    }
  }

  /**
   * Stage 6: Parse and flatten token structure
   */
  private flattenTokens(stage: ReferenceResolvedStage): FlattenedStage {
    const { referenceResolvedTokens, ...rest } = stage
    const flatTokens = this.tokenParser.flatten(referenceResolvedTokens)
    return { ...rest, flatTokens }
  }

  /**
   * Stage 7: Resolve alias references
   */
  private resolveAliases(stage: FlattenedStage): AliasResolvedStage {
    const aliasResolvedTokens = this.aliasResolver.resolve(stage.flatTokens)

    const { flatTokens: _flatTokens, ...rest } = stage
    return { ...rest, aliasResolvedTokens }
  }

  /**
   * Stage 8: Strip `$root` from token names and paths.
   *
   * `$root` is a DTCG structural mechanism that allows a group to carry a
   * default value alongside child tokens. References must use the full path
   * (`{color.action.brand.$root}`) for alias resolution, but `$root` should
   * be transparent in output. This stage re-keys tokens so downstream
   * consumers (filters, transforms, renderers) see clean names.
   */
  private stripRootTokenNames(stage: AliasResolvedStage): AliasResolvedStage {
    const tokens = stage.aliasResolvedTokens
    const result: InternalResolvedTokens = {}

    for (const [key, token] of Object.entries(tokens)) {
      const rewrittenOriginal = rewriteRootReferences(token.originalValue)

      if (!key.endsWith('.$root')) {
        result[key] =
          rewrittenOriginal !== token.originalValue
            ? { ...token, originalValue: rewrittenOriginal }
            : token
        continue
      }

      const strippedPath = token.path.filter((segment) => segment !== '$root')
      const strippedName = strippedPath.join('.')

      result[strippedName] = {
        ...token,
        path: strippedPath,
        name: strippedName,
        originalValue: rewrittenOriginal,
      }
    }

    return { ...stage, aliasResolvedTokens: result }
  }

  /**
  /**
   * Stage 9: Apply filters to tokens after alias resolution and $root stripping
   */
  private applyFilterStage(stage: AliasResolvedStage, filterList?: Filter[]): AliasResolvedStage {
    let tokens = stage.aliasResolvedTokens

    if (filterList !== undefined && filterList.length > 0) {
      tokens = applyFilters(tokens, filterList)
    }

    return { ...stage, aliasResolvedTokens: tokens }
  }

  /**
   * Stage 10: Apply transforms to the filtered token set
   */
  private applyTransformStage(stage: AliasResolvedStage, transformList?: Transform[]): FinalStage {
    let tokens = stage.aliasResolvedTokens

    if (transformList !== undefined && transformList.length > 0) {
      tokens = applyTransforms(tokens, transformList)
    }

    const { aliasResolvedTokens: _aliasResolvedTokens, ...rest } = stage
    return { ...rest, tokens }
  }

  private handleReferenceResolutionError(
    stage: ExtensionsResolvedStage,
    error: unknown,
  ): ReferenceResolvedStage {
    const wrappedError = error instanceof Error ? error : new Error(String(error))
    this.validationHandler.handleIssue(wrappedError)

    const message = wrappedError.message
    this.validationHandler.warn(`Reference resolution skipped: ${message}`)

    const { extensionResolvedTokens: _extensionResolvedTokens, ...rest } = stage
    return {
      ...rest,
      referenceResolvedTokens: stage.extensionResolvedTokens,
      referenceResolution: 'skipped',
      referenceResolutionMessage: message,
    }
  }

  /**
   * Resolve tokens for all permutations (parallelized)
   *
   * Creates independent resolution engines per permutation that share a
   * common file cache. Each engine has its own `visited` set so concurrent
   * resolution cannot trigger false circular-reference errors.
   *
   * @param resolver - Either a file path (string) or an inline ResolverDocument object
   * @param transformList - Optional transforms to apply
   * @param preprocessorList - Optional preprocessors to apply
   * @param filterList - Optional filters to apply before transforms
   */
  async resolveAllPermutations(
    resolver: string | ResolverDocument,
    transformList?: Transform[],
    preprocessorList?: Preprocessor[],
    filterList?: Filter[],
  ): Promise<
    {
      tokens: InternalResolvedTokens
      modifierInputs: ModifierInputs
    }[]
  > {
    // Stage 1: Load resolver once
    const stage1 = await this.loadResolver(resolver)

    // Create an initial engine just to discover permutations
    const discoveryEngine = this.createEngine(stage1)
    const permutationInputs = discoveryEngine.resolutionEngine.generatePermutations()

    // Shared file cache: all per-permutation engines read/cache the same
    // parsed files, avoiding redundant I/O without sharing mutable `visited` state.
    const sharedCache: Map<string, unknown> = new Map()

    // Resolve every permutation in parallel, each with its own engine
    return await Promise.all(
      permutationInputs.map(async (modifierInputs) => {
        const engine = this.createEngine(stage1, sharedCache)
        const result = await this.runPipelineStages(
          engine,
          modifierInputs,
          preprocessorList,
          filterList,
          transformList,
        )

        return {
          tokens: result.tokens,
          modifierInputs: result.modifierInputs,
        }
      }),
    )
  }

  /**
   * Run lint on tokens from multiple permutations with deduplication
   *
   * This runs lint once on all permutation token sets combined and deduplicates
   * issues. Use this after resolveAllPermutations() for consistent lint behavior.
   */
  async runLintOnPermutations(
    permutationTokens: InternalResolvedTokens[],
    lintConfig: LintBuildConfig,
  ): Promise<LintResult> {
    if (!lintConfig.enabled) {
      return { issues: [], errorCount: 0, warningCount: 0 }
    }

    const runner = new LintRunner({
      plugins: lintConfig.plugins,
      rules: lintConfig.rules,
      onWarn: (msg) => this.validationHandler.warn(msg),
    })

    const result = await runner.runMultiple(permutationTokens)

    // Handle errors
    if (result.errorCount > 0 && lintConfig.failOnError !== false) {
      throw new LintError(result.issues)
    }

    return result
  }

  /**
   * Apply preprocessors to raw tokens
   */
  private async applyPreprocessors(
    rawTokens: InternalTokenDocument,
    preprocessorList: Preprocessor[],
  ): Promise<InternalTokenDocument> {
    let result = rawTokens

    for (const preprocessor of preprocessorList) {
      result = await preprocessor.preprocess(result)
    }

    return result
  }
}
