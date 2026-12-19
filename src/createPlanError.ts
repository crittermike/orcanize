export const CREATE_PLAN_FALLBACK = 'Could not create the plan. Try again.';
export const NEXT_QUARTER_FALLBACK = 'Could not create the next quarter\'s plan. Try again.';
export const DUPLICATE_PLAN_FALLBACK = 'Could not duplicate the plan. Try again.';

/**
 * A readable message for a failed `POST /api/plans`: the JSON body's
 * `message`, else its `error`, when it's prose rather than a code like
 * `invalid_state`, markup or serialized JSON; else a generic line with the
 * status (`fallback`, by default `CREATE_PLAN_FALLBACK`). Never blank, raw
 * JSON or HTML.
 */
export function createPlanErrorMessage(status: number, body: string, fallback = CREATE_PLAN_FALLBACK): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }
  if (parsed && typeof parsed === 'object') {
    const { message, error } = parsed as { message?: unknown; error?: unknown };
    for (const text of [message, error]) {
      if (typeof text !== 'string') continue;
      const trimmed = text.trim();
      if (trimmed && !isCode(trimmed) && !isMarkupOrPayload(trimmed)) {
        return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
      }
    }
  }
  return status ? `${fallback} (HTTP ${status})` : fallback;
}

function isCode(text: string): boolean {
  return /^[a-z0-9]+(_[a-z0-9]+)+$/i.test(text);
}

function isMarkupOrPayload(text: string): boolean {
  if (/<\/?[a-z!][^>]*>/i.test(text)) return true;
  if (!/^[[{"]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return /^[[{]/.test(text);
  }
}

export class CreatePlanError extends Error {}
