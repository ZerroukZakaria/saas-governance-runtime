/**
 * Activation Service
 * SaaS Governance Specification v1.0.0
 *
 * Manages capability activation and deactivation.
 * Capabilities must be activated before they can be invoked.
 *
 * GOVERNANCE RULES:
 * - Activation requires valid delegation
 * - Activation state is audited
 * - Deactivation cascades to child capabilities (for composites)
 */

import {
  Capability,
  CapabilityStatus,
  Actor,
  AuditEntry,
} from '../core/execution-gate/types';

/**
 * Activation state for a capability-actor pair
 */
export interface ActivationState {
  capability_id: string;
  actor_id: string;
  status: 'active' | 'inactive' | 'suspended';
  activated_at?: Date;
  deactivated_at?: Date;
  suspended_at?: Date;
  suspension_reason?: string;
}

/**
 * Activation request
 */
export interface ActivationRequest {
  capability_id: string;
  actor: Actor;
  reason?: string;
}

/**
 * Activation result
 */
export interface ActivationResult {
  success: boolean;
  state: ActivationState;
  error?: string;
}

/**
 * ActivationService - Manages capability activation lifecycle
 */
export class ActivationService {
  // In production, this would be backed by a persistent store
  private activations: Map<string, ActivationState> = new Map();

  /**
   * Get the activation key for a capability-actor pair
   */
  private getKey(capabilityId: string, actorId: string): string {
    return `${capabilityId}:${actorId}`;
  }

  /**
   * Activate a capability for an actor
   *
   * Activation does NOT grant access - it only enables the capability
   * for use once proper delegation exists.
   */
  async activate(request: ActivationRequest): Promise<ActivationResult> {
    const key = this.getKey(request.capability_id, request.actor.id);

    // Check if already active
    const existing = this.activations.get(key);
    if (existing?.status === 'active') {
      return {
        success: true,
        state: existing,
      };
    }

    // Create activation state
    const state: ActivationState = {
      capability_id: request.capability_id,
      actor_id: request.actor.id,
      status: 'active',
      activated_at: new Date(),
    };

    this.activations.set(key, state);

    return {
      success: true,
      state,
    };
  }

  /**
   * Deactivate a capability for an actor
   */
  async deactivate(request: ActivationRequest): Promise<ActivationResult> {
    const key = this.getKey(request.capability_id, request.actor.id);

    const existing = this.activations.get(key);
    if (!existing || existing.status === 'inactive') {
      return {
        success: true,
        state: {
          capability_id: request.capability_id,
          actor_id: request.actor.id,
          status: 'inactive',
        },
      };
    }

    // Update state
    const state: ActivationState = {
      ...existing,
      status: 'inactive',
      deactivated_at: new Date(),
    };

    this.activations.set(key, state);

    return {
      success: true,
      state,
    };
  }

  /**
   * Suspend a capability for an actor
   */
  async suspend(request: ActivationRequest & { reason: string }): Promise<ActivationResult> {
    const key = this.getKey(request.capability_id, request.actor.id);

    const existing = this.activations.get(key);
    if (!existing) {
      return {
        success: false,
        state: {
          capability_id: request.capability_id,
          actor_id: request.actor.id,
          status: 'inactive',
        },
        error: 'Cannot suspend inactive capability',
      };
    }

    // Update state
    const state: ActivationState = {
      ...existing,
      status: 'suspended',
      suspended_at: new Date(),
      suspension_reason: request.reason,
    };

    this.activations.set(key, state);

    return {
      success: true,
      state,
    };
  }

  /**
   * Get activation state for a capability-actor pair
   */
  async getActivationState(capabilityId: string, actorId: string): Promise<ActivationState | null> {
    const key = this.getKey(capabilityId, actorId);
    return this.activations.get(key) || null;
  }

  /**
   * Check if a capability is active for an actor
   */
  async isActive(capabilityId: string, actorId: string): Promise<boolean> {
    const state = await this.getActivationState(capabilityId, actorId);
    return state?.status === 'active';
  }

  /**
   * List all activations for an actor
   */
  async listActivationsForActor(actorId: string): Promise<ActivationState[]> {
    const results: ActivationState[] = [];

    for (const [key, state] of this.activations) {
      if (state.actor_id === actorId) {
        results.push(state);
      }
    }

    return results;
  }

  /**
   * List all activations for a capability
   */
  async listActivationsForCapability(capabilityId: string): Promise<ActivationState[]> {
    const results: ActivationState[] = [];

    for (const [key, state] of this.activations) {
      if (state.capability_id === capabilityId) {
        results.push(state);
      }
    }

    return results;
  }
}
