# FINSEC Dev Brief — Sovereign Family Office FINSEC OS (v1.0)

> Project: `sudo-prog/FAMLY-Office` (private) · Live: https://family-office-blush.vercel.app
> Author: chief-of-staff (BE) · Date: 2026-12-16 · Status: **Phase 0 implemented; Phase 1+ scheduled**
> Scope of this document: the *corrected* engineering brief. It supersedes the raw
> design brief circulated on 2026-12-16 wherever the two disagree. Every correction
> below is marked **[CORRECTED]** and states the verified fact and its source.

---

## 1. Goal

Turn the existing FAMLY-Office stack into the main application of a **sovereign
family-office operating system** that boots from a USB stick, and add a **FINSEC**
department (privacy / OPSEC / exposure-management) with a single **"Run FINSEC"**
action that produces a signed, exportable audit report.

Non-goals for v1 (explicitly out of scope, see §8): physical hardware, RED/BLUE
agent swarms, YubiKey hardware integration, and any component that requires a
long-running server process.

---

## 2. [CORRECTED] The brief's repo layout does not match this repository

The raw brief assumed a FastAPI backend (`backend/app/routers/finsec/…`) and a
separate `frontend/` React app. **FAMLY-Office has neither.** The actual stack is:

| Concern | Reality in this repo |
|---|---|
| Frontend | `artifacts/family-office/` — React 19, Vite 5, Tailwind 4, shadcn/ui, wouter router, `@tanstack/react-query`, Recharts, lucide-react |
| API (production) | `api/[...path].js` at **repo root** — Vercel serverless catch-all, in-memory seed data, no DB |
| API (local/dev) | `artifacts/api-server/` — Express + Drizzle + Postgres; **not deployed** |
| Contracts | `lib/api-zod/` (Zod, generated) · `lib/api-client-react/` (typed hooks) |
| Schema | `lib/db/src/schema/*` — Drizzle/Postgres |
| Build | `pnpm --filter @workspace/family-office run build` (Vite + `scripts/downlevel-colors.mjs`) |
| Deploy | Vercel from the **repo root** (`vercel.json` → `outputDirectory: artifacts/family-office/dist`) |

**Decision:** FINSEC v1 is implemented **inside the existing stack** — no FastAPI,
no second frontend, no new deploy target. Rationale: adding a parallel Python
service would double the build/deploy surface for zero user-visible gain, and the
sovereignty requirement ("nothing leaves the stick") is *better* served by a
client-side engine.

---

## 3. [CORRECTED] Tails facts (verified 2026-12-16 against tails.net)

