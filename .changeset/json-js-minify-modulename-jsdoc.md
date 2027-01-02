---
'dispersa': patch
---

Fix the `json` and `js` renderers ignoring `minify`, `moduleName` and nested-structure JSDoc comments (#85).

- **`minify` is now honoured by the `json` bundle preset and by the `js` standalone and bundle presets** (nested and flat structures). The `js` `generateHelper` output is minified too and stays valid, working JS. Minified JS omits comments (token JSDoc and the bundle's permutation comments), because a `//` comment cannot share a line with code.
- **`js({ preset: 'bundle', moduleName })` now declares and exports the configured name** instead of the hard-coded `tokenBundle`, including inside the generated `getTokens` helper. Without `moduleName` the bundle is still named `tokenBundle`.
- **`js({ structure: 'nested' })` now emits the `$description` and `$deprecated` comments** that the flat structure already emitted. Tokens are matched by their full path rather than their leaf segment, and composite-valued tokens (such as colors) keep their comments.
