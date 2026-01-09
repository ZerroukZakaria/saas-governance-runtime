# Governance Documents

> **IMMUTABLE GOVERNANCE LAYER**

This directory contains the authoritative governance documents and machine-readable registries for the SaaS platform.

## Contents

| Document                    | Purpose                          | Mutability  |
| --------------------------- | -------------------------------- | ----------- |
| `SaaS-Governance-v1.0.0.md` | Master governance specification  | IMMUTABLE   |
| `capability-registry.yaml`  | Canonical capability definitions | APPEND-ONLY |
| `billing-registry.yaml`     | Billing plan and metering rules  | VERSIONED   |
| `execution-gate-spec.yaml`  | Execution gate contract          | IMMUTABLE   |

## Governance Laws

These laws are **non-negotiable** and must be enforced at runtime:

1. **Capabilities are contracts, not code** — A capability is a declaration of intent, not an implementation.
2. **Only LEAF capabilities may be billable** — Composite/parent capabilities cannot have direct billing.
3. **Billing is orthogonal to permissions** — Billing and authorization are independent dimensions.
4. **Authorization is delegation, not existence** — Access requires explicit delegation; capability existence does not grant access.

## Modification Rules

- Governance documents require **governance council approval**
- Registry changes must be **backward compatible**
- All changes must be **auditable** and **traceable**
- AI agents may **propose** changes but never **approve** them

## Versioning

Governance follows strict semantic versioning:

- **MAJOR**: Breaking governance changes (requires migration)
- **MINOR**: New capabilities or rules (backward compatible)
- **PATCH**: Clarifications and corrections (no behavioral change)

---

**Authority:** SaaS Governance Council  
**Version:** 1.0.0
