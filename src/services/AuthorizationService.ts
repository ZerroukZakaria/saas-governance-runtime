/**
 * Authorization Service
 * SaaS Governance Specification v1.0.0
 *
 * Manages delegation and access control.
 *
 * GOVERNANCE RULES:
 * - Authorization is DELEGATION, not existence (Law 4)
 * - Capability existence does NOT grant access
 * - Access requires EXPLICIT delegation chain
 * - All delegations are auditable
 */

import {
  Actor,
  Delegation,
  DelegationChain,
  DelegationScope,
  IAuthorizationService,
} from '../core/execution-gate/types';

/**
 * Delegation request
 */
export interface DelegationRequest {
  delegator_id: string;
  delegate_id: string;
  capability_id: string;
  scope?: DelegationScope;
  expires_at?: Date;
  transitive?: boolean;
}

/**
 * AuthorizationService - Implements delegation-based authorization
 *
 * CRITICAL: This service enforces Law 4 - Authorization is delegation, not existence.
 * The mere existence of a capability does NOT grant access.
 * Access requires an explicit, valid delegation chain.
 */
export class AuthorizationService implements IAuthorizationService {
  // In production, this would be backed by a persistent store
  private delegations: Map<string, Delegation> = new Map();

  // Configuration from governance
  private readonly maxChainDepth: number = 5;
  private readonly requireExplicitGrant: boolean = true;
  private readonly allowTransitiveDelegation: boolean = false;

  /**
   * Check authorization for an actor to invoke a capability
   *
   * This builds and validates the delegation chain from root authority to actor.
   */
  async checkAuthorization(actor: Actor, capabilityId: string): Promise<DelegationChain> {
    // Build delegation chain
    const chain = await this.buildDelegationChain(actor.id, capabilityId);

    if (chain.length === 0) {
      return {
        capability_id: capabilityId,
        actor_id: actor.id,
        chain: [],
        valid: false,
        validation_errors: [
          'No delegation chain found. Authorization requires explicit delegation (Law 4).',
        ],
      };
    }

    // Validate chain
    const validationErrors = await this.validateChain(chain, capabilityId);

    return {
      capability_id: capabilityId,
      actor_id: actor.id,
      chain,
      valid: validationErrors.length === 0,
      validation_errors: validationErrors.length > 0 ? validationErrors : undefined,
    };
  }

  /**
   * Validate a delegation chain
   */
  async validateDelegationChain(chain: DelegationChain): Promise<boolean> {
    if (!chain.valid) {
      return false;
    }

    const errors = await this.validateChain(chain.chain, chain.capability_id);
    return errors.length === 0;
  }

  /**
   * Create a new delegation
   */
  async createDelegation(request: DelegationRequest): Promise<Delegation> {
    // Verify delegator has the capability
    const delegatorChain = await this.buildDelegationChain(
      request.delegator_id,
      request.capability_id
    );

    if (delegatorChain.length === 0 && request.delegator_id !== 'SYSTEM') {
      throw new Error(
        'Cannot delegate capability not held. Delegator must have valid delegation chain.'
      );
    }

    // Check if transitive delegation is allowed
    if (request.transitive && !this.allowTransitiveDelegation) {
      throw new Error('Transitive delegation is not allowed by governance rules.');
    }

    const delegation: Delegation = {
      id: this.generateDelegationId(),
      delegator_id: request.delegator_id,
      delegate_id: request.delegate_id,
      capability_id: request.capability_id,
      scope: request.scope,
      created_at: new Date(),
      expires_at: request.expires_at,
      revoked: false,
      transitive: request.transitive || false,
    };

    this.delegations.set(delegation.id, delegation);

    return delegation;
  }

