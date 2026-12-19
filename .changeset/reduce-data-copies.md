---
'@sap-ai-sdk/ai-api': patch
'@sap-ai-sdk/foundation-models': patch
'@sap-ai-sdk/langchain': patch
'@sap-ai-sdk/orchestration': patch
'@sap-ai-sdk/rpt': patch
---

[impr] Reduce unnecessary data copies and intermediate allocations across RPT payload preparation, orchestration streaming and request assembly, LangChain message/config mapping, Azure OpenAI batch input creation, and deployment resolution.
