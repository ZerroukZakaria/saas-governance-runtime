/**
 * Execution Gate Types
 * SaaS Governance Specification v1.0.0
 *
 * Type definitions for the Execution Gate runtime.
 * These types are contracts - they define the shape of governance enforcement.
 */

// ─────────────────────────────────────────────────────────────
// CAPABILITY TYPES
// ─────────────────────────────────────────────────────────────

export type CapabilityType = 'composite' | 'leaf';
export type CapabilityStatus = 'ACTIVE' | 'DEPRECATED' | 'SUSPENDED' | 'REVOKED';

export interface Capability {
  id: string; // URN format: urn:saas:capability:*
  name: string;
  description: string;
  type: CapabilityType;
  status: CapabilityStatus;
  version: string;
  parent?: string;
  children?: string[];
  billable: boolean;
  billing_ref?: string;
  preconditions?: string[];
  postconditions?: string[];
}

// ─────────────────────────────────────────────────────────────
// ACTOR TYPES
// ─────────────────────────────────────────────────────────────

export type ActorType = 'user' | 'service' | 'system';

export interface Actor {
  id: string;
  type: ActorType;
  authentication_context: AuthenticationContext;
}

export interface AuthenticationContext {
  authenticated: boolean;
  method: string;
  timestamp: Date;
  session_id?: string;
  claims?: Record<string, unknown>;
}

// ─────────────────────────────────────────────────────────────
// DELEGATION TYPES
// ─────────────────────────────────────────────────────────────

export interface Delegation {
  id: string;
  delegator_id: string;
  delegate_id: string;
  capability_id: string;
  scope?: DelegationScope;
  created_at: Date;
  expires_at?: Date;
  revoked: boolean;
  revoked_at?: Date;
  transitive: boolean;
}

export interface DelegationScope {
  restrictions?: Record<string, unknown>;
  max_depth?: number;
}

export interface DelegationChain {
  capability_id: string;
  actor_id: string;
  chain: Delegation[];
  valid: boolean;
  validation_errors?: string[];
}

// ─────────────────────────────────────────────────────────────
// BILLING TYPES
// ─────────────────────────────────────────────────────────────

export interface BillingPlan {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  pricing: PricingModel;
  limits: Record<string, number | 'unlimited'>;
  included_meters: MeterQuota[];
}

export interface PricingModel {
  model: 'free' | 'subscription' | 'usage' | 'custom';
  base_amount: number | null;
  currency: string;
  billing_period?: 'monthly' | 'annual';
}

export interface MeterQuota {
  meter_id: string;
  quota: number | 'unlimited';
  period: 'daily' | 'monthly' | 'annual';
}

export interface Meter {
  id: string;
  capability_ref: string;
  unit: string;
  aggregation: 'sum' | 'max' | 'avg';
  reset_period: 'daily' | 'monthly' | 'annual';
}

export interface MeteringResult {
  metered: boolean;
  units_consumed: number;
  quota_remaining: number | 'unlimited';
  overage: boolean;
}

// ─────────────────────────────────────────────────────────────
// EXECUTION TYPES
// ─────────────────────────────────────────────────────────────

export interface InvocationContext {
  timestamp: Date;
  correlation_id: string;
  source: string;
  trace_id?: string;
  span_id?: string;
}

export interface ExecutionRequest {
  capability_id: string;
  actor: Actor;
  invocation_context: InvocationContext;
  parameters?: Record<string, unknown>;
  delegation_token?: string;
}

export interface ExecutionSuccess {
  success: true;
  execution_id: string;
  result: unknown;
  audit_ref: string;
  metering: MeteringResult;
  duration_ms: number;
}

export interface ExecutionFailure {
  success: false;
  execution_id: string;
  error_code: ExecutionErrorCode;
  error_phase: ExecutionPhase;
  error_message: string;
  audit_ref: string;
  duration_ms: number;
}

export type ExecutionResult = ExecutionSuccess | ExecutionFailure;

export type ExecutionPhase =
  | 'capability_resolution'
  | 'authorization_check'
  | 'billing_check'
  | 'execution'
  | 'metering';

export type ExecutionErrorCode =
  | 'CAPABILITY_INVALID'
  | 'CAPABILITY_NOT_FOUND'
  | 'CAPABILITY_INACTIVE'
  | 'AUTHORIZATION_DENIED'
  | 'DELEGATION_INVALID'
  | 'DELEGATION_EXPIRED'
  | 'PRECONDITION_FAILED'
  | 'BILLING_EXCEEDED'
  | 'QUOTA_EXCEEDED'
  | 'EXECUTION_FAILED'
  | 'POSTCONDITION_FAILED'
  | 'METERING_WARNING'
  | 'TIMEOUT'
  | 'CIRCUIT_OPEN';

// ─────────────────────────────────────────────────────────────
// AUDIT TYPES
// ─────────────────────────────────────────────────────────────

export interface AuditEntry {
  id: string;
  execution_id: string;
  timestamp: Date;
  capability_id: string;
  actor_id: string;
  actor_type: ActorType;
  result: 'success' | 'failure';
  duration_ms: number;
  correlation_id: string;
  error_code?: ExecutionErrorCode;
  error_phase?: ExecutionPhase;
  error_details?: string;
}

// ─────────────────────────────────────────────────────────────
// GATE CONFIGURATION
// ─────────────────────────────────────────────────────────────

export interface ExecutionGateConfig {
  timeout_ms: number;
  rate_limit: {
    requests_per_minute: number;
    burst_allowance: number;
  };
  circuit_breaker: {
    enabled: boolean;
    failure_threshold: number;
    reset_timeout_ms: number;
  };
  audit: {
    log_all_invocations: boolean;
    retention_days: number;
  };
}

// ─────────────────────────────────────────────────────────────
// SERVICE INTERFACES
// ─────────────────────────────────────────────────────────────

export interface ICapabilityRegistry {
  getCapability(id: string): Promise<Capability | null>;
  validateCapability(id: string): Promise<boolean>;
  isLeafCapability(id: string): Promise<boolean>;
}

export interface IAuthorizationService {
  checkAuthorization(actor: Actor, capabilityId: string): Promise<DelegationChain>;
  validateDelegationChain(chain: DelegationChain): Promise<boolean>;
}

export interface IBillingService {
  checkBillingEligibility(actor: Actor, capability: Capability): Promise<boolean>;
  getQuotaRemaining(actor: Actor, meterId: string): Promise<number | 'unlimited'>;
  recordUsage(actor: Actor, meterId: string, units: number): Promise<MeteringResult>;
}

export interface IAuditService {
  recordAuditEntry(entry: Omit<AuditEntry, 'id'>): Promise<string>;
  getAuditEntry(id: string): Promise<AuditEntry | null>;
}
