# FAMLY-Office — Sovereign Wealth OS

FAMLY-Office is a private, local-first, sovereign wealth management platform designed specifically for high-net-worth families and family offices. It combines the analytical power of a Bloomberg terminal with the intuitive design of Apple's ecosystem, ensuring that sensitive financial data remains entirely within the user's control with zero cloud exposure.

🚀 **[Live Demo](https://family-office-blush.vercel.app/)** — Visit the live Vercel deployment (PIN: `000000` for first-run)

## Core Principles

- **Local-First Architecture** — All wealth data resides in your private PostgreSQL database; it never leaves your secure environment.
- **Zero-Trust AI** — Portfolio data is never sent to cloud AI. Only public research queries are routed to cloud providers, while sensitive analysis is handled by local LLMs.
- **Sovereign Control** — No third-party data brokers, no telemetry, and no reliance on external financial APIs.
- **Secure by Design** — Document vaults are AES-256 encrypted and PIN-locked for every session.

## Key Features

### 📈 Portfolio & Wealth Management
- **Comprehensive Asset Register** — Full CRUD for all asset classes (property, equities, crypto, superannuation, bank accounts, bonds, business interests) with multi-currency support and live FX conversion.
- **Net Worth Analytics** — Automated daily snapshots and historical sparkline charts to track wealth growth over time.
- **Rebalancing Tools** — Set target allocation percentages via interactive sliders and receive detailed gap analysis for required buy/sell actions.
- **Allocation Dashboards** — Visual concentration warnings and donut charts for instant portfolio oversight.

### 📑 Transaction & Tax Ledger
- **Unified Ledger** — Complete tracking of income, expenses, and transfers with detailed categorization.
- **ATO-Aligned Tax Tagging** — 15 specialized tax categories (Capital Gain, Deductible, Franked Dividend, etc.) for seamless reporting.
- **Cash Flow Analysis** — Integrated monthly income vs. expense visualization.

### 🔐 Sovereign Document Vault
- **Encrypted Store** — Securely manage documents with AI-searchable OCR text and type-coded organization.
- **Smart Import** — Automated CSV import that detects financial columns and offers bulk transaction mapping.
- **Document AI** — Query your local LLM about specific documents or entire folders without data leaving the system.

### 🏢 Entity & Business Administration
- **Legal Entity Register** — Manage trusts (family, unit, SMSF), companies (Pty Ltd, holding), and individuals.
- **Home Office Suite** — Integrated CRM, invoicing system, and billable time tracking for family business operations.

### 🤖 Zero-Trust AI Intelligence
- **Insight Engine** — Proactive analysis of concentration risk, crypto overexposure, and tax optimization opportunities.
- **Secure Chat** — On-demand portfolio AI using local LLMs (Ollama/LM Studio) for sensitive data.
- **Deep Research** — Streaming web research and academic synthesis for market intelligence.
- **Business Planning** — AI-generated VC-grade business plans and grant proposal drafting.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/ui
- **Backend:** Express 5, Node.js
- **Database:** PostgreSQL with Drizzle ORM
- **AI:** Ollama (Local), OpenAI-compatible APIs (Cloud Research)
- **Security:** AES-256 Encryption, PIN-based session locking
- **Mobile:** Expo (React Native)

## Getting Started

### Prerequisites
- Node.js (Latest LTS)
- pnpm (`npm install -g pnpm`)
- PostgreSQL instance

### Installation
```bash
# Clone the repository
git clone https://github.com/sudo-prog/FAMLY-Office.git
cd FAMLY-Office

# Install dependencies
pnpm install
```

### Development
```bash
# Run the dev server
pnpm dev

# Push database schema
pnpm db:push
```

### Deployment
- **Frontend:** Deploy via Vercel (Root directory: `artifacts/family-office`).
- **Backend:** Deploy the Express server to Railway, Render, or Fly.io.
- **Docker:** Run `docker-compose up --build` for a full-stack local deployment.

## License

This project is licensed under the MIT License.
