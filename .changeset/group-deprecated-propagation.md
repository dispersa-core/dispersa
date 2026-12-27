---
'dispersa': patch
---

Propagate group-level `$deprecated` to child tokens during flattening so inherited deprecations reach resolved tokens, the `no-deprecated-usage` lint rule, and deprecation comments and markers in rendered outputs. Treat the document root as a group: its `$type` and `$deprecated` apply to child tokens unless overridden, even without `$extends`. Untyped whole-token aliases use the referenced token's type before the group default, per DTCG 2025.10.
