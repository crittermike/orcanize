// Largest JSON request body the API accepts (bigger bodies get 413 too_large),
// and the largest WebSocket message (bigger ones close the socket with 1009).
export const JSON_BODY_LIMIT_BYTES = 4 * 1024 * 1024;