| Brief said | Verified fact | Source |
|---|---|---|
| "Tails 7.19 (Dec 2026)" | ✅ **Correct.** 7.19 released 2026-12-08; Debian 13 (Trixie), GNOME 48, kernel 6.12.121, Tor Browser 16.0.4, Tor 0.4.9.18, LibreOffice 26.8.3 | tails.net/news/version_7_19 |
| `git clone --depth 1 https://gitlab.tails.boum.org/tails/tails.git` | **Wrong host and wrong clone mode.** Use `https://gitlab.tails.net/tails/tails.git`, **full clone**, then `git checkout stable && git submodule update --init`. A shallow clone breaks the build system (it needs git history for versioning/reproducibility) | tails.net/contribute/build, tails.net/contribute/git |
| `sudo apt install live-build cdebootstrap debootstrap qemu-utils` then `rake iso` | **Wrong build system.** Tails does **not** use live-build/debootstrap. The supported build is `rake build` inside a **Vagrant + libvirt** VM. Host deps: `psmisc git dpkg-dev rake libvirt-daemon-system dnsmasq-base ebtables faketime jq pigz qemu-system-x86 qemu-utils vagrant vagrant-libvirt vmdb2`, plus KVM and groups `kvm libvirt libvirt-qemu`. Host needs Debian Trixie+, ≥1.5 GiB RAM, 20 GB in `$HOME`, 5 GB in `/tmp`, 5–20 GB in `/var/lib` | tails.net/contribute/build |
| "1–2 hours on decent hardware" | Plausible but under-specified. `rake build` produces **both** `tails-*.usb` and `tails-*.iso`; then `rake vm:halt`. Budget **30+ GB disk** and a KVM-capable host. On the ThinkPad (19 GB free, no KVM confirmed) this **cannot** run — it needs a dedicated build host | tails.net/contribute/build |
| `tor-browser-launcher` apt package | **No such Debian package** (Debian ships `torbrowser-launcher`), and it is unnecessary: **Tor Browser ships with Tails already** (16.0.4 in 7.19) | tails.net/doc/persistent_storage/additional_software |
| `apt-get install libreoffice` | Unnecessary — **LibreOffice ships with Tails** (26.8.3 in 7.19) | tails.net/news/version_7_19 |
| `age-plugin-yubikey` | Not a stock Debian package; the YubiKey/age integration is a **source-build** of `yubikey-agent` + the age plugin. Deferred to Phase 5 (hardware) | — |
| `ExecStart=/usr/bin/startxfce4`, `User=root` | **Wrong desktop and wrong privilege.** Tails 7.19 ships **GNOME 48**; there is no `startxfce4`. A root-run desktop service is the opposite of the Tails model (session user is `amnesia`). Launcher integration = **GNOME autostart** (`.desktop` in `~/.config/autostart`) + a `User=amnesia` user unit if a service is genuinely needed | tails.net, GNOME 48 in 7.19 notes |
| `sudo chroot /media/live/amd64/live/persistence.conf` | **Wrong path.** The persistence config is `/live/persistence/TailsData_unlocked/persistence.conf`; the persistent-folder destination is `/home/amnesia/Persistent` | tails.net/contribute/design/persistence |
| `rsync --delete ~/FAMLY-Office/ /media/live/amd64/live/persistence/famly-office/` | **Wrong path + dangerous flag.** Destination is `/home/amnesia/Persistent/famly-office`; `--delete` on a persistence folder can erase unrelated persisted data | tails.net/contribute/design/persistence |
| "sudo su … npm install … npm run dev" | **Wrong toolchain.** FAMLY-Office is a **pnpm** monorepo: `pnpm install --frozen-lockfile` then `pnpm --filter @workspace/family-office run build` and `run preview` (or the repo's `docker-compose.yml`). Tails also has no systemd unit for this by default | repo `package.json`, `pnpm-workspace.yaml` |
| "Additional Software" feature | ✅ Correct name in 7.19, but it was **renamed to "Debian Packages"** in 7.19 (and "Applications" → "Data from Included Apps") | tails.net/news/version_7_19 |

**[CORRECTED] Verified-good parts of the brief** that we keep: the 15-step
FINSEC sequence and its ordering; the vector-overlap philosophy (Vanish+Spectral,
Presidio+redaction, Sherlock+Clearfront, FinCrimeRadar+sanctions, leak mirrors+Tor,
weekly re-sweep+audit trail); the local-only execution model; the tool-registry
upgrade concept; the 52-week exposure graph and accountant/lawyer CSV export;
and the physical-product north star (pre-loaded stick → encrypted LUKS volume →
fingerprint reader → aluminium case).

---

## 4. Architecture decision — FINSEC runs client-side, by design

The sovereignty requirement is "everything runs 100% locally on the Tails USB; no
data ever leaves the stick." A **server-side** sweep would contradict that (the
prod backend is a stateless Vercel mock; the local backend is Express+Postgres
and is not deployed). So:

- **The FINSEC engine is a pure, dependency-free TypeScript library** in
  `artifacts/family-office/src/lib/finsec/` — no network calls, no `fetch`, no
  telemetry. It runs in the browser, inside the Tails session, next to the data.
- **History is local** (`localStorage`, key `fo-finsec-history-v1`) — the 52-week
  graph is per-device and survives on the stick's Persistent Storage.
- **Vault integration reuses the existing documents API** (`POST /api/documents`)
  — "Add to Family Office Vault" writes the signed report as a document. No new
  backend route is invented.
- **Tool installs are Phase 2.** A browser cannot clone a Git repo, and letting a
  web page shell out to `git clone` on arbitrary input is exactly the "AI agent
  auto-installs whatever URL you paste" risk. v1 instead ships a **validated tool
  registry** (HTTPS github.com only, owner/repo charset enforced) plus a
  generated install command for the Tails box. Auto-install lands with a real
  local backend in Phase 2.

### 4.1 Honesty contract (binding on the engine)

The engine **never fabricates a finding.** Each of the 15 steps is one of:

- `mode: "local"` — a real check executed against the app's own data in this
  browser. It may legitimately report **zero** findings.
- `mode: "toolchain"` — requires an external tool (Tor, data-broker API, sanctions
  feed, face-search, dark-web mirror). It is reported as **`skipped`** with a
  truthful summary stating the toolchain is not installed and that **no external
  lookup was performed**. It never emits findings.

