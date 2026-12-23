---
'dispersa': patch
---

Apply DTCG `$extends` group inheritance in `TokenPipeline` (used by `resolveTokens()`, `build()`, and `lint()`) after preprocessing and before `$ref` resolution and flattening, and decode RFC 6901 URI fragment escapes (percent-encoding, `~1`, and `~0`) in `#/` JSON Pointer `$extends` references.
