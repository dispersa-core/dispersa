/**
 * @fileoverview curlyBraceReference schema pattern vs `$root` aliases
 *
 * DTCG 2025.10 §6.7.2: a group's root token path includes `$root`, so an alias
 * to it is `{group.$root}`. The schema regex must accept a trailing `$root`
 * segment and nothing looser.
 */

import { beforeEach, describe, expect, it } from 'vitest'

import { SchemaValidator } from '../../../../src/validation/validator'

const srgb = { colorSpace: 'srgb', components: [0, 0.4, 0.8] }
const px = { value: 1, unit: 'px' }

const aliasErrors = (validator: SchemaValidator, reference: string) =>
  validator.validateToken({ $type: 'color', $value: reference })

describe('curlyBraceReference pattern and $root aliases', () => {
  let validator: SchemaValidator

  beforeEach(() => {
    validator = new SchemaValidator()
  })

  describe('accepts a trailing $root segment', () => {
    it.each(['{brand.$root}', '{color.action.brand.$root}', '{a.b.c.d.$root}'])(
      'accepts %s as a whole-value alias',
      (reference) => {
        expect(aliasErrors(validator, reference)).toHaveLength(0)
      },
    )

    it('accepts {group.$root} inside a shadow value', () => {
      const errors = validator.validateToken({
        $type: 'shadow',
        $value: {
          color: '{color.brand.$root}',
          offsetX: px,
          offsetY: px,
          blur: px,
          spread: px,
        },
      })
      expect(errors).toHaveLength(0)
    })

    it('accepts {group.$root} inside a border value', () => {
      const errors = validator.validateToken({
        $type: 'border',
        $value: { color: '{color.brand.$root}', width: px, style: 'solid' },
      })
      expect(errors).toHaveLength(0)
    })

    it('accepts {group.$root} inside a gradient stop', () => {
      const errors = validator.validateToken({
        $type: 'gradient',
        $value: [{ color: '{color.brand.$root}', position: 0 }],
      })
      expect(errors).toHaveLength(0)
    })

    it('accepts {group.$root} as a typography sub-value', () => {
      const errors = validator.validateToken({
        $type: 'typography',
        $value: {
          fontFamily: 'Inter',
          fontSize: '{size.body.$root}',
          fontWeight: 400,
          letterSpacing: px,
          lineHeight: 1,
        },
      })
      expect(errors).toHaveLength(0)
    })

    it('accepts a resolver with an inline token aliasing {group.$root} and its own $type', () => {
      const errors = validator.validateResolver({
        version: '2025.10',
        sets: {
          base: {
            sources: [
              {
                color: {
                  brand: { $root: { $type: 'color', $value: srgb } },
                  button: { $type: 'color', $value: '{color.brand.$root}' },
                },
              },
            ],
          },
        },
        resolutionOrder: [{ $ref: '#/sets/base' }],
      })
      expect(errors).toHaveLength(0)
    })

    it('accepts a resolver whose inline modifier context aliases {group.$root}', () => {
      const errors = validator.validateResolver({
        version: '2025.10',
        modifiers: {
          theme: {
            contexts: {
              light: [
                {
                  color: {
                    brand: { $root: { $type: 'color', $value: srgb } },
                    button: { $type: 'color', $value: '{color.brand.$root}' },
                  },
                },
              ],
              dark: [{}],
            },
            default: 'light',
          },
        },
        resolutionOrder: [{ $ref: '#/modifiers/theme' }],
      })
      expect(errors).toHaveLength(0)
    })
  })

  describe('stays strict about everything else', () => {
    it.each(['{color.brand}', '{brand}', '{color.action.brand.hover}'])(
      'still accepts the plain reference %s',
      (reference) => {
        expect(aliasErrors(validator, reference)).toHaveLength(0)
      },
    )

    it.each([
      '{brand.$root.hover}', // $root only as the trailing segment
      '{$root.brand}',
      '{brand.$rootx}',
      '{brand.$roo}',
      '{brand.$value}',
      '{brand.$type}',
      '{brand..$root}',
      '{brand.$root.}',
      '{brand.$root.$root}',
      '{.$root}',
      '{brand.$root',
      'brand.$root}',
    ])('rejects %s', (reference) => {
      expect(aliasErrors(validator, reference).length).toBeGreaterThan(0)
    })

    it('rejects {group.$root} in $extends at group and root format levels', () => {
      expect(validator.validateGroup({ $extends: '{parent.$root}' }).length).toBeGreaterThan(0)
      expect(validator.validate('format', { $extends: '{parent.$root}' }).length).toBeGreaterThan(0)
      expect(validator.validateGroup({ $extends: '{parent.child}' })).toHaveLength(0)
      expect(validator.validate('format', { $extends: '{parent.child}' })).toHaveLength(0)
    })
  })
})
