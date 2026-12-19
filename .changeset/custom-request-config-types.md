---
'@sap-ai-sdk/core': patch
'@sap-ai-sdk/rpt': patch
'@sap-ai-sdk/tabpfn': patch
'@sap-ai-sdk/orchestration': patch
'@sap-ai-sdk/tabular-orchestration': patch
---

[compat] Use `CustomRequestConfig` from @sap-ai-sdk/core consistently for request options.
The headers and params properties are now explicitly typed as records rather than accepted through the catch-all index signature, so callers passing non-record values may need to update their request configuration.
