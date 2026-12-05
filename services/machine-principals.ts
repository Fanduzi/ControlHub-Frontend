import { apiClient } from "@/services/api-client";
import type {
  MachineCredentialIssue,
  MachineCredentialRotateRequest,
  MachinePrincipalCreateRequest,
  MachinePrincipalListResponse,
  PersonalMachineScope,
} from "@/types/machine-principal";

function requestBody(input: MachinePrincipalCreateRequest | MachineCredentialRotateRequest) {
  const body: Record<string, unknown> = {};
  if ("name" in input) body.name = input.name;
  body.scopes = input.scopes;
  if (input.expiresAt !== undefined) body.expiresAt = input.expiresAt;
  return JSON.stringify(body);
}

export function listMachinePrincipals(): Promise<MachinePrincipalListResponse> {
  return apiClient<MachinePrincipalListResponse>("/admin/machine-principals");
}

export function createMachinePrincipal(
  input: MachinePrincipalCreateRequest,
): Promise<MachineCredentialIssue> {
  return apiClient<MachineCredentialIssue>("/admin/machine-principals", {
    method: "POST",
    body: requestBody(input),
  });
}

export function rotateMachineCredential(
  credentialId: number,
  input: MachineCredentialRotateRequest,
): Promise<MachineCredentialIssue> {
  return apiClient<MachineCredentialIssue>(
    `/admin/machine-credentials/${credentialId}/rotate`,
    { method: "POST", body: requestBody(input) },
  );
}

export function revokeMachineCredential(credentialId: number): Promise<void> {
  return apiClient<void>(`/admin/machine-credentials/${credentialId}/revoke`, {
    method: "POST",
  });
}

export function listOwnMachinePrincipals(): Promise<MachinePrincipalListResponse> {
  return apiClient<MachinePrincipalListResponse>("/me/machine-principals");
}

export function createOwnMachinePrincipal(
  input: { name: string; lifetimeDays: number; scopes?: PersonalMachineScope[] },
): Promise<MachineCredentialIssue> {
  const body: Record<string, unknown> = {
    name: input.name,
    lifetimeDays: input.lifetimeDays,
  };
  if (input.scopes && input.scopes.length > 0) {
    body.scopes = input.scopes;
  }
  return apiClient<MachineCredentialIssue>("/me/machine-principals", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function revokeOwnMachineCredential(credentialId: number): Promise<void> {
  return apiClient<void>(`/me/machine-credentials/${credentialId}/revoke`, {
    method: "POST",
  });
}
