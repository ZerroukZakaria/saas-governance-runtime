/**
 * Billing Service
 * SaaS Governance Specification v1.0.0
 *
 * Handles metering and billing operations.
 *
 * GOVERNANCE RULES:
 * - Billing is ORTHOGONAL to permissions (Law 3)
 * - Only LEAF capabilities may be billable (Law 2)
 * - Billing status does NOT grant access
 * - All metering must be auditable
 */

import {
  Actor,
  Capability,
  BillingPlan,
  Meter,
  MeteringResult,
  MeterQuota,
  IBillingService,
} from '../core/execution-gate/types';

/**
 * Usage record for metering
 */
export interface UsageRecord {
  id: string;
  actor_id: string;
  meter_id: string;
  units: number;
  timestamp: Date;
  period: string; // e.g., "2026-01"
}

/**
 * Actor billing context
 */
export interface ActorBillingContext {
  actor_id: string;
  plan_id: string;
  plan: BillingPlan;
  usage: Map<string, number>; // meter_id -> usage count
}

/**
 * BillingService - Implements billing and metering operations
 *
 * CRITICAL: This service enforces Law 3 - Billing is orthogonal to permissions.
 * Having a billing plan does NOT grant access to capabilities.
 * Access is determined solely by delegation chains.
 */
export class BillingService implements IBillingService {
  // In production, these would be backed by persistent stores
  private plans: Map<string, BillingPlan> = new Map();
  private meters: Map<string, Meter> = new Map();
  private actorPlans: Map<string, string> = new Map(); // actor_id -> plan_id
  private usage: Map<string, Map<string, number>> = new Map(); // actor_id -> (meter_id -> count)

  constructor() {
    this.initializeDefaultPlans();
  }

  /**
   * Initialize default billing plans from registry
   */
  private initializeDefaultPlans(): void {
    // Free plan
    this.plans.set('plan:free', {
      id: 'plan:free',
      name: 'Free Tier',
      status: 'ACTIVE',
      pricing: {
        model: 'free',
        base_amount: 0,
        currency: 'USD',
      },
      limits: {
        monthly_api_calls: 1000,
        storage_gb: 1,
        users: 3,
      },
      included_meters: [
        { meter_id: 'meter:core:read', quota: 500, period: 'monthly' },
        { meter_id: 'meter:core:write', quota: 100, period: 'monthly' },
      ],
    });

    // Professional plan
    this.plans.set('plan:professional', {
      id: 'plan:professional',
      name: 'Professional',
      status: 'ACTIVE',
      pricing: {
        model: 'subscription',
        base_amount: 49.0,
        currency: 'USD',
        billing_period: 'monthly',
      },
      limits: {
        monthly_api_calls: 50000,
        storage_gb: 50,
        users: 25,
      },
      included_meters: [
        { meter_id: 'meter:core:read', quota: 25000, period: 'monthly' },
        { meter_id: 'meter:core:write', quota: 10000, period: 'monthly' },
        { meter_id: 'meter:admin:users', quota: 100, period: 'monthly' },
      ],
    });

    // Initialize default meters
    this.meters.set('meter:core:read', {
      id: 'meter:core:read',
      capability_ref: 'urn:saas:capability:platform:core:read',
      unit: 'operations',
      aggregation: 'sum',
      reset_period: 'monthly',
    });

    this.meters.set('meter:core:write', {
      id: 'meter:core:write',
      capability_ref: 'urn:saas:capability:platform:core:write',
      unit: 'operations',
      aggregation: 'sum',
      reset_period: 'monthly',
    });
  }

  /**
   * Check if an actor is eligible for billing on a capability
   *
   * NOTE: This does NOT grant access. Access is determined by delegation.
   * This only checks if the actor has quota remaining for metering.
   */
  async checkBillingEligibility(actor: Actor, capability: Capability): Promise<boolean> {
    // Non-billable capabilities always pass billing check
    if (!capability.billable) {
      return true;
    }

    const planId = this.actorPlans.get(actor.id);
    if (!planId) {
      // No plan assigned - default to free tier
      this.actorPlans.set(actor.id, 'plan:free');
      return this.checkBillingEligibility(actor, capability);
    }

    const plan = this.plans.get(planId);
    if (!plan) {
      return false;
    }

    // Find the meter for this capability
    const meterId = capability.billing_ref;
    if (!meterId) {
      // No meter defined - pass billing check
      return true;
    }

    // Check quota
    const quota = await this.getQuotaRemaining(actor, meterId);
    if (quota === 'unlimited') {
      return true;
    }

    return quota > 0;
  }

  /**
   * Get remaining quota for a meter
   */
  async getQuotaRemaining(actor: Actor, meterId: string): Promise<number | 'unlimited'> {
    const planId = this.actorPlans.get(actor.id) || 'plan:free';
    const plan = this.plans.get(planId);

    if (!plan) {
      return 0;
    }

    // Find meter quota in plan
    const meterQuota = plan.included_meters.find((m) => m.meter_id === meterId);
    if (!meterQuota) {
      // Meter not in plan - no quota
      return 0;
    }

    if (meterQuota.quota === 'unlimited') {
      return 'unlimited';
    }

    // Get current usage
    const actorUsage = this.usage.get(actor.id);
    const currentUsage = actorUsage?.get(meterId) || 0;

    return Math.max(0, meterQuota.quota - currentUsage);
  }

  /**
   * Record usage for billing
   */
  async recordUsage(actor: Actor, meterId: string, units: number): Promise<MeteringResult> {
    // Get or create actor usage map
    let actorUsage = this.usage.get(actor.id);
    if (!actorUsage) {
      actorUsage = new Map();
      this.usage.set(actor.id, actorUsage);
    }

    // Update usage
    const currentUsage = actorUsage.get(meterId) || 0;
    const newUsage = currentUsage + units;
    actorUsage.set(meterId, newUsage);

    // Calculate quota remaining
    const quotaRemaining = await this.getQuotaRemaining(actor, meterId);

    // Determine if overage
    const isOverage = quotaRemaining !== 'unlimited' && quotaRemaining < 0;

    return {
      metered: true,
      units_consumed: units,
      quota_remaining: quotaRemaining,
      overage: isOverage,
    };
  }

  /**
   * Assign a plan to an actor
   */
  async assignPlan(actorId: string, planId: string): Promise<boolean> {
    const plan = this.plans.get(planId);
    if (!plan) {
      return false;
    }

    this.actorPlans.set(actorId, planId);
    return true;
  }

  /**
   * Get actor's current plan
   */
  async getActorPlan(actorId: string): Promise<BillingPlan | null> {
    const planId = this.actorPlans.get(actorId);
    if (!planId) {
      return null;
    }

    return this.plans.get(planId) || null;
  }

  /**
   * Get usage summary for an actor
   */
  async getUsageSummary(actorId: string): Promise<Map<string, number>> {
    return this.usage.get(actorId) || new Map();
  }

  /**
   * Reset usage for a new billing period
   */
  async resetUsage(actorId: string): Promise<void> {
    this.usage.set(actorId, new Map());
  }
}
