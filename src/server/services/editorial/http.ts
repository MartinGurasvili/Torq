import {
  isStaffAuthError,
  jsonError,
  jsonOk,
  requestIdFrom,
  staffAuthErrorResponse,
} from "@/server/services/auth";
import { isEditorialError } from "./errors";

export function editorialErrorResponse(
  error: unknown,
  requestId: string,
): Response {
  if (isStaffAuthError(error)) {
    return staffAuthErrorResponse(error, requestId);
  }
  if (isEditorialError(error)) {
    return jsonError(
      requestId,
      error.status,
      error.code,
      error.message,
      error.fields,
    );
  }
  return jsonError(
    requestId,
    503,
    "UNAVAILABLE",
    "Editorial service is unavailable.",
  );
}

export { jsonOk, requestIdFrom };
