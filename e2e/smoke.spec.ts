import { test, expect } from '@playwright/test';

test('adds an assignment that survives a reload', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Smoke' } })).json();

  await page.goto(`/${slug}`);
  const cells = page.locator('td[data-cell]');
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect(cells.first()).toBeVisible();

  await cells.first().click();
  await page.getByTitle('Mark this week as PTO (not a project)').click();
  await expect(cells.first()).toContainText('PTO');

  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments.length)
    .toBe(1);

  await page.reload();
  await expect(cells.first()).toContainText('PTO');
});

test('open-weeks tooltip stays in the viewport and can be hovered', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Open weeks' } })).json();
  await page.goto(`/${slug}?ff=open-weeks`);
  const badges = page.getByTestId('open-weeks');
  const tip = page.getByTestId('open-weeks-tooltip');

  // Too little room below the last row: the tooltip flips above it.
  await page.setViewportSize({ width: 1280, height: 330 });
  await badges.last().focus();
  await expect(tip).toBeVisible();
  const box = (await tip.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(330);
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await badges.last().blur();

  // The pointer can move from the badge onto the tooltip without it closing.
  await page.setViewportSize({ width: 1280, height: 720 });
  await badges.first().hover();
  await expect(tip).toBeVisible();
  const tipBox = (await tip.boundingBox())!;
  await page.mouse.move(tipBox.x + tipBox.width / 2, tipBox.y + tipBox.height / 2, { steps: 4 });
  await page.waitForTimeout(300);
  await expect(tip).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tip).toBeHidden();

  // Escape while hovering the tooltip must not leave it stuck open on the next hover.
  await badges.first().hover();
  await expect(tip).toBeVisible();
  const tipBox2 = (await tip.boundingBox())!;
  await page.mouse.move(tipBox2.x + tipBox2.width / 2, tipBox2.y + tipBox2.height / 2, { steps: 4 });
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await badges.first().hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tip).toBeHidden();
});

test('below sm the open-weeks badge takes its own line under the name', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Narrow' } })).json();
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto(`/${slug}`);
  const withoutBadge = (await page.locator('input[value="Person 1"]').boundingBox())!;
  await page.goto(`/${slug}?ff=open-weeks`);
  const name = (await page.locator('input[value="Person 1"]').boundingBox())!;
  const badge = (await page.getByTestId('open-weeks').first().boundingBox())!;
  expect(badge.y).toBeGreaterThanOrEqual(name.y + name.height);
  // The badge doesn't take any width from the name.
  expect(Math.abs(name.width - withoutBadge.width)).toBeLessThan(1);

  await page.setViewportSize({ width: 1280, height: 720 });
  const wideName = (await page.locator('input[value="Person 1"]').boundingBox())!;
  const wideBadge = (await page.getByTestId('open-weeks').first().boundingBox())!;
  expect(wideBadge.y).toBeLessThan(wideName.y + wideName.height);
  expect(wideBadge.x).toBeGreaterThan(wideName.x);
});

test('open-weeks tooltip does not reappear after a live update fills and reopens the weeks', async ({ page, request, baseURL }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Open weeks live' } })).json();
  await page.goto(`/${slug}?ff=open-weeks`);
  const badges = page.getByTestId('open-weeks');
  const tip = page.getByTestId('open-weeks-tooltip');
  await expect(badges.first()).toBeVisible();
  const count = await badges.count();

  const ws = new WebSocket(`${baseURL!.replace(/^http/, 'ws')}/ws/${slug}`);
  const original = await new Promise<any>((resolve, reject) => {
    ws.onmessage = e => {
      const msg = JSON.parse(String(e.data));
      if (msg.type === 'hello') resolve(msg.state);
    };
    ws.onerror = reject;
  });
  const person = original.people[0].id;
  const filled = {
    ...original,
    assignments: original.iterations.flatMap((it: { id: string }) =>
      [0, 1].map(i => ({ id: `fill-${it.id}-${i}`, personId: person, weekId: `${it.id}:${i}`, projectId: '__pto__' })),
    ),
  };

  await badges.first().hover();
  await badges.first().focus();
  await expect(tip).toBeVisible();
  ws.send(JSON.stringify({ type: 'update', state: filled }));
  await expect(badges).toHaveCount(count - 1);
  await expect(tip).toBeHidden();

  ws.send(JSON.stringify({ type: 'update', state: original }));
  await expect(badges).toHaveCount(count);
  ws.close();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  await expect(tip).toBeHidden();
  await badges.first().hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(tip).toBeHidden();
});

test('a tab that misses the delete close shows the plan is gone instead of reconnecting', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Gone' } })).json();

  let first: { page: import('@playwright/test').WebSocketRoute } | null = null;
  await page.routeWebSocket(/\/ws\//, ws => {
    const server = ws.connectToServer();
    if (!first) {
      first = { page: ws };
      // Simulate a tab that is offline when the plan is deleted: it never sees the 4404.
      server.onClose(() => {});
    }
  });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect.poll(() => first !== null).toBe(true);

  expect((await request.delete(`/api/plans/${slug}`)).status()).toBe(200);
  await first!.page.close({ code: 4000, reason: 'connection lost' });

  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
});

test('a tab reconnects when the post-close probe hits a transient server error', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Flaky' } })).json();

  let sockets = 0;
  let first: import('@playwright/test').WebSocketRoute | null = null;
  await page.routeWebSocket(/\/ws\//, ws => {
    sockets++;
    if (!first) first = ws;
    ws.connectToServer();
  });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect.poll(() => sockets).toBe(1);

  // The first probe after the close sees a 503, as during a deploy restart.
  let probes = 0;
  await page.route(`**/api/plans/${slug}`, route => {
    if (probes++ === 0) return route.fulfill({ status: 503, body: 'unavailable' });
    return route.continue();
  });
  await first!.close({ code: 4000, reason: 'connection lost' });

  await expect.poll(() => probes).toBeGreaterThanOrEqual(1);
  await expect.poll(() => sockets, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
});
