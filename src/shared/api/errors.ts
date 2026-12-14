import {
  ApiError,
  normalizeCode as normalizeSdkCode,
  serverCode as sdkServerCode,
} from '@stuhelper/sdk/errors';

export {
  ApiError, clientCodes, errorCode, isDeniedCode, isUncertain,
} from '@stuhelper/sdk/errors';

// Admin has module-specific messages for access failures and common conflict labels.
export function normalizeCode(code: string) {
  if (/^(?:billing|qq_binding|favorites|search|notifications|open_platform|session|platform|guard)_/.test(code))
    return code;
  const normalized = normalizeSdkCode(code.replace(/^community_(not_found|conflict|forbidden|invalid_input)$/, '$1'));
  if (normalized === 'revision_conflict') return 'conflict';
  if (normalized === 'payload_too_large') return 'capacity_exceeded';
  return normalized;
}

export function serverCode(body: unknown, status: number) {
  return sdkServerCode(body, status, normalizeCode);
}

export function adminFailure(error: unknown): never {
  if (!(error instanceof ApiError)) throw error;
  const code = error.details?.code && error.status
    ? serverCode(error.details, error.status)
    : error.code === 'write_response_unrecognized' ? 'incompatible' : error.code;
  if (code === error.code) throw error;
  throw new ApiError(
    code, error.uncertain, error.status, error.operationId,
    error.retryAfter, error.retryAt, error.details,
  );
}
