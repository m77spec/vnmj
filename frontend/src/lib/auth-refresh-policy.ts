export function isRefreshCredentialRejected(error: unknown): boolean {
    if (typeof error !== 'object' || error === null || !('response' in error)) return false;
    const response = error.response;
    if (typeof response !== 'object' || response === null || !('status' in response)) return false;
    return response.status === 401 || response.status === 403;
}
