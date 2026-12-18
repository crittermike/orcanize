// Largest JSON request body the API accepts (bigger bodies get 413 too_large), and the
// largest WebSocket update the server saves (a bigger one is rejected with an ack carrying
// the saved state, so the client drops it instead of reconnecting and resending it).
export const JSON_BODY_LIMIT_BYTES = 4 * 1024 * 1024;

// The WebSocket server's maxPayload: headroom over JSON_BODY_LIMIT_BYTES so an update just
// over the limit reaches the handler and is rejected without closing the socket. Messages
// bigger than this still close it with 1009.
export const WS_MAX_PAYLOAD_BYTES = 4 * JSON_BODY_LIMIT_BYTES;
