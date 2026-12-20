import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlanState } from './types';
import { announceVisitsChanged, forgetVisit, recordVisit, renameVisit, visitedAtOf } from './visited';
import { renameCollapsedIterations } from './collapsedIterations';
import { forgetPlanId, knownPlanId, notePlanId, renamePlanId } from './planIds';
import { migrateState } from './migrate';
import { isPlanPath, navigate, replaceSlug } from './router';
import { rebasePlan } from './rebase';
import { notePendingDeletion, type DeletePlanError } from './deletePlan';

export type ConnState = 'connecting' | 'open' | 'closed' | 'missing';

export type PasswordError = 'wrong_password' | 'too_many_attempts' | 'auth_required' | 'password_too_short' | 'password_too_long' | 'unknown';

export type UsePlan = {
  state: PlanState | null;
  setState: (updater: (s: PlanState) => PlanState) => void;
  conn: ConnState;
  peers: number;
  /** True while server requires a password and we have no valid token. */
  passwordRequired: boolean;
  /** Name of the plan (known even when locked). */
  planName: string | null;
  /** Whether this plan currently has a password set. */
  hasPassword: boolean;
  /** True when the initial plan load failed (network or server error). */
  loadFailed: boolean;
  /** Try the initial load again after a failure. */
  retryLoad: () => void;
  /** Submit a password to unlock the plan. */
  submitPassword: (password: string) => Promise<{ ok: true } | { ok: false; error: PasswordError; message?: string }>;
  /** Set / change / clear (newPassword === null) the plan password. */
  changePassword: (args: { currentPassword?: string; newPassword: string | null }) => Promise<
    { ok: true } | { ok: false; error: PasswordError; message?: string }
  >;
  renameSlug: (newSlug: string) => Promise<
    { ok: true } | { ok: false; error: 'slug_exists' | 'invalid_slug' | 'auth_required' | 'missing' | 'unknown' }
  >;
  /** Delete the plan for everyone; on success this browser forgets its visit and token. */
  deletePlan: () => Promise<{ ok: true; replaced: boolean } | { ok: false; error: DeletePlanError }>;
};

const SEND_DEBOUNCE_MS = 120;
// WebSocket close code the server sends when the plan was deleted or renamed.
const PLAN_MISSING_CLOSE = 4404;
// The server closes open sockets with this when the plan's password is set or changed.
const PASSWORD_CHANGED_CLOSE = 4401;
const RENAMED_REASON = /^plan_renamed:([a-z0-9]+(?:-[a-z0-9]+)*)$/;

/** The plan's new slug when a socket close means it was renamed, else null. */
export function renamedSlugFromClose(code: number, reason: string): string | null {
  if (code !== PLAN_MISSING_CLOSE) return null;
  return RENAMED_REASON.exec(reason)?.[1] ?? null;
}

// Edits not yet sent when the plan was renamed, keyed by the new slug, with the state they
// were made from. The next hook instance for that slug rebases them onto the state it loads
// and sends them after its hello.
const carriedEdits = new Map<string, { base: PlanState; next: PlanState }>();

const tokenKey = (slug: string) => `plan-token:${slug}`;
const readToken = (slug: string) => {
  try { return localStorage.getItem(tokenKey(slug)); } catch { return null; }
};
const writeToken = (slug: string, token: string | null) => {
  try {
    if (token == null) localStorage.removeItem(tokenKey(slug));
    else localStorage.setItem(tokenKey(slug), token);
  } catch {}
};

