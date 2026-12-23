/**
 * @fileoverview Group extension resolver for DTCG $extends support
 *
 * Implements group inheritance per DTCG specification (Section 6.4).
 * Follows JSON Schema $ref semantics for deep merging and extension resolution.
 */

import { JsonPointer, encodePointer } from 'json-ptr'

import { ValidationError } from '@shared/errors/index'
import { isTokenLike } from '@shared/utils/token-utils'

import type { Token, TokenCollection, TokenGroup } from '@shared/token-types'

export class GroupExtensionResolver {
  /**
   * Resolve all $extends references in a token collection
   * Returns a new collection with all group extensions resolved
   */
  resolveExtensions(collection: TokenCollection): TokenCollection {
    return this.resolveGroup(collection as TokenGroup, [], collection, new Map()) as TokenCollection
  }

  /**
   * Resolve extensions for a single group
   * @param group The group to resolve
   * @param path Current path in the hierarchy (for error messages)
   * @param collection The full token collection (for resolving references)
   * @param visited Active group paths keyed by JSON Pointer (for circular reference detection)
   */
  private resolveGroup(
    group: TokenGroup,
    path: string[],
    collection: TokenCollection,
    visited: Map<string, string>,
  ): TokenGroup {
    const groupKey = encodePointer(path)
    const groupPath = path.length > 0 ? path.join('.') : '<root>'

    // Check for circular references
    if (visited.has(groupKey)) {
      const cycle = [...visited.values(), groupPath].join(' → ')
      throw new ValidationError(
        `Circular group extension detected: ${cycle}. ` +
          `Groups must not create circular inheritance chains (DTCG Section 6.4.4).`,
        [{ message: `Circular group extension detected: ${cycle}` }],
      )
    }

    // If no $extends, process children recursively
    if (group.$extends == null) {
      return this.processGroupChildren(group, path, collection, visited)
    }

    // Parse the $extends reference
    const targetParts = this.parseGroupReference(group.$extends)
    const targetPath = targetParts.join('.')

    // Find and validate the target group
    const target = this.findTarget(targetParts, collection)
    if (target.kind === 'missing') {
      throw new ValidationError(
        `Group extension failed at "${groupPath}": Cannot find target group "${targetPath}". ` +
          `Ensure the referenced group exists.`,
        [
          {
            message: `Group extension failed at "${groupPath}": Cannot find target group "${targetPath}".`,
          },
        ],
      )
    }

    if (target.kind === 'token') {
      throw new ValidationError(
        `Group extension failed at "${groupPath}": Target "${targetPath}" is a token, not a group. ` +
          `$extends can only reference groups (DTCG Section 6.4).`,
        [
          {
            message: `Group extension failed at "${groupPath}": Target "${targetPath}" is a token.`,
          },
        ],
      )
    }

    if (target.kind === 'non-group') {
      throw new ValidationError(
        `Group extension failed at "${groupPath}": Target "${targetPath}" is not a group. ` +
          `$extends can only reference groups (DTCG Section 6.4).`,
        [
          {
            message: `Group extension failed at "${groupPath}": Target "${targetPath}" is not a group.`,
          },
        ],
      )
    }

    // Add current group to visited set for circular detection
    const newVisited = new Map(visited).set(groupKey, groupPath)

    // Recursively resolve the target group first
    const resolvedTarget = this.resolveGroup(target.group, targetParts, collection, newVisited)

    // Merge local group with resolved target
    const merged = this.mergeGroups(resolvedTarget, group)

    // Process children of merged group recursively
    return this.processGroupChildren(merged, path, collection, visited)
  }

  /**
   * Process children of a group recursively
   */
  private processGroupChildren(
    group: TokenGroup,
    path: string[],
    collection: TokenCollection,
    visited: Map<string, string>,
  ): TokenGroup {
    const result: TokenGroup = { ...group }

    // Process each child
    for (const [key, value] of Object.entries(group)) {
      // Skip group properties
      if (key.startsWith('$')) {
        continue
      }

      if (this.isGroup(value)) {
        // Recursively resolve child group
        result[key] = this.resolveGroup(value, [...path, key], collection, visited)
      }
      // Tokens are left as-is
    }

    return result
  }