Toolchain steps in v1: `broker-audit`, `sanctions-pep`, `browser-cleanup`,
`face-search`, `dark-web`. Local steps: `discovery`, `pii-sweep`, `redaction`,
`cache-wipe`, `ai-training`, `ai-threat`, `overlap`, `report`, `seal`, `done`.

### 4.2 Data minimisation (binding on the engine)

Findings carry **kinds and counts, not payloads**. A finding may name a
localStorage **key name** that looks secret; it must never carry the **value**.
Document bodies are never echoed into a finding — only the PII *kinds* detected.

### 4.3 Scoring (deterministic, documented in code)

Severity weights: `critical 25 · high 12 · medium 5 · low 2 · info 0`.
`exposureScore = round(min(100, Σ weights))`; eliminated findings contribute 0.
Bands: `0–14 minimal · 15–39 guarded · 40–69 elevated · 70–100 critical`.
Heatmap = per-vector score (capped at 100) + finding count. Compound-overlap
findings are synthesised for every vector pair present in ≥2 vectors.

### 4.4 Sealing (HMAC, user-controlled)

Report → canonical JSON (sorted keys, `seal` omitted) → `payloadHash` (SHA-256)
→ `signature` (HMAC-SHA256). The key is derived from a **user passphrase** via
PBKDF2-SHA256 at **600,000 iterations** (the same iteration count the app's own
PIN gate uses — 100k is rejected by the app's `timingSafeEqual` path, so v1
matches 600k). `verifyReportSeal` recomputes and compares: any mutation of the
report invalidates the seal. The passphrase never leaves the device.

---

## 5. The 15 steps (contract)

| # | id | Label | Mode | Vector | What it actually does in v1 |
|---|---|---|---|---|---|
| 1 | `discovery` | Discovery Scan | local | surface | Inventories local records + localStorage keys + service-worker presence |
| 2 | `pii-sweep` | Email/Phone/Username Sweep | local | identity | Regex sweep for email / phone / IBAN / address / username across entities, documents, watchlist, notifications |
| 3 | `broker-audit` | Data Broker Audit | **toolchain** | broker | **skipped** — no broker API/toolchain present, no external lookup performed |
| 4 | `sanctions-pep` | Sanctions/PEP Check | **toolchain** | financial | **skipped** — no sanctions/PEP dataset present |
| 5 | `redaction` | Presidio Redaction Pass | local | privacy | Flags documents whose notes/content contain PII; reports kinds + count only |
| 6 | `cache-wipe` | Device & App Cache Wipe | local | device | Lists cache/scratch/draft localStorage keys (**never deletes**) |
| 7 | `browser-cleanup` | Browser & Email Cleanup | **toolchain** | browser | **skipped** — requires Tor/session tooling outside the app |
| 8 | `ai-training` | AI Training Data Check | local | ai-data | Counts records eligible for outbound AI context; flags secret-looking key **names** |
| 9 | `face-search` | Face-Search Inversion Scan | **toolchain** | biometric | **skipped** — no face-search toolchain present |
| 10 | `dark-web` | Dark-Web Footprint | **toolchain** | darkweb | **skipped** — requires Tor + leak mirrors |
| 11 | `ai-threat` | AI Threat Vector Review | local | ai-threat | Re-classifies identity/ai-data/biometric/darkweb findings as AI-assisted threat vectors |
| 12 | `overlap` | Cross-Vector Overlap Validation | local | compound | Synthesises overlap findings across vector pairs |
| 13 | `report` | Report Generation | local | report | Assembles the report payload |
| 14 | `seal` | Final Audit Seal | local | seal | Summary step; sealing itself is `signReport()` at export time |
| 15 | `done` | Done | local | done | Terminal step |

Progress semantics: `onStep(result, { index, total: 15, percent })`, `percent =
round(index/15*100)`, emitted after each step, monotonically increasing to 100.

---

## 6. UI surface (v1)

Route `/finsec`, added to the Business nav group.

- **RunSweepButton** — launches the sweep, disabled while running, live percent.
- **PacmanProgress** — 15-step pacman-style progress rail + percentage + current step.
- **StepCard** — one per step; shows status (`done`/`skipped`/`failed`), mode
  badge, summary, finding count; expandable to the findings it produced.
- **ReportDashboard** — exposure score + band, risk heatmap (per vector), the
  elimination timeline, drill-down into findings, HMAC seal + verify, export
  (JSON / CSV / print-to-PDF), "Add to Family Office Vault", and the tool registry.
- **History tab** — 52-week exposure series, last-10 comparison, CSV export.

Mobile standard applies: 44×44 px tap targets, no horizontal overflow at 390 px
(see `MOBILE-UI-STANDARD.md`).

