# Modules Directory

> **GOVERNED MODULE SPACE**

This directory contains feature modules that are subject to governance rules.

## Rules

1. All modules MUST operate through the Execution Gate
2. Modules CANNOT define new capabilities - they implement existing ones
3. Module code is subordinate to governance contracts
4. All module operations are audited

## Structure

Each module should follow this structure:

```
modules/
  <module-name>/
    index.ts          # Public exports
    types.ts          # Module-specific types
    handlers/         # Capability handlers
    README.md         # Module documentation
```

## Creating a New Module

1. Verify capability exists in `/governance/capability-registry.yaml`
2. Create module directory structure
3. Implement capability handlers
4. Register handlers with Execution Gate
5. Document module in README

## Prohibited Actions

- Creating capabilities outside the registry
- Bypassing the Execution Gate
- Modifying governance documents
- Direct database access without audit

---

**Governance Version:** 1.0.0
