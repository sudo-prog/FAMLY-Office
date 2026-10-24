# Dev Roadmap — Family Office

## 📱 Mobile UI / UX Polish
- [x] **Full UI Audit**: Inspect every route and interactive element against `MOBILE-UI-STANDARD`. [2026-09-08 — gate-interactive.mjs: 27/27 routes PASS]
- [x] **Element Remediation**: Fix spacing, font-sizes, and touch-targets in components/ and pages/. [2026-09-08 — 0 edits needed, all compliant]
- [x] **Responsive Fixes**: Resolve layout shifts and overflows on 390x844 (iPhone 12/13/14). [2026-09-08 — realOff=0, smallTaps=0, docOverflow=0 across all 27 routes]
- [x] **Vault header overflow fix**: `flex items-start justify-between` without wrap clipped the "Add Document" button (265→402) and type-filter chips (400→498) on 390px. [2026-10-25 — 4 surgical className edits in src/pages/vault.tsx (gap-3 flex-wrap, min-w-0, flex-wrap, min-w-[180px]); gate-tapscan PASS 27/27; probe-clipped-interactive 0 clipped on live; commit aceadf18]
- [ ] **Animation Polish**: Ensure consistent transitions and keyframe animations in WebView.

## 🛠️ Tech Debt / Infrastructure
- [ ] **Performance**: Optimize WebView rendering for mobile.
- [ ] **API Integration**: Ensure all new features are backed by the api-server.
- [ ] **Data Integrity**: Audit current data structures for scalability.