---

## 7. Deliverables of Phase 0 (this session)

1. `docs/FINSEC-Dev-Brief.md` — this document.
2. `dev_roadmap.md` — FINSEC section pointing here.
3. `artifacts/family-office/src/lib/finsec/` — engine (types, steps, pii, score,
   sign, history, registry, engine, index) + unit tests.
4. `artifacts/family-office/src/components/finsec/` + `src/pages/finsec.tsx` —
   UI, wired into `App.tsx` and `components/layout.tsx`.
5. `scripts/build-tails-iso.sh`, `scripts/install-famly.sh`,
   `scripts/redblue-agent.sh` — corrected, `bash -n` clean, **not executed**
   (no KVM / insufficient disk on this host).

**Verification gate for Phase 0:** engine unit tests pass (`tsx --test`),
`pnpm --filter @workspace/family-office run build` exits 0, `tsc` reports zero
new errors in the new files, the `/finsec` route renders in a real browser with
zero console errors, and a real screenshot is attached to the handoff.

---

## 8. Roadmap (phases, gates and owners)

### Phase 0 — FINSEC v1 in FAMLY-Office *(this session)*
Engine + UI + corrected scripts + docs. Gate: tests green, build green, browser-verified.

### Phase 1 — Tails ISO build *(requires a dedicated build host)*
Gate: a KVM-capable Debian Trixie+ host with 30+ GB free disk.
Steps: install host deps → full clone of `gitlab.tails.net/tails/tails.git` →
`git checkout stable && git submodule update --init` → apply
`config/chroot_local-hooks/` customisation → `rake build` → `rake vm:halt` →
`sha256sum tails-*.iso` → verify the image boots in a VM.
**Blocked on this host** (19 GB free, KVM unconfirmed, 4 GB swap nearly full) —
do not attempt here.

### Phase 2 — Persistence + FAMLY-Office on the stick
Enable the **Persistent Folder** feature; install to `/home/amnesia/Persistent/famly-office`;
`pnpm install --frozen-lockfile` + build + preview as a `User=amnesia` unit;
GNOME autostart `.desktop` for the launcher. Gate: reboot the stick, unlock
persistence, confirm the app launches with data intact and nothing outside the stick was written.

### Phase 3 — Real toolchain (the 5 skipped steps)
Install Vanish / Spectral / Presidio / FinCrimeRadar / Sherlock / Clearfront on
the Tails box via the registry's install commands, then replace each `skipped`
step with a real adapter. Gate: each of the 5 steps reports `done` with real
findings, and the toolchain state is reported as `installed`.

### Phase 4 — FINSEC server-side (optional)
Deploy `artifacts/api-server` + Postgres so sweeps/history can run headless and
be signed with a server-held key (HMAC key custody moves to the server; the
client keeps the passphrase flow for air-gapped use). Gate: `DATABASE_URL`
provisioned, `pnpm db:push` applied, `/api/finsec/*` live.

### Phase 5 — RED / BLUE teams (Q2 2027, per brief)
BLUE: defensive auto-patching + tool updates. RED: attack simulation against a
sandboxed, synthetic dataset — **no personal data, no external targets**. Gate:
both run sandboxed; every RED finding is handed to BLUE and the patch is logged.

### Phase 6 — Physical product
Pre-loaded Tails image, encrypted LUKS volume, fingerprint reader (age +
`yubikey-agent` built from source — not a stock package), engraved logo,
aluminium case. Gate: full boot → sweep → seal → power-off trace test.

---

## 9. Security invariants (any future phase must preserve)

1. FINSEC never makes a network request. No telemetry, no remote lookups.
2. The engine never emits secret **values** — kinds, counts and key **names** only.
3. Reports are sealed with a user-held passphrase; the passphrase is never stored.
4. No tool install runs from a URL pasted into a web page (Phase 3 installs are
   explicit, local, and audited).
5. `git submodule add` of third-party OPSEC tools is a **user decision** — the
   registry documents the command, it does not execute it.
6. The FINSEC route is inside the existing PIN gate like every other route.
7. Exports are explicit user actions; nothing is uploaded anywhere.

---

## 10. Open items for the owner

- Build-host choice for Phase 1 (needs KVM + 30 GB free disk).
- Whether Phase 4 (server-side FINSEC with a server-held HMAC key) is wanted, or
  the client-only, air-gapped model is the final posture.
- Submodule vs. plain-clone for the Phase 3 tools (submodule pins commits;
  clone is easier for local patching).
- YubiKey: which hardware, and whether Phase 6 needs passkey-style enrolment.
