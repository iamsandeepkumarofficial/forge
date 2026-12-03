export function isInternalStreamChunkPath(pathname: string): boolean {
  return /(?:^|\/)chat\/turns\/[^/]+\/chunks\/?$/.test(pathname);
}

export function shouldSkipInternalRateLimit(pathname: string): boolean {
  return isInternalStreamChunkPath(pathname);
}
