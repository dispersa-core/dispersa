/**
 * @license MIT
 * Copyright (c) 2025-present Dispersa
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { describe, expectTypeOf, it } from 'vitest'

import type { LintRuleContext, LintRunner } from '../../src/lint'

describe('Lint interface contract', () => {
  it('keeps the pre-alias type fallback out of lint rule context tokens', () => {
    expectTypeOf<LintRuleContext['tokens'][string]>().not.toHaveProperty('_inheritedType')
  })

  it('keeps the pre-alias type fallback out of lint runner input tokens', () => {
    expectTypeOf<Parameters<LintRunner['run']>[0][string]>().not.toHaveProperty('_inheritedType')
  })
})
