# DRAINLAB v0.61 — agent native preview

Source base: DRAINLAB_DUO_FRONTEND_v051.zip (Google Drive), SHA256 b9018dd82a89bc304ff56a92bc0ced326e622a905e68722f6973b4e2b7c470b2.
Decode frontend-overlay.zip.b64 using base64 --decode. Verify SHA256 758f420d56eb3de453f08ea50b554a0eea06fc4e9b6e51d14a2bd8681f8042fb (23,373 bytes).
Extract base excluding dist/*, then overlay with overwrite; npm ci, VITE_USE_MOCKS=false npm run build. Use /api reverse proxy to the existing Render service.
Backend version 0.6.1, tested commit f056db5ab57d697e8ab0401ea3eab49040d32f8a. Compare is opt-in on local/urban request. Exact initial state and effective rainfall; options are hypothetical 15% reduction of effective runoff and localized 500 m³/h pump. No feasibility, cost, downstream discharge, empirical flood prediction or hydraulic river coupling asserted. CNN-GRU shadow remains a separate dry closed window. Orchestration is deterministic, not LLM-based. Existing production UI not replaced. Native preview deployment dpl_6XBXac3x6wKkLtKRzHGVkNVYfATG READY; typecheck and Vite build passed. Browser visual E2E pending. No secret or confidential source included.
