import type { FinssecStepDef } from "./types";

export const FINSEC_STEPS: FinssecStepDef[] = [
  { id: "discovery", index: 1, label: "Discovery Scan", vector: "surface", mode: "local", description: "Inventory local collections, browser storage, and service-worker presence." },
  { id: "pii-sweep", index: 2, label: "Email/Phone/Username Sweep", vector: "identity", mode: "local", description: "Scan application records for emails, phones, IBANs, addresses, and usernames." },
  { id: "broker-audit", index: 3, label: "Data Broker Audit", vector: "broker", mode: "toolchain", description: "Check external data-broker exposure via an installed OSINT toolchain." },
  { id: "sanctions-pep", index: 4, label: "Sanctions/PEP Check", vector: "financial", mode: "toolchain", description: "Screen entities against sanctions and PEP lists via external feeds." },
  { id: "redaction", index: 5, label: "Presidio Redaction Pass", vector: "privacy", mode: "local", description: "Flag documents whose notes/content contain PII that would be redacted." },
  { id: "cache-wipe", index: 6, label: "Device & App Cache Wipe", vector: "device", mode: "local", description: "Enumerate cache-like browser storage keys without deleting anything." },
  { id: "browser-cleanup", index: 7, label: "Browser & Email Cleanup", vector: "browser", mode: "toolchain", description: "Clean browser and email footprints via an installed external toolchain." },
  { id: "ai-training", index: 8, label: "AI Training Data Check", vector: "ai-data", mode: "local", description: "Find records and stored keys likely to leak into AI provider requests." },
  { id: "face-search", index: 9, label: "Face-Search Inversion Scan", vector: "biometric", mode: "toolchain", description: "Check face-search exposure via an installed external toolchain." },
  { id: "dark-web", index: 10, label: "Dark-Web Footprint", vector: "darkweb", mode: "toolchain", description: "Check dark-web mirrors via an installed Tor/OSINT toolchain." },
  { id: "ai-threat", index: 11, label: "AI Threat Vector Review", vector: "ai-threat", mode: "local", description: "Classify collected findings as AI-assisted threat vectors by rule." },
  { id: "overlap", index: 12, label: "Cross-Vector Overlap Validation", vector: "compound", mode: "local", description: "Validate compound risk where findings span multiple vectors." },
  { id: "report", index: 13, label: "Report Generation", vector: "report", mode: "local", description: "Assemble the deterministic sweep report, score, heatmap, and timeline." },
  { id: "seal", index: 14, label: "Final Audit Seal", vector: "seal", mode: "local", description: "Prepare the report for cryptographic sealing by the caller." },
  { id: "done", index: 15, label: "Done", vector: "done", mode: "local", description: "Sweep complete." },
];
