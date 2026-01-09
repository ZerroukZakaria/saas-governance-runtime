/**
 * Execution Gate
 * SaaS Governance Specification v1.0.0
 *
 * The Execution Gate is the MANDATORY enforcement point for ALL capability invocations.
 * NO capability may be exercised without passing through this gate.
 *
 * GOVERNANCE LAWS ENFORCED:
 * 1. Capabilities are contracts, not code
 * 2. Only LEAF capabilities may be billable
 * 3. Billing is orthogonal to permissions
 * 4. Authorization is delegation, not existence
 */

import {
  ExecutionRequest,
  ExecutionResult,
  ExecutionSuccess,
  ExecutionFailure,
  ExecutionPhase,
  ExecutionErrorCode,
  ExecutionGateConfig,
  Capability,
  Actor,
  DelegationChain,
  MeteringResult,
  ICapabilityRegistry,
  IAuthorizationService,
  IBillingService,
  IAuditService,
} from './types';

/**
 * Default configuration for the Execution Gate
 */
const DEFAULT_CONFIG: ExecutionGateConfig = {
  timeout_ms: 5000,
  rate_limit: {
    requests_per_minute: 1000,
    burst_allowance: 100,
  },
  circuit_breaker: {
    enabled: true,
    failure_threshold: 5,
    reset_timeout_ms: 30000,
  },
  audit: {
    log_all_invocations: true,
    retention_days: 2555, // 7 years
  },
};

/**
 * ExecutionGate - Mandatory enforcement point for all capability invocations
 *
 * This class implements the Execution Gate specification as defined in
 * governance/execution-gate-spec.yaml
 *
 * All capability invocations MUST pass through this gate.
 * The gate is STATELESS and FAIL-CLOSED.
 */
export class ExecutionGate {
  private readonly config: ExecutionGateConfig;
  private readonly capabilityRegistry: ICapabilityRegistry;
  private readonly authorizationService: IAuthorizationService;
  private readonly billingService: IBillingService;
  private readonly auditService: IAuditService;

  // Circuit breaker state (in production, this would be externalized)
  private consecutiveFailures: number = 0;
  private circuitOpenUntil: Date | null = null;

