import type { Request, Response, NextFunction } from "express";

export type RoleCode =
  | "admin"
  | "director"
  | "sales_manager"
  | "sales_staff"
  | "chief_accountant"
  | "accountant"
  | "hr_manager"
  | "hr_staff"
  | "warehouse_manager"
  | "warehouse_staff"
  | "production_manager"
  | "production_staff"
  | "user";

export interface PermissionDefinition {
  code: string;
  label: string;
  group: string;
}

export interface RoleDefinition {
  code: RoleCode;
  label: string;
  permissions: readonly string[];
}

export interface DepartmentRef {
  _id?: string;
  ten?: string;
  code?: string;
}

export interface PositionRef {
  _id?: string;
  ten?: string;
  code?: string;
  role_code?: string;
  quyen_han?: string[];
}

export interface UserRecord {
  _id?: string;
  id?: string;
  tai_khoan?: string;
  ho_ten?: string;
  role?: string;
  role_id?: number;
  is_admin?: boolean;
  is_approver?: boolean;
  is_production_manager?: boolean;
  department?: string;
  position?: string;
  phong_ban?: DepartmentRef | null;
  chuc_vu?: PositionRef | null;
  quyen_han?: string[];
}

export interface AuthenticatedRequest extends Request {
  user?: UserRecord & Record<string, unknown>;
}

export type AsyncRouteHandler<
  TReq extends Request = AuthenticatedRequest,
  TRes extends Response = Response,
> = (req: TReq, res: TRes, next: NextFunction) => Promise<unknown> | unknown;

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessBody<TData = unknown> {
  success: true;
  message: string;
  data: TData;
  pagination?: PaginationMeta;
}

export interface ApiErrorBody {
  success: false;
  message: string;
  errorCode: string;
  statusCode: number;
  data?: unknown;
}

export type AuditSeverity = "info" | "warning" | "critical";

export interface AuditDiffField {
  field: string;
  before: unknown;
  after: unknown;
}

export interface AuditDiffResult {
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  fields: AuditDiffField[];
}

export interface WebhookUrlValidationResult {
  valid: boolean;
  reason?: string;
  normalizedUrl?: string;
}