  /**
   * Revoke a delegation
   */
  async revokeDelegation(delegationId: string, revokerId: string): Promise<boolean> {
    const delegation = this.delegations.get(delegationId);

    if (!delegation) {
      return false;
    }

    // Only delegator can revoke
    if (delegation.delegator_id !== revokerId && revokerId !== 'SYSTEM') {
      throw new Error('Only the delegator can revoke a delegation.');
    }

    delegation.revoked = true;
    delegation.revoked_at = new Date();

    // Cascade revocation to sub-delegations
    await this.cascadeRevocation(delegation);

    return true;
  }

  /**
   * Get all delegations for a delegate
   */
  async getDelegationsForDelegate(delegateId: string): Promise<Delegation[]> {
    const results: Delegation[] = [];

    for (const delegation of this.delegations.values()) {
      if (delegation.delegate_id === delegateId && !delegation.revoked) {
        results.push(delegation);
      }
    }

    return results;
  }

  /**
   * Get all delegations for a capability
   */
  async getDelegationsForCapability(capabilityId: string): Promise<Delegation[]> {
    const results: Delegation[] = [];

    for (const delegation of this.delegations.values()) {
      if (delegation.capability_id === capabilityId && !delegation.revoked) {
        results.push(delegation);
      }
    }

    return results;
  }

  /**
   * Build delegation chain from actor to root
   */
  private async buildDelegationChain(
    actorId: string,
    capabilityId: string
  ): Promise<Delegation[]> {
    const chain: Delegation[] = [];
    const visited = new Set<string>();
    let currentId = actorId;

    while (chain.length < this.maxChainDepth) {
      // Find delegation granting this capability to current actor
      const delegation = this.findDelegationFor(currentId, capabilityId);

      if (!delegation) {
        break;
      }

      // Circular reference check
      if (visited.has(delegation.id)) {
        break;
      }
      visited.add(delegation.id);

      chain.push(delegation);

      // If delegator is SYSTEM, we've reached root
      if (delegation.delegator_id === 'SYSTEM') {
        break;
      }

      currentId = delegation.delegator_id;
    }

    return chain;
  }

  /**
   * Find delegation granting capability to an actor
   */
  private findDelegationFor(actorId: string, capabilityId: string): Delegation | null {
    for (const delegation of this.delegations.values()) {
      if (
        delegation.delegate_id === actorId &&
        delegation.capability_id === capabilityId &&
        !delegation.revoked
      ) {
        return delegation;
      }
    }

    return null;
  }

  /**
   * Validate a chain of delegations
   */
  private async validateChain(
    chain: Delegation[],
    capabilityId: string
  ): Promise<string[]> {
    const errors: string[] = [];

    // Check chain depth
    if (chain.length > this.maxChainDepth) {
      errors.push(`Delegation chain exceeds maximum depth of ${this.maxChainDepth}`);
    }

    // Validate each link
    for (const delegation of chain) {
      // Check revocation
      if (delegation.revoked) {
        errors.push(`Delegation ${delegation.id} has been revoked`);
      }

      // Check expiration
      if (delegation.expires_at && new Date() > delegation.expires_at) {
        errors.push(`Delegation ${delegation.id} has expired`);
      }

      // Check capability match
      if (delegation.capability_id !== capabilityId) {
        errors.push(`Delegation ${delegation.id} is for different capability`);
      }
    }

    return errors;
  }

  /**
   * Cascade revocation to sub-delegations
   */
  private async cascadeRevocation(delegation: Delegation): Promise<void> {
    for (const d of this.delegations.values()) {
      if (
        d.delegator_id === delegation.delegate_id &&
        d.capability_id === delegation.capability_id &&
        !d.revoked
      ) {
        d.revoked = true;
        d.revoked_at = new Date();
        await this.cascadeRevocation(d);
      }
    }
  }

  /**
   * Generate unique delegation ID
   */
  private generateDelegationId(): string {
    return `del_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * Bootstrap system delegation (for initial setup)
   */
  async bootstrapSystemDelegation(capabilityId: string, delegateId: string): Promise<Delegation> {
    return this.createDelegation({
      delegator_id: 'SYSTEM',
      delegate_id: delegateId,
      capability_id: capabilityId,
      transitive: false,
    });
  }
}