  constructor(
    capabilityRegistry: ICapabilityRegistry,
    authorizationService: IAuthorizationService,
    billingService: IBillingService,
    auditService: IAuditService,
    config: Partial<ExecutionGateConfig> = {}
  ) {
    this.capabilityRegistry = capabilityRegistry;
    this.authorizationService = authorizationService;
    this.billingService = billingService;
    this.auditService = auditService;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Execute a capability invocation through the gate
   *
   * This is the ONLY entry point for capability execution.
   * All 5 phases are executed in order.
   * Failure at any phase results in denial (fail-closed).
   */
  async execute(request: ExecutionRequest): Promise<ExecutionResult> {
    const startTime = Date.now();
    const executionId = this.generateExecutionId();

    try {
      // Check circuit breaker
      if (this.isCircuitOpen()) {
        return this.createFailure(
          executionId,
          'CIRCUIT_OPEN',
          'capability_resolution',
          'Circuit breaker is open due to repeated failures',
          startTime,
          request
        );
      }

      // PHASE 1: Capability Resolution
      const capability = await this.phase1CapabilityResolution(request.capability_id);
      if (!capability) {
        return this.createFailure(
          executionId,
          'CAPABILITY_NOT_FOUND',
          'capability_resolution',
          `Capability not found: ${request.capability_id}`,
          startTime,
          request
        );
      }

      if (capability.status !== 'ACTIVE') {
        return this.createFailure(
          executionId,
          'CAPABILITY_INACTIVE',
          'capability_resolution',
          `Capability is not active: ${capability.status}`,
          startTime,
          request
        );
      }

      // PHASE 2: Authorization Check
      const authResult = await this.phase2AuthorizationCheck(request.actor, capability);
      if (!authResult.valid) {
        return this.createFailure(
          executionId,
          'AUTHORIZATION_DENIED',
          'authorization_check',
          `Authorization denied: ${authResult.validation_errors?.join(', ')}`,
          startTime,
          request
        );
      }

      // PHASE 3: Billing Check
      const billingEligible = await this.phase3BillingCheck(request.actor, capability);
      if (!billingEligible) {
        return this.createFailure(
          executionId,
          'BILLING_EXCEEDED',
          'billing_check',
          'Billing quota exceeded or billing not configured',
          startTime,
          request
        );
      }

      // PHASE 4: Execution
      const executionResult = await this.phase4Execution(capability, request);

      // PHASE 5: Metering
      const meteringResult = await this.phase5Metering(request.actor, capability);

      // Success - reset circuit breaker
      this.recordSuccess();

      // Record audit
      const auditRef = await this.auditService.recordAuditEntry({
        execution_id: executionId,
        timestamp: new Date(),
        capability_id: request.capability_id,
        actor_id: request.actor.id,
        actor_type: request.actor.type,
        result: 'success',
        duration_ms: Date.now() - startTime,
        correlation_id: request.invocation_context.correlation_id,
      });

      return {
        success: true,
        execution_id: executionId,
        result: executionResult,
        audit_ref: auditRef,
        metering: meteringResult,
        duration_ms: Date.now() - startTime,
      };
    } catch (error) {
      this.recordFailure();

      return this.createFailure(
        executionId,
        'EXECUTION_FAILED',
        'execution',
        error instanceof Error ? error.message : 'Unknown execution error',
        startTime,
        request
      );
    }
  }

  /**
   * Phase 1: Capability Resolution
   * Validate and resolve the requested capability from the registry
   */
  private async phase1CapabilityResolution(capabilityId: string): Promise<Capability | null> {
    // Validate URN format
    if (!this.validateCapabilityIdFormat(capabilityId)) {
      return null;
    }

    return this.capabilityRegistry.getCapability(capabilityId);
  }

  /**
   * Phase 2: Authorization Check
   * Verify the actor has a valid delegation chain to the capability
   *
   * GOVERNANCE LAW 4: Authorization is delegation, not existence
   */
  private async phase2AuthorizationCheck(
    actor: Actor,
    capability: Capability
  ): Promise<DelegationChain> {
    // Get delegation chain for this actor and capability
    const chain = await this.authorizationService.checkAuthorization(actor, capability.id);

    // Validate the chain
    if (chain.chain.length === 0) {
      return {
        ...chain,
        valid: false,
        validation_errors: ['No delegation chain found - authorization requires explicit delegation'],
      };
    }

    // Validate each link in the chain
    const isValid = await this.authorizationService.validateDelegationChain(chain);
    if (!isValid) {
      return {
        ...chain,
        valid: false,
        validation_errors: chain.validation_errors || ['Delegation chain validation failed'],
      };
    }

    return chain;
  }

  /**
   * Phase 3: Billing Check
   * Verify billing eligibility (orthogonal to authorization)
   *
   * GOVERNANCE LAW 3: Billing is orthogonal to permissions
   */
  private async phase3BillingCheck(actor: Actor, capability: Capability): Promise<boolean> {
    // If capability is not billable, billing check passes
    if (!capability.billable) {
      return true;
    }

    // GOVERNANCE LAW 2: Only LEAF capabilities may be billable
    const isLeaf = await this.capabilityRegistry.isLeafCapability(capability.id);
    if (!isLeaf && capability.billable) {
      // This is a governance violation - billable non-leaf capability
      console.error(`GOVERNANCE VIOLATION: Billable non-leaf capability detected: ${capability.id}`);
      return false;
    }

    // Check billing eligibility
    return this.billingService.checkBillingEligibility(actor, capability);
  }

  /**
   * Phase 4: Execution
   * Execute the capability (placeholder for actual implementation)
   */
  private async phase4Execution(
    capability: Capability,
    request: ExecutionRequest
  ): Promise<unknown> {
    // In a real implementation, this would invoke the capability handler
    // For now, return a placeholder result
    return {
      capability_id: capability.id,
      executed_at: new Date().toISOString(),
      parameters: request.parameters,
    };
  }

  /**
   * Phase 5: Metering
   * Record usage for billing purposes
   */
  private async phase5Metering(actor: Actor, capability: Capability): Promise<MeteringResult> {
    if (!capability.billable || !capability.billing_ref) {
      return {
        metered: false,
        units_consumed: 0,
        quota_remaining: 'unlimited',
        overage: false,
      };
    }

    return this.billingService.recordUsage(actor, capability.billing_ref, 1);
  }

  /**
   * Validate capability ID format (URN)
   */
  private validateCapabilityIdFormat(id: string): boolean {
    return /^urn:saas:capability:/.test(id);
  }

  /**
   * Generate unique execution ID
   */
  private generateExecutionId(): string {
    return `exec_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
  }

  /**
   * Create a failure result and record audit
   */
  private async createFailure(
    executionId: string,
    errorCode: ExecutionErrorCode,
    errorPhase: ExecutionPhase,
    errorMessage: string,
    startTime: number,
    request: ExecutionRequest
  ): Promise<ExecutionFailure> {
    const auditRef = await this.auditService.recordAuditEntry({
      execution_id: executionId,
      timestamp: new Date(),
      capability_id: request.capability_id,
      actor_id: request.actor.id,
      actor_type: request.actor.type,
      result: 'failure',
      duration_ms: Date.now() - startTime,
      correlation_id: request.invocation_context.correlation_id,
      error_code: errorCode,
      error_phase: errorPhase,
      error_details: errorMessage,
    });

    return {
      success: false,
      execution_id: executionId,
      error_code: errorCode,
      error_phase: errorPhase,
      error_message: errorMessage,
      audit_ref: auditRef,
      duration_ms: Date.now() - startTime,
    };
  }

  /**
   * Circuit breaker: Check if circuit is open
   */
  private isCircuitOpen(): boolean {
    if (!this.config.circuit_breaker.enabled) {
      return false;
    }

    if (this.circuitOpenUntil && new Date() < this.circuitOpenUntil) {
      return true;
    }

    // Reset if timeout has passed
    if (this.circuitOpenUntil && new Date() >= this.circuitOpenUntil) {
      this.circuitOpenUntil = null;
      this.consecutiveFailures = 0;
    }

    return false;
  }

  /**
   * Circuit breaker: Record success
   */
  private recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = null;
  }

  /**
   * Circuit breaker: Record failure
   */
  private recordFailure(): void {
    this.consecutiveFailures++;

    if (
      this.config.circuit_breaker.enabled &&
      this.consecutiveFailures >= this.config.circuit_breaker.failure_threshold
    ) {
      this.circuitOpenUntil = new Date(
        Date.now() + this.config.circuit_breaker.reset_timeout_ms
      );
    }
  }
}
