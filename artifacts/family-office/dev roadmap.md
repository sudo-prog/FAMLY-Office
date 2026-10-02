# Dev Roadmap — Family Office

## 📱 Mobile UI / UX Polish
- [x] **Full UI Audit**: Inspect every route and interactive element against `MOBILE-UI-STANDARD`. [2026-09-08 — gate-interactive.mjs: 27/27 routes PASS]
- [x] **Element Remediation**: Fix spacing, font-sizes, and touch-targets in components/ and pages/. [2026-09-08 — 0 edits needed, all compliant]
- [x] **Responsive Fixes**: Resolve layout shifts and overflows on 390x844 (iPhone 12/13/14). [2026-09-08 — realOff=0, smallTaps=0, docOverflow=0 across all 27 routes]
- [ ] **Animation Polish**: Ensure consistent transitions and keyframe animations in WebView.

## 🛠️ Tech Debt / Infrastructure
- [ ] **Performance**: Optimize WebView rendering for mobile.
- [ ] **API Integration**: Ensure all new features are backed by the api-server.
- [ ] **Data Integrity**: Audit current data structures for scalability.
