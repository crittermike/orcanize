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