  /**
   * Merge two groups using deep merge semantics
   * Per DTCG spec Section 6.4.3:
   * - Same path = local overrides inherited
   * - Different paths = merge (both exist)
   * - Complete token replacement (not property-by-property merge)
   */
  private mergeGroups(inherited: TokenGroup, local: TokenGroup, stripExtends = true): TokenGroup {
    // Start with a copy of inherited group
    const result: TokenGroup = { ...inherited }

    // Apply local properties and tokens
    for (const [key, value] of Object.entries(local)) {
      // Only strip $extends on the group currently being resolved; nested subgroups resolve theirs later
      if (stripExtends && key === '$extends') {
        continue
      }

      // Group properties: local overrides inherited
      if (key.startsWith('$')) {
        result[key] = value
        continue
      }

      // Check if this key exists in inherited
      const inheritedValue = inherited[key]

      if (inheritedValue == null) {
        // New token/group: add it
        result[key] = value
        continue
      }

      // Both tokens or non-group/type mismatch: local overrides
      if (!this.isGroup(inheritedValue) || !this.isGroup(value)) {
        result[key] = value
        continue
      }

      // Both groups: deep merge recursively, preserving any unresolved child $extends
      result[key] = this.mergeGroups(inheritedValue, value, false)
    }

    return result
  }

  /**
   * Parse a group reference (alias or JSON Pointer format) into path segments
   * Supports: "{group.name}" or "#/group/name" (RFC 6901 URI fragment encoding)
   */
  private parseGroupReference(ref: string): string[] {
    // Alias format: {group.name}
    if (ref.startsWith('{') && ref.endsWith('}')) {
      return ref.slice(1, -1).split('.')
    }

    // JSON Pointer format: #/group/name (RFC 6901 §6: percent-decode fragment, then split and unescape ~1/~0)
    if (ref.startsWith('#/')) {
      try {
        return JsonPointer.decode(decodeURIComponent(ref.slice(1))).map(String)
      } catch {
        throw new ValidationError(
          `Invalid group reference format: "${ref}". ` +
            `Use alias syntax "{group.name}" or JSON Pointer "#/group/name".`,
          [{ message: `Invalid group reference format: "${ref}".` }],
        )
      }
    }

    // Invalid format
    throw new ValidationError(
      `Invalid group reference format: "${ref}". ` +
        `Use alias syntax "{group.name}" or JSON Pointer "#/group/name".`,
      [{ message: `Invalid group reference format: "${ref}".` }],
    )
  }

  /**
   * Locate and classify the target node in the token collection by path segments
   */
  private findTarget(
    parts: string[],
    collection: TokenCollection,
  ):
    | { kind: 'missing' }
    | { kind: 'token' }
    | { kind: 'non-group' }
    | { kind: 'group'; group: TokenGroup } {
    let current: unknown = collection
    for (const part of parts) {
      if (current == null || typeof current !== 'object') {
        return { kind: 'missing' }
      }
      current = (current as Record<string, unknown>)[part]
    }

    if (current == null) {
      return { kind: 'missing' }
    }
    if (this.isToken(current)) {
      return { kind: 'token' }
    }
    if (!this.isGroup(current)) {
      return { kind: 'non-group' }
    }
    return { kind: 'group', group: current }
  }

  /**
   * Type guard: check if value is a token
   */
  private isToken(value: unknown): value is Token {
    return isTokenLike(value)
  }

  /**
   * Type guard: check if value is a group
   */
  private isGroup(value: unknown): value is TokenGroup {
    return (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      !('$value' in value) &&
      !('$ref' in value)
    )
  }
}
