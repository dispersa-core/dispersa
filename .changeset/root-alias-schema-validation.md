---
'dispersa': patch
---

Allow a trailing `.$root` segment in DTCG curly-brace token aliases (such as `{color.brand.$root}`) while keeping group-only `$extends` references strict, and honour `validation.mode` (`error`, `warn`, `off`) for inline resolver documents in `build()`.
