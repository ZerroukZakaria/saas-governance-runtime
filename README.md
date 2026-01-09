# saas-governance-runtime

> **SaaS Governance Specification v1.0.0**

## Purpose

This repository is the **authoritative governance and runtime policy kernel** of a capability-driven SaaS platform.

**This is NOT an application.**  
**This is NOT an MVP.**  
**This is a policy and enforcement kernel.**

## Governance Authority

- Architecture is defined by **contracts**, not by code.
- Runtime enforcement is **mandatory**.
- AI is allowed to **implement**, never to **define system boundaries**.

## Core Governance Laws

| #   | Law                                        | Description                                                                 |
| --- | ------------------------------------------ | --------------------------------------------------------------------------- |
| 1   | Capabilities are contracts, not code       | Capabilities define what CAN be done, not HOW it is done                    |
| 2   | Only LEAF capabilities may be billable     | Parent/composite capabilities cannot have billing attached                  |
| 3   | Billing is orthogonal to permissions       | Having permission does not imply billing; billing does not grant permission |
| 4   | Authorization is delegation, not existence | Access is granted through explicit delegation chains                        |

## Repository Structure

```
/governance/          # Immutable governance documents and registries
/mcp/                 # MCP prompt packs for AI-assisted governance
/src/                 # Runtime enforcement implementation
  /core/              # Core execution gate runtime
  /services/          # Platform services
  /modules/           # Feature modules (governed)
```

## Execution Gate

All runtime operations MUST pass through the **Execution Gate**. The Execution Gate enforces:

1. Capability verification
2. Authorization chain validation
3. Billing eligibility checks
4. Audit logging

No capability may be exercised without passing the Execution Gate.

## Usage

```bash
npm install
npm run build
```

## License

Proprietary. All rights reserved.

---

**Governance Version:** 1.0.0  
**Schema Version:** 1.0.0  
**Last Updated:** 2026-01-09