/** Authorization header carrying the plan's saved unlock token, if there is one. */
export function planAuthHeaders(slug: string): Record<string, string> {
  const token = readToken(slug);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function usePlan(slug: string | null): UsePlan {
  const [state, setLocalState] = useState<PlanState | null>(null);
  // The plan's name, for Home's confirmation after this tab deletes it.
  const titleRef = useRef('');
  titleRef.current = state?.title ?? titleRef.current;
  const [conn, setConn] = useState<ConnState>('connecting');
  const [peers, setPeers] = useState(1);
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [planName, setPlanName] = useState<string | null>(null);
  const [hasPassword, setHasPassword] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const carried = slug ? carriedEdits.get(slug) : undefined;
  const pendingRef = useRef<PlanState | null>(carried?.next ?? null);
  // The state `pendingRef` was edited from.
  const pendingBaseRef = useRef<PlanState | null>(carried?.base ?? null);
  // Set while `pendingRef` holds edits carried over a rename; they're rebased onto the
  // server's state when it arrives instead of replacing it.
  const rebaseRef = useRef(!!carried);
  // Set once the server's hello arrives. Edits sent earlier would be overwritten by that hello.
  const helloRef = useRef(false);
  const sendTimerRef = useRef<number | null>(null);
  const tokenRef = useRef<string | null>(slug ? readToken(slug) : null);
  // Slug this tab is renaming the plan to; its own socket close is then expected.
  const renamingToRef = useRef<string | null>(null);
  // Updates sent over the open socket that the server hasn't acknowledged yet, from the state
  // before the oldest of them. A dropped connection or a password change can lose them.
  const unackedRef = useRef<{ base: PlanState; next: PlanState; count: number } | null>(null);
  // Unacknowledged updates from a closed socket, merged into the next state loaded (after
  // reconnecting, or once this tab is authorized again after a password change).
  const replayRef = useRef<{ base: PlanState; next: PlanState } | null>(null);
  const changingPasswordRef = useRef(false);
  const passwordCloseSkippedRef = useRef(false);
  // Set when the server's rename close arrives, so a failed request still follows it.
  const renameClosedToRef = useRef<string | null>(null);
  // Set while this tab deletes the plan, so its own socket's 4404 close isn't shown as Plan not found.
  // Stays set after a request that failed without a reply, which the server may still have done:
  // a 4404 then finishes the deletion.
  const deletingRef = useRef(false);
  const deleteInFlightRef = useRef(false);
  // Set when that close arrives, so a request whose reply was lost still counts as deleted.
  const deleteClosedRef = useRef(false);
  // Settles a running delete request as deleted once a 4404 or 404 confirms it, so a stalled reply can't hold it.
  const deleteConfirmedRef = useRef<(() => void) | null>(null);
  // The loaded plan's permanent id: DELETE sends it, so a slug renamed away or reused since then isn't deleted.
  const planIdRef = useRef<string | null>(null);
  // Whether this hook is still mounted on the slug it was given, so a late delete reply can't move a
  // replacement view (another plan opened since) to Home.
  const activeSlugRef = useRef<string | null>(slug);
  useEffect(() => {
    activeSlugRef.current = slug;
    return () => { activeSlugRef.current = null; };
  }, [slug]);
  // A 4404 close that this tab is deleting finishes the deletion instead of showing Plan not found;
  // while the request runs, it counts as deleted when its reply arrives.
  const deletionFoundGone = () => {
    if (!deletingRef.current) return false;
    deleteClosedRef.current = true;
    if (deleteInFlightRef.current) deleteConfirmedRef.current?.();
    else finishDeleteRef.current();
    return true;
  };
  // Bumped to trigger the load/connect effect to re-run (e.g. after unlock).
  const [reloadKey, setReloadKey] = useState(0);

  const flush = useCallback(() => {
    if (sendTimerRef.current != null) {
      window.clearTimeout(sendTimerRef.current);
      sendTimerRef.current = null;
    }
    const ws = wsRef.current;
    const next = pendingRef.current;
    if (!ws || ws.readyState !== ws.OPEN || !helloRef.current || !next) return;
    ws.send(JSON.stringify({ type: 'update', state: next }));
    const unacked = unackedRef.current;
    unackedRef.current = {
      base: unacked?.base ?? pendingBaseRef.current ?? next,
      next,
      count: (unacked?.count ?? 0) + 1,
    };
    pendingRef.current = null;
    pendingBaseRef.current = null;
    rebaseRef.current = false;
  }, []);

  // The state to show for a server state: a pending local edit is about to be sent and will
  // win on the server, so keep showing it (rebased onto the server's state if carried).
  const withPending = useCallback((raw: unknown) => {
    const incoming = migrateState(raw);
    let merged = incoming;
    const replay = replayRef.current;
    if (replay) {
      replayRef.current = null;
      // The server may have dropped these; where someone else changed a value since, theirs wins.
      merged = rebasePlan(replay.base, replay.next, incoming, 'theirs');
      if (merged !== incoming && !pendingRef.current) {
        pendingRef.current = merged;
        pendingBaseRef.current = incoming;
        rebaseRef.current = true;
        return merged;
      }
    }
    if (pendingRef.current && rebaseRef.current && pendingBaseRef.current) {
      pendingRef.current = rebasePlan(pendingBaseRef.current, pendingRef.current, merged);
      // The server's state, so a later rebase still sends the replayed edits.
      pendingBaseRef.current = incoming;
    }
    return pendingRef.current ?? incoming;
  }, []);

  const setState = useCallback(
    (updater: (s: PlanState) => PlanState) => {
      setLocalState(prev => {
        if (!prev) return prev;
        const next = updater(prev);
        if (next === prev) return prev;
        if (!pendingRef.current) pendingBaseRef.current = prev;
        pendingRef.current = next;
        if (sendTimerRef.current != null) window.clearTimeout(sendTimerRef.current);
        sendTimerRef.current = window.setTimeout(flush, SEND_DEBOUNCE_MS);
        return next;
      });
    },
    [flush],
  );

  // Send a debounced edit before leaving the plan in-app (unmount or slug change). Declared
  // before the connect effect so this cleanup runs while its socket is still open. A
  // `reloadKey` reload doesn't re-run this; it resends `pendingRef` after the next hello.
  useEffect(() => () => flush(), [slug, flush]);

  useEffect(() => {
    if (slug) carriedEdits.delete(slug);
  }, [slug]);

  const carryPending = useCallback((newSlug: string) => {
    if (sendTimerRef.current != null) {
      window.clearTimeout(sendTimerRef.current);
      sendTimerRef.current = null;
    }
    if (pendingRef.current) {
      carriedEdits.set(newSlug, { base: pendingBaseRef.current ?? pendingRef.current, next: pendingRef.current });
    }
    pendingRef.current = null;
    pendingBaseRef.current = null;
  }, []);

  useEffect(() => {
    if (!slug) return;
    let stopped = false;
    let retryDelay = 500;
    let retryTimer: number | null = null;

    const openWs = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = tokenRef.current;
      const qs = token ? `?token=${encodeURIComponent(token)}` : '';
      const url = `${proto}//${window.location.host}/ws/${encodeURIComponent(slug)}${qs}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;
      // The plan this socket's hello named: its 4404 confirms a deletion only for that plan.
      let socketPlanId: string | null = null;
      helloRef.current = false;
      unackedRef.current = null;
      setConn('connecting');

      ws.onopen = () => {
        if (stopped) return;
        retryDelay = 500;
        setConn('open');
        if (pendingRef.current) flush();
      };

      ws.onmessage = (ev) => {
        if (stopped) return;
        let msg: any;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.type === 'hello') {
          setLocalState(withPending(msg.state));
          setPeers(msg.peers ?? 1);
          if (typeof msg.id === 'string') {
            planIdRef.current = msg.id;
            socketPlanId = msg.id;
            notePlanId(slug, msg.id);
          }
          helloRef.current = true;
          flush();
        } else if (msg.type === 'state') {
          // The server sends broadcasts and acks in the order it saves updates, so this state
          // was saved before this tab's unacknowledged update, which replaced it there.
          if (unackedRef.current) return;
          setLocalState(withPending(msg.state));
        } else if (msg.type === 'peers') {
          setPeers(msg.peers ?? 1);
        } else if (msg.type === 'ack') {
          const unacked = unackedRef.current;
          if (unacked && --unacked.count <= 0) {
            unackedRef.current = null;
            // What the server saved (or kept, for a rejected update) when it differs from what
            // this tab sent. A later update's ack supersedes an earlier one's.
            if (msg.state !== undefined) setLocalState(withPending(msg.state));
          }
        }
      };

      ws.onclose = (ev) => {
        if (stopped) return;
        wsRef.current = null;
        const renamedTo = renamedSlugFromClose(ev.code, ev.reason);
        if (renamedTo) {
          // This tab's own rename navigates once the request resolves.
          if (renamingToRef.current === renamedTo) {
            renameClosedToRef.current = renamedTo;
            return;
          }
          carryPending(renamedTo);
          renameVisit(slug, renamedTo);
          renamePlanId(slug, renamedTo, socketPlanId ?? planIdRef.current);
          renameCollapsedIterations(slug, renamedTo);
          replaceSlug(renamedTo);
          return;
        }
        if (ev.code === PLAN_MISSING_CLOSE) {
          // A socket that joined another plan since (the deleted one was renamed away and the slug
          // reused) closing says nothing about the plan being deleted: ask the server about its id.
          const target = deleteTargetRef.current.id;
          if (deletingRef.current && target && socketPlanId !== target) {
            // A socket that joined another plan proves that plan is gone: show it as missing now, and
            // settle the original deletion separately, so a stalled request can't keep its chart up.
            if (socketPlanId != null) {
              setConn('missing');
              void deletionConfirmedById();
              return;
            }
            // Either way the plan this socket showed is gone from here.
            void deletionConfirmedById().then(() => {
              if (!stopped) setConn('missing');
            });
            return;
          }
          if (deletionFoundGone()) return;
          setConn('missing');
          return;
        }
        setConn('closed');
        // The server may never have saved updates it didn't acknowledge (a dropped connection, a
        // restart, a password change); merge them into the state the next hello or load brings.
        const unacked = unackedRef.current;
        unackedRef.current = null;
        if (unacked) {
          replayRef.current = replayRef.current
            ? { base: replayRef.current.base, next: unacked.next }
            : { base: unacked.base, next: unacked.next };
        }
        if (ev.code === PASSWORD_CHANGED_CLOSE) {
          // Edits made from here on are rebased onto the state loaded after re-authorizing.
          rebaseRef.current = true;
        }
        // This tab's own password change reconnects with its new token once the request resolves;
        // probing now, with the old token, would show the unlock screen.
        if (ev.code === PASSWORD_CHANGED_CLOSE && changingPasswordRef.current) {
          passwordCloseSkippedRef.current = true;
          return;
        }
        // Check the plan over HTTP before reconnecting: it may have been deleted while this
        // tab was offline (no 4404 reaches us), or our token may have gone stale.
        probeAuth();
      };

      ws.onerror = () => { /* onclose follows */ };
    };

    // After a 401: true (and retry) when a tab in this browser has since saved a different
    // token, e.g. by setting the password. The stored token is cleared only if it's the one that failed.
    const adoptStoredToken = (used: string | null) => {
      const stored = readToken(slug);
      if (stored && stored !== used) {
        tokenRef.current = stored;
        return true;
      }
      if (stored) writeToken(slug, null);
      tokenRef.current = null;
      return false;
    };

    const probeAuth = async () => {
      try {
        const used = tokenRef.current;
        const headers: Record<string, string> = {};
        if (used) headers.Authorization = `Bearer ${used}`;
        const r = await fetch(`/api/plans/${encodeURIComponent(slug)}`, { headers });
        if (stopped) return;
        if (r.status === 404) {
          if (!(await deletionConfirmedById()) && !stopped) setConn('missing');
        } else if (r.status === 401) {
          // Load again with it, which also picks up that the plan now has a password.
          if (adoptStoredToken(used)) {
            setReloadKey(k => k + 1);
            return;
          }
          setPasswordRequired(true);
          try {
            const body = await r.json();
            if (body?.name) setPlanName(body.name);
          } catch {}
          setHasPassword(true);
        } else {
          // Still authorized, or a transient server error (e.g. 502/503 during a deploy):
          // reopen WS with backoff.
          retryTimer = window.setTimeout(openWs, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 8000);
        }
      } catch {
        // Network error — keep retrying WS.
        retryTimer = window.setTimeout(openWs, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 8000);
      }
    };

    const load = async () => {
      try {
        const used = tokenRef.current;
        const headers: Record<string, string> = {};
        if (used) headers.Authorization = `Bearer ${used}`;
        const r = await fetch(`/api/plans/${encodeURIComponent(slug)}`, { headers });
        if (stopped) return;
        if (r.status === 404) {
          if (!(await deletionConfirmedById()) && !stopped) setConn('missing');
          return;
        }
        if (r.status === 401) {
          // Token absent or stale — require password.
          if (adoptStoredToken(used)) {
            load();
            return;
          }
          let body: any = null;
          try { body = await r.json(); } catch {}
          if (body?.name) setPlanName(body.name);
          setHasPassword(true);
          setPasswordRequired(true);
          return;
        }
        if (!r.ok) throw new Error('http ' + r.status);
        const data = await r.json();
        if (stopped) return;
        setLocalState(withPending(data.state));
        setPlanName(data.name ?? null);
        if (typeof data.id === 'string') {
          planIdRef.current = data.id;
          notePlanId(slug, data.id);
        }
        setHasPassword(!!data.hasPassword);
        setPasswordRequired(false);
        recordVisit(slug);
        openWs();
      } catch {
        if (stopped) return;
        setLoadFailed(true);
      }
    };

    load();

    return () => {
      stopped = true;
      if (retryTimer != null) window.clearTimeout(retryTimer);
      if (sendTimerRef.current != null) {
        window.clearTimeout(sendTimerRef.current);
        sendTimerRef.current = null;
      }
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && ws.readyState <= 1) {
        try { ws.close(); } catch {}
      }
    };
    // We intentionally exclude `flush` — it's derived from refs, and
    // including it would trigger duplicate reconnects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, reloadKey]);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      flush();
      // Still unsent means we're offline; warn before those edits are lost.
      if (pendingRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [flush]);

  // Another tab in this browser saved a token (unlocked or set the password): use it.
  useEffect(() => {
    if (!slug || !passwordRequired) return;
    const adopt = (token: string | null) => {
      if (!token || token === tokenRef.current) return;
      tokenRef.current = token;
      setPasswordRequired(false);
      setReloadKey(k => k + 1);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === tokenKey(slug)) adopt(e.newValue);
    };
    window.addEventListener('storage', onStorage);
    // It may have been stored after this tab's 401 but before this listener was added.
    adopt(readToken(slug));
    return () => window.removeEventListener('storage', onStorage);
  }, [slug, passwordRequired]);

  const retryLoad = useCallback(() => {
    setLoadFailed(false);
    setReloadKey(k => k + 1);
  }, []);

  const submitPassword = useCallback(
    async (password: string) => {
      if (!slug) return { ok: false as const, error: 'unknown' as const };
      let r: Response;
      try {
        r = await fetch(`/api/plans/${encodeURIComponent(slug)}/unlock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
      } catch {
        return { ok: false as const, error: 'unknown' as const, message: 'Network error' };
      }
      if (r.status === 429) {
        let body: any = null;
        try { body = await r.json(); } catch {}
        return { ok: false as const, error: 'too_many_attempts' as const, message: body?.message };
      }
      if (r.status === 401) return { ok: false as const, error: 'wrong_password' as const };
      if (r.status === 404) {
        // Deleted or renamed while this screen was open; no socket is open to hear the 4404.
        setConn('missing');
        return { ok: false as const, error: 'unknown' as const };
      }
      if (!r.ok) return { ok: false as const, error: 'unknown' as const };
      let body: any;
      try { body = await r.json(); } catch {
        return { ok: false as const, error: 'unknown' as const };
      }
      // Before the token, so a deletion of the plan this slug held before can't mistake it for its own.
      if (typeof body?.id === 'string') notePlanId(slug, body.id);
      if (body?.token) {
        writeToken(slug, body.token);
        tokenRef.current = body.token;
      }
      setPasswordRequired(false);
      setHasPassword(!!body?.hasPassword);
      setReloadKey(k => k + 1);
      return { ok: true as const };
    },
    [slug],
  );

  const changePassword = useCallback(
    async ({ currentPassword, newPassword }: { currentPassword?: string; newPassword: string | null }) => {
      if (!slug) return { ok: false as const, error: 'unknown' as const };
      let reloaded = false;
      const reload = () => {
        reloaded = true;
        setReloadKey(k => k + 1);
      };
      changingPasswordRef.current = true;
      passwordCloseSkippedRef.current = false;
      try {
        let r: Response;
        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (tokenRef.current) headers.Authorization = `Bearer ${tokenRef.current}`;
          r = await fetch(`/api/plans/${encodeURIComponent(slug)}/password`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ currentPassword, newPassword }),
          });
        } catch {
          return { ok: false as const, error: 'unknown' as const, message: 'Network error' };
        }
        if (r.status === 401) return { ok: false as const, error: 'auth_required' as const };
        if (r.status === 400) {
          let body: any = null;
          try { body = await r.json(); } catch {}
          const err = (body?.error as PasswordError) || 'unknown';
          return { ok: false as const, error: err, message: body?.message };
        }
        if (r.status === 404) {
          // Deleted or renamed while the dialog was open; retrying can't work.
          setConn('missing');
          return { ok: false as const, error: 'unknown' as const };
        }
        if (!r.ok) return { ok: false as const, error: 'unknown' as const };
        let body: any;
        try { body = await r.json(); } catch {
          // The change went through but the new token is unknown: drop ours and reload,
          // which asks for the password again if one is now set.
          writeToken(slug, null);
          tokenRef.current = null;
          reload();
          return { ok: true as const };
        }
        if (body?.token) {
          writeToken(slug, body.token);
          tokenRef.current = body.token;
        } else if (body?.token === null) {
          writeToken(slug, null);
          tokenRef.current = null;
        }
        setHasPassword(!!body?.hasPassword);
        // The server closed every socket on a new password, ours included; reconnect with the new token.
        const ws = wsRef.current;
        if (ws && ws.readyState <= 1) {
          try { ws.close(); } catch {}
        }
        reload();
        return { ok: true as const };
      } finally {
        changingPasswordRef.current = false;
        // The server cut our socket for this change, but the request didn't confirm it:
        // load again, which shows the unlock screen if our token is no longer valid.
        if (passwordCloseSkippedRef.current && !reloaded) setReloadKey(k => k + 1);
        passwordCloseSkippedRef.current = false;
      }
    },
    [slug],
  );

  const renameSlug = useCallback(
    async (newSlug: string) => {
      if (!slug) return { ok: false as const, error: 'unknown' as const };
      let r: Response;
      renamingToRef.current = newSlug;
      renameClosedToRef.current = null;
      // The server already closed our socket for this rename, so it went through.
      const followConfirmed = () => {
        if (renameClosedToRef.current !== newSlug) return false;
        carryPending(newSlug);
        renameVisit(slug, newSlug);
        renamePlanId(slug, newSlug, planIdRef.current);
        renameCollapsedIterations(slug, newSlug);
        return true;
      };
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (tokenRef.current) headers.Authorization = `Bearer ${tokenRef.current}`;
        r = await fetch(`/api/plans/${encodeURIComponent(slug)}/rename`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ slug: newSlug }),
        });
      } catch {
        renamingToRef.current = null;
        if (followConfirmed()) return { ok: true as const };
        return { ok: false as const, error: 'unknown' as const };
      }
      if (!r.ok) {
        renamingToRef.current = null;
        if (followConfirmed()) return { ok: true as const };
      }
      if (r.status === 400) return { ok: false as const, error: 'invalid_slug' as const };
      if (r.status === 401) return { ok: false as const, error: 'auth_required' as const };
      if (r.status === 404) {
        // Deleted or renamed elsewhere without our socket hearing it; retrying can't work.
        setConn('missing');
        return { ok: false as const, error: 'missing' as const };
      }
      if (r.status === 409) return { ok: false as const, error: 'slug_exists' as const };
      if (!r.ok) return { ok: false as const, error: 'unknown' as const };
      let body: { token?: string } | null = null;
      try {
        body = await r.json();
      } catch {
        // A 200 means the server renamed the plan; only its reply was lost, so the
        // token can't move and the new URL may ask for the password again.
        renamingToRef.current = null;
      }
      if (body?.token) {
        writeToken(newSlug, body.token);
        writeToken(slug, null);
        tokenRef.current = body.token;
      }
      carryPending(newSlug);
      renameVisit(slug, newSlug);
      renamePlanId(slug, newSlug, planIdRef.current);
      renameCollapsedIterations(slug, newSlug);
      return { ok: true as const };
    },
    [slug, carryPending],
  );

  // The plan, token and visit the running deletion is about: cleanup removes only those, so a plan that took
  // the slug since (visited or unlocked in this browser before the reply arrived) keeps its own.
  const deleteTargetRef = useRef<{ id: string | null; token: string | null; visitedAt: number | null }>({
    id: null,
    token: null,
    visitedAt: null,
  });

  // Whether this hook still shows the plan the running deletion is about, not one that took its slug since.
  const showsDeleteTarget = () =>
    activeSlugRef.current === slug && (deleteTargetRef.current.id == null || planIdRef.current === deleteTargetRef.current.id);

  // Forgets a plan this tab deleted: its unsent edits (they'd only reach a missing plan), token and visit.
  const forgetDeleted = useCallback(() => {
    if (!slug) return;
    const target = deleteTargetRef.current;
    if (showsDeleteTarget()) {
      if (sendTimerRef.current != null) window.clearTimeout(sendTimerRef.current);
      sendTimerRef.current = null;
      pendingRef.current = null;
      pendingBaseRef.current = null;
      if (tokenRef.current === target.token) tokenRef.current = null;
    }
    // The plan id this browser last saw at the slug tells whose token and visit they are, since a plan
    // that took the slug since may have been opened or unlocked here before this reply arrived.
    // Without one on record, only the token and visit this deletion started with are removed.
    const known = knownPlanId(slug);
    const ours = target.id != null && known === target.id;
    const replaced = known != null && known !== target.id;
    // The stored token is the deleted plan's only while it is the one this deletion started with: tokens
    // are signed over the plan's id, so one saved for a plan that took the slug since never matches.
    if (!replaced && target.token != null && readToken(slug) === target.token) writeToken(slug, null);
    const visitedAt = visitedAtOf(slug);
    if (!replaced && visitedAt != null && (ours || visitedAt === target.visitedAt)) {
      forgetVisit(slug);
      announceVisitsChanged();
    }
    if (ours && target.id != null) forgetPlanId(slug, target.id);
  }, [slug]);

  // A 4404 after a delete request that failed without a reply: the server did delete it.
  const deleteNameRef = useRef('');
  const finishDeleteRef = useRef(() => {});
  finishDeleteRef.current = () => {
    deletingRef.current = false;
    forgetDeleted();
    if (slug && showsDeleteTarget() && isPlanPath(window.location.pathname, slug)) {
      notePendingDeletion(deleteNameRef.current);
      navigate('/', { replace: true });
    }
  };

  // Asks the server to delete the confirmed plan. Its id makes this safe to repeat: the server deletes
  // nothing at a slug renamed away or taken by another plan ('changed'), and reports a plan already gone
  // everywhere as deleted. A gateway or server error ('unknown') may hide a deletion that happened.
  const sendDelete = async (signal?: AbortSignal): Promise<'deleted' | 'changed' | 'auth_required' | 'unknown'> => {
    if (!slug) return 'unknown';
    const { id, token } = deleteTargetRef.current;
    const url = `/api/plans/${encodeURIComponent(slug)}${id ? `?id=${encodeURIComponent(id)}` : ''}`;
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetch(url, { method: 'DELETE', headers, signal });
    if (r.ok) return 'deleted';
    if (r.status === 409) return 'changed';
    if (r.status === 401) return 'auth_required';
    return 'unknown';
  };

  // A 404 at this slug while this tab deletes the plan may mean it was renamed, not deleted: only the
  // server's answer about the confirmed plan's id finishes the deletion.
  const deletionConfirmedById = async () => {
    if (!deletingRef.current || !deleteTargetRef.current.id) return false;
    // A deletion started since (e.g. of a plan loaded after a reconnect) has its own target: this reply
    // is only about the one it was sent for, so it must not settle the newer one.
    const target = deleteTargetRef.current;
    let outcome;
    try {
      outcome = await sendDelete();
    } catch {
      return false;
    }
    if (deleteTargetRef.current !== target) return false;
    if (outcome === 'deleted') return deletionFoundGone();
    if (outcome === 'changed' && !deleteInFlightRef.current) deletingRef.current = false;
    return false;
  };

  // The running delete request: a second call while it waits (e.g. after unlocking again following a
  // collaborator's password change, which remounts the view) shares it instead of racing its state.
  const deleteRunRef = useRef<ReturnType<typeof runDelete> | null>(null);
  const deletePlan = useCallback(() => {
    if (!deleteRunRef.current) {
      const run = runDelete();
      deleteRunRef.current = run;
      void run.finally(() => {
        if (deleteRunRef.current === run) deleteRunRef.current = null;
      });
    }
    return deleteRunRef.current;
  }, [slug, forgetDeleted]);
  async function runDelete() {
    if (!slug) return { ok: false as const, error: 'unknown' as const };
    deletingRef.current = true;
    deleteInFlightRef.current = true;
    deleteClosedRef.current = false;
    deleteTargetRef.current = { id: planIdRef.current, token: tokenRef.current, visitedAt: visitedAtOf(slug) };
    deleteNameRef.current = titleRef.current;
    const abort = new AbortController();
    const confirmed = new Promise<'deleted'>(resolve => {
      deleteConfirmedRef.current = () => resolve('deleted');
    });
    const settle = () => {
      deleteInFlightRef.current = false;
      deleteConfirmedRef.current = null;
      abort.abort();
    };
    const deleted = () => {
      settle();
      const replaced = !showsDeleteTarget();
      // A view that shows another plan now isn't left away from, so a later 4404 or 404 for that plan
      // must show Plan not found rather than confirm this deletion.
      if (replaced) deletingRef.current = false;
      forgetDeleted();
      // A view already unmounted (a 404 shown as Plan not found while the request ran) can't leave the
      // deleted plan's page itself.
      if (!replaced && isPlanPath(window.location.pathname, slug)) {
        notePendingDeletion(deleteNameRef.current);
        navigate('/', { replace: true });
      }
      return { ok: true as const, replaced };
    };
    const failed = (error: DeletePlanError, maybeDeleted = false) => {
      settle();
      deletingRef.current = maybeDeleted;
      return { ok: false as const, error };
    };
    // A request that a 4404 confirmed first resolves to 'deleted' instead of waiting on its reply.
    const attempt = async () => {
      try {
        return await Promise.race([sendDelete(abort.signal), confirmed]);
      } catch {
        return 'unknown' as const;
      }
    };
    let outcome = await attempt();
    // The reply was lost, or a gateway answered for a server that may still have deleted the plan: ask again
    // about the same plan, which the server reports as deleted once it's gone.
    if (outcome === 'unknown' && !deleteClosedRef.current && deleteTargetRef.current.id) outcome = await attempt();
    if (outcome === 'deleted' || deleteClosedRef.current) return deleted();
    if (outcome === 'changed') return failed('changed');
    if (outcome === 'auth_required') return failed('auth_required');
    return failed('unknown', true);
  }

  return {
    state,
    setState,
    conn,
    peers,
    passwordRequired,
    planName,
    hasPassword,
    loadFailed,
    retryLoad,
    submitPassword,
    changePassword,
    renameSlug,
    deletePlan,
  };
}
