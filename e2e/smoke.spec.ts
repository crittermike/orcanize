import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

test('adds an assignment that survives a reload', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Smoke' } })).json();

  await page.goto(`/${slug}`);
  const cells = page.locator('td[data-cell]');
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect(cells.first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Plan name' })).toHaveValue('Smoke');
  await expect(page.getByRole('textbox', { name: 'Person name' }).first()).toHaveValue('Person 1');

  await cells.first().click();
  await page.getByTitle('Mark this week as PTO (not a project)').click();
  await expect(cells.first()).toContainText('PTO');

  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments.length)
    .toBe(1);

  await page.reload();
  await expect(cells.first()).toContainText('PTO');
});

test('Home and the plan page have one main landmark, and the plan page an h1 naming the plan', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('textbox', { name: 'Create a new plan' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Recent plans' })).toBeVisible();

  const { slug } = await (await request.post('/api/plans', { data: { name: 'Landmarks' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('banner')).toHaveCount(1);
  await expect(page.getByRole('banner').getByRole('textbox', { name: 'Plan name' })).toBeVisible();
  const h1 = page.getByRole('heading', { level: 1 });
  await expect(h1).toHaveCount(1);
  await expect(h1).toHaveText('Landmarks');
  await expect(page.getByRole('main').getByRole('heading', { level: 2, name: 'Projects' })).toBeVisible();
  await expect(page.getByRole('main').locator('td[data-cell]').first()).toBeVisible();

  await page.getByRole('textbox', { name: 'Plan name' }).fill('   ');
  await expect(h1).toHaveText('Untitled plan');
});

test('the toolbar plan name shows the full name as a tooltip when a narrow screen clips it', async ({ page, request }) => {
  const name = 'A rather long plan name for a narrow phone screen';
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/${slug}`);
  const input = page.getByRole('textbox', { name: 'Plan name' });
  await expect(input).toHaveValue(name);
  expect(await input.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  // The clipped name ends in "…", not a cut letter.
  expect(await input.evaluate(el => getComputedStyle(el).textOverflow)).toBe('ellipsis');
  await expect(input).toHaveAttribute('title', name);
  await expect(input).toHaveAttribute('maxlength', '200');

  await input.fill('Renamed');
  await expect(input).toHaveAttribute('title', 'Renamed');
  await input.fill('');
  await expect(input).toHaveAttribute('title', 'Untitled plan');
});

test('Home keeps Recent plans edit times current while it stays open', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Edited times' } })).json();
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  let reply: { status: number; updatedAt: number; hold?: Promise<void> } = { status: 200, updatedAt: start };
  await page.route(/\/api\/plans(\?|$)/, async route => {
    const r = reply;
    await r.hold;
    await route.fulfill(r.status === 200
      ? { json: [{ slug, name: 'Edited times', updated_at: r.updatedAt }] }
      : { status: r.status, json: { error: 'server_error' } });
  });
  await page.goto('/');
  const row = page.getByRole('link', { name: /Edited times/ });
  await expect(row).toContainText('Edited just now');

  await page.clock.fastForward('02:00');
  await expect(row).toContainText('Edited 2m ago');

  const becomeVisible = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  // A failed background reload keeps the list as it was, with no error row.
  reply = { status: 500, updatedAt: start };
  await becomeVisible();
  await expect(row).toContainText('Edited 2m ago');
  await expect(page.getByText("Couldn't load plans.")).toHaveCount(0);

  // An edit made elsewhere shows up when the tab becomes visible again.
  reply = { status: 200, updatedAt: await page.evaluate(() => Date.now()) };
  await becomeVisible();
  await expect(row).toContainText('Edited just now');

  // An older reload that finishes after a newer one doesn't bring back its stale time.
  await page.clock.fastForward('05:00');
  await expect(row).toContainText('Edited 5m ago');
  let release!: () => void;
  reply = { status: 200, updatedAt: start, hold: new Promise<void>(r => { release = r; }) };
  await becomeVisible();
  reply = { status: 200, updatedAt: await page.evaluate(() => Date.now()) };
  await becomeVisible();
  await expect(row).toContainText('Edited just now');
  const staleResponse = page.waitForResponse(/\/api\/plans(\?|$)/);
  release();
  await staleResponse;
  await page.evaluate(() => new Promise(r => setTimeout(r, 50)));
  await expect(row).toContainText('Edited just now');
});

test('a keyboard-focused Recent plans row shows an inset focus ring the list cannot clip', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Focus ring' } })).json();
  await page.route(/\/api\/plans(\?|$)/, route => route.fulfill({ json: [{ slug, name: 'Focus ring', updated_at: Date.now() }] }));
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.goto('/');
  const row = page.getByRole('link', { name: /Focus ring/ });
  await expect(row).toBeVisible();
  await row.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(row).toBeFocused();
  const shadow = await row.evaluate(el => getComputedStyle(el).boxShadow);
  expect(shadow).toContain('inset');
});

test('Home removes a plan from Recent plans with Undo, moving focus to the next row', async ({ page, request }) => {
  const names = ['Recent one', 'Recent two', 'Recent three'];
  const slugs: string[] = [];
  for (const name of names) {
    const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
    slugs.push(slug);
    await page.goto(`/${slug}`);
    await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  }
  await page.goto('/');
  const rows = page.getByRole('main').getByRole('listitem');
  const rowNames = () => rows.getByRole('link').evaluateAll(els => els.map(el => el.querySelector(':scope > div > div')?.textContent).filter(n => n?.startsWith('Recent ')));
  await expect.poll(rowNames).toEqual(['Recent three', 'Recent two', 'Recent one']);

  // Keyboard removal moves focus to the next row's remove button and announces the toast.
  const removeTwo = page.getByRole('button', { name: 'Remove Recent two from recent plans' });
  await removeTwo.focus();
  await page.keyboard.press('Enter');
  await expect(removeTwo).toHaveCount(0);
  await expect.poll(rowNames).toEqual(['Recent three', 'Recent one']);
  await expect(page.getByRole('button', { name: 'Remove Recent one from recent plans' })).toBeFocused();
  await expect(page.getByTestId('notice-status')).toHaveText('Removed Recent two from recent plans. Undo available.');

  // Undo restores it in the same place, and focus goes to its remove button.
  const toast = page.getByTestId('undo-toast');
  await toast.getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.press('Enter');
  await expect(toast).toHaveCount(0);
  await expect.poll(rowNames).toEqual(['Recent three', 'Recent two', 'Recent one']);
  await expect(page.getByRole('button', { name: 'Remove Recent two from recent plans' })).toBeFocused();
  await expect(page.getByTestId('notice-status')).toHaveText('');

  // Removal persists across a reload; the plan itself is untouched, and opening it brings it back.
  await page.getByRole('button', { name: 'Remove Recent one from recent plans' }).click();
  await page.reload();
  await expect.poll(rowNames).toEqual(['Recent three', 'Recent two']);
  await page.goto(`/${slugs[0]}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.goto('/');
  await expect.poll(rowNames).toEqual(['Recent one', 'Recent three', 'Recent two']);
});

test('Home Undo brings back a removed recent plan that a refresh in the meantime left out', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Old recent' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.goto('/');
  const removeButton = page.getByRole('button', { name: 'Remove Old recent from recent plans' });
  await expect(removeButton).toBeVisible();

  // As for a plan outside the server's 100 most recent: once forgotten, refreshes don't return it.
  let hold: Promise<void> | undefined;
  await page.route(/\/api\/plans(\?|$)/, async route => {
    await hold;
    const response = await route.fetch();
    const plans = (await response.json()) as { slug: string }[];
    await route.fulfill({ response, json: plans.filter(p => p.slug !== slug) });
  });
  const becomeVisible = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const toast = page.getByTestId('undo-toast');
  const undoWithKeyboard = async () => {
    await toast.getByRole('button', { name: 'Undo' }).focus();
    await page.keyboard.press('Enter');
    await expect(toast).toHaveCount(0);
  };

  // A refresh that finished before Undo.
  await removeButton.click();
  let refreshed = page.waitForResponse(/\/api\/plans(\?|$)/);
  await becomeVisible();
  await refreshed;
  await undoWithKeyboard();
  await expect(removeButton).toBeFocused();

  // A refresh still in flight when Undo is pressed doesn't replace the list without it.
  await removeButton.click();
  let release!: () => void;
  hold = new Promise<void>(r => { release = r; });
  refreshed = page.waitForResponse(/\/api\/plans(\?|$)/);
  await becomeVisible();
  await undoWithKeyboard();
  await expect(removeButton).toBeFocused();
  release();
  await refreshed;
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(removeButton).toBeVisible();
});

test('Home announces Recent plans loading and load failures, again after a failed Retry', async ({ page }) => {
  let hold: Promise<void> | undefined;
  let requests = 0;
  await page.route(/\/api\/plans(\?|$)/, async route => {
    requests++;
    await hold;
    await route.fulfill({ status: 500, json: { error: 'server_error' } });
  });
  let release!: () => void;
  hold = new Promise<void>(r => { release = r; });
  await page.goto('/');
  await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible();
  release();

  const alert = page.getByRole('alert');
  await expect(alert).toHaveText("Couldn't load plans.");
  const first = await alert.elementHandle();

  hold = new Promise<void>(r => { release = r; });
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible();
  await expect(alert).toHaveCount(0);
  release();
  // A fresh alert element, so the repeated failure is announced again.
  await expect(alert).toHaveText("Couldn't load plans.");
  expect(await first!.evaluate(el => el.isConnected)).toBe(false);
  expect(requests).toBe(2);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('Home keeps keyboard focus on Retry after a failed retry and moves it to the list after a successful one', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Retry focus' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  let fail = true;
  await page.route(/\/api\/plans(\?|$)/, route => (fail ? route.fulfill({ status: 500, json: { error: 'server_error' } }) : route.continue()));
  await page.goto('/');
  const retry = page.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();

  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText("Couldn't load plans.");
  await expect(retry).toBeFocused();

  fail = false;
  await page.keyboard.press('Enter');
  const link = page.getByRole('link', { name: /Retry focus/ });
  await expect(link).toBeVisible();
  await expect(link).toBeFocused();
});

test('Home focuses the Recent plans heading after a successful Retry with no plans', async ({ page }) => {
  let fail = true;
  await page.route(/\/api\/plans(\?|$)/, route => (fail ? route.fulfill({ status: 500, json: { error: 'server_error' } }) : route.continue()));
  await page.goto('/');
  const retry = page.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No recent plans.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent plans' })).toBeFocused();
});

test('More options menu groups its items under their section headings', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Menu groups' } })).json();

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(page.getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Past iteration' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Plan' }).getByRole('button', { name: 'Copy markdown' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Dark mode' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Sharing' }).getByRole('button', { name: 'Change URL' })).toBeVisible();
  await expect(page.getByRole('group').getByRole('button', { name: 'Clear chart' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clear chart' })).toBeVisible();
});

test('person names and buffer fields have accessible names', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Names' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(page.getByRole('textbox', { name: 'Person name' }).first()).toHaveValue('Person 1');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup', exact: true });
  const frWeeks = dialog.getByRole('spinbutton', { name: 'First responder weeks', exact: true });
  await expect(frWeeks).toHaveAccessibleDescription('Total person-weeks reserved for on-call rotation');
  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: 'Label for buffer 1' })).toHaveValue('Buffer');
  await dialog.getByRole('textbox', { name: 'Label for buffer 1' }).fill('On-call');
  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Label for buffer 2' }).fill('');
  await expect(dialog.getByRole('textbox', { name: 'Label for buffer 2' })).toHaveAttribute('placeholder', 'Buffer 2');
  expect(await dialog.getByRole('textbox', { name: 'Label for buffer 2' }).evaluate(el => getComputedStyle(el, '::placeholder').color))
    .toBe(await dialog.getByRole('textbox', { name: 'Note for buffer 2', exact: true }).evaluate(el => getComputedStyle(el, '::placeholder').color));
  await expect(dialog.getByRole('columnheader')).toHaveText(['Label', '%', 'Note', 'Remove']);
  for (const row of ['On-call', 'buffer 2']) {
    await expect(dialog.getByRole('spinbutton', { name: `Percent for ${row}`, exact: true })).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: `Note for ${row}`, exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: `Remove buffer ${row}`, exact: true })).toBeVisible();
  }
  await dialog.getByRole('spinbutton', { name: 'Percent for On-call', exact: true }).fill('15');
  await dialog.getByRole('textbox', { name: 'Note for On-call', exact: true }).fill('rotation');
  await dialog.getByRole('button', { name: 'Remove buffer On-call', exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: 'Label for buffer 1' })).toHaveValue('');
  await expect(dialog.getByRole('textbox', { name: 'Label for buffer 1' })).toHaveAttribute('placeholder', 'Buffer 1');
  await expect(dialog.getByRole('button', { name: 'Remove buffer buffer 1', exact: true })).toBeVisible();

  const toast = page.getByTestId('undo-toast');
  await expect(toast).toContainText('Removed buffer "On-call"');
  await expect(page.getByTestId('notice-status')).toHaveText('Removed buffer "On-call". Undo available.');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Label for buffer 1' })).toHaveValue('On-call');
  await expect(dialog.getByRole('spinbutton', { name: 'Percent for On-call', exact: true })).toHaveValue('15');
  await expect(dialog.getByRole('textbox', { name: 'Note for On-call', exact: true })).toHaveValue('rotation');

  await dialog.getByRole('button', { name: 'Remove buffer buffer 2', exact: true }).click();
  await expect(toast).toContainText('Removed buffer');
  await expect(toast).not.toContainText('"');
});

test('a plan URL with capital letters opens the lowercase plan and keeps the project ID', async ({ page, request }) => {
  const state = {
    title: 'Mixed case',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'PrX', name: 'Capital project', color: 'blue', driId: null }],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Mixed case', state } })).json();
  const upper = slug.toUpperCase();

  await page.goto(`/${upper}?view=x`);
  await expect(page.getByRole('textbox', { name: 'Plan name' })).toHaveValue('Mixed case');
  await expect(page).toHaveURL(new RegExp(`/${slug}\\?view=x$`));

  await page.goto(`/${upper}/p/PrX`);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('Capital project');
  await expect(page).toHaveURL(new RegExp(`/${slug}/p/PrX$`));
});

test('the project editor opens a long name scrolled to its start, ready to type', async ({ page, request }) => {
  const name = 'Invoice exports redesign with long name';
  const state = {
    title: 'Long name',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'pr1', name, color: 'blue', driId: null }],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Long name', state } })).json();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/${slug}/p/pr1`);
  const input = page.getByRole('dialog').getByRole('textbox').first();
  await expect(input).toHaveValue(name);
  await expect(input).toBeFocused();
  const metrics = await input.evaluate((el: HTMLInputElement) => ({
    scrollLeft: el.scrollLeft, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, start: el.selectionStart,
  }));
  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  expect(metrics.scrollLeft).toBe(0);
  expect(metrics.start).toBe(0);
  await page.keyboard.type('New ');
  await expect(input).toHaveValue(`New ${name}`);
});

test('closing the project editor returns focus to the project that opened it', async ({ page, request }) => {
  const state = {
    title: 'Editor focus',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'pr1', name: 'Alpha', color: 'blue', driId: null }],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Editor focus', state } })).json();
  await page.goto(`/${slug}`);
  const opener = page.locator('[data-edit-project]').first();
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();

  // Enter in the name closes it too, without the same Enter reopening it from the opener.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("Couldn't load this plan explains itself and links back to the plans list", async ({ page }) => {
  await page.route(/\/api\/plans\/load-error-plan$/, route => route.fulfill({ status: 500, json: { error: 'server_error' } }));
  await page.goto('/load-error-plan');

  const alert = page.getByRole('alert');
  await expect(alert.getByRole('heading', { name: "Couldn't load this plan" })).toBeVisible();
  await expect(alert).toContainText('Check your connection and try again.');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  const back = page.getByRole('link', { name: '← Back to plans' });
  await expect(back).toHaveAttribute('href', '/');

  await page.evaluate(() => { (window as any).__noReload = true; });
  await back.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('main')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__noReload)).toBe(true);
});

test("Couldn't load this plan keeps keyboard focus on Retry while it retries and after it fails again", async ({ page }) => {
  let release: (() => void) | null = null;
  let calls = 0;
  await page.route(/\/api\/plans\/load-retry-plan$/, async route => {
    calls++;
    if (calls > 1) await new Promise<void>(resolve => { release = resolve; });
    await route.fulfill({ status: 500, json: { error: 'server_error' } });
  });
  await page.goto('/load-retry-plan');
  await expect(page.getByRole('alert')).toContainText("Couldn't load this plan");

  const retry = page.getByRole('button', { name: 'Retry' });
  await retry.focus();
  await page.keyboard.press('Enter');

  const retrying = page.getByRole('button', { name: 'Retrying…' });
  await expect(retrying).toBeFocused();
  await expect(retrying).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('status')).toHaveText('Retrying…');
  await expect.poll(() => release !== null).toBe(true);
  // Pressing it again while busy does nothing.
  await page.keyboard.press('Enter');
  release!();

  await expect(retry).toBeFocused();
  await expect(retry).not.toHaveAttribute('aria-disabled');
  await expect(page.getByRole('alert')).toContainText("Couldn't load this plan");
  await expect(page.getByRole('status')).toHaveText('');
  expect(calls).toBe(2);
});

test('removing a milestone or buffer by keyboard keeps focus in its list', async ({ page, request }) => {
  const state = {
    title: 'Removals',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{
      id: 'pr', name: 'Proj', color: 'blue', driId: null,
      milestones: [{ id: 'm1', name: 'Alpha' }, { id: 'm2', name: 'Beta' }, { id: 'm3', name: 'Gamma' }],
    }],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
    quarter: {
      engineers: 1, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4,
      buffers: [{ id: 'b1', label: 'One', pct: 5 }, { id: 'b2', label: 'Two', pct: 5 }],
    },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Removals', state } })).json();
  const focused = (name: string) => expect(page.getByRole('button', { name, exact: true })).toBeFocused();

  await page.goto(`/${slug}/p/pr`);
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'Remove milestone Beta', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Remove milestone Gamma');
  await expect(page.getByTestId('undo-toast')).toContainText('Removed milestone "Beta"');
  await expect(page.getByTestId('notice-status')).toHaveText('Removed milestone "Beta". Undo available.');
  await page.keyboard.press('Enter');
  await focused('Remove milestone Alpha');
  await page.keyboard.press('Enter');
  await focused('Add milestone');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  await dialog.getByRole('button', { name: 'Remove buffer One', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Remove buffer Two');
  await page.keyboard.press('Enter');
  await focused('Add buffer');
});

test('descoping or deleting a project by keyboard keeps focus in the projects list', async ({ page, request }) => {
  const state = {
    title: 'Project removals',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: ['Apple', 'Banana', 'Cherry', 'Date'].map((name, i) => ({
      id: `pr${i}`, name, color: 'blue', driId: null, priority: i + 1,
    })),
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Project removals', state } })).json();
  const focused = (name: string) => expect(page.getByRole('button', { name, exact: true }).first()).toBeFocused();

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'Descope Banana', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Descope Cherry');
  await page.getByRole('button', { name: 'Delete Date', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Delete Cherry');

  await page.getByRole('button', { name: 'Apple', exact: true }).focus();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'Delete project', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(editor).toBeHidden();
  await focused('Cherry');

  await page.getByRole('button', { name: 'Delete Cherry', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Add project');
});

test('a long project note is cut inside the Notes column and keeps every row’s actions in view', async ({ page, request }) => {
  const note = 'Long note '.repeat(20).trim();
  const state = {
    title: 'Long note',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'pr1', name: 'Apple', color: 'blue', driId: null, priority: 1, notes: note },
      { id: 'pr2', name: 'Banana', color: 'blue', driId: null, priority: 2 },
    ],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Long note', state } })).json();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/${slug}`);

  const noteButton = page.getByRole('button', { name: `Notes for Apple: ${note}`, exact: true });
  await expect(noteButton).toHaveAttribute('title', note);
  expect(await noteButton.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await noteButton.evaluate(el => getComputedStyle(el).textOverflow)).toBe('ellipsis');
  const visibleRight = await noteButton.evaluate(el => {
    let node: HTMLElement | null = el.parentElement;
    let right = document.documentElement.clientWidth;
    while (node) {
      const { overflowX } = getComputedStyle(node);
      if (overflowX !== 'visible') right = Math.min(right, node.getBoundingClientRect().left + node.clientWidth);
      node = node.parentElement;
    }
    return right;
  });
  for (const name of ['Apple', 'Banana']) {
    const box = await page.getByRole('button', { name: `Delete ${name}`, exact: true }).boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(visibleRight);
  }
  const noteBox = await noteButton.boundingBox();
  const nameBox = await page.getByRole('button', { name: 'Apple', exact: true }).boundingBox();
  expect(nameBox!.width).toBeGreaterThan(noteBox!.width);
});

test('deleting a project from its link with the Projects panel collapsed keeps focus in the list', async ({ page, request }) => {
  const state = {
    title: 'Collapsed removal',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: ['Apple', 'Banana'].map((name, i) => ({ id: `pr${i}`, name, color: 'blue', driId: null, priority: i + 1 })),
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Collapsed removal', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-panel-v1', JSON.stringify({ collapsed: true, height: 300 })));

  await page.goto(`/${slug}/p/pr0`);
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'Delete project', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(editor).toBeHidden();
  await expect(page.getByRole('button', { name: 'Banana', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Toggle projects panel' })).toHaveAttribute('aria-expanded', 'true');
});

test('a project deleted in another tab closes its open editor and link here, and restoring it keeps the editor closed', async ({ page, context, request }) => {
  const state = {
    title: 'Remote delete',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: ['Apple', 'Banana'].map((name, i) => ({ id: `pr${i}`, name, color: 'blue', driId: null, priority: i + 1 })),
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Remote delete', state } })).json();

  await page.goto(`/${slug}/p/pr0`);
  await expect(page.getByRole('dialog')).toBeVisible();
  const other = await context.newPage();
  await other.goto(`/${slug}`);
  await other.getByRole('button', { name: 'Delete Apple', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));

  await other.getByTestId('undo-toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Apple', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  await other.close();
});

test('deleting a descoped project from its link moves focus to Add project', async ({ page, request }) => {
  const state = {
    title: 'Descoped removal',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'pr0', name: 'Apple', color: 'blue', driId: null, priority: 1 },
      { id: 'pr1', name: 'Banana', color: 'blue', driId: null, priority: 2, descoped: true },
    ],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Descoped removal', state } })).json();

  await page.goto(`/${slug}/p/pr1`);
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'Delete project', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(editor).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add project', exact: true })).toBeFocused();
});

test('removing an iteration by keyboard keeps focus on the iteration headers in both orientations', async ({ page, request }) => {
  const state = {
    title: 'Iteration removals',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [
      { id: 'i1', startDate: '2026-09-14' },
      { id: 'i2', startDate: '2026-09-28' },
      { id: 'i3', startDate: '2026-10-12' },
    ],
    assignments: [],
  };
  const focused = (name: string) => expect(page.getByRole('button', { name, exact: true })).toBeFocused();

  for (const transposed of [false, true]) {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Iteration removals', state } })).json();
    await page.goto(`/${slug}`);
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.getByRole('button', { name: 'Remove iteration 2', exact: true }).focus();
    await page.keyboard.press('Enter');
    await focused('Remove iteration 2');
    await page.keyboard.press('Enter');
    await focused('Remove iteration 1');
    await page.keyboard.press('Enter');
    await focused('Add iteration');
  }
});

test('Add iteration scrolls the new iteration and the focused Add button into view in both orientations', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Whether the element's box lies inside its chart scroll pane's box.
  const inPane = (name: string) =>
    page.getByRole('button', { name, exact: true }).evaluate(el => {
      let pane = el.parentElement;
      while (pane && getComputedStyle(pane).overflow !== 'auto') pane = pane.parentElement;
      if (!pane) return false;
      const r = el.getBoundingClientRect();
      const p = pane.getBoundingClientRect();
      return r.left >= p.left - 1 && r.right <= p.right + 1 && r.top >= p.top - 1 && r.bottom <= p.bottom + 1;
    });

  for (const transposed of [false, true]) {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Add iterations' } })).json();
    await page.goto(`/${slug}`);
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    // Focusing waits for the chart to mount, so the count below isn't read before the plan loads.
    await page.getByRole('button', { name: 'Add iteration', exact: true }).focus();
    const count = await page.locator('button[data-remove-iteration]').count();
    for (let i = 1; i <= 3; i++) {
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: `Remove iteration ${count + i}`, exact: true })).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'Add iteration', exact: true })).toBeFocused();
      await expect.poll(() => inPane('Add iteration')).toBe(true);
      // The header's Remove button is revealed on hover, but its box is laid out either way.
      await expect.poll(() => inPane(`Remove iteration ${count + i}`)).toBe(true);
    }
  }
});

test('collapsing or expanding an iteration keeps the chart scrolled where it is in both orientations', async ({ page, request }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = new Date();
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  // Four past iterations, so the chart first snaps to the fifth, the current one.
  const iterations = Array.from({ length: 16 }, (_, i) => ({
    id: `i${i + 1}`,
    startDate: iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + (i - 4) * 14)),
  }));
  const state = { title: 'Keep scroll', people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Grace' }], projects: [], iterations, assignments: [] };
  const header = (id: string) => page.locator(`[data-iter-id="${id}"]`).first();
  // Scrolls the chart pane so the iteration starts `offset` px into it, and returns the pane's scroll position.
  const scrollTo = (id: string, offset: number) => header(id).evaluate((el, off) => {
    let pane = el.parentElement;
    while (pane && getComputedStyle(pane).overflow !== 'auto') pane = pane.parentElement;
    const r = el.getBoundingClientRect();
    const p = pane!.getBoundingClientRect();
    pane!.scrollLeft += r.left - p.left - off;
    pane!.scrollTop += r.top - p.top - off;
  }, offset);
  const position = () => header('i1').evaluate(el => {
    let pane = el.parentElement;
    while (pane && getComputedStyle(pane).overflow !== 'auto') pane = pane.parentElement;
    return { left: pane!.scrollLeft, top: pane!.scrollTop };
  });

  for (const transposed of [false, true]) {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Keep scroll', state } })).json();
    await page.goto(`/${slug}`);
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(page.getByRole('button', { name: 'Expand iteration 1', exact: true })).toHaveCount(1);
    // The first snap brings the current iteration into view.
    await expect(header('i5')).toBeInViewport();
    await scrollTo('i12', 300);
    const before = await position();
    expect(transposed ? before.top : before.left).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Collapse iteration 12', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Expand iteration 12', exact: true })).toBeInViewport();
    expect(await position()).toEqual(before);
    await page.getByRole('button', { name: 'Expand iteration 12', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Collapse iteration 12', exact: true })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Collapse iteration 12', exact: true })).toBeInViewport();
    expect(await position()).toEqual(before);
  }
});

test('collapsing and expanding an iteration by keyboard keeps focus on its chevron in both orientations', async ({ page, request }) => {
  const state = {
    title: 'Iteration toggles',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [
      { id: 'i1', startDate: '2099-09-14' },
      { id: 'i2', startDate: '2099-09-28' },
    ],
    assignments: [],
  };
  const focused = (name: string) => expect(page.getByRole('button', { name, exact: true })).toBeFocused();

  for (const transposed of [false, true]) {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Iteration toggles', state } })).json();
    await page.goto(`/${slug}`);
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.getByRole('button', { name: 'Collapse iteration 2', exact: true }).focus();
    await page.keyboard.press('Enter');
    await focused('Expand iteration 2');
    await page.keyboard.press('Enter');
    await focused('Collapse iteration 2');
  }
});

test('the new plan, project filter and iteration goal inputs have accessible names', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Orcanize');
  const planName = page.getByRole('textbox', { name: 'Create a new plan' });
  await expect(planName).toBeVisible();
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.getByText('Create a new plan').click();
  await expect(planName).toBeFocused();

  const { slug } = await (await request.post('/api/plans', { data: { name: 'Labels' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.locator('td[data-cell]').first().click();
  await expect(page.getByRole('textbox', { name: 'Filter projects' })).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add a goal for iteration 2' }).click();
  await expect(page.getByRole('textbox', { name: 'Iteration 2 goal' })).toBeFocused();
  await page.keyboard.type('Ship exports');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toHaveText('Ship exports');
  await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' }))
    .toHaveAttribute('title', 'Ship exports\nClick to edit iteration 2 goal');
  await expect(page.getByRole('button', { name: 'Add a goal for iteration 1' })).toHaveText('+ goal');
  await expect(page.getByRole('button', { name: 'Add a goal for iteration 1' })).toHaveAttribute('title', 'Add a goal for iteration 1');
});

test('Escape in an iteration goal discards the edit in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Goal escape' } })).json();
  const goals = async () =>
    (await (await request.get(`/api/plans/${slug}`)).json()).state.iterations.map((i: { goal?: string }) => i.goal ?? '');

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Iteration 2 goal' });

  await page.getByRole('button', { name: 'Add a goal for iteration 2' }).click();
  await page.keyboard.type('Ship exports');
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).not.toBeFocused();
  await expect.poll(async () => (await goals())[1]).toBe('Ship exports');

  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' }).click();
    await expect(input).toBeFocused();
    await page.keyboard.type(' later');
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toHaveText('Ship exports');
    await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(input).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(input).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toBeFocused();

    await page.getByRole('button', { name: 'Add a goal for iteration 1' }).click();
    await page.keyboard.type('should be discarded');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Add a goal for iteration 1' })).toHaveText('+ goal');
    await expect(page.getByRole('button', { name: 'Add a goal for iteration 1' })).toBeFocused();
  }

  await page.waitForTimeout(500);
  expect((await goals()).slice(0, 2)).toEqual(['', 'Ship exports']);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a goal for iteration 1' })).toBeVisible();
});

test('person reorder buttons show on keyboard focus and name their action in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Reorder' } })).json();
  const names = page.getByRole('textbox', { name: 'Person name' });

  await page.goto(`/${slug}`);
  await expect(names.nth(1)).toHaveValue('Person 2');
  const down = page.getByRole('button', { name: 'Move Person 1 down' });
  await expect(down.locator('..')).toHaveCSS('opacity', '0');
  await down.focus();
  await expect(down.locator('..')).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(names.first()).toHaveValue('Person 2');
  await expect(page.getByRole('status').filter({ hasText: 'moved to' })).toHaveText('Person 1 moved to 2 of 3');
  const status = page.getByRole('status').filter({ hasText: 'moved to' });
  const firstText = await status.textContent();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(names.first()).toHaveValue('Person 1');
  await down.focus();
  await page.keyboard.press('Enter');
  await expect(names.first()).toHaveValue('Person 2');
  await expect(status).toHaveText('Person 1 moved to 2 of 3');
  expect(await status.textContent()).not.toBe(firstText);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  const right = page.getByRole('button', { name: 'Move Person 2 right' });
  await expect(right.locator('..')).toHaveCSS('opacity', '0');
  await right.focus();
  await expect(right.locator('..')).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(names.first()).toHaveValue('Person 1');
  await expect(page.getByRole('status').filter({ hasText: 'moved to' })).toHaveText('Person 2 moved to 2 of 3');
});

test('moving a person to the first or last position keeps focus on their other move button in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Reorder edges' } })).json();
  const names = page.getByRole('textbox', { name: 'Person name' });

  await page.goto(`/${slug}`);
  await expect(names.nth(2)).toHaveValue('Person 3');
  await page.getByRole('button', { name: 'Move Person 2 down' }).focus();
  await page.keyboard.press('Enter');
  await expect(names.nth(2)).toHaveValue('Person 2');
  await expect(page.getByRole('button', { name: 'Move Person 2 up' })).toBeFocused();
  await page.getByRole('button', { name: 'Move Person 3 up' }).focus();
  await page.keyboard.press('Enter');
  await expect(names.first()).toHaveValue('Person 3');
  await expect(page.getByRole('button', { name: 'Move Person 3 down' })).toBeFocused();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await page.getByRole('button', { name: 'Move Person 3 right' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(names.nth(2)).toHaveValue('Person 3');
  await expect(page.getByRole('button', { name: 'Move Person 3 left' })).toBeFocused();
  await page.getByRole('button', { name: 'Move Person 2 left' }).focus();
  await page.keyboard.press('Enter');
  await expect(names.first()).toHaveValue('Person 2');
  await expect(page.getByRole('button', { name: 'Move Person 2 right' })).toBeFocused();
});

test('add and remove person buttons have accessible names in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'People' } })).json();
  const names = page.getByRole('textbox', { name: 'Person name' });

  await page.goto(`/${slug}`);
  await expect(names.nth(1)).toHaveValue('Person 2');
  await expect(page.getByRole('button', { name: 'Add person', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Person 2', exact: true })).toHaveCount(1);
  const remove = page.getByRole('button', { name: 'Remove Person 1', exact: true });
  await remove.focus();
  await expect(remove).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(names.first()).toHaveValue('Person 2');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(page.getByRole('button', { name: 'Add person', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Person 2', exact: true })).toHaveCount(1);
});

test('iteration header controls show at full opacity once the header is hovered, in both orientations and on touch screens', async ({ page, request, browser }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Iteration reveal' } })).json();
  const duplicate = page.getByRole('button', { name: 'Duplicate iteration 1', exact: true });
  const header = duplicate.locator('xpath=ancestor::*[contains(@class, "group/iter")][1]');

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.mouse.move(0, 0);
    await expect(duplicate).toHaveCSS('opacity', '0');
    await header.hover({ position: { x: 2, y: 2 } });
    await expect(duplicate).toHaveCSS('opacity', '1');
    await expect(header.getByRole('button', { name: 'Remove iteration 1', exact: true })).toHaveCSS('opacity', '1');
  }

  const touch = await browser.newContext({ hasTouch: true, isMobile: true });
  const touchPage = await touch.newPage();
  await touchPage.goto(new URL(`/${slug}`, page.url()).toString());
  await expect(touchPage.getByRole('button', { name: 'Duplicate iteration 1', exact: true }).first()).toHaveCSS('opacity', '1');
  await touch.close();
});

test('iteration header controls are separate 24 × 24 px tap targets on a phone and stay 16 px for a mouse, in both orientations', async ({ page, request, browser }) => {
  const state = {
    title: 'Iteration targets',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'pr1', name: 'Alpha', color: '#bfdbfe' }],
    iterations: [{ id: 'i1', startDate: '2099-01-05' }, { id: 'i2', startDate: '2099-01-19' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i2:1', projectId: 'pr1' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Iteration targets', state } })).json();
  const controls = (p: typeof page) => [
    p.getByRole('button', { name: 'Collapse iteration 1', exact: true }),
    p.getByLabel('Iteration 1 start date', { exact: true }).locator('xpath=ancestor::label[1]'),
    p.getByRole('button', { name: 'Duplicate iteration 1', exact: true }),
    p.getByRole('button', { name: 'Remove iteration 1', exact: true }),
  ];
  const toWeeks = async (p: typeof page) => {
    await p.getByRole('button', { name: 'More options' }).click();
    await p.getByRole('button', { name: 'Weeks as rows' }).click();
  };

  // A touch laptop with a mouse reports `hover: hover`, which Chromium can't
  // emulate together with a coarse pointer, so check the CSS a coarse pointer
  // gets: 24 px controls that don't shrink.
  const coarsePointerStyles = (el: Element) => {
    const styles: Record<string, string> = {};
    const visit = (rules: CSSRuleList, coarse: boolean) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSMediaRule) visit(rule.cssRules, coarse || /any-pointer:\s*coarse/.test(rule.conditionText));
        else if (rule instanceof CSSGroupingRule) visit(rule.cssRules, coarse);
        else if (coarse && rule instanceof CSSStyleRule && el.matches(rule.selectorText)) {
          for (const name of Array.from(rule.style)) styles[name] = rule.style.getPropertyValue(name);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      if (!sheet.href || new URL(sheet.href).origin === location.origin) visit(sheet.cssRules, false);
    }
    return styles;
  };
  const expectCoarseTargets = async (targets: ReturnType<typeof page.locator>[]) => {
    for (const control of targets) {
      const styles = await control.evaluate(coarsePointerStyles);
      expect(styles.width).toContain('* 6');
      expect(styles.height).toContain('* 6');
      expect(styles['flex-shrink']).toBe('0');
    }
  };
  // Controls that appear on hover are always visible to a coarse pointer, so
  // a tap never lands on an invisible Remove or Duplicate.
  const expectCoarseVisible = async (targets: ReturnType<typeof page.locator>[]) => {
    for (const control of targets) expect((await control.evaluate(coarsePointerStyles)).opacity).toBe('1');
  };

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') await toWeeks(page);
    for (const control of controls(page)) {
      const box = (await control.boundingBox())!;
      expect(box.width).toBe(16);
      expect(box.height).toBe(16);
    }
    await expectCoarseTargets(controls(page));
    await expectCoarseVisible(controls(page).slice(1));
    // The chart's other hover-revealed controls show for a coarse pointer too.
    await expectCoarseVisible([page.getByRole('button', { name: 'Remove Ada', exact: true })]);
    const chipRemove = page.locator('[data-remove-assignment="a1"]');
    expect((await chipRemove.evaluate(coarsePointerStyles)).opacity).toBe('0.6');
    await page.getByRole('button', { name: 'Collapse iteration 1', exact: true }).click();
    const expand = page.getByRole('button', { name: 'Expand iteration 1', exact: true });
    await expectCoarseTargets([expand, ...controls(page).slice(1)]);
    await expectCoarseVisible(controls(page).slice(1));
    if (orientation === 'weeks') expect((await expand.locator('xpath=..').evaluate(coarsePointerStyles))['flex-wrap']).toBe('wrap');
    await expand.click();
  }

  const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } });
  const phone = await touch.newPage();
  await phone.goto(new URL(`/${slug}`, test.info().project.use.baseURL).toString());
  const expectSeparateTargets = async (header: ReturnType<typeof page.locator>, targets: ReturnType<typeof page.locator>[]) => {
    const cell = (await header.boundingBox())!;
    const boxes = [];
    for (const control of targets) {
      const box = (await control.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
      expect(box.x).toBeGreaterThanOrEqual(cell.x);
      expect(box.x + box.width).toBeLessThanOrEqual(cell.x + cell.width + 0.5);
      boxes.push(box);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(overlapX <= 0.5 || overlapY <= 0.5).toBe(true);
      }
    }
  };
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') await toWeeks(phone);
    const header = phone.locator('[data-iter-id="i1"]').first();
    await expectSeparateTargets(header, controls(phone));

    // The invisible date input fills the whole 24 px label, so a tap near its corner opens it.
    const dateLabel = controls(phone)[1];
    await dateLabel.tap({ position: { x: 2, y: 2 } });
    await expect(phone.getByLabel('Iteration 1 start date', { exact: true })).toBeFocused();
    await phone.getByLabel('Iteration 1 start date', { exact: true }).blur();

    await phone.getByRole('button', { name: 'Duplicate iteration 1', exact: true }).tap();
    await expect(phone.getByTestId('undo-toast')).toContainText('Duplicated iteration 1 as iteration 3');
    await phone.getByRole('button', { name: 'Remove iteration 3', exact: true }).tap();
    await expect(phone.getByTestId('undo-toast')).toContainText('Removed iteration 3');
    await phone.getByRole('button', { name: 'Collapse iteration 1', exact: true }).tap();
    const expand = phone.getByRole('button', { name: 'Expand iteration 1', exact: true });
    await expect(expand).toHaveAttribute('aria-expanded', 'false');

    // A collapsed iteration's header keeps 24 px targets inside its column.
    await expectSeparateTargets(header, [expand, ...controls(phone).slice(1)]);
    await expand.tap();
    await expect(phone.getByRole('button', { name: 'Collapse iteration 1', exact: true })).toBeVisible();
  }
  await touch.close();
});

test('person Move buttons are at least 24 × 24 px tap targets on a phone, in both orientations', async ({ request, browser }) => {
  const state = {
    title: 'Move targets',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Ben' }, { id: 'p3', name: 'Cy' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Move targets', state } })).json();
  const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } });
  const page = await touch.newPage();
  await page.goto(new URL(`/${slug}`, test.info().project.use.baseURL).toString());
  const name = page.getByRole('textbox', { name: 'Person name' }).nth(1);
  await expect(name).toHaveValue('Ben');
  const rowHeight = await name.locator('xpath=ancestor::td[1]').evaluate(el => el.getBoundingClientRect().height);

  for (const [before, after] of [['up', 'down'], ['left', 'right']]) {
    if (before === 'left') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const a = (await page.getByRole('button', { name: `Move Ben ${before}` }).boundingBox())!;
    const b = (await page.getByRole('button', { name: `Move Ben ${after}` }).boundingBox())!;
    for (const box of [a, b]) {
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
    }
    const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    expect(overlapX <= 0.5 || overlapY <= 0.5).toBe(true);
    await expect(name).toBeVisible();
    expect((await name.boundingBox())!.width).toBeGreaterThanOrEqual(40);
  }
  // The stacked buttons sit in the row's padding, so rows don't grow.
  expect(rowHeight).toBeLessThan(60);
  await touch.close();
});

test('person Move and Remove buttons stay hidden for a mouse until hovered but show on touch screens, in both orientations', async ({ page, request, browser }) => {
  const state = {
    title: 'Person reveal',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Ben' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Person reveal', state } })).json();
  const controls = (p: typeof page) => [
    p.getByRole('button', { name: 'Remove Ada', exact: true }),
    p.getByRole('button', { name: /^Move Ada (down|right)$/ }).locator('..'),
  ];

  await page.goto(`/${slug}`);
  for (const control of controls(page)) await expect(control).toHaveCSS('opacity', '0');

  const touch = await browser.newContext({ hasTouch: true, isMobile: true });
  const touchPage = await touch.newPage();
  await touchPage.goto(new URL(`/${slug}`, page.url()).toString());
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await touchPage.getByRole('button', { name: 'More options' }).click();
      await touchPage.getByRole('button', { name: 'Weeks as rows' }).click();
      await expect(touchPage.getByRole('button', { name: 'Move Ada right', exact: true })).toHaveCount(1);
    }
    for (const control of controls(touchPage)) await expect(control).toHaveCSS('opacity', '1');
  }
  await touch.close();
});

test('default person names fit on a 375 px wide screen, for a mouse and on touch, and names show as tooltips in both orientations', async ({ request, browser, baseURL }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone names' } })).json();
  for (const options of [{}, { hasTouch: true, isMobile: true }]) {
    const context = await browser.newContext({ ...options, viewport: { width: 375, height: 740 } });
    const phone = await context.newPage();
    await phone.goto(`${baseURL}/${slug}`);
    const names = phone.getByRole('textbox', { name: 'Person name' });
    await expect(names).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await expect(names.nth(i)).toHaveValue(`Person ${i + 1}`);
      await expect(names.nth(i)).toHaveAttribute('title', `Person ${i + 1}`);
      const fits = await names.nth(i).evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth);
      expect(fits).toBe(true);
    }
    await phone.getByRole('button', { name: 'More options' }).click();
    await phone.getByRole('button', { name: 'Weeks as rows' }).click();
    await expect(phone.getByRole('button', { name: 'Move Person 1 right', exact: true })).toHaveCount(1);
    await expect(names.first()).toHaveAttribute('title', 'Person 1');
    await context.close();
  }
});

test('assignment chip Remove and milestone buttons stay hidden for a mouse until hovered but show on touch screens, in both orientations', async ({ page, request, browser }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Chip reveal',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'pr1', name: 'Alpha', color: '#fde68a', milestones: [{ id: 'm1', name: 'Beta' }] }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pr1' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Chip reveal', state } })).json();
  const controls = (p: typeof page) => [
    p.getByRole('button', { name: /^Remove Alpha for / }).first(),
    p.getByRole('button', { name: /^Pick a milestone for Alpha for / }).first(),
  ];

  await page.goto(`/${slug}`);
  for (const control of controls(page)) await expect(control).toHaveCSS('opacity', '0');

  const touch = await browser.newContext({ hasTouch: true, isMobile: true });
  const touchPage = await touch.newPage();
  await touchPage.goto(new URL(`/${slug}`, page.url()).toString());
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await touchPage.getByRole('button', { name: 'More options' }).click();
      await touchPage.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    for (const control of controls(touchPage)) await expect(control).toHaveCSS('opacity', '0.6');
  }
  await touch.close();
});

test('a Projects panel row spotlights its project in the chart on hover or keyboard focus, in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const next = new Date(monday);
  next.setDate(next.getDate() + 14);
  const state = {
    title: 'Spotlight',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Bo' }],
    projects: [
      { id: 'pr1', name: 'Alpha', color: '#fde68a', priority: 0, estimateEM: 1, milestones: [{ id: 'm1', name: 'M1' }] },
      { id: 'pr2', name: 'Beta', color: '#bfdbfe', priority: 1, estimateEM: 1 },
    ],
    iterations: [{ id: 'i1', startDate: day(monday) }, { id: 'i2', startDate: day(next) }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pr1', milestoneId: 'm1' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'pr2' },
      { id: 'a3', personId: 'p1', weekId: 'i1:1', projectId: '__pto__' },
      { id: 'a4', personId: 'p1', weekId: 'i2:0', projectId: 'pr1' },
      { id: 'a5', personId: 'p1', weekId: 'i2:1', projectId: 'pr2' },
      { id: 'a6', personId: 'p2', weekId: 'i1:0', projectId: '__unavailable__' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Spotlight', state } })).json();
  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'Collapse iteration 2', exact: true }).click();
  const chip = (week: string, text: string) =>
    page.locator(`td[data-cell][data-wid="${week}"] [draggable="true"]`, { hasText: text }).first();
  const pill = (id: string) => page.locator(`[data-collapsed-pill="${id}"]`);
  const alphaRow = page.locator('tr[data-project-row="pr1"]');
  const naMarker = page.getByRole('button', { name: /^Remove N\/A status for Bo/ });

  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '1');
    await expect(chip('i1:1', 'Beta')).toHaveCSS('opacity', '1');

    await alphaRow.hover();
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '1');
    await expect(chip('i1:1', 'Beta')).toHaveCSS('opacity', '0.25');
    await expect(chip('i1:1', 'PTO')).toHaveCSS('opacity', '0.25');
    await expect(naMarker).toHaveCSS('opacity', '0.25');
    // Opacity only: the dimmed chip keeps its colors.
    await expect(chip('i1:1', 'Beta')).toHaveCSS('filter', 'none');
    await expect(pill('pr1')).toHaveCSS('opacity', '1');
    await expect(pill('pr2')).toHaveCSS('opacity', '0.25');

    await page.mouse.move(0, 0);
    await expect(chip('i1:1', 'Beta')).toHaveCSS('opacity', '1');
    await expect(pill('pr2')).toHaveCSS('opacity', '1');
    await expect(naMarker).toHaveCSS('opacity', '1');

    // Keyboard focus in Beta's row spotlights Beta; hovering wins while it lasts, then Beta comes back,
    // whether the pointer leaves the table or a capacity bar.
    await page.getByRole('button', { name: 'Reorder Beta (drag or use arrow keys)' }).focus();
    await page.keyboard.press('Tab');
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '0.25');
    await expect(chip('i1:1', 'Beta')).toHaveCSS('opacity', '1');
    await alphaRow.hover();
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '1');
    await expect(chip('i1:1', 'Beta')).toHaveCSS('opacity', '0.25');
    await page.mouse.move(0, 0);
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '0.25');
    await page.getByRole('button', { name: /^Estimate:/ }).hover({ position: { x: 4, y: 4 } });
    await expect(chip('i1:1', 'Beta')).toHaveCSS('opacity', '0.25');
    await page.mouse.move(0, 0);
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '0.25');
    await expect(chip('i1:1', 'Beta')).toHaveCSS('opacity', '1');
    await page.keyboard.press('Tab');
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '0.25');
    await page.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '1');
  }

  const betaReorder = page.getByRole('button', { name: 'Reorder Beta (drag or use arrow keys)' });
  // Clicking inside the keyboard-focused row hands focus to the mouse, which clears the spotlight.
  await betaReorder.focus();
  await page.keyboard.press('Tab');
  await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '0.25');
  await betaReorder.click();
  await page.mouse.move(0, 0);
  await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '1');

  // Another viewer descoping and restoring the keyboard-focused project doesn't bring its spotlight back.
  await betaReorder.focus();
  await page.keyboard.press('Tab');
  await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '0.25');
  const other = await page.context().newPage();
  await other.goto(`/${slug}`);
  await other.getByRole('button', { name: 'Descope Beta' }).click();
  await expect(page.locator('tr[data-project-row="pr2"]')).toHaveCount(0);
  await other.getByRole('button', { name: /^Descoped/ }).click();
  await other.getByRole('button', { name: 'Restore Beta' }).click();
  await expect(page.locator('tr[data-project-row="pr2"]')).toHaveCount(1);
  await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '1');
  await other.close();

  // Mouse focus never spotlights: descoping Beta with a click moves focus to Alpha's Descope button,
  // and the chart stays undimmed once the pointer leaves.
  await page.getByRole('button', { name: 'Descope Beta' }).click();
  await expect(page.getByRole('button', { name: 'Descope Alpha' })).toBeFocused();
  await page.mouse.move(0, 0);
  await expect(chip('i1:0', 'Alpha')).toHaveCSS('opacity', '1');
  await expect(chip('i1:1', 'PTO')).toHaveCSS('opacity', '1');
});

test("a chart chip's link is reachable with Tab and opens once with Enter, and the chip still drags, in both orientations", async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const url = 'https://github.com/o/r/issues/1';
  const state = {
    title: 'Chip link',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'pr1', name: 'Alpha', color: '#fde68a', url }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pr1' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: '__pto__' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Chip link', state } })).json();
  await page.context().route('https://github.com/**', route => route.fulfill({ body: 'ok' }));

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const cells = page.locator('td[data-cell][data-pid="p1"]');
    const first = cells.first();
    await expect(first).toContainText('Alpha');
    // Only a project chip with a link gets one; PTO doesn't.
    await expect(cells.getByRole('link')).toHaveCount(1);

    await first.focus();
    await page.keyboard.press('Tab');
    const link = first.getByRole('link', { name: 'Open Alpha on GitHub' });
    await expect(link).toBeFocused();
    await expect(link).toHaveAttribute('href', url);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(first.locator('[draggable="true"]')).toHaveCSS('outline-style', 'solid');

    const opened: string[] = [];
    const onPage = (p: typeof page) => opened.push(p.url());
    page.context().on('page', onPage);
    const popup = page.context().waitForEvent('page');
    await page.keyboard.press('Enter');
    await (await popup).close();
    await page.waitForTimeout(300);
    page.context().off('page', onPage);
    expect(opened).toHaveLength(1);
    // Enter on the link must not also open the cell's project picker.
    await expect(page.getByRole('textbox', { name: 'Filter projects' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Dragging the chip still moves it.
    const second = cells.nth(1);
    await first.locator('[draggable="true"]').first().dragTo(second);
    await expect(second).toContainText('Alpha');
    await expect(first).not.toContainText('Alpha');
    await second.locator('[draggable="true"]', { hasText: 'Alpha' }).dragTo(first);
    await expect(first).toContainText('Alpha');
  }
});

test('assignment chip Remove and milestone buttons have separate 24 × 24 px tap targets on a phone, in both orientations', async ({ request, browser }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Chip targets',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'pr1', name: 'Alpha', color: '#fde68a', milestones: [{ id: 'm1', name: 'Beta' }] }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pr1' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'pr1' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Chip targets', state } })).json();
  const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } });
  const page = await touch.newPage();
  await page.goto(new URL(`/${slug}`, test.info().project.use.baseURL).toString());

  // The button's tap area: its box grown by its ::before hit area, checked with elementFromPoint 1 px inside each edge.
  const hitArea = (button: ReturnType<typeof page.locator>) => button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const b = getComputedStyle(el, '::before');
    const area = b.position === 'absolute'
      ? { left: r.left + parseFloat(b.left), top: r.top + parseFloat(b.top), right: r.right - parseFloat(b.right), bottom: r.bottom - parseFloat(b.bottom) }
      : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    const cx = (area.left + area.right) / 2;
    const cy = (area.top + area.bottom) / 2;
    const probes = [[area.left + 1, cy], [area.right - 1, cy], [cx, area.top + 1], [cx, area.bottom - 1]];
    const misses = probes.filter(([x, y]) => document.elementFromPoint(x, y)?.closest('button') !== el).map(p => p.map(Math.round).join(','));
    return { ...area, misses };
  });

  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const remove = page.getByRole('button', { name: /^Remove Alpha for / }).first();
    const pick = page.getByRole('button', { name: /^Pick a milestone for Alpha for / }).first();
    await expect(remove).toBeVisible();
    const x = await hitArea(remove);
    const d = await hitArea(pick);
    for (const area of [x, d]) {
      expect(area.misses).toEqual([]);
      expect(area.right - area.left).toBeGreaterThanOrEqual(24);
      expect(area.bottom - area.top).toBeGreaterThanOrEqual(24);
    }
    expect(Math.min(x.right, d.right) - Math.max(x.left, d.left)).toBeLessThanOrEqual(0.5);

    // Tapping near the hit areas' outer edges, outside the small glyphs, still reaches each button.
    await page.touchscreen.tap(d.left + 1, (d.top + d.bottom) / 2);
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    const chips = page.getByRole('button', { name: /^Remove Alpha for / });
    const count = await chips.count();
    await page.touchscreen.tap(x.right - 1, x.top + 1);
    await expect(chips).toHaveCount(count - 1);
    await expect(page.getByRole('button', { name: 'Undo', exact: true }).last()).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
    await expect(chips).toHaveCount(count);
  }
  await touch.close();
});

test('the N/A cell remove × stays hidden for a mouse until hovered but shows on touch screens, in both orientations', async ({ page, request, browser }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'N/A reveal',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: '__unavailable__' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'N/A reveal', state } })).json();
  const cross = (p: typeof page) => p.getByRole('button', { name: /^Remove N\/A status for / }).first().locator('span');

  await page.goto(`/${slug}`);
  await page.mouse.move(0, 0);
  await expect(cross(page)).toHaveCSS('opacity', '0');
  await page.getByRole('button', { name: /^Remove N\/A status for / }).first().hover();
  await expect(cross(page)).toHaveCSS('opacity', '1');

  const touch = await browser.newContext({ hasTouch: true, isMobile: true });
  const touchPage = await touch.newPage();
  await touchPage.goto(new URL(`/${slug}`, page.url()).toString());
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await touchPage.getByRole('button', { name: 'More options' }).click();
      await touchPage.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(cross(touchPage)).toHaveCSS('opacity', '1');
  }
  await touch.close();
});

test('the empty cell + hint stays hidden for a mouse until hovered but shows on touch screens, in both orientations', async ({ page, request, browser }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Plus reveal',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Ben' }],
    projects: [],
    iterations: [{ id: 'i1', startDate }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Plus reveal', state } })).json();
  const cell = (p: typeof page) => p.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]');
  const plus = (p: typeof page) => cell(p).getByText('+', { exact: true });

  await page.goto(`/${slug}`);
  await page.mouse.move(0, 0);
  await expect(plus(page)).toHaveCSS('opacity', '0');
  await cell(page).hover();
  await expect(plus(page)).toHaveCSS('opacity', '1');

  const touch = await browser.newContext({ hasTouch: true, isMobile: true });
  const touchPage = await touch.newPage();
  await touchPage.goto(new URL(`/${slug}`, page.url()).toString());
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await touchPage.getByRole('button', { name: 'More options' }).click();
      await touchPage.getByRole('button', { name: 'Weeks as rows' }).click();
      await expect(touchPage.getByRole('button', { name: 'Move Ada right', exact: true })).toHaveCount(1);
    }
    await expect(plus(touchPage)).toHaveCSS('opacity', '1');
  }
  await touch.close();
});

test('add person focuses the new name so typing renames it in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Add focus' } })).json();
  const names = page.getByRole('textbox', { name: 'Person name' });
  const add = page.getByRole('button', { name: 'Add person', exact: true });

  await page.goto(`/${slug}`);
  await expect(names.first()).toHaveValue('Person 1');
  const count = await names.count();
  await add.click();
  await expect(names).toHaveCount(count + 1);
  await expect(names.last()).toBeFocused();
  await page.keyboard.type('Ada');
  await expect(names.last()).toHaveValue('Ada');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(names).toHaveCount(count + 2);
  await expect(names.last()).toBeFocused();
  await page.keyboard.type('Grace');
  await expect(names.last()).toHaveValue('Grace');
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.people.map((p: { name: string }) => p.name).slice(-2))
    .toEqual(['Ada', 'Grace']);

  await names.last().blur();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(names.last()).toHaveValue('New person');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(names).toHaveCount(count + 1);
  await expect(names.last()).toHaveValue('Ada');
});

test('pasting a list of names into a person adds a person per line in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Paste team' } })).json();
  const names = page.getByRole('textbox', { name: 'Person name' });
  const paste = (index: number, text: string, range?: [number, number]) =>
    names.nth(index).evaluate((input: HTMLInputElement, [text, range]) => {
      input.focus();
      if (range) input.setSelectionRange(range[0], range[1]);
      else input.select();
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      return input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, [text, range] as const);
  const values = () => names.evaluateAll((inputs: HTMLInputElement[]) => inputs.map(i => i.value));

  await page.goto(`/${slug}`);
  await expect(names.nth(2)).toHaveValue('Person 3');
  await paste(0, 'Ada\nGrace\n\n  Linus\tEngineer\n');
  await expect.poll(values).toEqual(['Ada', 'Grace', 'Linus', 'Person 2', 'Person 3']);
  await expect(names.first()).toBeFocused();
  const status = page.getByRole('status').filter({ hasText: /^Added \d+ (person|people) after / });
  await expect(status).toHaveText('Added 2 people after Ada');
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.people.map((p: { name: string }) => p.name))
    .toEqual(['Ada', 'Grace', 'Linus', 'Person 2', 'Person 3']);

  await names.first().blur();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(values).toEqual(['Person 1', 'Person 2', 'Person 3']);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await paste(1, 'Ada\r\nGrace');
  await expect.poll(values).toEqual(['Person 1', 'Ada', 'Grace', 'Person 3']);
  await expect(names.nth(1)).toBeFocused();
  await expect(status).toHaveText('Added 1 person after Ada');

  // A single name isn't handled: the browser's own paste goes ahead.
  expect(await paste(2, 'Margaret')).toBe(true);
  await expect(names.nth(2)).toHaveValue('Grace');
  await expect(names).toHaveCount(4);

  // A single spreadsheet row keeps only its first cell and adds nobody.
  await names.nth(2).fill('');
  expect(await paste(2, 'Ada\tEngineer')).toBe(false);
  await expect(names.nth(2)).toHaveValue('Ada');
  await expect(names).toHaveCount(4);
  // So do two rows when only one has a name cell: no tab reaches the name.
  await names.nth(2).fill('');
  expect(await paste(2, 'Ada\tEngineer\n\tManager')).toBe(false);
  await expect(names.nth(2)).toHaveValue('Ada');
  await expect(names).toHaveCount(4);
  await names.nth(2).fill('Grace');

  // Pasting over part of a name leaves the caret right after the first pasted name.
  await paste(3, 'Pat\nQuinn', [0, 6]);
  await expect.poll(values).toEqual(['Person 1', 'Ada', 'Grace', 'Pat 3', 'Quinn']);
  await expect(names.nth(3)).toBeFocused();
  expect(await names.nth(3).evaluate((i: HTMLInputElement) => [i.selectionStart, i.selectionEnd])).toEqual([3, 3]);

  // An edit that puts back the pre-paste text is still saved.
  await names.nth(1).fill('Ada');
  await paste(1, 'Adaa\nZed');
  await expect.poll(values).toEqual(['Person 1', 'Adaa', 'Zed', 'Grace', 'Pat 3', 'Quinn']);
  await names.nth(1).press('End');
  await names.nth(1).press('Backspace');
  await expect(names.nth(1)).toHaveValue('Ada');
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.people.map((p: { name: string }) => p.name))
    .toEqual(['Person 1', 'Ada', 'Zed', 'Grace', 'Pat 3', 'Quinn']);
});

test('removing a person by keyboard keeps focus in the chart in both orientations', async ({ page, request }) => {
  const people = ['Ada', 'Ben', 'Cy'];
  const state = {
    title: 'Person removals',
    people: [...people, ...people.map(n => `${n} 2`)].map((name, i) => ({ id: `p${i}`, name })),
    projects: [],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Person removals', state } })).json();
  const focused = (name: string) => expect(page.getByRole('button', { name, exact: true })).toBeFocused();

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'Remove Ben', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Remove Cy');
  await page.getByRole('button', { name: 'Remove Cy 2', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Remove Ben 2');
  await page.getByRole('button', { name: 'Remove Ada', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Remove Cy');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await page.getByRole('button', { name: 'Remove Ada 2', exact: true }).focus();
  await page.keyboard.press('Enter');
  await focused('Remove Ben 2');
  await page.keyboard.press('Enter');
  await focused('Remove Cy');
  await page.keyboard.press('Enter');
  await focused('Add person');
});

test('a plan with no people shows an add-person hint in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Empty team' } })).json();
  const names = page.getByRole('textbox', { name: 'Person name' });

  await page.goto(`/${slug}`);
  await expect(names.first()).toHaveValue('Person 1');
  for (let i = await names.count(); i > 0; i--) {
    await page.getByRole('button', { name: `Remove ${await names.first().inputValue()}`, exact: true }).click();
    await expect(names).toHaveCount(i - 1);
  }
  const hint = page.getByText('in the header to add a person.');
  await expect(hint).toHaveText('Click + in the header to add a person.');
  await expect(hint.getByText('+', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(hint).toBeInViewport();
  await expect(hint).toHaveText('Click + in the header to add a person.');
  await expect(hint.getByText('+', { exact: true })).toBeVisible();
  await expect(page.getByText('to add 2 weeks.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Add person', exact: true }).click();
  await expect(names).toHaveCount(1);
  await expect(hint).toHaveCount(0);
});

test('weeks-as-rows scrolls the current iteration below the no-people hint', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const iterations = Array.from({ length: 30 }, (_, i) => ({
    id: `i${i}`,
    startDate: iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + (i - 10) * 14)),
  }));
  const state = { title: 'No team', people: [], projects: [], iterations, assignments: [] };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'No team', state } })).json();

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  const hint = page.getByText('in the header to add a person.');
  await expect(hint).toBeInViewport();
  const current = page.locator('[data-iter-id="i10"]').first();
  await expect(current).toBeInViewport();
  const hintBox = (await page.locator('[data-sticky-hint]').boundingBox())!;
  const currentBox = (await current.boundingBox())!;
  expect(currentBox.y).toBeGreaterThanOrEqual(hintBox.y + hintBox.height - 1);
});

test('Today scrolls the chart back to the current iteration in both orientations, and is disabled when no iteration includes today', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const iterationsFrom = (offset: number) => Array.from({ length: 30 }, (_, i) => ({
    id: `i${i}`,
    startDate: iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + (i - offset) * 14)),
  }));
  const people = [{ id: 'p1', name: 'Ada' }];
  const state = { title: 'Today', people, projects: [], iterations: iterationsFrom(10), assignments: [] };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Today', state } })).json();

  await page.goto(`/${slug}`);
  const today = page.getByRole('button', { name: "Scroll to today's week" });
  await expect(today).toHaveAttribute('title', "Scroll to today's week");
  const scroller = page.locator('main > div.overflow-auto').first();
  const current = page.locator('[data-iter-id="i10"]').first();
  for (const orientation of ['People as rows', 'Weeks as rows']) {
    if (orientation === 'Weeks as rows') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(current).toBeInViewport();
    const start = await scroller.evaluate(el => ({ left: el.scrollLeft, top: el.scrollTop }));
    expect(start.left + start.top).toBeGreaterThan(0);
    // From the start and from the far end, so a nonzero offset can't skew where Today lands.
    for (const edge of ['start', 'end'] as const) {
      await scroller.evaluate((el, e) => el.scrollTo(e === 'start'
        ? { left: 0, top: 0 }
        : { left: el.scrollWidth, top: el.scrollHeight }), edge);
      await expect(current).not.toBeInViewport();
      await today.focus();
      await page.keyboard.press('Enter');
      await expect(current).toBeInViewport();
      await expect(today).toBeFocused();
      const end = await scroller.evaluate(el => ({ left: el.scrollLeft, top: el.scrollTop }));
      expect(Math.abs(end.left - start.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(end.top - start.top)).toBeLessThanOrEqual(1);
    }
  }

  const future = { ...state, iterations: iterationsFrom(-5) };
  const { slug: futureSlug } = await (await request.post('/api/plans', { data: { name: 'Future', state: future } })).json();
  await page.goto(`/${futureSlug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await expect(today).toHaveAttribute('aria-disabled', 'true');
  await expect(today).toHaveAttribute('title', 'No iteration includes today');
});

test('chart cells open the project picker from the keyboard in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Keys' } })).json();

  await page.goto(`/${slug}`);
  // Matches the cell before and after it holds PTO, since its name then lists the PTO first.
  const cell = page.getByRole('cell', { name: /Person 1, week of / }).first();
  await cell.focus();
  await page.keyboard.press('Enter');
  const filter = page.getByRole('textbox', { name: 'Filter projects' });
  await expect(filter).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(filter).toBeHidden();
  await expect(cell).toBeFocused();

  // Tabbing past the picker's last item closes it and leaves focus where Tab put it.
  await page.keyboard.press('Enter');
  await expect(filter).toBeFocused();
  const pickerPanel = page.locator('div.fixed', { has: filter });
  const pickerButtons = await pickerPanel.getByRole('button').count();
  for (let i = 0; i < pickerButtons; i++) await page.keyboard.press('Tab');
  await expect(pickerPanel.getByRole('button').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(filter).toBeHidden();
  await expect(page.locator(':focus')).toHaveCount(1);
  await expect(cell).not.toBeFocused();
  await cell.focus();

  await page.keyboard.press(' ');
  await expect(filter).toBeFocused();
  await page.getByTitle('Mark this week as PTO (not a project)').click();
  await expect(cell).toContainText('PTO');
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments.length)
    .toBe(1);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  const tcell = page.getByRole('cell', { name: /^Add a project for Person 1, week of / }).nth(1);
  await tcell.focus();
  await page.keyboard.press('Enter');
  await expect(filter).toBeFocused();
});

test('an occupied chart cell’s name lists its assignments, in both orientations', async ({ page, request }) => {
  const startDate = new Date().toISOString().slice(0, 10);
  const state = {
    title: 'Cell names',
    people: [{ id: 'p1', name: 'Bob' }],
    projects: [{ id: 'b', name: 'Beta', color: 'blue', driId: null, milestones: [{ id: 'm1', name: 'M1' }] }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'b', milestoneId: 'm1' },
      { id: 'a2', personId: 'p1', weekId: 'i1:0', projectId: '__pto__' },
      { id: 'a3', personId: 'p1', weekId: 'i1:1', projectId: '__unavailable__' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Cell names', state } })).json();
  await page.goto(`/${slug}`);
  const occupied = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]');
  const unavailable = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:1"]');
  for (const orientation of ['People as rows', 'Weeks as rows']) {
    if (orientation === 'Weeks as rows') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(occupied, orientation).toHaveAccessibleName(/^Bob, week of .+: Beta · M1, PTO\. Add a project$/);
    await expect(unavailable, orientation).toHaveAccessibleName(/^Not on the team: Bob, week of /);
  }
  await occupied.getByRole('button', { name: /^Remove PTO/ }).click();
  await occupied.getByRole('button', { name: /^Remove Beta/ }).click();
  await expect(occupied).toHaveAccessibleName(/^Add a project for Bob, week of [^:]+$/);
});

test('typing PTO, FR or N/A into the project picker filter picks it with Enter, in both orientations', async ({ page, request }) => {
  const startDate = new Date().toISOString().slice(0, 10);
  const state = {
    title: 'Sentinel filter',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Bo' }],
    projects: [{ id: 'x', name: 'FR launch', color: 'blue', driId: null }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Sentinel filter', state } })).json();
  const assignments = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments
    .map((a: { personId: string; weekId: string; projectId: string }) => `${a.personId}/${a.weekId}=${a.projectId}`).sort();

  await page.goto(`/${slug}`);
  const filter = page.getByRole('textbox', { name: 'Filter projects' });
  const picker = page.locator('div.fixed', { has: filter });
  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const wid = transposed ? 'i1:1' : 'i1:0';
    const cell = page.locator(`td[data-cell][data-pid="p1"][data-wid="${wid}"]`);
    await cell.focus();
    await page.keyboard.press('Enter');
    await filter.fill('pto');
    await expect(picker).toContainText('Press Enter for PTO');
    await expect(picker).not.toContainText('No projects match.');
    // Confirming an IME conversion doesn't pick.
    await filter.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
    await expect(filter).toBeVisible();
    await filter.press('Enter');
    await expect(filter).toBeHidden();
    await expect(cell).toContainText('PTO');
  }
  await expect.poll(assignments).toEqual(['p1/i1:0=__pto__', 'p1/i1:1=__pto__']);

  // A project named "FR launch" wins over the FR footer option.
  const freeCell = page.locator('td[data-cell][data-pid="p2"][data-wid="i1:0"]');
  await freeCell.focus();
  await page.keyboard.press('Enter');
  await filter.fill('fr');
  await expect(picker).not.toContainText('Press Enter for');
  await filter.press('Enter');
  await expect.poll(assignments).toEqual(['p1/i1:0=__pto__', 'p1/i1:1=__pto__', 'p2/i1:0=x']);
});

test('the project picker highlights and describes what Enter picks, in both orientations', async ({ page, request }) => {
  const startDate = new Date().toISOString().slice(0, 10);
  const state = {
    title: 'Enter cue',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'a', name: 'API v2', color: 'blue', driId: null },
      { id: 'b', name: 'Public API', color: 'green', driId: null, milestones: [{ id: 'm1', name: 'Launch' }] },
    ],
    iterations: [{ id: 'i1', startDate }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Enter cue', state } })).json();
  const assignments = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments
    .map((a: { weekId: string; projectId: string; milestoneId?: string }) => `${a.weekId}=${a.projectId}/${a.milestoneId ?? '-'}`).sort();

  await page.goto(`/${slug}`);
  const filter = page.getByRole('textbox', { name: 'Filter projects' });
  const picker = page.locator('div.fixed', { has: filter });
  const highlighted = picker.locator('button.ring-2');
  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const cell = page.locator(`td[data-cell][data-pid="p1"][data-wid="${transposed ? 'i1:1' : 'i1:0'}"]`);
    await cell.focus();
    await page.keyboard.press('Enter');
    const status = picker.getByRole('status');
    await expect(status).toHaveText('');
    await filter.fill('api');
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toHaveText('API v2');
    await expect(filter).toHaveAccessibleDescription('Enter picks API v2');
    await expect(status).toHaveText('');

    await filter.fill('launch');
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toHaveText('Launch');
    await expect(filter).toHaveAccessibleDescription('Enter picks Public API · Launch');

    await filter.fill('pto');
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toHaveText('PTO');
    await expect(filter).toHaveAccessibleDescription('Enter picks PTO');
    await expect(status).toHaveText('');

    await filter.fill('zzz');
    await expect(highlighted).toHaveCount(0);
    await expect(filter).toHaveAccessibleDescription('');
    await expect(status).toHaveText('No projects match.');

    await filter.fill(transposed ? 'launch' : 'api');
    await expect(status).toHaveText('');
    await filter.press('Enter');
    await expect(filter).toBeHidden();
  }
  await expect.poll(assignments).toEqual(['i1:0=a/-', 'i1:1=b/m1']);
});

test('an N/A cell takes no new work from clicks, keys or drops, in both orientations', async ({ page, request }) => {
  const startDate = new Date().toISOString().slice(0, 10);
  const state = {
    title: 'N/A cells',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', driId: null }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [{ id: 'na', personId: 'p1', weekId: 'i1:0', projectId: '__unavailable__' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'N/A cells', state } })).json();
  const assignments = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments;

  await page.goto(`/${slug}`);
  const filter = page.getByRole('textbox', { name: 'Filter projects' });
  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const cell = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]');
    await expect(cell).toHaveAttribute('aria-label', /^Not on the team: Ada, week of /);
    await expect(cell).not.toHaveAttribute('title', /add a project/i);

    await cell.click({ position: { x: 4, y: 4 } });
    await expect(filter).toBeHidden();
    await cell.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press(' ');
    await expect(filter).toBeHidden();

    const dataTransfer = await page.evaluateHandle(() => {
      const dt = new DataTransfer();
      dt.setData('application/x-project', 'x');
      return dt;
    });
    await cell.dispatchEvent('dragover', { dataTransfer });
    await expect(cell.getByText('drop here')).toHaveCount(0);
    await cell.dispatchEvent('drop', { dataTransfer });
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  }
  expect(await assignments()).toHaveLength(1);

  await page.getByRole('button', { name: /^Remove N\/A status for Ada/ }).click();
  await expect(page.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]')).toHaveAttribute('aria-label', /^Add a project for Ada/);
  await expect.poll(assignments).toHaveLength(0);
});

test('the project picker closes when a collaborator removes its person, in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Removed under picker' } })).json();
  const sendState = (mutate: (state: any) => any) => request.get(`/api/plans/${slug}`)
    .then(r => r.json())
    .then(({ state }) => page.evaluate(
      ({ slug, next }) =>
        new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(`ws://${location.host}/ws/${slug}`);
          ws.onmessage = e => {
            if (JSON.parse(e.data).type !== 'hello') return;
            ws.send(JSON.stringify({ type: 'update', state: next }));
            ws.close();
            resolve();
          };
          ws.onerror = () => reject(new Error('ws error'));
        }),
      { slug, next: mutate(state) },
    ));

  await page.goto(`/${slug}`);
  await sendState(state => ({ ...state, projects: [{ id: 'a', name: 'Alpha', color: 'blue', driId: null }] }));
  await expect(page.getByRole('button', { name: 'Alpha' }).first()).toBeVisible();
  const filter = page.getByRole('textbox', { name: 'Filter projects' });

  for (const [transposed, name] of [[false, 'Person 1'], [true, 'Person 2']] as const) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.getByRole('cell', { name: new RegExp(`^Add a project for ${name}, week of `) }).first().click();
    await expect(filter).toBeFocused();
    await sendState(state => ({ ...state, people: state.people.filter((p: any) => p.name !== name) }));
    await expect(page.getByRole('button', { name: `Remove ${name}` })).toHaveCount(0);
    await expect(filter).toBeHidden();
  }
  await page.waitForTimeout(300);
  expect((await (await request.get(`/api/plans/${slug}`)).json()).state.assignments).toEqual([]);
});

test('the project picker and Projects panel point to the Descoped drawer when every project is descoped, in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'All descoped' } })).json();
  const { state } = await (await request.get(`/api/plans/${slug}`)).json();
  const next = { ...state, projects: [{ id: 'a', name: 'Alpha', color: 'blue', driId: null, descoped: true }] };
  await page.goto('/');
  await page.evaluate(
    ({ slug, next }) =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://${location.host}/ws/${slug}`);
        ws.onmessage = e => {
          if (JSON.parse(e.data).type !== 'hello') return;
          ws.send(JSON.stringify({ type: 'update', state: next }));
          ws.close();
          resolve();
        };
        ws.onerror = () => reject(new Error('ws error'));
      }),
    { slug, next },
  );
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.projects.length)
    .toBe(1);

  await page.goto(`/${slug}`);
  const filter = page.getByRole('textbox', { name: 'Filter projects' });
  const picker = page.locator('div.fixed', { has: filter });
  const allDescoped = 'All projects are descoped — restore one from Descoped in the Projects panel below.';
  const cell = () => page.getByRole('cell', { name: /^Add a project for Person 1, week of / }).first();

  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await cell().click();
    await expect(picker).toContainText(allDescoped);
    await expect(picker).not.toContainText('No projects yet');
    await page.keyboard.press('Escape');
    await expect(filter).toBeHidden();
  }

  const main = page.getByRole('main');
  await expect(main).toContainText('All projects are descoped. Restore one from Descoped below, or click + Add project.');
  await expect(main).not.toContainText('No projects yet. Click');

  await page.getByRole('button', { name: /^Descoped/ }).click();
  await page.getByRole('button', { name: 'Delete Alpha', exact: true }).click();
  await expect(page.locator('[data-descoped-drawer]')).toHaveCount(0);
  await expect(main).toContainText('No projects yet. Click + Add project to start.');
  await expect(main).not.toContainText('All projects are descoped');
  await cell().click();
  await expect(picker).toContainText('No projects yet — add one in the Projects panel below.');
  await expect(picker).not.toContainText('All projects are descoped');
});

test('an empty chart cell shows its + hint on hover and keyboard focus in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Hint' } })).json();

  await page.goto(`/${slug}`);
  for (const index of [0, 1]) {
    const cell = page.getByRole('cell', { name: /^Add a project for Person 1, week of / }).nth(index);
    const plus = cell.getByText('+', { exact: true });
    await expect(plus).toHaveCSS('opacity', '0');
    await cell.focus();
    await expect(plus).toHaveCSS('opacity', '1');
    await cell.blur();
    await expect(plus).toHaveCSS('opacity', '0');
    await cell.hover();
    await expect(plus).toHaveCSS('opacity', '1');
    await page.mouse.move(0, 0);
    if (index === 0) {
      // Use the keyboard so the next cell's programmatic focus still counts as keyboard focus.
      await page.getByRole('button', { name: 'More options' }).focus();
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Weeks as rows' }).focus();
      await page.keyboard.press('Enter');
    }
  }
});

test('More options menu items show a focus highlight inside the menu', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Menu focus' } })).json();

  await page.goto(`/${slug}`);
  const more = page.getByRole('button', { name: 'More options' });
  await more.focus();
  await page.keyboard.press('Enter');
  for (const name of ['Weeks as rows', 'Clear chart']) {
    const item = page.getByRole('button', { name, exact: true });
    await expect(item).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(item).toHaveCSS('box-shadow', 'none');
    for (let i = 0; i < 20 && !(await item.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(item).toBeFocused();
    await expect(item).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(item).toHaveCSS('box-shadow', /inset/);
  }
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
});

test('assignment chips can be removed from the keyboard in both orientations', async ({ page, request }) => {
  // A past iteration renders collapsed, so start it this week.
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Remove',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Bo' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', milestones: [{ id: 'm1', name: 'Beta' }] }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: '__pto__' },
      { id: 'a3', personId: 'p2', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' },
      { id: 'a4', personId: 'p2', weekId: 'i1:1', projectId: '__unavailable__' },
      { id: 'a5', personId: 'p1', weekId: 'i1:0', projectId: '__fr__' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Remove', state } })).json();
  const assignmentCount = async () =>
    (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments.length;

  await page.goto(`/${slug}`);
  // Each chip's buttons name the person and week they change.
  await expect(page.getByRole('button', { name: /^Remove Exports · Beta for / })).toHaveCount(2);
  const removeChip = page.getByRole('button', { name: /^Remove Exports · Beta for Ada, week of \w+ \d+–/ });
  await expect(removeChip).toHaveCount(1);
  // The × and the chip name the pair the same way.
  await expect(removeChip).toHaveAttribute('title', 'Remove Exports · Beta');
  await expect(removeChip.locator('xpath=..')).toHaveAttribute('title', /^Exports · Beta/);
  await expect(removeChip).toHaveCSS('opacity', '0');
  await removeChip.focus();
  await expect(removeChip).toHaveCSS('opacity', '1');
  await page.keyboard.press('Enter');
  await expect(removeChip).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Filter projects' })).toBeHidden();
  await expect.poll(assignmentCount).toBe(4);
  // Focus moves to the next chip's Remove button in the same cell.
  const removeFr = page.getByRole('button', { name: /^Remove First responder duty for Ada, week of \w+ \d+–/ });
  await expect(removeFr).toBeFocused();
  // In an emptied cell it goes to the cell, where Enter opens the picker.
  await page.keyboard.press('Enter');
  await expect.poll(assignmentCount).toBe(3);
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^Add a project for Ada, week of /);
  await expect(page.getByRole('textbox', { name: 'Filter projects' })).toBeHidden();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  const removeNa = page.getByRole('button', { name: /^Remove N\/A status for Bo, week of \w+ \d+–/ });
  await expect(removeNa).toHaveCount(1);
  const removePto = page.getByRole('button', { name: /^Remove PTO for Ada, week of \w+ \d+–/ });
  await removePto.focus();
  await page.keyboard.press('Enter');
  await expect(removePto).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Filter projects' })).toBeHidden();
  await expect.poll(assignmentCount).toBe(2);
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^Add a project for Ada, week of /);
  await removeNa.focus();
  await page.keyboard.press('Enter');
  await expect.poll(assignmentCount).toBe(1);
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^Add a project for Bo, week of /);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Filter projects' })).toBeVisible();
});

test('a run of chips covers the week border inside an iteration and keeps the iteration divider, in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const next = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 14);
  const state = {
    title: 'Runs',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
    iterations: [{ id: 'i1', startDate: day(monday) }, { id: 'i2', startDate: day(next) }],
    assignments: ['i1:0', 'i1:1', 'i2:0'].map((weekId, i) => ({ id: `a${i}`, personId: 'p1', weekId, projectId: 'x' })),
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Runs', state } })).json();
  await page.goto(`/${slug}`);
  const chip = (weekId: string) => page.locator(`[data-cell][data-pid="p1"][data-wid="${weekId}"] span[draggable]`);
  const boxes = async () => Promise.all(['i1:0', 'i1:1', 'i2:0'].map(async w => (await chip(w).boundingBox())!));
  // What draws at a point: the continuing chip that should cover the border there, not the cell's border.
  const chipAt = (x: number, y: number) =>
    page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('[data-run-cont]')?.closest('[data-cell]')?.getAttribute('data-wid') ?? null,
      [x, y],
    );

  await expect(chip('i2:0')).toHaveAttribute('data-run-cont', 'true');
  let [w1, w2, w3] = await boxes();
  // The second week's chip reaches over the 1 px cell border, so the bar has no seam.
  expect(w2.x).toBeLessThanOrEqual(w1.x + w1.width + 0.01);
  expect(await chipAt(w1.x + w1.width + 0.5, w1.y + w1.height / 2)).toBe('i1:1');
  // The 2 px iteration divider still shows between iterations.
  expect(w3.x - (w2.x + w2.width)).toBeGreaterThanOrEqual(1.5);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(chip('i2:0')).toHaveAttribute('data-run-cont', 'true');
  [w1, w2, w3] = await boxes();
  // Same with the 2 px row border between weeks.
  expect(w2.y).toBeLessThanOrEqual(w1.y + w1.height + 0.01);
  expect(await chipAt(w1.x + w1.width / 2, w1.y + w1.height + 1)).toBe('i1:1');
  expect(w3.y - (w2.y + w2.height)).toBeGreaterThanOrEqual(1.5);
});

test('removing a chip that reorders the cell keeps focus on its neighbor', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const project = (id: string, name: string) => ({ id, name, color: 'blue' });
  // Week 1 has A, B; week 2 has B, C, D. B keeps its lane, so week 2 draws C, B, D;
  // removing C redraws it as D, B, and focus should go to B (C's next neighbor), not D.
  const state = {
    title: 'Reorder',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [project('a', 'Alpha'), project('b', 'Bravo'), project('c', 'Charlie'), project('d', 'Delta')],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'w1a', personId: 'p1', weekId: 'i1:0', projectId: 'a' },
      { id: 'w1b', personId: 'p1', weekId: 'i1:0', projectId: 'b' },
      { id: 'w2b', personId: 'p1', weekId: 'i1:1', projectId: 'b' },
      { id: 'w2c', personId: 'p1', weekId: 'i1:1', projectId: 'c' },
      { id: 'w2d', personId: 'p1', weekId: 'i1:1', projectId: 'd' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Reorder', state } })).json();
  await page.goto(`/${slug}`);
  const removeIn = (name: string) => page.getByRole('button', { name: new RegExp(`^Remove ${name} for Ada, week of `) });
  const removeCharlie = removeIn('Charlie');
  await removeCharlie.focus();
  await page.keyboard.press('Enter');
  await expect(removeCharlie).toBeHidden();
  await expect(removeIn('Bravo').nth(1)).toBeFocused();
});

test('the project picker and chip milestone menu show a ship date in another year with its year, in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const year = new Date().getFullYear();
  const state = {
    title: 'Ship years',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{
      id: 'x', name: 'Exports', color: 'blue',
      milestones: [{ id: 'm1', name: 'Beta', releaseDate: `${year}-06-15` }, { id: 'm2', name: 'GA', releaseDate: `${year + 1}-01-12` }],
    }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Ship years', state } })).json();
  await page.goto(`/${slug}`);

  const check = async () => {
    await page.getByRole('cell', { name: /^Add a project for Ada, week of / }).first().focus();
    await page.keyboard.press('Enter');
    const filter = page.getByRole('textbox', { name: 'Filter projects' });
    await expect(filter).toBeVisible();
    await expect(page.getByTitle('Exports · GA')).toContainText(`Jan 12, ${year + 1}`);
    await expect(page.getByTitle('Exports · Beta')).toContainText('Jun 15');
    await expect(page.getByTitle('Exports · Beta')).not.toContainText(String(year));
    await page.keyboard.press('Escape');
    await expect(filter).toBeHidden();

    await page.getByRole('button', { name: /^Pick a milestone for Exports for Ada, week of / }).click();
    await expect(page.getByRole('menuitemradio', { name: /^GA/ })).toContainText(`Jan 12, ${year + 1}`);
    await expect(page.getByRole('menuitemradio', { name: /^Beta/ })).toContainText('Jun 15');
    await expect(page.getByRole('menuitemradio', { name: /^Beta/ })).not.toContainText(String(year));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
  };

  await check();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await check();
});

test('the project picker names milestone rows with their project and the PTO / FR / N/A buttons in full, in both orientations', async ({ page, request }) => {
  const startDate = new Date().toISOString().slice(0, 10);
  const year = new Date().getFullYear();
  const state = {
    title: 'Picker names',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'a', name: 'Alpha', color: 'blue', milestones: [{ id: 'm1', name: 'M1', releaseDate: `${year}-12-23` }] },
      { id: 'b', name: 'Beta', color: 'green', milestones: [{ id: 'm2', name: 'M1', releaseDate: `${year}-12-23` }, { id: 'm3', name: 'M2' }] },
    ],
    iterations: [{ id: 'i1', startDate }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Picker names', state } })).json();
  await page.goto(`/${slug}`);
  const filter = page.getByRole('textbox', { name: 'Filter projects' });
  const picker = page.locator('div.fixed', { has: filter });
  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]').focus();
    await page.keyboard.press('Enter');
    await expect(filter).toBeVisible();
    for (const name of ['Alpha · M1, ships Dec 23', 'Beta · M1, ships Dec 23', 'Beta · M2', 'PTO (time off)', 'First responder (FR)', 'Not available (N/A)']) {
      await expect(picker.getByRole('button', { name, exact: true })).toHaveCount(1);
    }
    await expect(picker.getByRole('button', { name: 'Alpha · M1, ships Dec 23', exact: true })).toHaveText(/^M1Dec 23$/);
    await expect(picker.getByRole('button', { name: 'First responder (FR)', exact: true })).toHaveText(/FR$/);
    await page.keyboard.press('Escape');
    await expect(filter).toBeHidden();
  }
});

for (const dark of [false, true]) {
  test(`project color dots and milestone marks use the chips' ${dark ? 'dark' : 'light'} mode color`, async ({ page, request }) => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    const state = {
      title: 'Dot colors',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [
        { id: 'x', name: 'Exports', color: '#bfdbfe', priority: 1, milestones: [{ id: 'm1', name: 'Beta' }] },
        { id: 'y', name: 'Imports', color: '#bfdbfe', priority: 2, descoped: true },
      ],
      iterations: [{ id: 'i1', startDate }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Dot colors', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    // Blue's plain color in light mode, the chart chips' dark blue in dark mode.
    const color = dark ? 'rgb(30, 64, 175)' : 'rgb(191, 219, 254)';
    await page.goto(`/${slug}`);
    if (dark) await expect(page.locator('.chip-tint', { hasText: 'Exports' }).first()).toHaveCSS('background-color', color);

    await page.getByRole('cell', { name: /^Add a project for Ada, week of / }).first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Filter projects' })).toBeVisible();
    await expect(page.getByTitle('Exports (no specific milestone)').locator('.palette-dot')).toHaveCSS('background-color', color);
    await expect(page.getByTitle('Exports · Beta').locator('.palette-dot')).toHaveCSS('background-color', color);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^Pick a milestone for Exports for Ada, week of / }).click();
    await expect(page.getByRole('menu').locator('.palette-dot')).toHaveCSS('background-color', color);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();

    await page.locator('[data-descoped-drawer] > button').click();
    await expect(page.locator('[data-descoped-drawer] li').filter({ hasText: 'Imports' }).locator('.palette-dot')).toHaveCSS('background-color', color);

    await page.goto(`/${slug}/p/x`);
    await expect(page.getByRole('dialog').locator('li').filter({ has: page.locator('[data-milestone-name]') }).locator('.palette-dot')).toHaveCSS('background-color', color);
  });
}

test('a milestone gone from GitHub keeps its name in its tooltip', async ({ page, request }) => {
  const longName = '[3232 M4] Export invoices to the accounting system in bulk';
  const state = {
    title: 'Gone milestones',
    people: [],
    projects: [{
      id: 'x', name: 'Exports', color: 'blue', url: 'https://github.com/acme/app/issues/1',
      milestones: [
        { id: 'm1', name: longName, github: true, goneFromGitHub: true },
        { id: 'm2', name: '', github: true, goneFromGitHub: true },
        { id: 'm3', name: 'Synced', github: true },
      ],
    }],
    iterations: [],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Gone milestones', state } })).json();
  await page.route('**/api/config', route => route.fulfill({ json: { scope: { enabled: true, repos: [] } } }));
  await page.goto(`/${slug}/p/x`);

  const gone = 'Not on GitHub anymore: no longer a Batch sub-issue of the epic.';
  const title = (n: number) => page.getByRole('textbox', { name: `Name of milestone ${n}` }).getAttribute('title');
  expect(await title(1)).toMatch(new RegExp(`^${longName.replace(/[[\]]/g, '\\$&')}\\n${gone}`));
  expect(await title(2)).toMatch(new RegExp(`^Untitled milestone\\n${gone}`));
  expect(await title(3)).toBe('Synced (synced from GitHub)');
});

for (const dark of [false, true]) {
  test(`a synced milestone's read-only name looks muted, unlike editable ones (${dark ? 'dark' : 'light'} mode)`, async ({ page, request }) => {
    const state = {
      title: 'Synced milestones',
      people: [],
      projects: [{
        id: 'x', name: 'Exports', color: 'blue', url: 'https://github.com/acme/app/issues/1',
        milestones: [
          { id: 'm1', name: 'Synced', github: true },
          { id: 'm2', name: 'Manual' },
          { id: 'm3', name: 'Gone', github: true, goneFromGitHub: true },
        ],
      }],
      iterations: [],
      assignments: [],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Synced milestones', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    await page.route('**/api/config', route => route.fulfill({ json: { scope: { enabled: true, repos: [] } } }));
    await page.goto(`/${slug}/p/x`);

    const name = (n: number) => page.getByRole('textbox', { name: `Name of milestone ${n}` });
    await expect(name(1)).toHaveAttribute('readonly', '');
    // ink-50 vs. white; both flip in dark mode.
    await expect(name(1)).toHaveCSS('background-color', dark ? 'rgb(11, 18, 32)' : 'rgb(248, 250, 252)');
    await expect(name(2)).toHaveCSS('background-color', dark ? 'rgb(30, 41, 59)' : 'rgb(255, 255, 255)');
    await expect(name(3)).not.toHaveAttribute('readonly', '');
    const goneBg = await name(3).evaluate(el => getComputedStyle(el).backgroundColor);
    expect(goneBg).not.toBe(await name(1).evaluate(el => getComputedStyle(el).backgroundColor));

    const border = await name(1).evaluate(el => getComputedStyle(el).borderColor);
    await name(1).hover();
    await expect(name(1)).toHaveCSS('border-color', border);
  });
}

test("a milestone still on GitHub can't be removed, while manual and gone ones can", async ({ page, request }) => {
  const state = {
    title: 'Synced removal',
    people: [],
    projects: [{
      id: 'x', name: 'Exports', color: 'blue', url: 'https://github.com/acme/app/issues/1',
      milestones: [
        { id: 'm1', name: 'Manual' },
        { id: 'm2', name: 'Synced', github: true, releaseDate: '2027-03-01' },
        { id: 'm3', name: 'Gone', github: true, goneFromGitHub: true },
      ],
    }],
    iterations: [],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Synced removal', state } })).json();
  await page.route('**/api/config', route => route.fulfill({ json: { scope: { enabled: true, repos: [] } } }));
  await page.goto(`/${slug}/p/x`);

  const dialog = page.getByRole('dialog');
  const remove = (name: string) => dialog.getByRole('button', { name: `Remove milestone ${name}`, exact: true });
  await expect(remove('Synced')).toHaveAttribute('aria-disabled', 'true');
  await expect(remove('Synced')).toHaveAccessibleDescription('Synced from GitHub: remove it from the epic on GitHub');
  await remove('Synced').click({ force: true });
  await expect(dialog.getByRole('textbox', { name: 'Name of milestone 2' })).toHaveValue('Synced');
  await expect(remove('Manual')).not.toHaveAttribute('aria-disabled');
  await expect(remove('Gone')).not.toHaveAttribute('aria-disabled');

  // Focus skips the synced row's button and lands on the next removable one.
  await remove('Manual').focus();
  await page.keyboard.press('Enter');
  await expect(remove('Gone')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: /^Name of milestone/ })).toHaveCount(1);
  await expect(dialog.getByRole('textbox', { name: 'Name of milestone 1' })).toHaveValue('Synced');
});

test('synced milestones can be renamed and removed once the project no longer links to a GitHub issue that syncs', async ({ page, request }) => {
  const state = {
    title: 'Unlinked synced',
    people: [],
    projects: [{
      id: 'x', name: 'Exports', color: 'blue', url: 'https://github.com/acme/app/issues/1',
      milestones: [
        { id: 'm1', name: 'Beta', github: true },
        { id: 'm2', name: 'GA', github: true },
      ],
    }],
    iterations: [],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Unlinked synced', state } })).json();
  await page.route('**/api/config', route => route.fulfill({ json: { scope: { enabled: true, repos: [] } } }));
  await page.goto(`/${slug}/p/x`);

  const dialog = page.getByRole('dialog');
  const remove = (name: string) => dialog.getByRole('button', { name: `Remove milestone ${name}`, exact: true });
  const name = (n: number) => dialog.getByRole('textbox', { name: `Name of milestone ${n}` });
  await expect(remove('Beta')).toHaveAttribute('aria-disabled', 'true');
  await expect(name(1)).toHaveAttribute('readonly', '');

  // A non-GitHub link: the epic can't sync anymore, so its milestones are the user's to edit.
  await dialog.getByRole('textbox', { name: 'URL' }).fill('https://example.com/doc');
  await expect(remove('Beta')).not.toHaveAttribute('aria-disabled');
  await expect(remove('Beta')).toHaveAccessibleDescription('Remove milestone');
  await expect(name(1)).not.toHaveAttribute('readonly', '');
  await expect(name(1)).toHaveAttribute('title', 'Beta');
  await name(2).fill('GA launch');
  await expect(name(2)).toHaveValue('GA launch');

  // Cleared: the same.
  await dialog.getByRole('textbox', { name: 'URL' }).fill('');
  await remove('Beta').focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: /^Name of milestone/ })).toHaveCount(1);
  await expect(remove('GA launch')).toBeFocused();

  // Linking a GitHub issue again locks the synced one, whose flag was kept.
  await dialog.getByRole('textbox', { name: 'URL' }).fill('https://github.com/acme/app/issues/1');
  await expect(remove('GA launch')).toHaveAttribute('aria-disabled', 'true');
});

test('the chip milestone menu works from the keyboard and returns focus in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Milestones',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'x', name: 'Exports', color: 'blue', milestones: [{ id: 'm1', name: 'Beta' }, { id: 'm2', name: 'GA' }] },
      { id: 'y', name: 'Imports', color: 'green', milestones: Array.from({ length: 14 }, (_, i) => ({ id: `y${i}`, name: `Step ${i}` })) },
    ],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' },
      { id: 'a2', personId: 'p1', weekId: 'i1:0', projectId: 'y', milestoneId: 'y13' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Milestones', state } })).json();
  const savedMilestone = async () =>
    (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments[0].milestoneId;

  await page.goto(`/${slug}`);
  // Full names, so a missing person/week suffix fails (role-name strings match substrings).
  const forAda = String.raw` for Ada, week of \w+ \d+–(?:\w+ )?\d+$`;
  const pick = page.getByRole('button', { name: new RegExp(`^Pick a milestone for Exports${forAda}`) });
  await expect(pick).toHaveAttribute('aria-haspopup', 'menu');
  await expect(pick).toHaveAttribute('aria-expanded', 'false');
  await pick.focus();
  await page.keyboard.press('Enter');
  await expect(pick).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('menuitemradio', { name: 'Whole project' })).toBeFocused();
  // Long names are truncated in the menu, so each item and the header show the full name on hover.
  await expect(page.getByRole('menuitemradio', { name: 'Whole project' })).toHaveAttribute('title', 'Whole project');
  await expect(page.getByRole('menuitemradio', { name: 'GA' })).toHaveAttribute('title', 'GA');
  await expect(page.getByRole('menu').getByText('Exports', { exact: true })).toHaveAttribute('title', 'Exports');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitemradio', { name: 'GA' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Whole project' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'Beta' })).toBeFocused();
  await page.keyboard.press('Enter');
  const change = page.getByRole('button', { name: new RegExp(`^Change milestone of Exports · Beta${forAda}`) });
  await expect(change).toBeFocused();
  await expect(change).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(savedMilestone).toBe('m1');

  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'Beta' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(change).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'Beta' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('menu')).toBeHidden();
  const imports = page.getByRole('button', { name: new RegExp(`^Change milestone of Imports · Step 13${forAda}`) });
  await imports.focus();
  await page.keyboard.press('Enter');
  const lastStep = page.getByRole('menuitemradio', { name: 'Step 13' });
  await expect(lastStep).toBeFocused();
  await expect(lastStep).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(imports).toBeFocused();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await change.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Home');
  await expect(page.getByRole('menuitemradio', { name: 'Whole project' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitemradio', { name: 'GA' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: new RegExp(`^Change milestone of Exports · GA${forAda}`) })).toBeFocused();
  await expect.poll(savedMilestone).toBe('m2');
});

test('re-choosing a chip’s current milestone records no undo step in either orientation', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Same milestone',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', milestones: [{ id: 'm1', name: 'Beta' }, { id: 'm2', name: 'GA' }] }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Same milestone', state } })).json();
  const savedMilestone = async () =>
    (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments[0].milestoneId;

  await page.goto(`/${slug}`);
  const undo = page.getByRole('button', { name: 'Undo' });
  const change = (name: string) => page.getByRole('button', { name: new RegExp(`^Change milestone of Exports · ${name} for Ada, `) });
  const choose = async (current: string, next: string) => {
    await change(current).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitemradio', { name: next }).click();
    await expect(page.getByRole('menu')).toBeHidden();
  };

  await choose('Beta', 'Beta');
  await expect(undo).toBeDisabled();
  await choose('Beta', 'GA');
  await expect.poll(savedMilestone).toBe('m2');
  await undo.click();
  await expect.poll(savedMilestone).toBe('m1');
  await expect(undo).toBeDisabled();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await choose('Beta', 'Beta');
  await expect(undo).toBeDisabled();
});

test('week note editors name their week in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Notes' } })).json();
  const notes = page.getByRole('button', { name: /^Note for week of / });

  await page.goto(`/${slug}`);
  const first = notes.first();
  const label = (await first.getAttribute('aria-label'))!;
  await first.focus();
  await page.keyboard.press('Enter');
  const editor = page.getByRole('textbox', { name: label });
  await expect(editor).toBeFocused();
  await editor.fill('Ship it');
  await editor.blur();
  const saved = page.getByRole('button', { name: label });
  await expect(saved).toHaveAccessibleDescription('Ship it');
  await expect(notes.nth(1)).not.toHaveAccessibleName(label);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(page.getByRole('button', { name: label })).toHaveAccessibleDescription('Ship it');
  await page.getByRole('button', { name: label }).press(' ');
  await expect(page.getByRole('textbox', { name: label })).toHaveValue('Ship it');
});

test('Escape closes a week note editor, keeps its text and returns focus in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Note escape' } })).json();
  const notes = page.getByRole('button', { name: /^Note for week of / });
  const undo = page.getByRole('button', { name: 'Undo' });

  await page.goto(`/${slug}`);
  for (const [index, text] of [[0, 'Ship it'], [1, 'Then demo']] as const) {
    if (index === 1) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const label = (await notes.nth(index).getAttribute('aria-label'))!;
    const note = page.getByRole('button', { name: label });
    await note.press('Enter');
    const editor = page.getByRole('textbox', { name: label });
    await expect(editor).toBeFocused();
    await editor.pressSequentially(text);
    await editor.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(note).toBeFocused();
    await expect(note).toHaveAccessibleDescription(text);

    await undo.click();
    await expect(note).toHaveAccessibleDescription('Add a note for this week');
  }
});

test('a week note link labeled with a URL renders one link, not a link inside a link', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Note links' } })).json();
  const nested: string[] = [];
  page.on('console', msg => {
    if (/cannot (appear as a descendant|be a descendant) of <a>/.test(msg.text())) nested.push(msg.text());
  });

  await page.goto(`/${slug}`);
  const note = page.getByRole('button', { name: /^Note for week of / }).first();
  const label = (await note.getAttribute('aria-label'))!;
  await note.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: label }).fill(
    '[https://example.com](https://example.com/docs)\n[**bold** text](https://example.com/b)',
  );
  await page.getByRole('textbox', { name: label }).blur();

  const links = page.locator('a[href^="https://example.com"]');
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveAttribute('href', 'https://example.com/docs');
  await expect(links.nth(0)).toHaveText('https://example.com');
  await expect(links.nth(1)).toHaveAttribute('href', 'https://example.com/b');
  await expect(links.nth(1).locator('strong')).toHaveText('bold');
  await expect(page.locator('a a')).toHaveCount(0);
  expect(nested).toEqual([]);
});

test('week note links keep balanced parentheses in their URLs', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Paren links' } })).json();
  await page.goto(`/${slug}`);
  const note = page.getByRole('button', { name: /^Note for week of / }).first();
  const label = (await note.getAttribute('aria-label'))!;
  await note.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('textbox', { name: label }).fill(
    'See https://en.wikipedia.org/wiki/Mercury_(planet) for info\n'
      + '[Mercury](https://en.wikipedia.org/wiki/Mercury_(planet))\n'
      + '(see https://example.com/a)',
  );
  await page.getByRole('textbox', { name: label }).blur();

  const wiki = page.locator('a[href="https://en.wikipedia.org/wiki/Mercury_(planet)"]');
  await expect(wiki).toHaveCount(2);
  await expect(wiki.nth(0)).toHaveText('https://en.wikipedia.org/wiki/Mercury_(planet)');
  await expect(wiki.nth(1)).toHaveText('Mercury');
  await expect(wiki.nth(1).locator('..')).toHaveText('Mercury');
  await expect(page.locator('a[href="https://example.com/a"]')).toHaveText('https://example.com/a');
  await expect(page.getByText('(see https://example.com/a)')).toBeVisible();
});

test('Enter on a link inside a week note follows the link instead of opening the editor', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Note links' } })).json();
  const notes = page.getByRole('button', { name: /^Note for week of / });

  await page.goto(`/${slug}`);
  const first = notes.first();
  const label = (await first.getAttribute('aria-label'))!;
  await first.press('Enter');
  const editor = page.getByRole('textbox', { name: label });
  await editor.fill('see https://example.com');
  await editor.blur();

  await page.route('https://example.com/**', route => route.fulfill({ body: 'ok' }));
  const link = page.getByRole('link', { name: 'https://example.com' });
  await expect(page.locator('button a, [role="button"] a')).toHaveCount(0);
  await link.focus();
  const popup = page.waitForEvent('popup');
  await page.keyboard.press('Enter');
  await popup;
  await expect(page.getByRole('textbox', { name: label })).toHaveCount(0);

  await page.getByRole('button', { name: label }).press('Enter');
  await expect(page.getByRole('textbox', { name: label })).toBeFocused();
});

test('a week note link is its own link, outside the note\'s edit button, in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', {
    data: {
      name: 'Note a11y',
      state: {
        title: 'Note a11y',
        people: [{ id: 'p1', name: 'Ada' }],
        projects: [],
        iterations: [{ id: 'i1', startDate: '2099-01-05' }],
        assignments: [],
        weekNotes: { 'i1:0': 'Read [docs](https://example.com/docs) first' },
      },
    },
  })).json();

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const edit = page.getByRole('button', { name: /^Note for week of / }).first();
    await expect(edit).toHaveAccessibleDescription('Read docs first');
    const link = page.getByRole('link', { name: 'docs' });
    await expect(link).toHaveAttribute('href', 'https://example.com/docs');
    await expect(page.locator('button a, [role="button"] a')).toHaveCount(0);

    // The text lets clicks through to the edit button under it.
    const text = (await page.locator(`[id="${await edit.getAttribute('aria-describedby')}"]`).boundingBox())!;
    await page.mouse.click(text.x + 4, text.y + text.height / 2);
    const editor = page.getByRole('textbox', { name: /^Note for week of / });
    await expect(editor).toBeFocused();
    await editor.press('Escape');
    await expect(edit).toBeFocused();
  }
});

test('starts a new quarter from the plan without a feature flag', async ({ page, request }) => {
  const sourceState = {
    title: 'Carryover',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', driId: 'p1', estimateEM: 3 }],
    iterations: [{ id: 'i1', startDate: '2026-09-14', goal: 'Ship' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
    weekNotes: { 'i1:0': 'Keep this on the source plan' },
    quarter: { engineers: 4, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [] },
  };
  const { slug: sourceSlug } = await (await request.post('/api/plans', {
    data: { name: 'Carryover', state: sourceState },
  })).json();

  await page.goto(`/${sourceSlug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  const startNext = page.getByRole('button', { name: 'Start next quarter' });
  await expect(startNext).toBeVisible();

  let message = '';
  page.once('dialog', dialog => { message = dialog.message(); void dialog.accept(); });
  await startNext.click();
  await expect(page).not.toHaveURL(new RegExp(`/${sourceSlug}$`));
  expect(message).toContain('Create "Carryover (next)"');
  expect(message).not.toContain('password');

  const nextSlug = new URL(page.url()).pathname.slice(1);
  const source = (await (await request.get(`/api/plans/${sourceSlug}`)).json()).state;
  const next = (await (await request.get(`/api/plans/${nextSlug}`)).json()).state;
  expect(source.assignments).toHaveLength(1);
  expect(source.weekNotes).toEqual(sourceState.weekNotes);
  expect(next.title).toBe('Carryover (next)');
  expect(next.people).toEqual(sourceState.people);
  expect(next.projects).toEqual(sourceState.projects);
  expect(next.quarter).toEqual(sourceState.quarter);
  expect(next.assignments).toEqual([]);
  expect(next.weekNotes).toBeUndefined();
  expect(next.iterations).toHaveLength(sourceState.iterations.length);
});

test('start next quarter shows progress and sends one request while it runs', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Slow carryover' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  let posts = 0;
  let release!: () => void;
  const released = new Promise<void>(resolve => { release = resolve; });
  let failNext = true;
  await page.route('**/api/plans', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    await released;
    if (failNext) {
      failNext = false;
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error"}' });
    }
    return route.continue();
  });
  page.on('dialog', dialog => { void dialog.accept(); });

  const more = page.getByRole('button', { name: 'More options' });
  await more.click();
  await page.getByRole('button', { name: 'Start next quarter' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Creating next quarter…' })).toHaveCount(1);
  await more.click();
  const creating = page.getByRole('button', { name: 'Creating next quarter…' });
  await expect(creating).toBeDisabled();
  await creating.click({ force: true });
  await expect(page.getByRole('button', { name: 'Start next quarter' })).toHaveCount(0);
  expect(posts).toBe(1);

  // A failed request alerts and makes the item usable again.
  release();
  await expect(page.getByRole('status').filter({ hasText: 'Creating next quarter…' })).toHaveCount(0);
  if (!(await page.getByRole('button', { name: 'Start next quarter' }).isVisible())) await more.click();
  await page.getByRole('button', { name: 'Start next quarter' }).click();
  await expect(page).not.toHaveURL(new RegExp(`/${slug}$`));
  expect(posts).toBe(2);
});

test('start next quarter warns that the password is not copied only on a locked plan', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Locked carryover' } })).json();
  const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`plan-token:${slug}`, token]);

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  let message = '';
  page.once('dialog', dialog => { message = dialog.message(); void dialog.dismiss(); });
  await page.getByRole('button', { name: 'Start next quarter' }).click();
  await expect.poll(() => message).toContain('The password is not copied');
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
});

test('duplicates a plan into a separate copy with the same chart and notes', async ({ page, request }) => {
  const sourceState = {
    title: 'Whatif',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', driId: 'p1', estimateEM: 3, priority: 1 }],
    iterations: [{ id: 'i1', startDate: '2026-09-14', goal: 'Ship' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
    weekNotes: { 'i1:0': 'Keep this note' },
    quarter: { engineers: 4, weeksInQuarter: 13, firstResponderWeeks: 2, weeksPerEM: 4, buffers: [] },
  };
  const { slug: sourceSlug } = await (await request.post('/api/plans', { data: { name: 'Whatif', state: sourceState } })).json();
  const { token } = await (await request.post(`/api/plans/${sourceSlug}/password`, { data: { newPassword: 'hunter2' } })).json();
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`plan-token:${sourceSlug}`, token]);

  await page.goto(`/${sourceSlug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  let message = '';
  page.once('dialog', dialog => { message = dialog.message(); void dialog.accept(); });
  await page.getByRole('button', { name: 'Duplicate plan' }).click();
  await expect(page).not.toHaveURL(new RegExp(`/${sourceSlug}$`));
  expect(message).toContain('Create "Whatif (copy)"');
  expect(message).toContain('The password is not copied');
  await expect(page.locator('input[value="Ada"]')).toBeVisible();

  const copySlug = new URL(page.url()).pathname.slice(1);
  const copy = await (await request.get(`/api/plans/${copySlug}`)).json();
  expect(copy.hasPassword).toBe(false);
  expect(copy.state).toEqual({ ...sourceState, title: 'Whatif (copy)' });
});

test('deletes a plan from the overflow menu after typing its slug', async ({ page, context, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Delete me' } })).json();
  const other = await context.newPage();
  await other.goto(`/${slug}`);
  await expect(other.locator('input[value="Person 1"]')).toBeVisible();

  await page.goto('/');
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  // Cancel and a mismatched slug delete nothing.
  await page.getByRole('button', { name: 'More options' }).click();
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await page.getByRole('button', { name: 'More options' }).click();
  const messages: string[] = [];
  const answers = ['delete-me-not', ''];
  const answer = (dialog: { message(): string; accept(text?: string): Promise<void> }) => {
    messages.push(dialog.message());
    void dialog.accept(answers.shift());
  };
  page.on('dialog', answer);
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await expect.poll(() => messages.length).toBe(2);
  page.off('dialog', answer);
  expect(messages[1]).toContain("wasn't deleted");
  await expect(page.getByTestId('deleted-plan')).toHaveCount(0);
  expect((await request.get(`/api/plans/${slug}`)).status()).toBe(200);

  await page.getByRole('button', { name: 'More options' }).click();
  let prompt = '';
  page.once('dialog', dialog => { prompt = dialog.message(); void dialog.accept(slug); });
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(prompt).toContain(slug);
  expect(prompt).toContain("can't be undone");
  await expect(page.getByRole('main').getByRole('heading', { name: 'Recent plans' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Delete me' })).toHaveCount(0);
  // Home confirms the deletion briefly, and announces it.
  await expect(page.getByTestId('deleted-plan')).toHaveText('Deleted Delete me');
  await expect(page.getByTestId('deleted-status')).toHaveText('Deleted Delete me');
  await expect(page.getByTestId('deleted-plan')).toHaveCount(0, { timeout: 6000 });
  await expect(page.getByTestId('deleted-status')).toHaveText('');
  expect((await request.get(`/api/plans/${slug}`)).status()).toBe(404);
  await expect(other.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem('allocation-planner.visited.v1')?.includes(`"${key}"`) ?? false, slug)).toBe(false);

  // The deleted plan's history entry was replaced, so Back skips it; its URL shows Plan not found.
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toHaveCount(0);
  await page.goto(`/${slug}`);
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  // Opening Home normally afterwards shows no confirmation.
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Recent plans' })).toBeVisible();
  await expect(page.getByTestId('deleted-plan')).toHaveCount(0);
});

/** Matches the plan's own API URL with any query, such as a DELETE's `?id=`. */
const planApiMatchers = new Map<string, (url: URL) => boolean>();
const planApi = (slug: string) => {
  let matcher = planApiMatchers.get(slug);
  if (!matcher) {
    matcher = (url: URL) => url.pathname === `/api/plans/${slug}`;
    planApiMatchers.set(slug, matcher);
  }
  return matcher;
};

test('Delete plan… with a stale password token alerts and keeps the plan', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Locked delete' } })).json();
  const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`plan-token:${slug}`, token]);
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  // Fail the delete request as the server does for a token that no longer matches.
  await page.route(planApi(slug), route => route.request().method() === 'DELETE'
    ? route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"auth_required"}' })
    : route.continue());

  await page.getByRole('button', { name: 'More options' }).click();
  const messages: string[] = [];
  const answers = [slug, ''];
  page.on('dialog', dialog => {
    messages.push(dialog.message());
    void dialog.accept(answers.shift());
  });
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await expect.poll(() => messages.length).toBe(2);
  expect(messages[1]).toContain('password');
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  expect((await request.get(`/api/plans/${slug}`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(200);
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(page.getByRole('button', { name: 'Delete plan…' })).toBeEnabled();
});

test('Delete plan… and Change URL wait for each other', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Delete or rename' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const answers = [slug, `${slug}-moved`];
  page.on('dialog', dialog => void dialog.accept(dialog.type() === 'prompt' ? answers.shift() : undefined));

  // While the delete runs, Change URL is disabled.
  let releaseDelete!: () => void;
  const deleteHeld = new Promise<void>(resolve => { releaseDelete = resolve; });
  await page.route(planApi(slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    await deleteHeld;
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error"}' });
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(page.getByRole('button', { name: 'Deleting plan…' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Change URL' })).toBeDisabled();
  await page.keyboard.press('Escape');
  releaseDelete();
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(page.getByRole('button', { name: 'Change URL' })).toBeEnabled();

  // While the rename runs, Delete plan… is disabled.
  let releaseRename!: () => void;
  const renameHeld = new Promise<void>(resolve => { releaseRename = resolve; });
  await page.route(`**/api/plans/${slug}/rename`, async route => {
    await renameHeld;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Change URL' }).click();
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(page.getByRole('button', { name: 'Changing URL…' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Delete plan…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  releaseRename();
  await expect(page).toHaveURL(new RegExp(`/${slug}-moved$`));
});

test('Delete plan… whose reply is lost still finishes, from the server or a later 4404', async ({ page, request }) => {
  const visited = (key: string) => page.evaluate(k => localStorage.getItem('allocation-planner.visited.v1')?.includes(`"${k}"`) ?? false, key);
  const storedToken = (key: string) => page.evaluate(k => localStorage.getItem(`plan-token:${k}`), key);
  const deleteFromMenu = async (slug: string) => {
    await page.getByRole('button', { name: 'More options' }).click();
    page.once('dialog', dialog => void dialog.accept(slug));
    await page.getByRole('button', { name: 'Delete plan…' }).click();
  };
  const open = async (name: string) => {
    const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
    const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
    await page.goto('/');
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [`plan-token:${slug}`, token]);
    await page.goto(`/${slug}`);
    await expect(page.locator('input[value="Person 1"]')).toBeVisible();
    expect(await visited(slug)).toBe(true);
    return { slug, token };
  };

  // The server deletes the plan, but the reply never arrives.
  const lost = await open('Lost reply');
  await page.route(planApi(lost.slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    await route.fetch();
    await route.abort();
  });
  await deleteFromMenu(lost.slug);
  await expect(page).toHaveURL(/\/$/);
  expect(await visited(lost.slug)).toBe(false);
  expect(await storedToken(lost.slug)).toBeNull();

  // Neither the request nor the check reaches the server; the plan is deleted later, elsewhere.
  const later = await open('Later close');
  let deleteFailed = false;
  await page.route(planApi(later.slug), route => {
    if (route.request().method() === 'DELETE') {
      deleteFailed = true;
      return route.abort();
    }
    return deleteFailed ? route.abort() : route.continue();
  });
  const alerts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'alert') {
      alerts.push(dialog.message());
      void dialog.accept();
    }
  });
  await deleteFromMenu(later.slug);
  await expect.poll(() => alerts.length).toBe(1);
  expect(alerts[0]).toContain("Couldn't delete");
  await expect(page).toHaveURL(new RegExp(`/${later.slug}$`));
  expect((await request.delete(`/api/plans/${later.slug}`, { headers: { Authorization: `Bearer ${later.token}` } })).status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toHaveCount(0);
  expect(await visited(later.slug)).toBe(false);
  expect(await storedToken(later.slug)).toBeNull();

  // A gateway answers both the request and its retry with a server error: still unknown, so a later 4404 finishes it.
  const unsure = await open('Unsure check');
  await page.route(planApi(unsure.slug), route => {
    if (route.request().method() === 'DELETE') return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' });
    return route.continue();
  });
  await deleteFromMenu(unsure.slug);
  await expect.poll(() => alerts.length).toBe(2);
  await expect(page).toHaveURL(new RegExp(`/${unsure.slug}$`));
  expect((await request.delete(`/api/plans/${unsure.slug}`, { headers: { Authorization: `Bearer ${unsure.token}` } })).status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toHaveCount(0);
  expect(await visited(unsure.slug)).toBe(false);
  expect(await storedToken(unsure.slug)).toBeNull();
});

test('Delete plan… finishes on the 4404 while its reply stalls, and never deletes a plan that took its slug', async ({ page, request }) => {
  const name = `Stalled delete ${Date.now()}`;
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let replied!: (status: number) => void;
  const reply = new Promise<number>(resolve => { replied = resolve; });
  let deleteStarted!: () => void;
  const started = new Promise<void>(resolve => { deleteStarted = resolve; });
  await page.route(planApi(slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    deleteStarted();
    await held;
    const response = await route.fetch();
    replied(response.status());
    await route.fulfill({ response }).catch(() => {});
  });
  page.once('dialog', dialog => void dialog.accept(slug));
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await started;
  // Deleted elsewhere: the 4404 finishes this tab's deletion although its own reply hasn't come.
  expect((await request.delete(`/api/plans/${slug}`)).status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toHaveCount(0);
  // A new plan takes the slug before the stalled request reaches the server; it isn't deleted (the confirmed
  // plan is already gone, so the server reports success without touching it).
  const replacement = await (await request.post('/api/plans', { data: { name } })).json();
  expect(replacement.slug).toBe(slug);
  release();
  expect(await reply).toBe(200);
  expect((await request.get(`/api/plans/${slug}`)).status()).toBe(200);
});

test('a late Delete plan… reply keeps the visit of a plan that took its slug and stays on it', async ({ page, request }) => {
  const name = `Replaced delete ${Date.now()}`;
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const alerts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'alert') alerts.push(dialog.message());
    void dialog.accept(dialog.type() === 'prompt' ? slug : undefined);
  });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let replied!: (status: number) => void;
  const reply = new Promise<number>(resolve => { replied = resolve; });
  await page.route(planApi(slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    await held;
    const response = await route.fetch();
    replied(response.status());
    await route.fulfill({ response }).catch(() => {});
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await page.getByRole('link', { name: '← Plans' }).click();
  // Deleted elsewhere, then a new plan takes the slug and is opened here before the old reply arrives.
  expect((await request.delete(`/api/plans/${slug}`)).status()).toBe(200);
  const replacement = await (await request.post('/api/plans', { data: { name } })).json();
  expect(replacement.slug).toBe(slug);
  await page.evaluate(path => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new Event('app-navigate'));
  }, `/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  release();
  expect(await reply).toBe(200);
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  expect(alerts).toEqual([]);
  expect(await page.evaluate(k => localStorage.getItem('allocation-planner.visited.v1')?.includes(`"${k}"`) ?? false, slug)).toBe(true);
  expect((await request.get(`/api/plans/${slug}`)).status()).toBe(200);
});

// Holds every DELETE to the plan's slug until `release`, and keeps this page's first socket open when the
// server closes it, so a test can drop it later, as a connection lost before the close arrived.
async function holdDeleteAndFirstSocket(page: import('@playwright/test').Page, slug: string) {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const replies: number[] = [];
  await page.route(planApi(slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    await held;
    const response = await route.fetch();
    replies.push(response.status());
    await route.fulfill({ response }).catch(() => {});
  });
  let first: import('@playwright/test').WebSocketRoute | null = null;
  let sockets = 0;
  await page.routeWebSocket(/\/ws\//, ws => {
    sockets++;
    const server = ws.connectToServer();
    if (!first) {
      first = ws;
      server.onClose(() => {});
    }
  });
  return { release, replies, firstSocket: () => first!, sockets: () => sockets };
}

test('Delete plan… isn’t confirmed by the close of a plan that took its slug while disconnected', async ({ page, request }) => {
  const base = `delete-reconnect-${Date.now()}`;
  const { slug } = await (await request.post('/api/plans', { data: { name: base } })).json();
  const hold = await holdDeleteAndFirstSocket(page, slug);
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const alerts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'alert') alerts.push(dialog.message());
    void dialog.accept(dialog.type() === 'prompt' ? slug : undefined);
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  const moved = `${slug}-moved`;
  expect((await request.post(`/api/plans/${slug}/rename`, { data: { slug: moved } })).status()).toBe(200);
  const replacementName = `${base} replacement`;
  const replacement = await (await request.post('/api/plans', { data: { name: replacementName } })).json();
  await request.post(`/api/plans/${replacement.slug}/rename`, { data: { slug } });
  await hold.firstSocket().close({ code: 4000, reason: 'connection lost' });
  await expect(page).toHaveTitle(`${replacementName} — Orcanize`, { timeout: 10_000 });
  // The replacement is deleted: its socket's 4404 is about it, not the plan this tab is deleting.
  expect((await request.delete(`/api/plans/${slug}`)).status()).toBe(200);
  hold.release();
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  expect((await request.get(`/api/plans/${moved}`)).status()).toBe(200);
  await expect.poll(() => hold.replies.length).toBeGreaterThanOrEqual(1);
  expect(hold.replies.every(status => status === 409)).toBe(true);
  // At most the accurate "nothing was deleted" alert, never a deletion.
  expect(alerts.every(message => message.includes('nothing was deleted'))).toBe(true);
});

test('a Delete plan… reply for a plan renamed away doesn’t leave the plan that took its slug', async ({ page, request }) => {
  const base = `delete-replaced-${Date.now()}`;
  const { slug } = await (await request.post('/api/plans', { data: { name: base } })).json();
  const hold = await holdDeleteAndFirstSocket(page, slug);
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const alerts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'alert') alerts.push(dialog.message());
    void dialog.accept(dialog.type() === 'prompt' ? slug : undefined);
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  const moved = `${slug}-moved`;
  expect((await request.post(`/api/plans/${slug}/rename`, { data: { slug: moved } })).status()).toBe(200);
  const replacementName = `${base} replacement`;
  const replacement = await (await request.post('/api/plans', { data: { name: replacementName } })).json();
  await request.post(`/api/plans/${replacement.slug}/rename`, { data: { slug } });
  await hold.firstSocket().close({ code: 4000, reason: 'connection lost' });
  await expect(page).toHaveTitle(`${replacementName} — Orcanize`, { timeout: 10_000 });
  // The confirmed plan is deleted at its new URL, so the held request succeeds for it.
  expect((await request.delete(`/api/plans/${moved}`)).status()).toBe(200);
  hold.release();
  await expect.poll(() => hold.replies).toEqual([200]);
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  await expect(page).toHaveTitle(`${replacementName} — Orcanize`);
  expect(alerts).toEqual([]);
  expect((await request.get(`/api/plans/${slug}`)).status()).toBe(200);
});

test('a late Delete plan… reply keeps the token of a password-protected plan that took its slug', async ({ page, request }) => {
  const name = `Locked replaced delete ${Date.now()}`;
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
  const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
  await page.addInitScript(([key, value]) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(key, value);
    }
  }, [`plan-token:${slug}`, token]);
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  page.on('dialog', dialog => void dialog.accept(dialog.type() === 'prompt' ? slug : undefined));
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const replies: number[] = [];
  await page.route(planApi(slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    await held;
    const response = await route.fetch();
    replies.push(response.status());
    await route.fulfill({ response }).catch(() => {});
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await page.getByRole('link', { name: '← Plans' }).click();
  expect((await request.delete(`/api/plans/${slug}`, { headers: { authorization: `Bearer ${token}` } })).status()).toBe(200);
  const replacement = await (await request.post('/api/plans', { data: { name } })).json();
  expect(replacement.slug).toBe(slug);
  // Same slug and password version, but tokens are signed over the plan's id, so the deleted
  // plan's token doesn't open the replacement.
  const second = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'other-pw' } })).json();
  expect(second.token).not.toBe(token);
  expect((await request.get(`/api/plans/${slug}`, { headers: { authorization: `Bearer ${token}` } })).status()).toBe(401);
  await page.evaluate(path => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new Event('app-navigate'));
  }, `/${slug}`);
  await page.getByLabel('Password', { exact: true }).fill('other-pw');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), `plan-token:${slug}`)).toBe(second.token);
  release();
  await expect.poll(() => replies).toEqual([200]);
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
  expect(await page.evaluate(k => localStorage.getItem(k), `plan-token:${slug}`)).toBe(second.token);
  await page.reload();
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
});

test('a deleted plan leaves Recent plans even after another tab opened it while the request ran', async ({ page, context, request }) => {
  const name = `Reopened delete ${Date.now()}`;
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  page.on('dialog', dialog => void dialog.accept(dialog.type() === 'prompt' ? slug : undefined));
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const replies: number[] = [];
  await page.route(planApi(slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    await held;
    const response = await route.fetch();
    replies.push(response.status());
    await route.fulfill({ response }).catch(() => {});
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await page.getByRole('link', { name: '← Plans' }).click();
  await expect(page.getByRole('link', { name })).toBeVisible();
  // Opening it in another tab records a newer visit to the same plan.
  const other = await context.newPage();
  await other.goto(`/${slug}`);
  await expect(other.locator('input[value="Person 1"]')).toBeVisible();
  release();
  await expect.poll(() => replies).toEqual([200]);
  await expect(page.getByRole('link', { name })).toHaveCount(0);
  await other.close();
});

test('a plan deleted while Home is open leaves its Recent plans list', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Deleted from Home' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  page.on('dialog', dialog => void dialog.accept(dialog.type() === 'prompt' ? slug : undefined));
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(planApi(slug), async route => {
    if (route.request().method() !== 'DELETE') return route.continue();
    await held;
    await route.continue();
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Delete plan…' }).click();
  await page.getByRole('link', { name: '← Plans' }).click();
  await expect(page.getByRole('link', { name: 'Deleted from Home' })).toBeVisible();
  release();
  await expect(page.getByRole('link', { name: 'Deleted from Home' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test('a Delete plan… reply that arrives after leaving the plan neither alerts nor navigates', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Slow delete' } })).json();
  const { slug: otherSlug } = await (await request.post('/api/plans', { data: { name: 'Other plan' } })).json();
  await page.goto(`/${otherSlug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const alerts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'alert') alerts.push(dialog.message());
    void dialog.accept(dialog.type() === 'prompt' ? slug : undefined);
  });

  for (const reply of ['fails', 'succeeds'] as const) {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let replied!: () => void;
    const done = new Promise<void>(resolve => { replied = resolve; });
    await page.route(planApi(slug), async route => {
      if (route.request().method() !== 'DELETE') return route.continue();
      await held;
      if (reply === 'fails') await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error"}' });
      else await route.continue();
      replied();
    });
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Delete plan…' }).click();
    await page.getByRole('link', { name: '← Plans' }).click();
    await page.getByRole('link', { name: 'Other plan' }).click();
    await expect(page).toHaveURL(new RegExp(`/${otherSlug}$`));
    await expect(page.locator('input[value="Person 1"]')).toBeVisible();
    release();
    await done;
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
    expect(alerts).toEqual([]);
    await expect(page).toHaveURL(new RegExp(`/${otherSlug}$`));
    await page.unroute(planApi(slug));
    if (reply === 'fails') {
      await page.goto(`/${slug}`);
      await expect(page.locator('input[value="Person 1"]')).toBeVisible();
    }
  }
  expect((await request.get(`/api/plans/${slug}`)).status()).toBe(404);
  // The other plan's history entry is still there: Back goes to Home, not past it.
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});

test('changes a plan URL from the overflow menu', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Change URL' } })).json();

  await page.goto('/');
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  const changeUrl = page.getByRole('button', { name: 'Change URL' });
  await expect(changeUrl).toBeVisible();

  page.once('dialog', dialog => dialog.accept('renamed-plan'));
  await changeUrl.click();
  await expect(page).toHaveURL(/\/renamed-plan$/);
  expect((await request.get(`/api/plans/${slug}`)).status()).toBe(404);
  expect((await request.get('/api/plans/renamed-plan')).status()).toBe(200);

  // The rename replaces the old URL's history entry, so Back skips the missing plan.
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Orcanize');
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toHaveCount(0);
});

test('Copy markdown announces Copied! and a second copy restarts its timer', async ({ page, context, request }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Copy markdown' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const status = page.getByRole('status').filter({ hasText: 'Copied!' });
  const copy = async () => {
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Copy markdown' }).click();
  };

  await copy();
  await expect(status).toHaveCount(1);
  expect(await status.textContent()).toBe('Copied!');
  await page.waitForTimeout(1000);
  await copy();
  // The repeat copy changes the region's text so screen readers announce it again.
  await expect.poll(() => status.textContent()).toBe('Copied!\u00a0');
  await page.waitForTimeout(1200);
  // 2.2 s after the first copy: the first copy's timer would have hidden it.
  await expect(status).toHaveCount(1);
  await expect(status).toHaveCount(0, { timeout: 3000 });
});

test('Copy markdown without a clipboard shows the full Markdown selected in a dialog', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'No clipboard' } })).json();
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  page.on('dialog', d => { throw new Error(`unexpected ${d.type()}: ${d.message()}`); });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const more = page.getByRole('button', { name: 'More options' });
  await more.click();
  await page.getByRole('button', { name: 'Copy markdown' }).click();

  const dialog = page.getByRole('dialog', { name: 'Copy plan markdown' });
  const text = dialog.getByRole('textbox', { name: 'Plan markdown' });
  await expect(text).toBeFocused();
  const apple = await page.evaluate(() => {
    const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
    return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform || nav.platform || '');
  });
  await expect(dialog).toContainText(`press ${apple ? '⌘C' : 'Ctrl+C'} to copy it.`);
  await expect(dialog).not.toContainText('on a Mac');
  const value = await text.inputValue();
  expect(value.split('\n').length).toBeGreaterThan(3);
  expect(value).toContain('No clipboard');
  const selected = await text.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]);
  expect(selected).toEqual([0, value.length]);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();

  await more.click();
  await page.getByRole('button', { name: 'Copy markdown' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

test('Change URL trims and lowercases the typed slug', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Trim URL' } })).json();
  const alerts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'alert') { alerts.push(dialog.message()); void dialog.accept(); }
  });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const openChangeUrl = async (value: string) => {
    await page.getByRole('button', { name: 'More options' }).click();
    page.once('dialog', dialog => dialog.accept(value));
    await page.getByRole('button', { name: 'Change URL' }).click();
  };

  await openChangeUrl(`${slug} `);
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  expect(alerts).toEqual([]);

  await openChangeUrl(' Trimmed-Plan ');
  await expect(page).toHaveURL(/\/trimmed-plan$/);
  expect((await request.get('/api/plans/trimmed-plan')).status()).toBe(200);
  expect(alerts).toEqual([]);
  // The rename is confirmed visibly and through a polite status region, which then empties.
  await expect(page.getByTestId('renamed-url')).toHaveText('URL changed to /trimmed-plan');
  await expect(page.getByTestId('renamed-status')).toHaveText('URL changed to /trimmed-plan');
  await expect(page.getByTestId('renamed-url')).toBeHidden({ timeout: 6000 });
  await expect(page.getByTestId('renamed-status')).toHaveText('');

  // The rejected slug reopens the prompt; dismissing it ends the flow.
  await page.getByRole('button', { name: 'More options' }).click();
  const prompts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() !== 'prompt') return;
    prompts.push(dialog.defaultValue());
    void (prompts.length === 1 ? dialog.accept('bad_slug') : dialog.dismiss());
  });
  await page.getByRole('button', { name: 'Change URL' }).click();
  await expect.poll(() => prompts.length).toBe(2);
  expect(alerts.length).toBe(1);
  expect(prompts[1]).toBe('bad_slug');
  await expect(page).toHaveURL(/\/trimmed-plan$/);
});

test('Change URL reopens the prompt with a taken or reserved slug so it can be fixed', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Retry URL' } })).json();
  const { slug: taken } = await (await request.post('/api/plans', { data: { name: 'Retry URL taken' } })).json();
  const alerts: string[] = [];
  const prompts: string[] = [];
  let answers: (string | null)[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'alert') { alerts.push(dialog.message()); void dialog.accept(); return; }
    prompts.push(dialog.defaultValue());
    const answer = answers.shift();
    void (answer == null ? dialog.dismiss() : dialog.accept(answer));
  });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  answers = [' API ', null];
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Change URL' }).click();
  await expect.poll(() => prompts).toEqual([slug, 'api']);
  expect(alerts).toHaveLength(1);
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  await expect(page.getByTestId('renamed-url')).toHaveCount(0);
  await expect(page.getByTestId('renamed-status')).toHaveText('');

  prompts.length = 0;
  alerts.length = 0;
  answers = [taken, `${taken}-v2`];
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Change URL' }).click();
  await expect(page).toHaveURL(new RegExp(`/${taken}-v2$`));
  expect(prompts).toEqual([slug, taken]);
  expect(alerts).toEqual(['That URL is already in use.']);
  expect((await request.get(`/api/plans/${taken}-v2`)).status()).toBe(200);
});

test('other open tabs follow a renamed plan to its new URL', async ({ page, context, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Shared rename' } })).json();
  const other = await context.newPage();

  await other.goto(`/${slug}`);
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect(other.locator('input[value="Person 1"]')).toBeVisible();
  await page.evaluate(() => {
    const flag = window as unknown as { sawMissing?: boolean };
    new MutationObserver(() => {
      if (document.body.textContent?.includes('Plan not found')) flag.sawMissing = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await page.getByRole('button', { name: 'Collapse iteration 2', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Expand iteration 2', exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: 'More options' }).click();
  page.once('dialog', dialog => dialog.accept('followed-plan'));
  await page.getByRole('button', { name: 'Change URL' }).click();

  await expect(page).toHaveURL(/\/followed-plan$/);
  await expect(other).toHaveURL(/\/followed-plan$/);
  await expect(other.locator('input[value="Person 1"]')).toBeVisible();
  for (const tab of [page, other]) {
    await expect(tab.getByRole('button', { name: 'Expand iteration 2', exact: true }).first()).toBeVisible();
  }
  const storedSlugs = await page.evaluate(() =>
    Object.keys(JSON.parse(localStorage.getItem('gantt-maker-collapsed-iterations-v1') ?? '{}')));
  expect(storedSlugs).toContain('followed-plan');
  expect(storedSlugs).not.toContain(slug);
  await expect(other.getByRole('heading', { name: 'Plan not found' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { sawMissing?: boolean }).sawMissing ?? false)).toBe(false);
});

test('a collaborator edit does not rewrite the collapsed iterations entry in other tabs', async ({ page, context, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Quiet collapse' } })).json();
  const other = await context.newPage();
  await other.addInitScript(() => {
    const counter = window as unknown as { collapsedWrites: number };
    counter.collapsedWrites = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'gantt-maker-collapsed-iterations-v1') counter.collapsedWrites++;
      return setItem.call(this, key, value);
    };
  });
  await page.goto(`/${slug}`);
  await other.goto(`/${slug}`);
  await expect(other.locator('input[value="Person 1"]')).toBeVisible();
  const writes = () => other.evaluate(() => (window as unknown as { collapsedWrites: number }).collapsedWrites);
  await other.evaluate(() => { (window as unknown as { collapsedWrites: number }).collapsedWrites = 0; });

  await page.locator('input[value="Person 1"]').fill('Ada');
  await expect(other.locator('input[value="Ada"]')).toBeVisible();
  expect(await writes()).toBe(0);

  await other.getByRole('button', { name: 'Collapse iteration 2', exact: true }).first().click();
  await expect(other.getByRole('button', { name: 'Expand iteration 2', exact: true }).first()).toBeVisible();
  expect(await writes()).toBeGreaterThan(0);
});

test('an edit still waiting to send when another tab renames the plan is kept', async ({ page, context, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Pending rename' } })).json();
  const other = await context.newPage();
  // A paused clock keeps the edit inside its send debounce until the rename lands.
  await other.clock.install();

  await other.goto(`/${slug}`);
  await page.goto(`/${slug}`);
  await expect(other.locator('input[value="Person 1"]')).toBeVisible();
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await other.clock.pauseAt(Date.now() + 1000);
  await other.locator('input[value="Person 1"]').fill('Pending Pat');

  await page.getByRole('button', { name: 'More options' }).click();
  page.once('dialog', dialog => dialog.accept('pending-renamed'));
  await page.getByRole('button', { name: 'Change URL' }).click();

  await expect(other).toHaveURL(/\/pending-renamed$/);
  await expect(other.locator('input[value="Pending Pat"]')).toBeVisible();
  await expect.poll(async () => {
    const plan = await (await request.get('/api/plans/pending-renamed')).json();
    return plan.state.people.map((p: { name: string }) => p.name);
  }).toContain('Pending Pat');
});

test('an edit carried over a rename keeps changes others saved while it waited to unlock', async ({ page, browser, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Carried rebase' } })).json();
  const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
  // A separate context has its own localStorage, so it gets no token for the new slug.
  const otherContext = await browser.newContext();
  await otherContext.addInitScript(([key, value]) => localStorage.setItem(key, value), [`plan-token:${slug}`, token]);
  const other = await otherContext.newPage();
  await other.clock.install();
  await other.goto(`/${slug}`);
  await expect(other.locator('input[value="Person 1"]')).toBeVisible();
  await other.clock.pauseAt(Date.now() + 1000);
  await other.locator('input[value="Person 1"]').fill('Pending Pat');

  const renamed = await (await request.post(`/api/plans/${slug}/rename`, {
    data: { slug: 'carried-rebase-renamed' },
    headers: { authorization: `Bearer ${token}` },
  })).json();
  await expect(other).toHaveURL(/\/carried-rebase-renamed$/);
  await expect(other.locator('input[type="password"]')).toBeVisible();
  await expect(other.locator('input[type="password"]')).toHaveAttribute('autocomplete', 'current-password');

  await page.addInitScript(value => localStorage.setItem('plan-token:carried-rebase-renamed', value), renamed.token);
  await page.goto('/carried-rebase-renamed');
  await page.locator('input[value="Person 2"]').fill('Saved Sue');
  await expect.poll(async () => {
    const plan = await (await request.get('/api/plans/carried-rebase-renamed', { headers: { authorization: `Bearer ${renamed.token}` } })).json();
    return plan.state.people.map((p: { name: string }) => p.name);
  }).toContain('Saved Sue');

  await other.locator('input[type="password"]').fill('hunter2');
  await other.getByRole('button', { name: 'Unlock' }).click();
  await expect(other.locator('input[value="Pending Pat"]')).toBeVisible();
  await expect(other.locator('input[value="Saved Sue"]')).toBeVisible();
  await expect.poll(async () => {
    const plan = await (await request.get('/api/plans/carried-rebase-renamed', { headers: { authorization: `Bearer ${renamed.token}` } })).json();
    return plan.state.people.map((p: { name: string }) => p.name);
  }).toEqual(['Pending Pat', 'Saved Sue', 'Person 3']);
  await otherContext.close();
});

test('the renaming tab follows the new URL when the request fails after the server renamed', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Lost reply' } })).json();
  const socket = page.waitForEvent('websocket');
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const ws = await socket;

  await page.route('**/rename', async route => {
    const closed = ws.waitForEvent('close');
    await route.fetch();
    await closed;
    await route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'More options' }).click();
  page.once('dialog', dialog => dialog.accept('lost-reply-renamed'));
  await page.getByRole('button', { name: 'Change URL' }).click();

  await expect(page).toHaveURL(/\/lost-reply-renamed$/);
  await page.locator('input[value="Person 1"]').fill('Saved Sam');
  await expect.poll(async () => {
    const plan = await (await request.get('/api/plans/lost-reply-renamed')).json();
    return plan.state.people.map((p: { name: string }) => p.name);
  }).toContain('Saved Sam');
});

test('the renaming tab follows the new URL when the rename reply body cannot be read', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Broken reply' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  await page.route('**/rename', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: '{"ok":tr' });
  });
  await page.getByRole('button', { name: 'More options' }).click();
  page.once('dialog', dialog => dialog.accept('broken-reply-renamed'));
  await page.getByRole('button', { name: 'Change URL' }).click();

  await expect(page).toHaveURL(/\/broken-reply-renamed$/);
  await page.locator('input[value="Person 1"]').fill('Kept Kim');
  await expect.poll(async () => {
    const plan = await (await request.get('/api/plans/broken-reply-renamed')).json();
    return plan.state.people.map((p: { name: string }) => p.name);
  }).toContain('Kept Kim');
});

test('Change URL on a plan gone from its slug shows Plan not found instead of "Try again"', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Gone before rename' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  await page.route('**/api/plans/*/rename', route =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' }));
  const alerts: string[] = [];
  page.on('dialog', dialog => {
    if (dialog.type() === 'prompt') return dialog.accept('gone-before-renamed');
    alerts.push(dialog.message());
    return dialog.dismiss();
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Change URL' }).click();

  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  await expect(page).toHaveTitle('Plan not found — Orcanize');
  expect(alerts).toEqual([]);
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

test('unlocking a plan deleted while its unlock screen was open shows Plan not found', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Deleted while locked' } })).json();
  const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[type="password"]')).toBeVisible();

  expect((await request.delete(`/api/plans/${slug}`, { headers: { authorization: `Bearer ${token}` } })).status()).toBe(200);
  await page.locator('input[type="password"]').fill('hunter2');
  await page.getByRole('button', { name: 'Unlock' }).click();

  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: '← Back to plans' })).toBeVisible();
});

test('"Back to plans" on the Plan not found screen is a link that opens in a new tab', async ({ page }) => {
  await page.goto('/no-such-plan-xyz');
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  const back = page.getByRole('link', { name: '← Back to plans' });
  await expect(back).toHaveAttribute('href', '/');

  const [plansTab] = await Promise.all([
    page.context().waitForEvent('page'),
    back.click({ modifiers: ['ControlOrMeta'] }),
  ]);
  await expect(plansTab).toHaveURL(/\/$/);
  await plansTab.close();
  await expect(page).toHaveURL(/\/no-such-plan-xyz$/);

  await back.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page).toHaveTitle('Orcanize');
});

test('a failed unlock or password change submitted from its button puts focus back in the field', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Failed submit focus' } })).json();
  await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } });
  await page.goto(`/${slug}`);
  const pw = page.getByLabel('Password', { exact: true });
  await pw.fill('wrong');
  await page.getByRole('button', { name: 'Unlock' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Wrong password.');
  await expect(pw).toBeFocused();
  await page.keyboard.type('hunter2');
  await page.keyboard.press('Enter');
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  // The tab's unlock token would authorize the change, so make the server reject it.
  await page.route(`**/api/plans/${slug}/password`, route =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"auth_required"}' }));
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Change password' }).click();
  const change = page.getByRole('dialog', { name: 'Change password' });
  await change.getByLabel('Current password', { exact: true }).fill('nope');
  await change.getByLabel('New password', { exact: true }).fill('hunter3');
  await change.getByLabel('Confirm new password', { exact: true }).fill('hunter3');
  await change.getByRole('button', { name: 'Change password' }).focus();
  await page.keyboard.press('Enter');
  await expect(change.getByRole('alert')).toHaveText('Current password is incorrect.');
  await expect(change.getByLabel('Current password', { exact: true })).toBeFocused();
});

test('a failed Create plan submitted from its button puts focus back in the name field', async ({ page }) => {
  await page.route('**/api/plans', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"server_error"}' })
    : route.continue());
  await page.goto('/');
  const name = page.getByLabel('Create a new plan');
  await name.fill('Will fail');
  await page.getByRole('button', { name: 'Create plan' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#new-plan-error')).toBeVisible();
  await expect(name).toBeFocused();
});

test('the tab title names an untitled plan, the unlock screen and Plan not found', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Tab title' } })).json();
  await page.goto(`/${slug}`);
  await expect(page).toHaveTitle('Tab title — Orcanize');
  await page.getByRole('textbox', { name: 'Plan name' }).fill('   ');
  await expect(page).toHaveTitle('Untitled plan — Orcanize');
  await page.getByRole('textbox', { name: 'Plan name' }).fill('Renamed');
  await expect(page).toHaveTitle('Renamed — Orcanize');
  await page.getByRole('link', { name: '← Plans' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page).toHaveTitle('Orcanize');

  const locked = await (await request.post('/api/plans', { data: { name: 'Locked tab' } })).json();
  await request.post(`/api/plans/${locked.slug}/password`, { data: { newPassword: 'hunter2' } });
  await page.goto(`/${locked.slug}`);
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await expect(page).toHaveTitle('Locked tab — Orcanize');

  await page.goto('/no-such-plan-tab-title');
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  await expect(page).toHaveTitle('Plan not found — Orcanize');
});

test('a long unbroken plan name wraps inside the unlock card on a phone', async ({ page, request }) => {
  const name = 'Supercalifragilisticexpialidocious_Quarterly_Allocation_Planning_2027';
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
  await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } });
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`/${slug}`);
  const heading = page.getByRole('heading', { level: 1, name });
  await expect(heading).toBeVisible();
  const box = await heading.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a long one-word URL wraps inside the Plan not found card', async ({ page }) => {
  const slug = 'orcanizeengineeringplatformroadmap2027planningxxyyzzorcanizeplanningroadmap';
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`/${slug}`);
    await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
    const path = page.getByText(`/${slug}`, { exact: true });
    const card = page.getByRole('main').locator('> div');
    const [pathBox, cardBox] = [await path.boundingBox(), await card.boundingBox()];
    expect(pathBox!.x).toBeGreaterThanOrEqual(cardBox!.x);
    expect(pathBox!.x + pathBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width);
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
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

test('a broadcast saved before this tab’s own update doesn’t replace it on screen', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Converge' } })).json();

  // Hold the other tab's broadcast until this tab has sent its own edit, then deliver it just
  // before that edit reaches the server, so the server saves the other edit first.
  let held: string | null = null;
  let acks = 0;
  await page.routeWebSocket(/\/ws\//, ws => {
    const server = ws.connectToServer();
    server.onMessage(raw => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'state') held = String(raw);
      else {
        if (msg.type === 'ack') acks++;
        ws.send(raw);
      }
    });
    ws.onMessage(raw => {
      if (JSON.parse(String(raw)).type === 'update' && held) {
        ws.send(held);
        held = null;
      }
      server.send(raw);
    });
  });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const person = page.locator('input[value="Person 1"]').first();
  const handle = await person.elementHandle();

  const other = new WebSocket(`${new URL(page.url()).origin.replace(/^http/, 'ws')}/ws/${slug}`);
  const hello = await new Promise<any>(resolve => other.addEventListener('message', e => resolve(JSON.parse(String(e.data))), { once: true }));
  const fromOther = { ...hello.state, people: hello.state.people.map((p: any, i: number) => i === 0 ? { ...p, name: 'From other tab' } : p) };
  other.send(JSON.stringify({ type: 'update', state: fromOther }));
  await expect.poll(() => held !== null).toBe(true);

  await handle!.fill('From this tab');
  await handle!.evaluate(el => (el as HTMLInputElement).blur());
  await expect.poll(() => acks).toBe(1);

  const saved = (await (await request.get(`/api/plans/${slug}`)).json()).state;
  expect(saved.people[0].name).toBe('From this tab');
  await expect(page.locator('input[value="From this tab"]')).toBeVisible();
  await expect(page.locator('input[value="From other tab"]')).toHaveCount(0);
  other.close();
});

for (const dark of [false, true]) {
  test(`the current week header's amber lines are ${dark ? 'muted in dark' : 'unchanged in light'} mode`, async ({ page, request }) => {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Current week lines' } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    await page.goto(`/${slug}`);
    const firstWeek = page.locator('thead tr').nth(1).locator('th[aria-current="date"]').first();
    await expect(firstWeek).toBeVisible();
    const [bottom, right] = await page.locator('thead tr').nth(1).locator('th').evaluateAll(ths => {
      const current = ths.filter(th => th.classList.contains('border-amber-300'));
      return [getComputedStyle(current[0]).borderBottomColor, getComputedStyle(current[0]).borderRightColor];
    });
    if (dark) {
      expect(bottom).toBe('rgb(124, 90, 26)');
      expect(right).toBe('rgb(92, 69, 32)');
    } else {
      expect(bottom).toBe('oklch(0.879 0.169 91.605)');
      expect(right).toBe('oklch(0.924 0.12 95.746)');
    }
  });
}

for (const transposed of [false, true]) {
  test(`empty chart cells show their dividers in dark mode${transposed ? ' (weeks as rows)' : ''}`, async ({ page, request }) => {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Dark grid lines' } })).json();
    await page.addInitScript((t) => {
      localStorage.setItem('gantt-maker-dark-v1', '1');
      if (t) localStorage.setItem('gantt-maker-transposed-v1', '1');
    }, transposed);
    await page.goto(`/${slug}`);
    await expect(page.locator('td[data-cell].bg-white').first()).toBeVisible();
    const styles = await page.evaluate(() => {
      const css = (el: Element) => getComputedStyle(el);
      const cells = [...document.querySelectorAll('td[data-cell].bg-white')].filter(td => !td.querySelector('[draggable="true"]'));
      const plain = cells.find(td => !td.classList.contains('border-r-ink-300'))!;
      const iterEnd = document.querySelector('td[data-cell].border-r-ink-300');
      const note = [...document.querySelectorAll('td.bg-white')].find(td => td.querySelector('textarea, [data-note], button') && !td.hasAttribute('data-cell'));
      return {
        bg: css(plain).backgroundColor,
        right: css(plain).borderRightColor,
        bottom: css(plain).borderBottomColor,
        iterEnd: iterEnd ? css(iterEnd).borderRightColor : null,
        noteBg: note ? css(note).backgroundColor : null,
        noteBorder: note ? css(note).borderBottomColor : null,
      };
    });
    expect(styles.right).not.toBe(styles.bg);
    expect(styles.bottom).not.toBe(styles.bg);
    expect(styles.right).toBe('rgb(51, 65, 85)');
    if (!transposed) expect(styles.iterEnd).not.toBe(styles.right);
    expect(styles.noteBg).toBe(styles.bg);
    expect(styles.noteBorder).not.toBe(styles.bg);
  });
}

for (const transposed of [false, true]) {
  test(`collapsed iteration cells show their dividers in dark mode${transposed ? ' (weeks as rows)' : ''}`, async ({ page, request }) => {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Dark collapsed lines' } })).json();
    await page.addInitScript((t) => {
      localStorage.setItem('gantt-maker-dark-v1', '1');
      if (t) localStorage.setItem('gantt-maker-transposed-v1', '1');
    }, transposed);
    await page.goto(`/${slug}`);
    await page.getByRole('button', { name: 'Collapse iteration 2', exact: true }).click();
    const collapsed = page.locator('td.group\\/collapsed');
    await expect(collapsed.first()).toBeVisible();
    const styles = await collapsed.evaluateAll(tds => tds.map(td => ({
      bottom: getComputedStyle(td).borderBottomColor,
      right: getComputedStyle(td).borderRightColor,
      iterEnd: td.classList.contains('border-r-ink-300'),
    })));
    // Collapsed person cells and the collapsed notes cell.
    expect(styles.length).toBeGreaterThanOrEqual(2);
    for (const s of styles) {
      expect(s.bottom).toBe('rgb(51, 65, 85)');
      expect(s.right).toBe(s.iterEnd ? 'rgb(100, 116, 139)' : 'rgb(51, 65, 85)');
    }
    expect(styles.some(s => s.iterEnd)).toBe(true);
  });
}

test('the "+ person" spacer column shows its row dividers in dark mode (weeks as rows)', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Dark spacer lines' } })).json();
  await page.addInitScript(() => {
    localStorage.setItem('gantt-maker-dark-v1', '1');
    localStorage.setItem('gantt-maker-transposed-v1', '1');
  });
  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'Collapse iteration 2', exact: true }).click();
  await expect(page.locator('td.group\\/collapsed').first()).toBeVisible();
  const spacers = await page.evaluate(() =>
    [...document.querySelectorAll('tbody tr')]
      .map(tr => tr.lastElementChild?.previousElementSibling)
      .filter((td): td is HTMLTableCellElement => td instanceof HTMLTableCellElement && td.childElementCount === 0 && !td.className.includes('bg-'))
      .map(td => ({
        collapsed: !!td.nextElementSibling?.classList.contains('group/collapsed'),
        bottom: getComputedStyle(td).borderBottomColor,
        right: getComputedStyle(td).borderRightColor,
      })),
  );
  expect(spacers.some(s => s.collapsed)).toBe(true);
  expect(spacers.some(s => !s.collapsed)).toBe(true);
  for (const s of spacers) {
    expect(s.bottom).toBe('rgb(51, 65, 85)');
    expect(s.right).toBe('rgb(51, 65, 85)');
  }
});

test('a collapsed iteration shows its notes as plain text, in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', {
    data: {
      name: 'Collapsed notes',
      state: {
        title: 'Collapsed notes',
        people: [{ id: 'p1', name: 'Ada' }],
        projects: [],
        iterations: [{ id: 'i1', startDate: '2099-01-05' }],
        assignments: [],
        weekNotes: { 'i1:0': 'Holiday [docs](https://example.com) **week**' },
      },
    },
  })).json();

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(page.locator('button[title="Holiday docs week"]')).toHaveCount(1);
    await expect(page.locator('button[title="Add a note for this week"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Collapse iteration 1', exact: true }).click();
    const notes = page.locator('td.group\\/collapsed[title*="Click to expand"]').filter({ hasText: 'Holiday' });
    await expect(notes).toHaveText('Holiday docs week');
    await expect(notes).toHaveAttribute('title', 'Holiday docs week\n\n(Click to expand)');
    await notes.click();
    await expect(page.getByRole('link', { name: 'docs' })).toHaveAttribute('href', 'https://example.com');
  }
});

test('empty chart cell dividers are unchanged in light mode', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Light grid lines' } })).json();
  await page.goto(`/${slug}`);
  const cell = page.locator('td[data-cell].bg-white:not(.border-r-ink-300)').first();
  await expect(cell).toBeVisible();
  expect(await cell.evaluate(td => getComputedStyle(td).borderRightColor)).toBe('rgb(226, 232, 240)');
  expect(await page.locator('td[data-cell].border-r-ink-300').first().evaluate(td => getComputedStyle(td).borderRightColor)).toBe('rgb(203, 213, 225)');
});

for (const dark of [false, true]) {
  test(`the offline banner text is readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Offline contrast' } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    let first: import('@playwright/test').WebSocketRoute | null = null;
    await page.routeWebSocket(/\/ws\//, ws => {
      if (first) return ws.close({ code: 4000, reason: 'still offline' });
      first = ws;
      ws.connectToServer();
    });

    await page.goto(`/${slug}`);
    await expect(page.locator('input[value="Person 1"]')).toBeVisible();
    await expect.poll(() => first !== null).toBe(true);
    await first!.close({ code: 4000, reason: 'connection lost' });

    const banner = page.getByTestId('offline-banner');
    await expect(banner).toBeVisible({ timeout: 10_000 });
    const [text, bg] = await banner.evaluate(el => {
      const s = getComputedStyle(el);
      return [s.color, s.backgroundColor];
    });
    const luminance = (color: string) => {
      const [r, g, b] = color.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number).map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [hi, lo] = [luminance(text), luminance(bg)].sort((a, b) => b - a);
    expect((hi + 0.05) / (lo + 0.05), `${text} on ${bg}`).toBeGreaterThan(4.5);
  });
}

for (const dark of [false, true]) {
  test(`Unlock and Back to plans hover to dark violet in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Hover contrast' } })).json();
    await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } });
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    const unlock = page.getByRole('button', { name: 'Unlock' });
    await unlock.hover();
    await expect(unlock).toHaveCSS('background-color', 'rgb(109, 40, 217)');

    await page.goto('/no-such-plan-hover');
    const back = page.getByRole('link', { name: '← Back to plans' });
    await back.hover();
    await expect(back).toHaveCSS('background-color', 'rgb(109, 40, 217)');
  });
}

const contrast = (el: Element) => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const parse = (c: string) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const luminance = (c: string) => {
    const [r, g, b] = parse(c).slice(0, 3).map(v => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let bg = 'rgb(255, 255, 255)';
  for (let n: Element | null = el; n; n = n.parentElement) {
    const c = getComputedStyle(n).backgroundColor;
    if (parse(c)[3] === 1) { bg = c; break; }
  }
  const text = getComputedStyle(el).color;
  const [hi, lo] = [luminance(text), luminance(bg)].sort((a, b) => b - a);
  return { ratio: (hi + 0.05) / (lo + 0.05), label: `${text} on ${bg}` };
};

for (const dark of [false, true]) {
  test(`the Copied! confirmation is readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, context, request }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Copied contrast' } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    await expect(page.locator('input[value="Person 1"]')).toBeVisible();
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Copy markdown' }).click();
    const pill = page.locator('span[aria-hidden="true"]', { hasText: 'Copied!' });
    await expect(pill).toBeVisible();
    // The pill pops in with an animation.
    await expect.poll(async () => (await pill.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
  });
}

for (const dark of [false, true]) {
  test(`violet text is readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    const state = {
      title: 'Violet contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: 'Exports', color: 'blue', milestones: [{ id: 'm1', name: 'Beta' }] }],
      iterations: [{ id: 'i1', startDate }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' }],
      weekNotes: { 'i1:0': '[spec](https://example.com)' },
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Violet contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    const link = await page.locator('a[href^="https://example.com"]').first().evaluate(contrast);
    expect(link.ratio, link.label).toBeGreaterThan(4.5);

    const empty = page.locator('td[data-cell][data-wid="i1:1"]').first();
    const dataTransfer = await page.evaluateHandle(() => {
      const dt = new DataTransfer();
      dt.setData('application/x-project', 'x');
      return dt;
    });
    await empty.dispatchEvent('dragover', { dataTransfer });
    const hint = empty.getByText('drop here');
    await expect(hint).toBeVisible();
    // The hint fades in with a color transition.
    await expect.poll(async () => (await hint.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    await empty.dispatchEvent('dragleave');

    await page.getByRole('button', { name: /^Change milestone of Exports/ }).first().click();
    const check = page.getByRole('menuitemradio', { name: 'Beta' }).getByText('✓');
    await expect(check).toBeVisible();
    const tick = await check.evaluate(contrast);
    expect(tick.ratio, tick.label).toBeGreaterThan(4.5);
    await page.keyboard.press('Escape');

    await page.goto(`/${slug}/p/x`);
    const add = await page.getByRole('button', { name: 'Add milestone', exact: true }).evaluate(contrast);
    expect(add.ratio, add.label).toBeGreaterThan(4.5);
  });
}

for (const dark of [false, true]) {
  test(`the project editor's Clear estimate button is readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const state = {
      title: 'Clear estimate contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: 'Exports', color: 'blue', estimateEM: 2 }],
      iterations: [{ id: 'i1', startDate: '2026-01-05' }],
      assignments: [],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Clear estimate contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}/p/x`);
    const clear = page.getByRole('button', { name: 'Clear estimate' });
    await expect(clear).toBeVisible();
    // The modal's colors settle after its open transition.
    await expect.poll(async () => (await clear.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    await clear.hover();
    await expect.poll(async () => (await clear.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
  });
}

test('form field borders are visible in dark mode', async ({ page, request }) => {
  const state = {
    title: 'Field borders',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Field borders', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));
  const borderContrast = (el: Element) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const lum = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const s = getComputedStyle(el);
    const [hi, lo] = [lum(s.borderTopColor), lum(s.backgroundColor)].sort((a, b) => b - a);
    return { ratio: (hi + 0.05) / (lo + 0.05), border: s.borderTopColor, bg: s.backgroundColor };
  };

  await page.goto(`/${slug}/p/x`);
  const url = page.getByLabel('URL', { exact: true });
  await expect(url).toBeVisible();
  await expect.poll(async () => (await url.evaluate(borderContrast)).ratio).toBeGreaterThanOrEqual(3);
  const { border, bg } = await url.evaluate(borderContrast);
  expect(border).not.toBe(bg);
  // Focus still draws the violet border, not the dark-mode field border.
  await url.focus();
  await expect.poll(async () => (await url.evaluate(borderContrast)).border).not.toBe(border);

  // The password dialog's fields (New password opens focused, so check Confirm).
  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Set password' }).click();
  const confirm = page.getByRole('dialog', { name: 'Set a password' }).getByLabel('Confirm new password', { exact: true });
  await expect(confirm).toBeVisible();
  await expect.poll(async () => (await confirm.evaluate(borderContrast)).ratio).toBeGreaterThanOrEqual(3);
  const confirmBorder = (await confirm.evaluate(borderContrast)).border;
  await confirm.focus();
  await expect.poll(async () => (await confirm.evaluate(borderContrast)).border).not.toBe(confirmBorder);

  await page.goto('/');
  const name = page.getByRole('textbox').first();
  await expect(name).toBeVisible();
  await expect.poll(async () => (await name.evaluate(borderContrast)).ratio).toBeGreaterThanOrEqual(3);
});

test('the neutral estimate badges and the Restore button show their outline in dark mode', async ({ page, request }) => {
  const state = {
    title: 'Badge borders',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'est', name: 'Estimated', color: 'blue', estimateEM: 2 },
      { id: 'planned', name: 'Planned', color: 'green' },
      { id: 'gone', name: 'Gone', color: 'red', descoped: true },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'planned' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Badge borders', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));
  const borderContrast = (el: Element) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const lum = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const s = getComputedStyle(el);
    const [hi, lo] = [lum(s.borderTopColor), lum(s.backgroundColor)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  };

  await page.goto(`/${slug}`);
  const estimated = page.getByRole('button', { name: /EM: estimate for Estimated,/ });
  const plannedOnly = page.getByRole('button', { name: /EM: no estimate for Planned,/ });
  const restore = page.getByRole('button', { name: 'Restore Gone' });
  for (const el of [estimated, plannedOnly]) {
    await expect(el).toBeVisible();
    await expect.poll(() => el.evaluate(borderContrast)).toBeGreaterThanOrEqual(3);
    await el.hover();
    await expect.poll(() => el.evaluate(borderContrast)).toBeGreaterThanOrEqual(3);
  }
  if (!(await restore.isVisible())) await page.getByRole('button', { name: /Descoped/ }).first().click();
  await expect(restore).toBeVisible();
  await expect.poll(() => restore.evaluate(borderContrast)).toBeGreaterThanOrEqual(3);
});

for (const dark of [false, true]) {
  test(`the project editor's Planned badge is readable without an estimate in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const state = {
      title: 'Planned badge contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'idle', name: 'Idle', color: 'blue' }, { id: 'busy', name: 'Busy', color: 'green' }],
      iterations: [{ id: 'i1', startDate: '2026-01-05' }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'busy' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Planned badge contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    // No planned work (the zero state), then planned work with no estimate.
    for (const id of ['idle', 'busy']) {
      await page.goto(`/${slug}/p/${id}`);
      const badge = page.locator('span[title="Planned EM across all assignments"]');
      await expect(badge).toBeVisible();
      for (const el of [badge, badge.locator('span', { hasText: 'EM' })]) {
        await expect.poll(async () => (await el.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
      }
    }
  });
}

for (const dark of [false, true]) {
  test(`the Projects panel's estimate badge EM suffix is readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const state = {
      title: 'EM suffix contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [
        { id: 'x', name: 'Exports', color: 'blue', priority: 1 },
        { id: 'y', name: 'Imports', color: 'green', priority: 2, estimateEM: 0.1 },
        { id: 'z', name: 'Search', color: 'red', priority: 3, estimateEM: 2 },
      ],
      iterations: [{ id: 'i1', startDate: '2026-01-05' }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'y' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'EM suffix contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    // No estimate, planned over estimate, and a plain estimate.
    for (const name of ['— EM: no estimate for Exports', /^[\d.]+ \/ 0\.1 EM: estimate for Imports, 0\.1 EM, /, '2 EM: estimate for Search, 2 EM']) {
      const suffix = page.getByRole('button', { name, exact: true }).locator('span', { hasText: 'EM' });
      await expect(suffix).toBeVisible();
      expect(await suffix.evaluate(n => Number(getComputedStyle(n).opacity))).toBe(1);
      await expect.poll(async () => (await suffix.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    }
  });
}

test("the Projects panel's estimate badge stays on one line on a phone", async ({ page, request }) => {
  const state = {
    title: 'EM badge phone',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', priority: 1, estimateEM: 3 }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'x' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'EM badge phone', state } })).json();
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(`/${slug}`);
  const badge = page.getByRole('button', { name: /^0\.5 \/ 3 EM: estimate for Exports/ });
  await expect(badge).toBeVisible();
  const box = await badge.evaluate(n => ({ offset: n.offsetHeight, scroll: n.scrollHeight }));
  expect(box.scroll).toBeLessThanOrEqual(box.offset);
});

test("the Projects panel's estimate badge's accessible name starts with its visible text", async ({ page, request }) => {
  const state = {
    title: 'EM badge names',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'w', name: 'Exports', color: 'blue', priority: 1 },
      { id: 'x', name: 'Imports', color: 'green', priority: 2 },
      { id: 'y', name: 'Search', color: 'red', priority: 3, estimateEM: 0.25 },
      { id: 'z', name: 'Billing', color: 'amber', priority: 4, estimateEM: 2 },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'z' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'EM badge names', state } })).json();
  await page.goto(`/${slug}`);

  // No estimate, planned with no estimate, estimate only, planned / estimate.
  const expected: Array<[string, string]> = [
    ['Exports', '— EM: no estimate for Exports'],
    ['Imports', '0.25 / — EM: no estimate for Imports, 0.25 EM planned'],
    ['Search', '0.25 EM: estimate for Search, 0.25 EM'],
    ['Billing', '0.25 / 2 EM: estimate for Billing, 2 EM, 0.25 EM planned'],
  ];
  for (const [project, name] of expected) {
    const badge = page.locator('tr', { hasText: project }).getByRole('button', { name, exact: true });
    await expect(badge).toBeVisible();
    const visible = (await badge.textContent())!.replace(/\s+/g, ' ').trim();
    expect(name.startsWith(visible), `"${name}" starts with "${visible}"`).toBe(true);
  }
});

test("a 0.25 EM estimate reads 0.25 in the editor's Planned badge and the capacity bar's breakdown", async ({ page, request }) => {
  const state = {
    title: 'Quarter EM',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'x', name: 'Alpha', color: 'blue', priority: 1, estimateEM: 0.25 },
      { id: 'y', name: 'Beta', color: 'green', priority: 2, estimateEM: 2 },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
    quarter: { engineers: 2, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Quarter EM', state } })).json();

  await page.goto(`/${slug}`);
  const bar = page.getByRole('button', { name: /^Estimate:/ });
  await expect(bar).toHaveAccessibleDescription('Alpha: 0.25 EM; Beta: 2 EM');
  await bar.locator('> div').first().hover();
  await expect(page.getByRole('tooltip')).toHaveText(/^Alpha\s*0\.25 EM$/);

  await page.goto(`/${slug}/p/x`);
  const badge = page.getByRole('dialog', { name: 'Alpha' }).getByTitle('0 planned / 0.25 estimated EM', { exact: true });
  await expect(badge).toHaveText(/^0 \/ 0\.25\s*EM$/);
});

for (const dark of [false, true]) {
  test(`descoped drawer rows are readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const state = {
      title: 'Descoped contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [
        { id: 'x', name: 'Exports', color: 'blue', priority: 1 },
        { id: 'y', name: 'Imports', color: 'green', priority: 2, estimateEM: 3, descoped: true },
      ],
      iterations: [{ id: 'i1', startDate: '2026-01-05' }],
      assignments: [],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Descoped contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    await page.locator('[data-descoped-drawer] > button').click();
    const row = page.locator('[data-descoped-drawer] li').filter({ hasText: 'Imports' });
    for (const el of [row.getByText('Imports', { exact: true }), row.getByText('3 EM', { exact: true })]) {
      await expect(el).toBeVisible();
      // Ancestor opacity would fade the text without changing its computed color.
      expect(await el.evaluate(n => {
        let o = 1;
        for (let e: Element | null = n; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
        return o;
      })).toBe(1);
      await expect.poll(async () => (await el.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    }
    // Delete uses the active rows' trash icon, not a bare ×, and Restore explains itself.
    const del = row.getByRole('button', { name: 'Delete Imports' });
    await expect(del).toHaveText('');
    expect(await del.locator('svg path').evaluateAll(ps => ps.map(p => p.getAttribute('d')))).toEqual(
      await page.locator('[data-delete-project]').first().locator('svg path').evaluateAll(ps => ps.map(p => p.getAttribute('d'))),
    );
    await expect(row.getByRole('button', { name: 'Restore Imports' })).toHaveAttribute('title', 'Restore (shows on chart again)');
    if (dark) {
      // The hover border uses the softened dark emerald, not light mode's bright mint.
      const restore = row.getByRole('button', { name: 'Restore Imports' });
      await restore.hover();
      await expect(restore).toHaveCSS('border-top-color', 'rgb(22, 101, 52)');
    }
  });
}

test('iteration collapse chevrons keep full opacity and 3:1 contrast on every header tone, in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const day = (offset: number) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const state = {
    title: 'Chevron contrast',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [-14, 0, 14, 28].map((offset, i) => ({ id: `i${i + 1}`, startDate: day(offset) })),
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Chevron contrast', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '0'));
  await page.goto(`/${slug}`);

  const check = async (name: RegExp, count: number) => {
    const buttons = page.getByRole('button', { name });
    await expect(buttons).toHaveCount(count);
    await page.mouse.move(0, 0);
    for (const button of await buttons.all()) {
      expect(await button.evaluate(n => {
        let o = 1;
        for (let e: Element | null = n; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
        return o;
      })).toBe(1);
      await expect.poll(async () => (await button.evaluate(contrast)).ratio).toBeGreaterThan(3);
    }
  };

  // Past iterations start collapsed, so check the expand chevron too.
  const toggle = /^(Collapse|Expand) iteration \d+$/;
  await check(toggle, 4);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await check(toggle, 4);
  for (const n of [1, 2, 3, 4]) {
    const collapse = page.getByRole('button', { name: `Collapse iteration ${n}`, exact: true });
    if (await collapse.count()) await collapse.click();
  }
  await check(/^Expand iteration \d+$/, 4);
});

for (const dark of [false, true]) {
  test(`a past iteration's header label and the selected Whole project item are readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const monday = new Date();
    monday.setHours(12, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const day = (offset: number) => {
      const d = new Date(monday);
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const state = {
      title: 'Past label contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: 'Exports', color: 'blue', milestones: [{ id: 'm1', name: 'Beta' }] }],
      iterations: [{ id: 'i1', startDate: day(-14) }, { id: 'i2', startDate: day(0) }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i2:0', projectId: 'x' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Past label contrast', state } })).json();
    await page.addInitScript(d => localStorage.setItem('gantt-maker-dark-v1', d ? '1' : '0'), dark);
    await page.goto(`/${slug}`);

    const readable = async (el: import('@playwright/test').Locator) => {
      await expect(el).toBeVisible();
      await expect.poll(async () => (await el.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    };
    await readable(page.locator('th[data-iter-id="i1"]').getByText('Iteration', { exact: true }));

    await page.getByRole('button', { name: /^Pick a milestone for Exports for Ada/ }).click();
    const whole = page.getByRole('menuitemradio', { name: 'Whole project' });
    await expect(whole).toHaveAttribute('aria-checked', 'true');
    await page.mouse.move(0, 0);
    await readable(whole.getByText('Whole project', { exact: true }));
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Weeks as rows' }).click();
    await readable(page.getByText('Iter 1', { exact: true }));
  });
}

for (const dark of [false, true]) {
  test(`the empty capacity bars message and "Untitled project" are readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const state = {
      title: 'Empty bars contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: '', color: 'blue', priority: 1 }],
      iterations: [{ id: 'i1', startDate: '2026-01-05' }],
      assignments: [],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Empty bars contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    const empty = page.getByText('Set up the quarter to see capacity, then estimate projects.').first();
    const untitled = page.locator('span.italic', { hasText: /^Untitled project$/ });
    for (const el of [empty, untitled]) {
      await expect(el).toBeVisible();
      await expect.poll(async () => (await el.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    }
    await expect(page.getByRole('button', { name: /^Estimate:/ })).toHaveAccessibleDescription('Set up the quarter to see capacity, then estimate projects.');
  });
}

test('the empty capacity bars message stays inside its bar on a narrow screen', async ({ page, request }) => {
  const state = {
    title: 'Narrow empty bars',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', priority: 1 }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Narrow empty bars', state } })).json();
  const messages = {
    Estimate: 'Set up the quarter to see capacity, then estimate projects.',
    Actual: 'Nothing planned yet. Click a chart cell above to add a project, or drag one in.',
  };
  for (const dark of [false, true]) {
    for (const width of [375, 768]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto(`/${slug}`);
      await page.evaluate((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
      await page.reload();
      const boxes = [];
      for (const [label, text] of Object.entries(messages)) {
        const bar = page.locator(`[aria-label^="${label}:"]`);
        const message = bar.getByText(text);
        await expect(message).toBeVisible();
        const size = await bar.evaluate(el => ({ client: el.clientHeight, scroll: el.scrollHeight }));
        expect(size.scroll, `${label} bar at ${width}px`).toBeLessThanOrEqual(size.client);
        if (width >= 640) expect(size.client).toBe(36);
        const barBox = (await bar.boundingBox())!;
        const textBox = (await message.boundingBox())!;
        expect(textBox.y).toBeGreaterThanOrEqual(barBox.y);
        expect(textBox.y + textBox.height).toBeLessThanOrEqual(barBox.y + barBox.height);
        await expect(bar).toHaveAccessibleDescription(text);
        boxes.push(barBox);
      }
      expect(boxes[0].y + boxes[0].height).toBeLessThanOrEqual(boxes[1].y);
    }
  }
});

for (const [dark, betaColor] of [[false, '#bfdbfe'], [true, '#bfdbfe'], [false, '#1e40af'], [true, '#1e40af']] as const) {
  test(`over-capacity Estimate bar segments stay readable in ${dark ? 'dark' : 'light'} mode on ${betaColor}`, async ({ page, request }) => {
    const state = {
      title: 'Over capacity contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [
        { id: 'pa', name: 'Alpha', color: '#bfdbfe', estimateEM: 2, priority: 0 },
        { id: 'pb', name: 'Beta', color: betaColor, estimateEM: 9, priority: 1 },
      ],
      iterations: [{ id: 'i1', startDate: '2026-09-14' }],
      assignments: [],
      quarter: { engineers: 2, weeksInQuarter: 12, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Over capacity contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    const bar = page.getByRole('button', { name: /^Estimate:/ });
    await expect(bar).toHaveAccessibleDescription('Alpha: 2 EM; Beta: 9 EM, over capacity');
    const segment = (name: string) => bar.locator('> div', { hasText: name });
    const look = (name: string) => segment(name).evaluate(el => ({ opacity: getComputedStyle(el).opacity, image: getComputedStyle(el).backgroundImage }));
    expect(await look('Alpha')).toEqual({ opacity: '1', image: 'none' });
    const beta = await look('Beta');
    expect(beta.opacity).toBe('1');
    expect(beta.image).not.toBe('none');
    for (const el of [segment('Beta').getByText('Beta', { exact: true }), segment('Beta').getByText('9', { exact: true })]) {
      await expect(el).toBeVisible();
      await expect.poll(async () => (await el.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    }
    // The text must also stay readable over the stripes themselves.
    const onStripe = await segment('Beta').evaluate(el => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const rgba = (c: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        return [r / 255, g / 255, b / 255, a / 255];
      };
      const lum = ([r, g, b]: number[]) => [r, g, b]
        .map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
        .reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
      const style = getComputedStyle(el);
      const stripe = rgba(/rgba?\([^)]*\)/.exec(style.backgroundImage)![0]);
      const base = rgba(style.backgroundColor);
      const striped = base.slice(0, 3).map((c, i) => stripe[i] * stripe[3] + c * (1 - stripe[3]));
      const [hi, lo] = [lum(rgba(style.color)), lum(striped)].sort((a, b) => b - a);
      return (hi + 0.05) / (lo + 0.05);
    });
    expect(onStripe).toBeGreaterThan(4.5);
  });
}

for (const dark of [false, true]) {
  test(`capacity bar segments and Projects table chips match the chart chips in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    // A current iteration, so the chart doesn't collapse it as past.
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    const state = {
      title: 'Bar colors',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [
        { id: 'pr', name: 'Rose', color: '#fecaca', estimateEM: 0.5, priority: 0 },
        { id: 'pb', name: 'Search', color: '#bfdbfe', estimateEM: 0.5, priority: 1 },
      ],
      iterations: [{ id: 'i1', startDate }],
      assignments: [
        { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pr' },
        { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'pb' },
      ],
      // Capacity of 1 EM, so each week of work is a quarter of the Actual bar and draws its name.
      quarter: { engineers: 2, weeksInQuarter: 2, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Bar colors', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    const bg = (el: Element) => getComputedStyle(el).backgroundColor;
    const expected = dark
      ? { Rose: 'rgb(127, 29, 29)', Search: 'rgb(30, 64, 175)' }
      : { Rose: 'rgb(254, 202, 202)', Search: 'rgb(191, 219, 254)' };
    for (const [name, color] of Object.entries(expected)) {
      if (dark) await expect(page.locator('.chip-tint', { hasText: name }).first()).toHaveCSS('background-color', color);
      for (const label of ['Estimate', 'Actual']) {
        const segment = page.getByRole('button', { name: new RegExp(`^${label}:`) }).locator('> div', { hasText: name });
        expect(await segment.evaluate(bg), `${label} ${name}`).toBe(color);
        const text = segment.getByText(name, { exact: true });
        await expect(text).toBeVisible();
        await expect.poll(async () => (await text.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
      }
      const chip = page.locator('button[data-edit-project]', { hasText: name }).locator('span[draggable]');
      expect(await chip.evaluate(bg), `table chip ${name}`).toBe(color);
      expect((await chip.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    }
  });
}

test('chart chips for custom project colors keep readable text in dark mode', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Custom colors',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'pl', name: 'Sky', color: '#93c5fd' },
      { id: 'pd', name: 'Navy', color: '#123456' },
      { id: 'pr', name: 'Rose', color: '#fecaca' },
    ],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pl' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'pd' },
      { id: 'a3', personId: 'p1', weekId: 'i1:1', projectId: 'pr' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Custom colors', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));
  await page.goto(`/${slug}`);
  const colors = { Sky: ['rgb(147, 197, 253)', 'rgb(30, 41, 59)'], Navy: ['rgb(18, 52, 86)', 'rgb(241, 245, 249)'], Rose: ['rgb(127, 29, 29)', 'rgb(241, 245, 249)'] };
  for (const [name, [background, text]] of Object.entries(colors)) {
    const chip = page.locator('.chip-tint', { hasText: name }).first();
    await expect(chip).toHaveCSS('background-color', background);
    await expect(chip).toHaveCSS('color', text);
    expect((await chip.getByText(name, { exact: true }).evaluate(contrast)).ratio, name).toBeGreaterThan(4.5);
  }
});

for (const transposed of [false, true]) {
  test(`the milestone line of a lime chart chip stays readable in dark mode${transposed ? ' (weeks as rows)' : ''}`, async ({ page, request }) => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    const state = {
      title: 'Lime milestone',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: 'Exports', color: '#d9f99d', milestones: [{ id: 'm1', name: 'Beta' }] }],
      iterations: [{ id: 'i1', startDate }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Lime milestone', state } })).json();
    await page.addInitScript((t) => {
      localStorage.setItem('gantt-maker-dark-v1', '1');
      if (t) localStorage.setItem('gantt-maker-transposed-v1', '1');
    }, transposed);
    await page.goto(`/${slug}`);
    const line = page.locator('.chip-tint').getByText('Beta', { exact: true }).first();
    await expect(line).toBeVisible();
    // Blend the text over the chip by its ancestors' opacity, which `contrast` doesn't see.
    const opacity = await line.evaluate(el => {
      let o = 1;
      for (let n: Element | null = el; n && !n.classList.contains('chip-tint'); n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
      return o;
    });
    const { ratio, label } = await line.evaluate(contrast);
    expect(opacity, label).toBe(1);
    expect(ratio, label).toBeGreaterThan(4.5);
  });
}

for (const dark of [false, true]) {
  test(`open-link buttons stay readable on hover in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const state = {
      title: 'Link hover contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{
        id: 'x', name: 'Exports', color: 'blue', url: 'https://example.com/exports',
        milestones: [{ id: 'm1', name: 'Beta', url: 'https://example.com/beta' }],
      }],
      iterations: [{ id: 'i1', startDate: '2026-01-05' }],
      assignments: [],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Link hover contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    const hoverRatio = async (link: Locator) => {
      await link.hover();
      // The color fades in with a transition.
      await expect.poll(async () => (await link.evaluate(contrast)).ratio).toBeGreaterThan(4.5);
    };

    await page.goto(`/${slug}`);
    await hoverRatio(page.getByRole('link', { name: 'Open Exports link' }));

    await page.goto(`/${slug}/p/x`);
    await hoverRatio(page.getByRole('dialog').getByRole('link', { name: 'Open Exports link' }));
    await hoverRatio(page.getByRole('dialog').getByRole('link', { name: 'Open Beta link' }));
  });
}

test('primary violet buttons keep white text in dark mode, also on hover', async ({ page, request }) => {
  const state = {
    title: 'Dark buttons',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', estimateEM: 3 }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Dark buttons', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));
  const luminance = (color: string) => {
    const [r, g, b] = color.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number).map(v => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // Solid buttons report their fill in backgroundColor; gradients in backgroundImage (every stop must pass).
  const minWhiteContrast = (button: import('@playwright/test').Locator) => button
    .evaluate(el => {
      const s = getComputedStyle(el);
      return { text: s.color, bg: s.backgroundColor, image: s.backgroundImage };
    })
    .then(({ text, bg, image }) => {
      expect(text).toBe('rgb(255, 255, 255)');
      const stops = image === 'none' ? [bg] : image.match(/rgba?\([^)]*\)/g)!;
      return Math.min(...stops.map(c => 1.05 / (luminance(c) + 0.05)));
    });
  const expectWhiteOnDark = async (button: import('@playwright/test').Locator) => {
    expect(await minWhiteContrast(button)).toBeGreaterThan(4.5);
    await button.hover();
    await expect.poll(() => minWhiteContrast(button)).toBeGreaterThan(4.5);
  };

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await expectWhiteOnDark(page.getByRole('button', { name: 'Add project', exact: true }).first());

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const quarter = page.getByRole('dialog', { name: 'Quarter setup' });
  await expectWhiteOnDark(quarter.getByRole('button', { name: 'Done', exact: true }));
  await quarter.getByRole('button', { name: 'Done', exact: true }).click();

  await page.goto(`/${slug}/p/x`);
  const chip = page.getByRole('group', { name: 'Estimated EM' }).getByRole('button', { name: '3 EM', exact: true });
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expectWhiteOnDark(chip);

  await page.goto('/');
  await page.getByRole('textbox', { name: 'Create a new plan' }).fill('Dark create');
  await expectWhiteOnDark(page.getByRole('button', { name: 'Create plan' }));
});

for (const dark of [false, true]) {
  test(`the password badge text is readable on hover in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Badge contrast' } })).json();
    const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
    await page.addInitScript(([key, value, on]) => {
      localStorage.setItem(key, value);
      localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0');
    }, [`plan-token:${slug}`, token, dark] as const);
    const luminance = (color: string) => {
      const [r, g, b] = color.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number).map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (badge: import('@playwright/test').Locator) => badge
      .evaluate(el => {
        // Tailwind's light palette computes to oklch(); a canvas pixel gives plain sRGB.
        const ctx = document.createElement('canvas').getContext('2d')!;
        const rgb = (color: string) => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          return `rgb(${ctx.getImageData(0, 0, 1, 1).data.slice(0, 3).join(', ')})`;
        };
        const s = getComputedStyle(el);
        return { text: rgb(s.color), bg: rgb(s.backgroundColor) };
      })
      .then(({ text, bg }) => {
        const [hi, lo] = [luminance(text), luminance(bg)].sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      });

    await page.goto(`/${slug}`);
    const badge = page.getByTitle('Password-protected — click to change or remove');
    await expect(badge).toBeVisible();
    // Without transitions the hovered colors apply at once, so the check can't pass on the resting colors.
    await page.addStyleTag({ content: '* { transition: none !important; }' });
    expect(await contrast(badge)).toBeGreaterThan(4.5);
    const resting = await badge.evaluate(el => getComputedStyle(el).backgroundColor);
    await badge.hover();
    expect(await badge.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(resting);
    expect(await contrast(badge)).toBeGreaterThan(4.5);
  });
}

for (const dark of [false, true]) {
  test(`the danger menu item and Delete project text are readable in ${dark ? 'dark' : 'light'} mode`, async ({ page, request }) => {
    const state = {
      title: 'Danger contrast',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
      iterations: [{ id: 'i1', startDate: '2026-01-05' }],
      // Clear chart is only a danger item while the chart has something to clear.
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Danger contrast', state } })).json();
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);

    await page.goto(`/${slug}`);
    await expect(page.locator('input[value="Ada"]')).toBeVisible();
    await page.getByRole('button', { name: 'More options' }).click();
    const clear = await page.getByRole('button', { name: 'Clear chart' }).evaluate(contrast);
    expect(clear.ratio, clear.label).toBeGreaterThan(4.5);
    await page.keyboard.press('Escape');

    await page.goto(`/${slug}/p/x`);
    const del = await page.getByRole('button', { name: 'Delete project' }).evaluate(contrast);
    expect(del.ratio, del.label).toBeGreaterThan(4.5);
  });
}

test('the URL preview matches the slug the server creates for a padded name', async ({ page, request }) => {
  const name = ` ${'a'.repeat(78)} b `;
  await page.goto('/');
  await page.getByPlaceholder('e.g. Q4 Big Orca Plan').fill(name);
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();
  await expect(page.getByText('URL preview:').locator('span')).toHaveText(`/${slug}`);
  expect((await request.delete(`/api/plans/${slug}`)).status()).toBe(200);
});

test('a long URL preview wraps inside its card on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto('/');
  const name = 'Supercalifragilisticexpialidociousplanningforthewholeengineeringorganizationnextyear';
  await page.getByPlaceholder('e.g. Q4 Big Orca Plan').fill(name);
  const preview = page.getByText('URL preview:').locator('span');
  await expect(preview).toHaveText(`/${name.toLowerCase().slice(0, 80)}`);
  const card = await page.getByText('URL preview:').evaluate(el => el.closest('section')!.getBoundingClientRect().right);
  const right = await preview.evaluate(el => el.getBoundingClientRect().right);
  expect(right).toBeLessThanOrEqual(card);
  const { scrollWidth, clientWidth } = await page.evaluate(() => document.documentElement);
  expect(scrollWidth).toBe(clientWidth);
});

test('a short URL preview stays on one line on desktop', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('e.g. Q4 Big Orca Plan').fill('Q4 Big Orca Plan');
  const preview = page.getByText('URL preview:').locator('span');
  await expect(preview).toHaveText('/q4-big-orca-plan');
  expect(await preview.evaluate(el => el.getClientRects().length)).toBe(1);
});

test('an edit made right before leaving the plan in-app is saved', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Leave' } })).json();

  // The plan renders from HTTP before the socket's hello; edits only send after it.
  const hello = page.waitForEvent('websocket').then(ws =>
    ws.waitForEvent('framereceived', f => String(f.payload).includes('"type":"hello"')),
  );
  await page.goto(`/${slug}`);
  const name = page.locator('input[value="Person 1"]');
  await expect(name).toBeVisible();
  await hello;
  await page.evaluate(() => new Promise(r => setTimeout(r, 0)));

  // Rename, then navigate home well inside the send debounce window.
  await name.evaluate(async (el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, 'Renamed');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 0));
    window.history.pushState(null, '', '/');
    window.dispatchEvent(new Event('app-navigate'));
  });

  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.people[0].name)
    .toBe('Renamed');
});

test('the projects table numbers active projects by position after a descope', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Ranks' } })).json();
  const { state } = await (await request.get(`/api/plans/${slug}`)).json();
  const project = (id: string, name: string, extra: object) => ({ id, name, color: 'blue', driId: null, ...extra });
  const next = {
    ...state,
    projects: [
      project('a', 'Alpha', { priority: 1, descoped: true }),
      project('b', 'Bravo', { priority: 2 }),
      project('c', 'Charlie', {}),
    ],
  };

  await page.goto('/');
  await page.evaluate(
    ({ slug, next }) =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://${location.host}/ws/${slug}`);
        ws.onmessage = e => {
          if (JSON.parse(e.data).type !== 'hello') return;
          ws.send(JSON.stringify({ type: 'update', state: next }));
          ws.close();
          resolve();
        };
        ws.onerror = () => reject(new Error('ws error'));
      }),
    { slug, next },
  );
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.projects.length)
    .toBe(3);

  await page.goto(`/${slug}`);
  await expect(page.locator('tr', { hasText: 'Bravo' }).locator('[data-rank]')).toHaveText('1');
  await expect(page.locator('tr', { hasText: 'Charlie' }).locator('[data-rank]')).toHaveText('2');

  const descoped = page.getByRole('button', { name: /^Descoped/ });
  await expect(descoped).toHaveAttribute('aria-expanded', 'false');
  await descoped.click();
  await expect(descoped).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Restore Alpha', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete Alpha', exact: true })).toBeVisible();

  const bravo = page.locator('tr', { hasText: 'Bravo' });
  await expect(bravo.getByRole('button', { name: 'DRI for Bravo: none', exact: true })).toBeVisible();
  await expect(bravo.getByRole('button', { name: '— EM: no estimate for Bravo', exact: true })).toBeVisible();
  await expect(bravo.getByRole('button', { name: 'Notes for Bravo: none', exact: true })).toBeVisible();
  await expect(bravo.getByRole('button', { name: 'Descope Bravo', exact: true })).toBeVisible();
  await expect(bravo.getByRole('button', { name: 'Delete Bravo', exact: true })).toBeVisible();
});

test('projects table cells open the editor focused on their field', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Cell focus' } })).json();
  const { state } = await (await request.get(`/api/plans/${slug}`)).json();
  const project = (id: string, name: string, extra: object) => ({ id, name, color: 'blue', driId: null, ...extra });
  const next = {
    ...state,
    projects: [
      project('a', 'Alpha', { priority: 1 }),
      project('b', 'Bravo', { priority: 2, estimateEM: 2 }),
      project('c', 'Charlie', { priority: 3, estimateEM: 7.5 }),
    ],
  };

  await page.goto('/');
  await page.evaluate(
    ({ slug, next }) =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://${location.host}/ws/${slug}`);
        ws.onmessage = e => {
          if (JSON.parse(e.data).type !== 'hello') return;
          ws.send(JSON.stringify({ type: 'update', state: next }));
          ws.close();
          resolve();
        };
        ws.onerror = () => reject(new Error('ws error'));
      }),
    { slug, next },
  );
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.projects.length)
    .toBe(3);

  await page.goto(`/${slug}`);
  const dialog = page.getByRole('dialog');
  const opensFocused = async (cell: Locator, field: Locator, key?: boolean) => {
    if (key) {
      await cell.focus();
      await page.keyboard.press('Enter');
    } else {
      await cell.click();
    }
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(cell).toBeFocused();
  };

  const alpha = page.locator('tr', { hasText: 'Alpha' });
  await opensFocused(alpha.getByRole('button', { name: 'DRI for Alpha: none', exact: true }), dialog.getByRole('combobox', { name: 'DRI' }));
  await opensFocused(alpha.getByRole('button', { name: 'DRI for Alpha: none', exact: true }), dialog.getByRole('combobox', { name: 'DRI' }), true);
  await opensFocused(alpha.getByRole('button', { name: 'Notes for Alpha: none', exact: true }), dialog.getByRole('textbox', { name: 'Notes' }), true);
  // No estimate: the first chip.
  await opensFocused(alpha.getByRole('button', { name: /^— EM: no estimate for Alpha/ }), dialog.getByRole('button', { name: '0.5 EM', exact: true }));
  // A chip estimate: that chip.
  const bravo = page.locator('tr', { hasText: 'Bravo' });
  await opensFocused(bravo.getByRole('button', { name: /EM: estimate for Bravo/ }), dialog.getByRole('button', { name: '2 EM', exact: true }), true);
  // A custom estimate: the custom box.
  const charlie = page.locator('tr', { hasText: 'Charlie' });
  await opensFocused(charlie.getByRole('button', { name: /EM: estimate for Charlie/ }), dialog.getByRole('spinbutton', { name: 'Custom estimate in EM' }));
  // The name still focuses Name.
  await opensFocused(charlie.getByRole('button', { name: 'Charlie', exact: true }), dialog.locator('input[placeholder="Untitled project"]'));
});

test('the project editor opens with its header in view on a phone, even with milestones', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = {
    title: 'Phone editor',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{
      id: 'x', name: 'Exports', color: 'blue', priority: 1, driId: null,
      milestones: Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, name: `M${i + 1}` })),
    }],
    iterations: [],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone editor', state } })).json();
  await page.goto(`/${slug}`);

  const dialog = page.getByRole('dialog');
  const row = page.locator('tr', { hasText: 'Exports' });
  const opensAtTop = async (cell: Locator, field: Locator) => {
    await cell.click();
    await expect(field).toBeFocused();
    // Let the pop-in animation finish.
    await dialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    expect(await dialog.evaluate(el => el.scrollHeight > innerHeight)).toBe(true);
    // The overlay's py-12 padding: not scrolled past the header.
    expect(Math.round((await dialog.boundingBox())!.y)).toBe(48);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  };
  await opensAtTop(row.getByRole('button', { name: 'Exports', exact: true }), dialog.locator('input[placeholder="Untitled project"]'));
  await opensAtTop(row.getByRole('button', { name: 'DRI for Exports: none', exact: true }), dialog.getByRole('combobox', { name: 'DRI' }));
  await opensAtTop(row.getByRole('button', { name: /^— EM: no estimate for Exports/ }), dialog.getByRole('button', { name: '0.5 EM', exact: true }));

  // A field below the fold is still scrolled into view once the editor has opened.
  await row.getByRole('button', { name: 'Notes for Exports: none', exact: true }).click();
  const notes = dialog.getByRole('textbox', { name: 'Notes' });
  await expect(notes).toBeFocused();
  await expect(notes).toBeInViewport({ ratio: 1 });
});

test('restoring or deleting a descoped project keeps keyboard focus', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Descoped focus' } })).json();
  const { state } = await (await request.get(`/api/plans/${slug}`)).json();
  const project = (id: string, name: string, extra: object) => ({ id, name, color: 'blue', driId: null, ...extra });
  const next = {
    ...state,
    projects: [
      project('a', 'Alpha', { descoped: true }),
      project('b', 'Bravo', { descoped: true }),
      project('c', 'Charlie', { descoped: true }),
      project('d', 'Delta', { priority: 1 }),
    ],
  };

  await page.goto('/');
  await page.evaluate(
    ({ slug, next }) =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://${location.host}/ws/${slug}`);
        ws.onmessage = e => {
          if (JSON.parse(e.data).type !== 'hello') return;
          ws.send(JSON.stringify({ type: 'update', state: next }));
          ws.close();
          resolve();
        };
        ws.onerror = () => reject(new Error('ws error'));
      }),
    { slug, next },
  );
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.projects.length)
    .toBe(4);

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: /^Descoped/ }).click();

  await page.getByRole('button', { name: 'Restore Alpha', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Restore Bravo', exact: true })).toBeFocused();

  await page.getByRole('button', { name: 'Delete Charlie', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Delete Bravo', exact: true })).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-descoped-drawer]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Descope Bravo', exact: true })).toBeFocused();

  await page.getByRole('button', { name: 'Descope Bravo', exact: true }).click();
  await page.getByRole('button', { name: /^Descoped/ }).click();
  await page.getByRole('button', { name: 'Delete Bravo', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-descoped-drawer]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add project', exact: true })).toBeFocused();
});

test('a descoped project opens the project editor from the Descoped drawer', async ({ page, request }) => {
  const state = {
    title: 'Descoped edit',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'x', name: 'Exports', color: 'blue', priority: 1 },
      { id: 'y', name: 'Imports', color: 'green', priority: 2, estimateEM: 3, descoped: true },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Descoped edit', state } })).json();

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: /^Descoped/ }).click();
  const name = page.getByRole('button', { name: 'Imports, descoped', exact: true });
  await expect(name).toHaveAttribute('title', 'Imports — 3 EM');

  await name.click();
  await expect(page).toHaveURL(new RegExp(`/${slug}/p/y$`));
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('Imports');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  await expect(name).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/${slug}/p/y$`));
  await page.keyboard.press('Escape');
  await expect(name).toBeFocused();
  await page.keyboard.press(' ');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(name).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Restore Imports', exact: true })).toBeFocused();
});

test('restoring a descoped project shows an undo toast', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Restore toast' } })).json();
  const { state } = await (await request.get(`/api/plans/${slug}`)).json();
  const project = (id: string, name: string, extra: object) => ({ id, name, color: 'blue', driId: null, ...extra });
  const next = {
    ...state,
    projects: [
      project('a', 'Alpha', { descoped: true, estimateEM: 2 }),
      project('b', '', { descoped: true }),
      project('c', 'Charlie', { priority: 1 }),
    ],
  };
  await page.goto('/');
  await page.evaluate(
    ({ slug, next }) =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://${location.host}/ws/${slug}`);
        ws.onmessage = e => {
          if (JSON.parse(e.data).type !== 'hello') return;
          ws.send(JSON.stringify({ type: 'update', state: next }));
          ws.close();
          resolve();
        };
        ws.onerror = () => reject(new Error('ws error'));
      }),
    { slug, next },
  );
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.projects.length)
    .toBe(3);

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: /^Descoped/ }).click();
  await page.getByRole('button', { name: 'Restore Alpha', exact: true }).click();
  const toast = page.getByTestId('undo-toast');
  await expect(toast).toContainText('Restored Alpha');
  await expect(page.getByTestId('notice-status')).toHaveText('Restored Alpha. Undo available.');
  await expect(page.getByRole('button', { name: 'Descope Alpha', exact: true })).toBeVisible();

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Restore Alpha', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Descope Alpha', exact: true })).toHaveCount(0);
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.projects.find((p: { id: string }) => p.id === 'a').descoped)
    .toBe(true);

  await page.getByRole('button', { name: 'Restore Untitled project', exact: true }).click();
  await expect(toast).toContainText('Restored Untitled project');
});

test('projects reorder by priority with the arrow keys on their handle', async ({ page, request, browser }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Keyboard priority' } })).json();
  const { state } = await (await request.get(`/api/plans/${slug}`)).json();
  const project = (id: string, name: string, priority: number) => ({ id, name, color: 'blue', driId: null, priority });
  const next = { ...state, projects: [project('a', 'Alpha', 1), project('b', 'Bravo', 2), project('c', 'Charlie', 3)] };

  await page.goto('/');
  await page.evaluate(
    ({ slug, next }) =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(`ws://${location.host}/ws/${slug}`);
        ws.onmessage = e => {
          if (JSON.parse(e.data).type !== 'hello') return;
          ws.send(JSON.stringify({ type: 'update', state: next }));
          ws.close();
          resolve();
        };
        ws.onerror = () => reject(new Error('ws error'));
      }),
    { slug, next },
  );
  await expect
    .poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.projects.length)
    .toBe(3);

  await page.goto(`/${slug}`);
  const rank = (name: string) => page.locator('tr', { hasText: name }).locator('[data-rank]');
  const handle = page
    .locator('tr', { hasText: 'Alpha' })
    .getByRole('button', { name: 'Reorder Alpha (drag or use arrow keys)' });
  await page.mouse.move(0, 0);
  await expect(handle).toHaveCSS('opacity', '0');
  const box = await handle.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(24);
  expect(box!.height).toBeGreaterThanOrEqual(24);

  const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 768 } });
  const touchPage = await touch.newPage();
  await touchPage.goto(new URL(`/${slug}`, page.url()).toString());
  for (const name of ['Alpha', 'Bravo', 'Charlie']) {
    await expect(touchPage.getByRole('button', { name: `Reorder ${name} (drag or use arrow keys)` })).toHaveCSS('opacity', '1');
  }
  await touch.close();
  await handle.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(handle).toBeFocused();
  await expect(handle).toHaveCSS('opacity', '1');

  await page.keyboard.press('ArrowUp');
  await expect(rank('Alpha')).toHaveText('1');
  await page.keyboard.press('ArrowDown');
  await expect(rank('Alpha')).toHaveText('2');
  await expect(rank('Bravo')).toHaveText('1');
  await expect(page.getByRole('status').filter({ hasText: 'moved to' })).toHaveText('Alpha moved to 2 of 3');
  await expect(handle).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(rank('Alpha')).toHaveText('3');
  await expect(handle).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(rank('Alpha')).toHaveText('3');
  await expect(rank('Charlie')).toHaveText('2');
});

test('the overflow menu exposes its open state and Escape returns focus to it', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Overflow' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const trigger = page.getByRole('button', { name: 'More options' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: 'Download release calendar (.ics)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download allocation (.csv)' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(trigger).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

test('the overflow menu shows every label whole, and a cut one in its tooltip', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Overflow labels' } })).json();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  const ics = page.getByRole('button', { name: 'Download release calendar (.ics)' });
  await expect(ics).toHaveAttribute('title', 'Download project and milestone ship dates as calendar events');
  const cut = await page.locator('[data-menu-label]').evaluateAll(spans => spans.filter(s => s.scrollWidth > s.clientWidth).length);
  expect(cut).toBe(0);

  await page.keyboard.press('Escape');
  await page.addStyleTag({ content: '[data-menu-label] { font-size: 20px; }' });
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(ics).toHaveAttribute('title', 'Download release calendar (.ics)\nDownload project and milestone ship dates as calendar events');
});

test('the overflow menu closes when keyboard focus leaves it', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Overflow focus' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const trigger = page.getByRole('button', { name: 'More options' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const last = page.getByRole('button', { name: 'Clear chart' });
  const items = await page.locator('div.anim-pop-in', { has: last }).getByRole('button').count();
  for (let i = 0; i < items; i++) await page.keyboard.press('Tab');
  await expect(last).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(last).toBeHidden();
  await expect(trigger).not.toBeFocused();
  await expect(page.locator(':focus')).toHaveCount(1);
});

test('the release calendar says so instead of downloading when nothing has a ship date', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'No releases' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  let message = '';
  page.once('dialog', dialog => { message = dialog.message(); void dialog.accept(); });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Download release calendar (.ics)' }).click();
  await expect.poll(() => message).toContain('No project or milestone has a ship date yet');
  expect(downloaded).toBe(false);
});

test('a plan name left blank goes back to its name without an undo step', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Q1 plan' } })).json();
  const titleOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.title;

  await page.goto(`/${slug}`);
  const name = page.getByRole('textbox', { name: 'Plan name' });
  await expect(name).toHaveValue('Q1 plan');
  await expect(page).toHaveTitle('Q1 plan — Orcanize');

  await name.fill('   ');
  await expect(page).toHaveTitle('Untitled plan — Orcanize');
  await name.fill('');
  await expect(name).toHaveAttribute('placeholder', 'Plan name');
  await name.press('Tab');
  await expect(name).toHaveValue('Q1 plan');
  await expect(page).toHaveTitle('Q1 plan — Orcanize');
  await expect.poll(titleOf).toBe('Q1 plan');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();

  await name.fill('Q2 plan');
  await name.press('Tab');
  await expect.poll(titleOf).toBe('Q2 plan');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(name).toHaveValue('Q1 plan');
  await expect.poll(titleOf).toBe('Q1 plan');

  const plansLink = page.getByRole('link', { name: '← Plans' });
  await expect(plansLink).toHaveAttribute('href', '/');
  const [plansTab] = await Promise.all([
    page.context().waitForEvent('page'),
    plansLink.click({ modifiers: ['ControlOrMeta'] }),
  ]);
  await expect(plansTab).toHaveURL(/\/$/);
  await plansTab.close();
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  await expect(name).toHaveValue('Q1 plan');

  await plansLink.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page).toHaveTitle('Orcanize');
});

test('clear chart on an empty chart does nothing', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Empty clear' } })).json();
  const titleOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.title;

  await page.goto(`/${slug}`);
  const name = page.getByRole('textbox', { name: 'Plan name' });
  await expect(name).toHaveValue('Empty clear');
  await name.fill('Renamed');
  await name.press('Tab');
  await expect.poll(titleOf).toBe('Renamed');
  const undo = page.getByRole('button', { name: 'Undo' });
  const redo = page.getByRole('button', { name: 'Redo' });
  await undo.click();
  await expect(name).toHaveValue('Empty clear');
  await expect(redo).toBeEnabled();
  await expect(undo).toBeDisabled();

  await page.getByRole('button', { name: 'More options' }).click();
  const clear = page.getByRole('button', { name: 'Clear chart' });
  await expect(clear).toHaveAttribute('aria-disabled', 'true');
  await expect(clear).toHaveAttribute('title', 'The chart is already empty');
  await clear.click({ force: true });
  await expect(clear).toBeVisible();
  await expect(page.getByTestId('undo-toast')).toHaveCount(0);
  await expect(page.getByTestId('notice-status')).toHaveText('');
  await expect(redo).toBeEnabled();
  await expect(undo).toBeDisabled();
});

test('clear chart removes every assignment and offers undo', async ({ page, request }) => {
  const state = {
    title: 'Clear',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Clear', state } })).json();
  const assignmentsOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments.length;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  const clear = page.getByRole('button', { name: 'Clear chart' });
  await expect(clear).not.toHaveAttribute('aria-disabled', 'true');
  await expect(clear).toHaveAttribute('title', 'Remove all assignments');
  await clear.click();
  await expect(page.getByTestId('undo-toast')).toContainText('Cleared chart');
  await expect.poll(assignmentsOf).toBe(0);

  await page.getByRole('button', { name: 'More options' }).click();
  await expect(clear).toHaveAttribute('aria-disabled', 'true');
});

test('Done in quarter setup saves the shown defaults as one undo step', async ({ page, request }) => {
  const state = {
    title: 'Accept defaults',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Alpha', color: 'blue', priority: 1 }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Accept defaults', state } })).json();
  const quarterOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await expect(page.getByText('Set up the quarter to see capacity, then estimate projects.').first()).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  await expect(dialog.getByText('Defaults', { exact: true })).toBeVisible();
  await expect(dialog.getByText('16.25', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Not saved yet — Done saves it')).toBeVisible();

  // Closing with × keeps the defaults unsaved.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await quarterOf())?.engineers).toBe(5);
  expect(await quarterOf()).toMatchObject({ weeksInQuarter: 13, firstResponderWeeks: 0, buffers: [] });

  await page.reload();
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await expect(page.getByText('Set up the quarter to see capacity, then estimate projects.')).toHaveCount(0);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  await expect(dialog.getByText('Defaults', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('Not saved yet — Done saves it')).toHaveCount(0);
  await expect(dialog.getByText('16.25', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
});

test('Done in quarter setup can be undone', async ({ page, request }) => {
  const state = {
    title: 'Undo defaults',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Alpha', color: 'blue', priority: 1 }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Undo defaults', state } })).json();
  const quarterOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  await page.getByRole('dialog', { name: 'Quarter setup' }).getByRole('button', { name: 'Done', exact: true }).click();
  await expect.poll(async () => (await quarterOf())?.engineers).toBe(5);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(quarterOf).toBeUndefined();
  await expect(page.getByText('Set up the quarter to see capacity, then estimate projects.').first()).toBeVisible();
});

test('quarter setup notes add one undo step per edit, not per keystroke', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Undo notes' } })).json();
  const quarterOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });

  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await expect.poll(async () => (await quarterOf())?.buffers?.length ?? 0).toBe(1);
  await dialog.getByPlaceholder('e.g. SE1 backfill').pressSequentially('hello world');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect.poll(async () => (await quarterOf())?.engineersNote).toBe('hello world');

  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect.poll(async () => (await quarterOf())?.engineersNote ?? '').toBe('');
  expect((await quarterOf()).buffers).toHaveLength(1);

  await undo.click();
  await expect.poll(async () => (await quarterOf())?.buffers?.length ?? 0).toBe(0);
});

test('quarter setup keeps each buffer\'s "%" on the same line as its input', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Buffer percent' } })).json();

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${slug}`);
    await expect(page.locator('input[value="Person 1"]')).toBeVisible();
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
    const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
    if (width === 1280) await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();

    const input = dialog.getByRole('spinbutton', { name: /^Percent for / });
    const sign = input.locator('xpath=following-sibling::span[1]');
    const box = (await input.boundingBox())!;
    const signBox = (await sign.boundingBox())!;
    expect(signBox.y, `at ${width}px`).toBeLessThan(box.y + box.height);
    expect(signBox.x, `at ${width}px`).toBeGreaterThanOrEqual(box.x + box.width);
    for (const value of ['12.5', '100', '33.33']) {
      await input.fill(value);
      await input.blur();
      const { client, scroll } = await input.evaluate(el => ({ client: el.clientWidth, scroll: el.scrollWidth }));
      expect(scroll, `${value} at ${width}px`).toBeLessThanOrEqual(client);
    }
    const fitted = (await input.boundingBox())!;
    const fittedSign = (await sign.boundingBox())!;
    expect(fittedSign.y, `at ${width}px`).toBeLessThan(fitted.y + fitted.height);
    expect(fittedSign.x + fittedSign.width, `at ${width}px`).toBeLessThanOrEqual((await dialog.boundingBox())!.x + (await dialog.boundingBox())!.width);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter?.buffers?.length ?? 0).toBe(1);
  }
});

test('Ctrl+Shift+Z redoes and uppercase Ctrl+Z undoes', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Redo shortcut' } })).json();
  const buffersOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter?.buffers?.length ?? 0;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect.poll(buffersOf).toBe(1);

  await page.keyboard.press('Control+KeyZ');
  await expect.poll(buffersOf).toBe(0);
  await page.keyboard.press('Control+Shift+KeyZ');
  await expect.poll(buffersOf).toBe(1);

  // Caps Lock: Ctrl+Z reports an uppercase key without Shift.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', code: 'KeyZ', ctrlKey: true, bubbles: true }));
  });
  await expect.poll(buffersOf).toBe(0);
  await page.keyboard.press('Control+KeyY');
  await expect.poll(buffersOf).toBe(1);
});

test('undo and redo shortcuts work on a non-Latin keyboard layout', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Cyrillic shortcut' } })).json();
  const buffersOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter?.buffers?.length ?? 0;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect.poll(buffersOf).toBe(1);

  const press = (key: string, code: string) => page.evaluate(([key, code]) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey: true, bubbles: true }));
  }, [key, code]);
  // Russian layout: the Z key reports 'я', the Y key 'н'.
  await press('я', 'KeyZ');
  await expect.poll(buffersOf).toBe(0);
  await press('н', 'KeyY');
  await expect.poll(buffersOf).toBe(1);
});

test('undo shortcut works while the Show what fits checkbox has focus', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Checkbox undo' } })).json();
  const buffersOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter?.buffers?.length ?? 0;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect.poll(buffersOf).toBe(1);

  const fits = page.getByRole('checkbox', { name: 'Show what fits' });
  await fits.click();
  await expect(fits).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(buffersOf).toBe(0);
});

test('quarter setup number fields add one undo step per edit, not per keystroke', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Undo numbers' } })).json();
  const quarterOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });

  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await expect.poll(async () => (await quarterOf())?.buffers?.length ?? 0).toBe(1);
  const before = await quarterOf();

  const engineers = dialog.getByRole('spinbutton', { name: 'Engineers', exact: true });
  await engineers.selectText();
  await engineers.pressSequentially('12');
  await expect.poll(async () => (await quarterOf()).engineers).toBe(12);
  const pct = dialog.getByRole('spinbutton', { name: 'Percent for Buffer', exact: true });
  await pct.selectText();
  await pct.pressSequentially('15');
  await expect.poll(async () => (await quarterOf()).buffers[0].pct).toBe(15);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect.poll(async () => (await quarterOf()).buffers[0].pct).toBe(before.buffers[0].pct);
  expect((await quarterOf()).engineers).toBe(12);

  await undo.click();
  await expect.poll(async () => (await quarterOf()).engineers).toBe(before.engineers);
  expect((await quarterOf()).buffers).toHaveLength(1);
});

test('a quarter setup buffer percent can sit empty mid-edit without saving', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Buffer pct' } })).json();
  const quarterOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });

  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await expect.poll(async () => (await quarterOf())?.buffers?.length ?? 0).toBe(1);
  const start = (await quarterOf()).buffers[0].pct;
  const pct = dialog.getByRole('spinbutton', { name: 'Percent for Buffer', exact: true });
  await expect(pct).toHaveValue(String(start));

  await pct.click();
  await pct.press('End');
  for (const _ of String(start)) await pct.press('Backspace');
  await expect(pct).toHaveValue('');
  await pct.pressSequentially('12');
  await expect(pct).toHaveValue('12');
  await expect.poll(async () => (await quarterOf()).buffers[0].pct).toBe(12);

  await pct.fill('');
  await expect(pct).toHaveValue('');
  expect((await quarterOf()).buffers[0].pct).toBe(12);
  await pct.blur();
  await expect(pct).toHaveValue('0');
  await expect.poll(async () => (await quarterOf()).buffers[0].pct).toBe(0);
});

test('quarter setup number fields left with malformed text put the saved value back', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Bad numbers' } })).json();
  const quarterOf = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.quarter;

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });

  const engineers = dialog.getByRole('spinbutton', { name: 'Engineers', exact: true });
  await engineers.selectText();
  await engineers.pressSequentially('7');
  await engineers.press('Tab');
  await expect.poll(async () => (await quarterOf())?.engineers).toBe(7);

  await engineers.selectText();
  await engineers.pressSequentially('6e');
  expect(await engineers.evaluate((el: HTMLInputElement) => el.validity.badInput)).toBe(true);
  await engineers.press('Tab');
  // "6" was a valid keystroke and saved; the malformed "6e" must not save 0.
  await expect(engineers).toHaveValue('6');
  await expect.poll(async () => (await quarterOf()).engineers).toBe(6);

  await engineers.selectText();
  await engineers.pressSequentially('-');
  expect(await engineers.evaluate((el: HTMLInputElement) => el.validity.badInput)).toBe(true);
  await engineers.press('Tab');
  await expect(engineers).toHaveValue('6');
  await page.waitForTimeout(300);
  expect((await quarterOf()).engineers).toBe(6);

  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await expect.poll(async () => (await quarterOf())?.buffers?.length ?? 0).toBe(1);
  const pct = dialog.getByRole('spinbutton', { name: 'Percent for Buffer', exact: true });
  await pct.selectText();
  await pct.pressSequentially('15');
  await expect.poll(async () => (await quarterOf()).buffers[0].pct).toBe(15);
  await pct.selectText();
  await pct.pressSequentially('e');
  await pct.blur();
  await expect(pct).toHaveValue('15');
  await page.waitForTimeout(300);
  expect((await quarterOf()).buffers[0].pct).toBe(15);
});

test('typing an iteration start date applies it once, on Enter or blur, in both orientations', async ({ page, request }) => {
  const original = ['2026-12-07', '2026-12-21', '2027-01-04'];
  const state = {
    title: 'Typed dates',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: original.map((startDate, i) => ({ id: `i${i}`, startDate })),
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Typed dates', state } })).json();
  const starts = async () =>
    (await (await request.get(`/api/plans/${slug}`)).json()).state.iterations.map((i: { startDate: string }) => i.startDate);

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  const undo = page.getByRole('button', { name: 'Undo' });

  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const field = page.getByLabel('Iteration 2 start date', { exact: true });
    await field.focus();
    await page.keyboard.type('03022027');
    await page.waitForTimeout(300);
    expect(await starts()).toEqual(original);
    if (transposed) await field.blur();
    else await page.keyboard.press('Enter');
    await expect.poll(starts).toEqual(['2027-02-15', '2027-03-01', '2027-03-15']);

    await undo.click();
    await expect.poll(starts).toEqual(original);
    await expect(undo).toBeDisabled();

    await field.fill('2027-01-20');
    await expect.poll(starts).toEqual(['2027-01-04', '2027-01-18', '2027-02-01']);
    await undo.click();
    await expect.poll(starts).toEqual(original);

    // Type, then open the picker (pointer in one orientation, Alt+ArrowDown in the other) and pick.
    await field.focus();
    await page.keyboard.press('ArrowUp');
    if (transposed) await page.keyboard.press('Alt+ArrowDown');
    else await field.dispatchEvent('pointerdown');
    await field.fill('2027-01-20');
    await expect(field).toBeFocused();
    await expect.poll(starts).toEqual(['2027-01-04', '2027-01-18', '2027-02-01']);
    await undo.click();
    await expect.poll(starts).toEqual(original);
    await expect(undo).toBeDisabled();
  }
});

test('a tabbed-to iteration start date shows a focus ring in both orientations, expanded and collapsed', async ({ page, request }) => {
  const state = {
    title: 'Date focus',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [
      { id: 'i0', startDate: '2026-12-07' },
      { id: 'i1', startDate: '2026-12-21' },
    ],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Date focus', state } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();

  const field = page.getByLabel('Iteration 1 start date', { exact: true });
  const hasRing = () => field.evaluate(el => getComputedStyle(el.closest('label')!).boxShadow.includes('0px 0px 0px 2px'));
  const tabFrom = async (name: string) => {
    await page.getByRole('button', { name, exact: true }).first().focus();
    await page.keyboard.press('Tab');
    await expect(field).toBeFocused();
  };

  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await tabFrom('Collapse iteration 1');
    await expect.poll(hasRing).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expect.poll(hasRing).toBe(false);

    await page.getByRole('button', { name: 'Collapse iteration 1', exact: true }).first().click();
    await tabFrom('Expand iteration 1');
    await expect.poll(hasRing).toBe(true);
    await page.getByRole('button', { name: 'Expand iteration 1', exact: true }).first().click();
  }
});

test('picking a start date in the same week records no undo step', async ({ page, request }) => {
  const original = ['2026-12-07', '2026-12-21'];
  const state = {
    title: 'Same week',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: original.map((startDate, i) => ({ id: `i${i}`, startDate })),
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Same week', state } })).json();
  const starts = async () =>
    (await (await request.get(`/api/plans/${slug}`)).json()).state.iterations.map((i: { startDate: string }) => i.startDate);

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  const undo = page.getByRole('button', { name: 'Undo' });
  const field = page.getByLabel('Iteration 2 start date', { exact: true });

  await field.fill('2026-12-23');
  await page.waitForTimeout(300);
  await expect(undo).toBeDisabled();
  expect(await starts()).toEqual(original);

  await field.fill('2026-12-30');
  await expect.poll(starts).toEqual(['2026-12-14', '2026-12-28']);
  await undo.click();
  await expect.poll(starts).toEqual(original);
  await expect(undo).toBeDisabled();
});

test('unsafe project and milestone links never become hrefs or opened URLs', async ({ page, request }) => {
  const state = {
    title: 'Links',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'bad', name: 'Badlink', color: 'blue', driId: null, url: 'javascript:alert(1)' },
      { id: 'good', name: 'Goodlink', color: 'green', driId: null, url: 'https://example.com/good' },
      {
        id: 'ms', name: 'Milestoned', color: 'amber', driId: null, url: 'https://example.com/project',
        milestones: [{ id: 'm1', name: 'Beta', url: 'javascript:alert(2)' }],
      },
    ],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'bad' },
      { id: 'a2', personId: 'p1', weekId: 'i1:0', projectId: 'good' },
      { id: 'a3', personId: 'p1', weekId: 'i1:1', projectId: 'ms', milestoneId: 'm1' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Links', state } })).json();

  await page.addInitScript(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await page.clock.setFixedTime(new Date('2026-09-15T12:00:00'));
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();

  const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened.splice(0));
  const clickChips = async () => {
    await page.getByTitle(/^Badlink(?! — click to edit)/).click();
    expect(await opened()).toEqual([]);
    await page.getByTitle(/^Goodlink(?! — click to edit)/).click();
    expect(await opened()).toEqual(['https://example.com/good']);
    await page.getByTitle(/^Milestoned · /).click();
    expect(await opened()).toEqual(['https://example.com/project']);
  };

  await expect(page.locator('a[href="https://example.com/good"]').first()).toBeAttached();
  await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0);
  await clickChips();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0);
  await clickChips();

  await page.getByRole('button', { name: 'Badlink', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('a[href]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Milestoned', exact: true }).click();
  await expect(page.getByRole('dialog').locator('a[href="https://example.com/project"]')).toHaveCount(1);
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'URL', exact: true })).toHaveValue('https://example.com/project');
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Open Milestoned link', exact: true })).toBeVisible();
  await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0);
});

test('a first responder weeks mismatch keeps the field name and a separate sync button', async ({ page, request }) => {
  const state = {
    title: 'FR',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: '__fr__' }],
    quarter: { engineers: 1, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'FR', state } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  const frWeeks = dialog.getByRole('spinbutton', { name: 'First responder weeks', exact: true });
  await expect(frWeeks).toHaveValue('0');
  await expect(frWeeks).toHaveAccessibleDescription('1 marked in plan — click to sync');
  await dialog.getByRole('button', { name: '1 marked in plan — click to sync' }).focus();
  await page.keyboard.press('Enter');
  await expect(frWeeks).toHaveValue('1');
  // The hint is no longer a button, so focus moves to the field it describes.
  await expect(frWeeks).toBeFocused();
  await expect(frWeeks).toHaveAccessibleDescription('1 marked in plan');
});

test('Install defaults moves focus to the first new buffer', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Install defaults' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  const install = dialog.getByRole('button', { name: 'Install defaults', exact: true });
  await install.focus();
  await page.keyboard.press('Enter');
  await expect(install).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: 'Label for buffer 1', exact: true })).toBeFocused();
});

test('Add buffer moves focus to the new buffer label with its text selected', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Add buffer' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  await dialog.getByRole('button', { name: 'Install defaults', exact: true }).click();
  const count = await dialog.getByRole('textbox', { name: /^Label for buffer \d+$/ }).count();

  const add = dialog.getByRole('button', { name: 'Add buffer', exact: true });
  await add.focus();
  await page.keyboard.press('Enter');
  const added = dialog.getByRole('textbox', { name: `Label for buffer ${count + 1}`, exact: true });
  await expect(added).toBeFocused();
  await page.keyboard.type('Hiring');
  await expect(added).toHaveValue('Hiring');

  await add.click();
  const clicked = dialog.getByRole('textbox', { name: `Label for buffer ${count + 2}`, exact: true });
  await expect(clicked).toBeFocused();
  await page.keyboard.type('Travel');
  await expect(clicked).toHaveValue('Travel');
});

test('Show what fits tints over-capacity project rows instead of fading their text', async ({ page, request }) => {
  const state = {
    title: 'Fits',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'pa', name: 'Alpha', color: '#bfdbfe', estimateEM: 0.5, priority: 0 },
      { id: 'pb', name: 'Beta', color: '#bbf7d0', estimateEM: 1, priority: 1 },
      { id: 'pc', name: 'Gamma', color: '#fde68a', estimateEM: 1, priority: 2 },
    ],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
    quarter: { engineers: 1, weeksInQuarter: 4, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Fits', state } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  const fits = page.getByRole('checkbox', { name: 'Show what fits' });
  if (!(await fits.isChecked())) await fits.check();
  const row = (name: string) => page.locator('tr', { has: page.getByRole('button', { name: `Reorder ${name} (drag or use arrow keys)` }) });
  const look = (name: string) => row(name).evaluate(el => ({ opacity: getComputedStyle(el).opacity, bg: getComputedStyle(el).backgroundColor }));
  const clear = 'rgba(0, 0, 0, 0)';

  await expect(page.getByText('Over capacity', { exact: true })).toBeVisible();
  expect(await look('Alpha')).toEqual({ opacity: '1', bg: clear });
  for (const name of ['Beta', 'Gamma']) {
    const { opacity, bg } = await look(name);
    expect(opacity).toBe('1');
    expect(bg).not.toBe(clear);
  }

  await fits.uncheck();
  for (const name of ['Alpha', 'Beta', 'Gamma']) await expect.poll(() => look(name)).toEqual({ opacity: '1', bg: clear });
});

test('the password dialog is a modal that traps focus and returns it on close', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Locked' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const menu = page.getByRole('button', { name: 'More options' });
  await menu.click();
  await page.getByRole('button', { name: 'Set password' }).click();

  const dialog = page.getByRole('dialog', { name: 'Set a password' });
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.getByLabel('New password', { exact: true })).toBeFocused();
  await expect(dialog.getByLabel('New password', { exact: true })).toHaveAttribute('autocomplete', 'new-password');
  await expect(dialog.getByLabel('Confirm new password', { exact: true })).toHaveAttribute('autocomplete', 'new-password');
  // ARIA doesn't allow role="dialog" on a <form>; the form sits inside the dialog.
  expect(await dialog.evaluate(el => el.tagName)).toBe('DIV');
  await dialog.getByLabel('New password', { exact: true }).fill('abcd');
  await dialog.getByLabel('Confirm new password', { exact: true }).fill('abce');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Passwords do not match.');

  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test('setting, changing and removing a password confirms it, while Cancel does not', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Confirm password' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  const status = page.getByTestId('password-saved-status');
  const pill = page.getByTestId('password-saved');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Set password' }).click();
  const set = page.getByRole('dialog', { name: 'Set a password' });
  await expect(set).toHaveAccessibleDescription(/Anyone visiting this plan will need the password.*There is no recovery if forgotten/);
  await set.getByLabel('New password', { exact: true }).fill('hunter2');
  await set.getByLabel('Confirm new password', { exact: true }).fill('hunter2');
  await set.getByRole('button', { name: 'Set password' }).click();
  await expect(status).toHaveText('Password set');
  await expect(pill).toHaveText('Password set');
  await expect(pill).toHaveCount(0);
  await expect(status).toHaveText('');

  const locked = page.getByTitle('Password-protected — click to change or remove');
  await locked.click();
  const change = page.getByRole('dialog', { name: 'Change password' });
  await expect(change).not.toHaveAttribute('aria-describedby');
  await change.getByRole('button', { name: 'Cancel' }).click();
  await expect(change).toHaveCount(0);
  await expect(pill).toHaveCount(0);
  await expect(status).toHaveText('');

  await locked.click();
  await change.getByLabel('Current password', { exact: true }).fill('hunter2');
  await change.getByLabel('New password', { exact: true }).fill('hunter3');
  await change.getByLabel('Confirm new password', { exact: true }).fill('hunter3');
  await change.getByRole('button', { name: 'Change password' }).click();
  await expect(status).toHaveText('Password changed');
  await expect(pill).toHaveText('Password changed');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Remove password' }).click();
  const remove = page.getByRole('dialog', { name: 'Remove password' });
  await expect(remove).toHaveAccessibleDescription('Anyone with the plan URL will be able to view and edit it again.');
  await remove.getByLabel('Current password', { exact: true }).fill('hunter3');
  await remove.getByRole('button', { name: 'Remove password' }).click();
  await expect(status).toHaveText('Password removed');
  await expect(pill).toHaveText('Password removed');
  await expect(locked).toHaveCount(0);
});

test('setting a password locks tabs in other browsers but not tabs in the browser that set it', async ({ page, request, context, browser }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Two tabs' } })).json();
  const sibling = await context.newPage();
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  for (const p of [page, sibling, other]) {
    await p.goto(`/${slug}`);
    await expect(p.locator('input[value="Person 1"]')).toBeVisible();
  }

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Set password' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set a password' });
  await dialog.getByLabel('New password', { exact: true }).fill('hunter2');
  await dialog.getByLabel('Confirm new password', { exact: true }).fill('hunter2');
  await dialog.getByRole('button', { name: 'Set password' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(other.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(other.locator('input[value="Person 1"]')).toHaveCount(0);
  await expect(page.getByTitle('Password-protected — click to change or remove')).toBeVisible();
  // A tab in the same browser picks up the new token instead of removing it.
  await expect(sibling.getByTitle('Password-protected — click to change or remove')).toBeVisible();
  for (const p of [page, sibling]) {
    await expect(p.getByLabel('Password', { exact: true })).toHaveCount(0);
    await expect(p.locator('input[value="Person 1"]')).toBeVisible();
  }
  await page.reload();
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await sibling.close();
  await otherContext.close();
});

test('an edit sent just after the password changed is kept once the tab unlocks, without undoing later edits', async ({ page, request, browser }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Edit in flight' } })).json();
  let pageSide: import('@playwright/test').WebSocketRoute | null = null;
  let heldClose: { code?: number; reason?: string } | null = null;
  await page.routeWebSocket(/\/ws\//, ws => {
    const server = ws.connectToServer();
    if (pageSide) return;
    pageSide = ws;
    // Hold the server's close so this tab sends an edit after the server revoked its socket.
    server.onClose((code, reason) => { heldClose = { code, reason }; });
  });
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  const { token } = await (await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } })).json();
  await expect.poll(() => heldClose?.code).toBe(4401);
  await page.locator('input[value="Person 1"]').fill('Alice');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  const saved = async () => (await (await request.get(`/api/plans/${slug}`, { headers: { authorization: `Bearer ${token}` } })).json()).state.people.map((p: { name: string }) => p.name);
  expect(await saved()).toEqual(['Person 1', 'Person 2', 'Person 3']);

  // Someone else edits the plan before this tab unlocks.
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await other.goto(`/${slug}`);
  await other.locator('input[type="password"]').fill('hunter2');
  await other.getByRole('button', { name: 'Unlock' }).click();
  await other.locator('input[value="Person 2"]').fill('Bob');
  await other.keyboard.press('Tab');
  await expect.poll(saved).toEqual(['Person 1', 'Bob', 'Person 3']);

  await pageSide!.close({ code: heldClose!.code, reason: heldClose!.reason });
  await page.locator('input[type="password"]').fill('hunter2');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('input[value="Alice"]')).toBeVisible();
  await expect(page.locator('input[value="Bob"]')).toBeVisible();
  await expect.poll(saved).toEqual(['Alice', 'Bob', 'Person 3']);
  await expect(other.locator('input[value="Alice"]')).toBeVisible();
  await otherContext.close();
});

test('an edit the server never saved before the connection dropped is sent again after reconnecting', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Dropped edit' } })).json();
  let first: import('@playwright/test').WebSocketRoute | null = null;
  let dropped = false;
  await page.routeWebSocket(/\/ws\//, ws => {
    const server = ws.connectToServer();
    if (first) return;
    first = ws;
    ws.onMessage(message => {
      // Lose the first update in transit, then the connection.
      if (!dropped && typeof message === 'string' && JSON.parse(message).type === 'update') {
        dropped = true;
        ws.close({ code: 1001, reason: 'going away' });
        return;
      }
      server.send(message);
    });
  });
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  await page.locator('input[value="Person 1"]').fill('Alice');
  await page.keyboard.press('Tab');
  await expect.poll(() => dropped).toBe(true);

  const saved = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.people.map((p: { name: string }) => p.name);
  await expect.poll(saved).toEqual(['Alice', 'Person 2', 'Person 3']);
  await expect(page.locator('input[value="Alice"]')).toBeVisible();
});

test('the password dialog closes on an unreadable success reply and shows Plan not found on a 404', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Odd replies' } })).json();
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.route(`**/api/plans/${slug}/password`, async route => {
    const real = await route.fetch();
    await route.fulfill({ status: real.status(), contentType: 'application/json', body: 'not json' });
  });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Set password' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set a password' });
  await dialog.getByLabel('New password', { exact: true }).fill('hunter2');
  await dialog.getByLabel('Confirm new password', { exact: true }).fill('hunter2');
  await dialog.getByRole('button', { name: 'Set password' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill('hunter2');
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  await page.unroute(`**/api/plans/${slug}/password`);
  await page.route(`**/api/plans/${slug}/password`, route =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' }));
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Change password' }).click();
  const change = page.getByRole('dialog', { name: 'Change password' });
  await change.getByLabel('Current password', { exact: true }).fill('hunter2');
  await change.getByLabel('New password', { exact: true }).fill('hunter3');
  await change.getByLabel('Confirm new password', { exact: true }).fill('hunter3');
  await change.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('heading', { name: 'Plan not found' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('password and new-plan errors are announced and point their field at the message', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Announced errors' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Set password' }).click();
  const dialog = page.getByRole('dialog', { name: 'Set a password' });
  await dialog.getByLabel('New password', { exact: true }).fill('hunter2');
  await dialog.getByLabel('Confirm new password', { exact: true }).fill('hunter3');
  await dialog.getByRole('button', { name: 'Set password' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Passwords do not match.');
  await expect(dialog.getByLabel('Confirm new password', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByLabel('Confirm new password', { exact: true })).toHaveAccessibleDescription('Passwords do not match.');
  await expect(dialog.getByLabel('New password', { exact: true })).not.toHaveAttribute('aria-invalid');

  const tooLong = 'x'.repeat(300);
  await dialog.getByLabel('New password', { exact: true }).fill(tooLong);
  await dialog.getByLabel('Confirm new password', { exact: true }).fill(tooLong);
  await dialog.getByRole('button', { name: 'Set password' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Password must be at most 256 characters.');
  await expect(dialog.getByLabel('New password', { exact: true })).toHaveAccessibleDescription('Password must be at most 256 characters.');
  expect((await (await request.get(`/api/plans/${slug}`)).json()).hasPassword).toBeFalsy();
  await page.keyboard.press('Escape');

  await request.post(`/api/plans/${slug}/password`, { data: { newPassword: 'hunter2' } });
  await page.evaluate(key => localStorage.removeItem(key), `plan-token:${slug}`);
  await page.reload();
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('wrong');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong password.');
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await expect(password).toHaveAccessibleDescription('Wrong password.');

  let createResponse = { status: 500, body: 'Server unavailable' };
  await page.route('/api/plans', route => route.request().method() === 'POST'
    ? route.fulfill(createResponse)
    : route.continue());
  await page.goto('/');
  const name = page.getByRole('textbox', { name: 'Create a new plan' });
  const createButton = page.getByRole('button', { name: 'Create plan' });
  await name.fill('Will fail');
  await createButton.click();
  const generic = 'Could not create the plan. Try again. (HTTP 500)';
  await expect(page.getByRole('alert')).toHaveText(generic);
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription(generic);
  await expect(createButton).toBeEnabled();

  createResponse = { status: 400, body: JSON.stringify({ error: 'name required' }) };
  await createButton.click();
  await expect(page.getByRole('alert')).toHaveText('Name required');
  await expect(name).toHaveAccessibleDescription('Name required');
  await expect(createButton).toBeEnabled();

  // Editing the name clears the error, which described the name that was submitted.
  await name.press('End');
  await name.press('!');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(name).not.toHaveAttribute('aria-invalid');
  await expect(name).not.toHaveAttribute('aria-describedby');
});

test('iteration collapse buttons expose aria-expanded in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Iteration expanded' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();

  const collapse = page.getByRole('button', { name: 'Collapse iteration 2', exact: true });
  const expand = page.getByRole('button', { name: 'Expand iteration 2', exact: true });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expand.click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expand.click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
});

test('iteration header controls name their iteration in both orientations', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Iteration names' } })).json();
  const iterationCount = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.iterations.length;
  const before = await iterationCount();
  expect(before).toBeGreaterThanOrEqual(2);

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  for (const name of ['Collapse iteration 2', 'Duplicate iteration 2', 'Remove iteration 2']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1);
  }
  await expect(page.getByLabel('Iteration 2 start date', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Remove iteration', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add a goal for iteration 2', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: '+ goal', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await page.getByRole('button', { name: 'Collapse iteration 1', exact: true }).click();
  for (const name of ['Expand iteration 1', 'Duplicate iteration 1', 'Remove iteration 1', 'Collapse iteration 2', 'Remove iteration 2']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1);
  }
  await expect(page.getByLabel('Iteration 1 start date', { exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Add a goal for iteration 3', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Iteration 3 goal', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Remove iteration 2', exact: true }).click();
  await expect(page.getByText('Removed iteration 2', { exact: true })).toBeVisible();
  await expect.poll(iterationCount).toBe(before - 1);
});

test('duplicating an iteration shows an undo toast in both orientations', async ({ page, request }) => {
  const state = {
    title: 'Duplicate',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }, { id: 'i2', startDate: '2026-01-19' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Duplicate', state } })).json();
  const saved = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state;

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'Duplicate iteration 1', exact: true }).click();
  await expect(page.getByText('Duplicated iteration 1 as iteration 3', { exact: true })).toBeVisible();
  await expect(page.getByTestId('notice-status')).toHaveText('Duplicated iteration 1 as iteration 3. Undo available.');
  await expect.poll(async () => (await saved()).assignments.length).toBe(2);
  await page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => {
    const s = await saved();
    return [s.iterations.length, s.assignments.length];
  }).toEqual([2, 1]);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await page.getByRole('button', { name: 'Duplicate iteration 2', exact: true }).click();
  await expect(page.getByText('Duplicated iteration 2 as iteration 3', { exact: true })).toBeVisible();
  await expect.poll(async () => (await saved()).iterations.length).toBe(3);
});

test('adding a past iteration shows an undo toast in both orientations', async ({ page, request }) => {
  const state = {
    title: 'Past iteration',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }, { id: 'i2', startDate: '2026-01-19' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Past iteration', state } })).json();
  const starts = async () =>
    (await (await request.get(`/api/plans/${slug}`)).json()).state.iterations.map((i: { startDate: string }) => i.startDate);

  // The toast shows the year only when it isn't the browser's current year.
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00'));
  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Past iteration' }).click();
  await expect(page.getByText('Added iteration 1 (starts Dec 22, 2025)', { exact: true })).toBeVisible();
  await expect(page.getByTestId('notice-status')).toHaveText('Added iteration 1 (starts Dec 22, 2025). Undo available.');
  await expect.poll(starts).toEqual(['2025-12-22', '2026-01-05', '2026-01-19']);
  await page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(starts).toEqual(['2026-01-05', '2026-01-19']);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Past iteration' }).click();
  await expect(page.getByText('Added iteration 1 (starts Dec 22, 2025)', { exact: true })).toBeVisible();
  await expect.poll(starts).toEqual(['2025-12-22', '2026-01-05', '2026-01-19']);
});

test('adding, duplicating or prepending an iteration past years 0001–9999 changes nothing', async ({ page, request }) => {
  const state = {
    title: 'Year bounds',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '0001-01-01' }, { id: 'i2', startDate: '9999-12-27' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Year bounds', state } })).json();
  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'Add iteration' }).click();
  await page.getByRole('button', { name: 'Duplicate iteration 1', exact: true }).click();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Past iteration' }).click();
  await expect(page.getByTestId('undo-toast')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove iteration 3', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('the estimated EM picker names its chips and marks the selected one', async ({ page, request }) => {
  const state = {
    title: 'Estimate',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', estimateEM: 3 }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Estimate', state } })).json();

  await page.goto(`/${slug}/p/x`);
  const group = page.getByRole('group', { name: 'Estimated EM' });
  await expect(group.getByRole('button', { name: '3 EM', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(group.getByRole('button', { name: '1 EM', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(group.getByRole('spinbutton', { name: 'Custom estimate in EM' })).toHaveValue('');

  await group.getByRole('button', { name: '1.5 EM', exact: true }).click();
  await expect(group.getByRole('button', { name: '1.5 EM', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(group.getByRole('button', { name: '3 EM', exact: true })).toHaveAttribute('aria-pressed', 'false');

  await group.getByRole('button', { name: 'Clear estimate' }).click();
  await expect(group.getByRole('button', { name: '1.5 EM', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('clearing a release date or estimate keeps keyboard focus next to it', async ({ page, request }) => {
  const state = {
    title: 'Clear focus',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'x', name: 'Exports', color: 'blue', estimateEM: 3, releaseDate: '2026-02-06', milestones: [{ id: 'm1', name: 'Beta', releaseDate: '2026-01-30' }] },
      { id: 'y', name: 'Imports', color: 'green', releaseDate: '2026-02-13' },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Clear focus', state } })).json();

  await page.goto(`/${slug}`);
  const panelClear = page.getByRole('button', { name: 'Clear release date for Imports', exact: true });
  await panelClear.focus();
  await panelClear.press('Enter');
  await expect(page.getByRole('button', { name: 'Release date for Imports: none', exact: true })).toBeFocused();

  await page.goto(`/${slug}/p/x`);
  const dialog = page.getByRole('dialog', { name: 'Exports' });
  const projectClear = dialog.getByRole('button', { name: 'Clear release date for Exports', exact: true });
  await projectClear.focus();
  await projectClear.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Release date for Exports: none', exact: true })).toBeFocused();

  const milestoneClear = dialog.getByRole('button', { name: 'Clear release date for Exports · Beta', exact: true });
  await milestoneClear.focus();
  await milestoneClear.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Release date for Exports · Beta: none', exact: true })).toBeFocused();

  const group = dialog.getByRole('group', { name: 'Estimated EM' });
  const estimateClear = group.getByRole('button', { name: 'Clear estimate' });
  await estimateClear.focus();
  await estimateClear.press('Enter');
  await expect(group.getByRole('button', { name: '3 EM', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(group.getByRole('spinbutton', { name: 'Custom estimate in EM' })).toBeFocused();
});

test('malformed custom EM input puts back the saved estimate', async ({ page, request }) => {
  const state = {
    title: 'Estimate',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', estimateEM: 7 }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Estimate', state } })).json();

  await page.goto(`/${slug}/p/x`);
  const custom = page.getByRole('group', { name: 'Estimated EM' }).getByRole('spinbutton', { name: 'Custom estimate in EM' });
  await expect(custom).toHaveValue('7');
  await custom.click();
  await custom.press('ControlOrMeta+a');
  await custom.pressSequentially('1e');
  await custom.press('Enter');
  await expect(custom).toHaveValue('7');

  await custom.fill('');
  await custom.press('Enter');
  await expect(custom).toHaveValue('');
  await expect(page.getByRole('group', { name: 'Estimated EM' }).getByRole('button', { name: 'Clear estimate' })).toHaveCount(0);
});

test('the custom EM box shows a two-decimal estimate in full', async ({ page, request }) => {
  const state = {
    title: 'Estimate',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Estimate', state } })).json();

  await page.goto(`/${slug}/p/x`);
  const custom = page.getByRole('group', { name: 'Estimated EM' }).getByRole('spinbutton', { name: 'Custom estimate in EM' });
  const fits = () => custom.evaluate(el => el.scrollWidth <= el.clientWidth);
  await custom.fill('12.75');
  expect(await fits()).toBe(true);
  await custom.press('Enter');
  await expect(custom).toHaveValue('12.75');
  await expect(custom).not.toBeFocused();
  expect(await fits()).toBe(true);
});

test('week header releases name their kind and ship date in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const friday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4);
  const shipDay = friday.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const state = {
    title: 'Releases',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'x', name: 'Exports', color: 'blue', releaseDate: iso(friday) },
      { id: 'y', name: 'Imports', color: 'green', milestones: [{ id: 'm1', name: 'Beta', releaseDate: iso(friday) }] },
    ],
    iterations: [{ id: 'i1', startDate: iso(monday) }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Releases', state } })).json();
  const releases = page.getByRole('list', { name: 'Releases' });

  const release = releases.getByRole('button', { name: `Exports, Release ${shipDay}`, exact: true });
  const milestone = releases.getByRole('button', { name: `Beta · Imports, Milestone ships ${shipDay}`, exact: true });
  const checkMarks = async () => {
    await expect(release).toHaveText('Exports');
    await expect(release.locator('svg')).toHaveCount(1);
    // A milestone shows the chips' ◆ and its own name first, so a truncated row still reads as the milestone.
    await expect(milestone).toHaveText('◆Beta · Imports');
    await expect(milestone.locator('svg')).toHaveCount(0);
  };

  await page.goto(`/${slug}`);
  await checkMarks();

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await checkMarks();
});

test('a long release name truncates instead of widening its week cell', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const friday = iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4));
  const state = {
    title: 'Long release',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Invoice exports with a very long name that goes on', color: 'blue', releaseDate: friday }],
    iterations: [{ id: 'i1', startDate: iso(monday) }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Long release', state } })).json();
  const list = page.getByRole('list', { name: `Releases, ${weekOf(monday)}`, exact: true });
  const cell = list.locator('xpath=ancestor::*[self::th or self::td][1]');
  const name = list.getByRole('button').locator('span.truncate');
  const truncated = () => name.evaluate(el => el.scrollWidth > el.clientWidth);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/${slug}`);
  await expect(list.getByRole('button')).toHaveAttribute('title', /Invoice exports with a very long name that goes on/);
  expect((await cell.boundingBox())!.width).toBeLessThanOrEqual(161);
  expect(await truncated()).toBe(true);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await expect(list).toBeVisible();
  expect((await cell.boundingBox())!.width).toBeLessThanOrEqual(151);
  expect(await truncated()).toBe(true);

  await page.setViewportSize({ width: 375, height: 740 });
  await expect.poll(async () => (await cell.boundingBox())!.width).toBeLessThanOrEqual(81);
  await expect(page.getByRole('textbox', { name: 'Person name' })).toBeInViewport();
});

/** A week's header label, like "Jan 5–9". */
const weekOf = (monday: Date) => {
  const fri = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4);
  const m1 = monday.toLocaleString('en-US', { month: 'short' });
  const m2 = fri.toLocaleString('en-US', { month: 'short' });
  return m1 === m2 ? `${m1} ${monday.getDate()}–${fri.getDate()}` : `${m1} ${monday.getDate()}–${m2} ${fri.getDate()}`;
};

test('the +N more releases popover names its week and closes when keyboard focus leaves it', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const friday = iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4));
  const state = {
    title: 'Many releases',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: ['A', 'B', 'C', 'D'].map((n, i) => ({ id: `x${i}`, name: `Project ${n}`, color: 'blue', releaseDate: friday })),
    iterations: [{ id: 'i1', startDate: iso(monday) }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Many releases', state } })).json();

  await page.goto(`/${slug}`);
  const more = page.getByRole('button', { name: `2 more releases, ${weekOf(monday)}`, exact: true });
  const popover = page.getByRole('dialog', { name: `Releases, ${weekOf(monday)}`, exact: true });
  await expect(more).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(more).toHaveText('+2 more');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(popover.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(popover).toBeHidden();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(more).not.toBeFocused();
  await expect(page.locator(':focus')).toHaveCount(1);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  await more.click();
  await expect(popover).toBeVisible();
});

test('closing the project editor opened from +N more returns focus to +N more, in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const friday = iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4));
  const state = {
    title: 'Editor from more',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: ['A', 'B', 'C', 'D'].map((n, i) => ({ id: `x${i}`, name: `Project ${n}`, color: 'blue', releaseDate: friday })),
    iterations: [{ id: 'i1', startDate: iso(monday) }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Editor from more', state } })).json();

  await page.goto(`/${slug}`);
  const more = page.getByRole('button', { name: `2 more releases, ${weekOf(monday)}`, exact: true });
  const popover = page.getByRole('dialog', { name: `Releases, ${weekOf(monday)}`, exact: true });
  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(popover.getByRole('button').first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(popover).toBeHidden();
    const editor = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Delete project' }) });
    await expect(editor).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();
    await expect(more).toBeFocused();
  }
});

test('chart popovers close when the chart scrolls, but not when their own list scrolls, in both orientations', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const friday = iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4));
  const state = {
    title: 'Scrolling popovers',
    people: Array.from({ length: 16 }, (_, i) => ({ id: `p${i}`, name: `Person ${i}` })),
    projects: Array.from({ length: 24 }, (_, i) => ({
      id: `x${i}`,
      name: `Project ${i}`,
      color: 'blue',
      driId: null,
      ...(i < 4 ? { releaseDate: friday } : {}),
      ...(i === 0 ? { milestones: [{ id: 'm1', name: 'Beta' }] } : {}),
    })),
    iterations: Array.from({ length: 10 }, (_, i) => ({
      id: `i${i}`,
      startDate: iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 14 * i)),
    })),
    assignments: [{ id: 'a1', personId: 'p0', weekId: 'i0:0', projectId: 'x0' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Scrolling popovers', state } })).json();

  await page.goto(`/${slug}`);
  const filter = page.getByRole('textbox', { name: 'Filter projects' });
  const picker = page.locator('div.fixed', { has: filter });
  const scrollChart = () => page.locator('td[data-cell]').first().evaluate(el => {
    let s: HTMLElement | null = el.parentElement;
    while (s && !(getComputedStyle(s).overflow === 'auto' && s.scrollHeight > s.clientHeight)) s = s.parentElement;
    s!.scrollBy({ top: 80, left: 80 });
  });
  // Lets a scroll that focusing caused fire before a popover opens.
  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.locator('td[data-cell]').first().evaluate(el => {
      let s: HTMLElement | null = el.parentElement;
      while (s && !(getComputedStyle(s).overflow === 'auto' && s.scrollHeight > s.clientHeight)) s = s.parentElement;
      s!.scrollTo({ top: 0, left: 0 });
    });

    const cell = page.locator(`td[data-cell][data-pid="p1"][data-wid="i0:0"]`);
    await cell.focus();
    await settle();
    await page.keyboard.press('Enter');
    await expect(filter).toBeFocused();
    // Scrolling the picker's own project list keeps it open.
    await picker.locator('div.overflow-y-auto').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForTimeout(100);
    await expect(filter).toBeVisible();
    await scrollChart();
    await expect(filter).toBeHidden();
    await expect(cell).toBeFocused();
    await expect.poll(async () => (await (await request.get(`/api/plans/${slug}`)).json()).state.assignments.length).toBe(1);

    const pick = page.getByRole('button', { name: /^Pick a milestone for Project 0 for Person 0/ });
    await pick.focus();
    await settle();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
    await scrollChart();
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(pick).toBeFocused();

    const more = page.getByRole('button', { name: `2 more releases, ${weekOf(monday)}`, exact: true });
    const popover = page.getByRole('dialog', { name: `Releases, ${weekOf(monday)}`, exact: true });
    await more.focus();
    await settle();
    await page.keyboard.press('Enter');
    await expect(popover).toBeVisible();
    await popover.evaluate(el => el.dispatchEvent(new Event('scroll')));
    await page.waitForTimeout(100);
    await expect(popover).toBeVisible();
    await scrollChart();
    await expect(popover).toBeHidden();
    await expect(more).toBeFocused();
  }
});

test('the +N more releases popover fits a window narrower than itself', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const friday = iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 4));
  const state = {
    title: 'Narrow releases',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: ['A', 'B', 'C', 'D'].map((n, i) => ({ id: `x${i}`, name: `Project ${n}`, color: 'blue', releaseDate: friday })),
    iterations: [{ id: 'i1', startDate: iso(monday) }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Narrow releases', state } })).json();

  await page.setViewportSize({ width: 260, height: 600 });
  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: /^2 more releases, / }).click();
  const popover = page.getByRole('dialog', { name: /^Releases, / });
  await expect(popover).toBeVisible();
  await popover.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  const box = (await popover.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(260 - 8);
  expect(box.y).toBeGreaterThanOrEqual(8);
  expect(box.y + box.height).toBeLessThanOrEqual(600 - 8);
});

test('week header releases and +N more are 24 px tap targets on touch screens in both orientations', async ({ browser, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const day = (n: number) => iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + n));
  // Three releases in the first week, four (so "+2 more") in the next one.
  const state = {
    title: 'Touch releases',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n, i) => ({ id: `x${i}`, name: `Project ${n}`, color: 'blue', releaseDate: day(i < 3 ? 4 : 11) })),
    iterations: [{ id: 'i1', startDate: iso(monday) }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Touch releases', state } })).json();
  const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } });
  const page = await touch.newPage();
  await page.goto(new URL(`/${slug}`, test.info().project.use.baseURL).toString());
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);

  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    const list = page.getByRole('list', { name: `Releases, ${weekOf(monday)}`, exact: true });
    const buttons = list.getByRole('button');
    await expect(buttons).toHaveCount(3);
    const boxes = [];
    for (const b of await buttons.all()) boxes.push((await b.boundingBox())!);
    for (const [i, box] of boxes.entries()) {
      expect(box.height).toBeGreaterThanOrEqual(24);
      if (i) expect(box.y).toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height - 0.5);
    }

    const more = page.getByRole('button', { name: `2 more releases, ${weekOf(nextMonday)}`, exact: true });
    await more.scrollIntoViewIfNeeded();
    const moreBox = (await more.boundingBox())!;
    expect(moreBox.height).toBeGreaterThanOrEqual(24);
    const above = (await page.getByRole('list', { name: `Releases, ${weekOf(nextMonday)}`, exact: true }).getByRole('button').nth(1).boundingBox())!;
    expect(moreBox.y).toBeGreaterThanOrEqual(above.y + above.height - 0.5);
    await more.tap();
    await expect(page.getByRole('dialog', { name: `Releases, ${weekOf(nextMonday)}`, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    await buttons.nth(1).scrollIntoViewIfNeeded();
    await buttons.nth(1).tap();
    const editor = page.getByRole('dialog', { name: 'Project B', exact: true });
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'Close' }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await touch.close();
});

test('the project color picker names its swatches and works from the keyboard', async ({ page, request }) => {
  const state = {
    title: 'Colors',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: '#bfdbfe' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Colors', state } })).json();

  await page.goto(`/${slug}/p/x`);
  const dialog = page.getByRole('dialog', { name: 'Exports' });
  const trigger = dialog.getByRole('button', { name: 'Project color: blue' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const swatches = dialog.getByRole('group', { name: 'Project color' });
  await expect(swatches.getByRole('button', { name: 'blue' })).toBeFocused();
  await expect(swatches.getByRole('button', { name: 'blue' })).toHaveAttribute('aria-pressed', 'true');
  await expect(swatches.getByRole('button', { name: 'rose' })).toHaveAttribute('aria-pressed', 'false');
  expect(await swatches.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
  const box = (await swatches.boundingBox())!;
  for (const swatch of await swatches.getByRole('button').all()) {
    const b = (await swatch.boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await expect(swatches.getByRole('button', { name: 'cyan' })).toBeFocused();
  await page.keyboard.press('Enter');
  const cyanTrigger = dialog.getByRole('button', { name: 'Project color: cyan' });
  await expect(cyanTrigger).toBeFocused();

  // Tabbing past the last swatch closes the popover without pulling focus back.
  await page.keyboard.press('Enter');
  await expect(swatches.getByRole('button', { name: 'cyan' })).toBeFocused();
  await swatches.getByRole('button').last().focus();
  await page.keyboard.press('Tab');
  await expect(swatches).toBeHidden();
  await expect(cyanTrigger).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
});

test('the project color picker opens below its swatch after the project editor is scrolled', async ({ page, request }) => {
  const state = {
    title: 'Scrolled colors',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: '#bfdbfe' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Scrolled colors', state } })).json();

  await page.setViewportSize({ width: 400, height: 500 });
  await page.goto(`/${slug}/p/x`);
  const dialog = page.getByRole('dialog', { name: 'Exports' });
  const trigger = dialog.getByRole('button', { name: 'Project color: blue' });
  await expect(trigger).toBeVisible();
  const overlay = dialog.locator('xpath=..');
  await overlay.evaluate(el => { el.scrollTop = 40; });
  expect(await overlay.evaluate(el => el.scrollTop)).toBe(40);

  await trigger.click();
  const swatches = dialog.getByRole('group', { name: 'Project color' });
  await expect(swatches).toBeVisible();
  await swatches.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  const t = (await trigger.boundingBox())!;
  const p = (await swatches.boundingBox())!;
  expect(p.y).toBeGreaterThanOrEqual(t.y + t.height);
  expect(p.y).toBeLessThan(t.y + t.height + 12);
  expect(p.y + p.height).toBeLessThanOrEqual(500);
});

test('project modal milestone rows name their milestone', async ({ page, request }) => {
  const state = {
    title: 'Milestone rows',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{
      id: 'x', name: 'Exports', color: 'blue',
      milestones: [
        { id: 'm1', name: 'Beta', url: 'https://github.com/acme/app/issues/2' },
        { id: 'm2', name: 'GA', url: 'https://example.com/ga' },
      ],
    }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x', milestoneId: 'm1' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Milestone rows', state } })).json();

  await page.goto(`/${slug}/p/x`);
  const dialog = page.getByRole('dialog', { name: 'Exports' });
  await expect(dialog.getByRole('textbox', { name: 'Name of milestone 1', exact: true })).toHaveValue('Beta');
  await expect(dialog.getByRole('textbox', { name: 'Name of milestone 2', exact: true })).toHaveValue('GA');
  await expect(dialog.getByRole('link', { name: 'Open Beta on GitHub', exact: true })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Open GA link', exact: true })).toBeVisible();
  await expect(dialog.getByText('1 assignment-week planned on Beta', { exact: true })).toHaveCount(1);
  await expect(dialog.getByText('0 assignment-weeks planned on GA', { exact: true })).toHaveCount(1);

  await dialog.getByRole('button', { name: 'Add milestone', exact: true }).click();
  const added = dialog.getByRole('textbox', { name: 'Name of milestone 3', exact: true });
  await expect(added).toBeFocused();
  await added.fill('Launch');
  await expect(added).toBeFocused();
  await expect(dialog.getByText('0 assignment-weeks planned on Launch', { exact: true })).toHaveCount(1);

  // On a phone each name gets its own line; on wider screens the row stays on one line.
  const nameInput = dialog.getByRole('textbox', { name: 'Name of milestone 2', exact: true });
  await nameInput.fill('GA rollout');
  const removeButton = dialog.getByRole('button', { name: 'Remove milestone GA rollout', exact: true });
  await page.setViewportSize({ width: 375, height: 800 });
  await expect.poll(async () => (await nameInput.boundingBox())!.width).toBeGreaterThanOrEqual(200);
  expect(await nameInput.evaluate((el: HTMLInputElement) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect((await removeButton.boundingBox())!.y).toBeGreaterThan((await nameInput.boundingBox())!.y);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => {
    const name = (await nameInput.boundingBox())!;
    const remove = (await removeButton.boundingBox())!;
    return Math.abs((name.y + name.height / 2) - (remove.y + remove.height / 2)) < 2;
  }).toBe(true);
});

test('a modified click on a Home recent plan opens it in a new tab', async ({ page, context, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Recent tab' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.getByRole('textbox', { name: 'Plan name' })).toHaveValue('Recent tab');
  await page.goto('/');
  const link = page.getByRole('link', { name: /Recent tab/ });
  await expect(link).toBeVisible();

  const [newTab] = await Promise.all([
    context.waitForEvent('page'),
    link.click({ modifiers: ['ControlOrMeta'] }),
  ]);
  await newTab.waitForLoadState();
  expect(new URL(newTab.url()).pathname).toBe(`/${slug}`);
  await newTab.close();
  expect(new URL(page.url()).pathname).toBe('/');

  await link.click();
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  await expect(page.getByRole('textbox', { name: 'Plan name' })).toHaveValue('Recent tab');
});

test('a truncated Home recent plan shows its full name and slug on hover', async ({ page, request }) => {
  const name = 'Long recent plan '.repeat(7).trim();
  const { slug } = await (await request.post('/api/plans', { data: { name } })).json();

  await page.goto(`/${slug}`);
  await expect(page.getByRole('textbox', { name: 'Plan name' })).toHaveValue(name);
  await page.goto('/');
  const link = page.getByRole('link', { name: /Long recent plan/ });
  await expect(link.getByTitle(name, { exact: true })).toBeVisible();
  await expect(link.getByTitle(`/${slug}`, { exact: true })).toBeVisible();
});

test('project editor changes are their own undo steps', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Undo',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Alpha', color: '#bfdbfe', estimateEM: 1, milestones: [{ id: 'm1', name: 'Beta' }] }],
    iterations: [{ id: 'i1', startDate: iso(monday) }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Undo', state } })).json();
  const cells = page.locator('td[data-cell]');
  const editAlpha = page.getByRole('button', { name: /Alpha|Gamma/ }).and(page.getByTitle(/^(Alpha|Gamma) — click to edit$/));
  const dialog = page.getByRole('dialog');
  const undo = async () => {
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    await page.keyboard.press('ControlOrMeta+z');
  };

  await page.goto(`/${slug}`);
  await expect(editAlpha).toHaveAttribute('title', 'Alpha — click to edit');
  await cells.first().click();
  await page.getByTitle('Mark this week as PTO (not a project)').click();
  await expect(cells.first()).toContainText('PTO');

  await editAlpha.click();
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Gamma');
  await dialog.getByRole('textbox', { name: 'Notes' }).fill('Some notes');
  await dialog.getByRole('textbox', { name: 'Name of milestone 1' }).fill('Launch');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await undo();
  await editAlpha.click();
  await expect(dialog.getByRole('textbox', { name: 'Name of milestone 1' })).toHaveValue('Beta');
  await expect(dialog.getByRole('textbox', { name: 'Notes' })).toHaveValue('Some notes');
  await page.keyboard.press('Escape');
  await undo();
  await undo();
  await expect(cells.first()).toContainText('PTO');
  await editAlpha.click();
  await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Alpha');
  await expect(dialog.getByRole('textbox', { name: 'Notes' })).toHaveValue('');

  const group = dialog.getByRole('group', { name: 'Estimated EM' });
  await group.getByRole('button', { name: '2 EM', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'DRI' }).selectOption('p1');
  await page.keyboard.press('Escape');
  await undo();
  await editAlpha.click();
  await expect(dialog.getByRole('combobox', { name: 'DRI' })).toHaveValue('');
  await expect(group.getByRole('button', { name: '2 EM', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await undo();
  await editAlpha.click();
  await expect(group.getByRole('button', { name: '1 EM', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await undo();
  await expect(cells.first()).not.toContainText('PTO');
});

test('dropping a chip on its own cell adds no undo step', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Undo drop' } })).json();

  await page.goto(`/${slug}`);
  const cell = page.locator('td[data-cell]').first();
  await expect(cell).toBeVisible();
  await cell.click();
  await page.getByTitle('Mark this week as PTO (not a project)').click();
  await expect(cell).toContainText('PTO');

  await cell.locator('[draggable="true"]').first().dragTo(cell);
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell).not.toContainText('PTO');
});

test("undo and redo keep a collaborator's edit made after the checkpoint", async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Undo' } })).json();
  const saved = async () => (await (await request.get(`/api/plans/${slug}`)).json()).state;

  await page.goto(`/${slug}`);
  const names = page.getByRole('textbox', { name: 'Person name' });
  await expect(names.first()).toHaveValue('Person 1');
  const startPeople = await names.count();
  await page.getByRole('button', { name: 'Add person' }).first().click();
  await expect(names).toHaveCount(startPeople + 1);
  await expect.poll(async () => (await saved()).people.length).toBe(startPeople + 1);

  // A second client sets an iteration goal over the WebSocket.
  await page.evaluate(async slug => {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${slug}`);
    await new Promise<void>(resolve => {
      ws.onmessage = e => {
        const msg = JSON.parse(e.data);
        if (msg.type !== 'hello') return;
        const iterations = msg.state.iterations.map((it: object, i: number) => (i === 1 ? { ...it, goal: 'Ship exports' } : it));
        ws.send(JSON.stringify({ type: 'update', state: { ...msg.state, iterations } }));
        setTimeout(() => { ws.close(); resolve(); }, 200);
      };
    });
  }, slug);
  // Wait until this page has the update, so undo runs on top of it.
  await expect(page.getByRole('button', { name: 'Edit iteration 2 goal: Ship exports' })).toBeVisible();
  const kept = async () => {
    const s = await saved();
    return [s.people.length, s.iterations[1].goal];
  };

  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await page.keyboard.press('Control+z');
  await expect(names).toHaveCount(startPeople);
  await expect.poll(kept).toEqual([startPeople, 'Ship exports']);

  await page.keyboard.press('Control+Shift+z');
  await expect(names).toHaveCount(startPeople + 1);
  await expect.poll(kept).toEqual([startPeople + 1, 'Ship exports']);
});

test('undo toast stacks above the offline banner instead of covering it', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Offline toast' } })).json();
  let first: import('@playwright/test').WebSocketRoute | null = null;
  await page.routeWebSocket(/\/ws\//, ws => {
    if (first) return ws.close({ code: 4000, reason: 'still offline' });
    first = ws;
    ws.connectToServer();
  });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect.poll(() => first !== null).toBe(true);
  const status = page.getByTestId('notice-status');
  await expect(status).toHaveRole('status');
  const statusHandle = await status.elementHandle();
  await first!.close({ code: 4000, reason: 'connection lost' });
  const banner = page.getByTestId('offline-banner');
  await expect(banner).toBeVisible({ timeout: 10_000 });
  await expect(status).toHaveText('Offline — changes will sync when reconnected');
  expect(await statusHandle!.evaluate(el => el.isConnected), 'the same region announces it').toBe(true);
  await expect(banner).not.toHaveAttribute('role');

  await page.getByRole('button', { name: 'Remove Person 1' }).click();
  const toast = page.getByTestId('undo-toast');
  await expect(toast).toContainText('Removed Person 1');
  const [t, b] = [await toast.boundingBox(), await banner.boundingBox()];
  expect(t!.y + t!.height, 'toast sits above the banner').toBeLessThanOrEqual(b!.y);
  const atBanner = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="offline-banner"]')?.textContent, [b!.x + b!.width / 2, b!.y + b!.height / 2]);
  expect(atBanner).toContain('Offline');
  // Both sit inside the plan's <main>, so landmark navigation reaches them (no axe `region` violation).
  await expect(page.getByRole('main').getByTestId('undo-toast')).toBeVisible();
  await expect(page.getByRole('main').getByTestId('offline-banner')).toBeVisible();
});

test('status region clears the offline text on reconnect and re-announces a toast whose Undo returns', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Status clears' } })).json();
  let first: import('@playwright/test').WebSocketRoute | null = null;
  let allow = false;
  await page.routeWebSocket(/\/ws\//, ws => {
    if (first && !allow) return ws.close({ code: 4000, reason: 'still offline' });
    first ??= ws;
    ws.connectToServer();
  });

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect.poll(() => first !== null).toBe(true);
  const status = page.getByTestId('notice-status');
  await first!.close({ code: 4000, reason: 'connection lost' });
  await expect(status).toHaveText('Offline — changes will sync when reconnected', { timeout: 10_000 });
  allow = true;
  await expect(page.getByTestId('offline-banner')).toHaveCount(0, { timeout: 20_000 });
  await expect(status).toHaveText('');

  await page.getByRole('button', { name: 'Remove Person 1' }).click();
  await expect(status).toHaveText('Removed Person 1. Undo available.');
  await page.getByRole('button', { name: 'Add person' }).first().click();
  await expect(page.getByTestId('undo-toast')).toHaveCount(0);
  await expect(status).toHaveText('');
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(page.getByTestId('undo-toast')).toContainText('Removed Person 1');
  await expect(status).toHaveText('Removed Person 1. Undo available.');
});

test('undo toast stays while hovered or focused', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Undo toast' } })).json();
  await page.clock.install();
  await page.goto(`/${slug}`);
  const names = page.getByRole('textbox', { name: 'Person name' });
  await expect(names.first()).toHaveValue('Person 1');
  const toastFor = (name: string) => page.getByTestId('undo-toast').filter({ hasText: `Removed ${name}` });
  const status = page.getByTestId('notice-status');
  await expect(status).toHaveRole('status');
  await expect(status).toHaveText('');
  const statusHandle = await status.elementHandle();

  await page.getByRole('button', { name: 'Remove Person 1' }).click();
  await expect(status).toHaveText('Removed Person 1. Undo available.');
  expect(await statusHandle!.evaluate(el => el.isConnected), 'the region was there before the toast').toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'Undo available' }).getByRole('button')).toHaveCount(0);
  await expect(toastFor('Person 1').getByText('Removed Person 1')).toHaveAttribute('title', 'Removed Person 1');
  await toastFor('Person 1').hover();
  await page.clock.runFor(7000);
  await expect(toastFor('Person 1')).toBeVisible();
  await page.mouse.move(1, 1);
  await page.clock.runFor(7000);
  await expect(toastFor('Person 1')).toHaveCount(0);

  await page.getByRole('button', { name: 'Remove Person 2' }).click();
  const undo = toastFor('Person 2').getByRole('button', { name: 'Undo' });
  await undo.focus();
  await page.clock.runFor(7000);
  await expect(undo).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove Person 2' })).toHaveCount(1);
  const before = await status.textContent();
  await page.getByRole('button', { name: 'Remove Person 2' }).click();
  await expect.poll(() => status.textContent(), 'a repeat still changes the text').not.toBe(before);
  await expect(status).toContainText('Removed Person 2. Undo available.');
  await toastFor('Person 2').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Remove Person 2' })).toHaveCount(1);

  await page.getByRole('button', { name: 'Remove Person 3' }).click();
  await expect(toastFor('Person 3')).toBeVisible();
  await page.clock.runFor(7000);
  await expect(toastFor('Person 3')).toHaveCount(0);
});

test("the undo toast's Undo keeps keyboard focus on the page", async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Toast focus' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.getByRole('textbox', { name: 'Person name' }).first()).toHaveValue('Person 1');
  const toastUndo = page.getByTestId('undo-toast').getByRole('button', { name: 'Undo' });
  const toolbarUndo = page.getByRole('banner').getByRole('button', { name: 'Undo', exact: true });

  // Focus returns to where it was before it entered the toast.
  await page.getByRole('button', { name: 'Remove Person 1' }).click();
  const addPerson = page.getByRole('button', { name: 'Add person' }).first();
  await addPerson.focus();
  await toastUndo.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('undo-toast')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Person name' }).first()).toHaveValue('Person 1');
  await expect(addPerson).toBeFocused();

  // With no element to go back to, the toolbar's Undo takes focus.
  await addPerson.click();
  await page.getByRole('button', { name: 'Remove Person 1' }).click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await toastUndo.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('undo-toast')).toHaveCount(0);
  await expect(toolbarUndo).toBeEnabled();
  await expect(toolbarUndo).toBeFocused();
});

test('toolbar Undo and Redo keep keyboard focus when their stack runs out', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Toolbar focus' } })).json();
  await page.goto(`/${slug}`);
  const names = page.getByRole('textbox', { name: 'Person name' });
  await expect(names.first()).toHaveValue('Person 1');
  const count = await names.count();
  const toolbarUndo = page.getByRole('banner').getByRole('button', { name: 'Undo', exact: true });
  const toolbarRedo = page.getByRole('banner').getByRole('button', { name: 'Redo', exact: true });

  await page.getByRole('button', { name: 'Add person' }).first().click();
  await expect(names).toHaveCount(count + 1);
  await toolbarUndo.focus();
  await page.keyboard.press('Enter');
  await expect(names).toHaveCount(count);
  await expect(toolbarUndo).toBeDisabled();
  await expect(toolbarRedo).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(names).toHaveCount(count + 1);
  await expect(toolbarRedo).toBeDisabled();
  await expect(toolbarUndo).toBeFocused();
});

test('first responder work in a collapsed iteration uses the dark mode amber', async ({ page, request }) => {
  // A past iteration renders collapsed.
  const state = {
    title: 'FR dark',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '2020-01-06' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: '__fr__' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'FR dark', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));

  await page.goto(`/${slug}`);
  const frSegment = page.locator('span.h-2\\.5.rounded-full.border-amber-400\\/70');
  await expect(frSegment).toHaveCount(1);
  await expect(frSegment).toHaveCSS('background-color', 'rgb(59, 50, 34)');
});

for (const dark of [false, true]) {
  test(`project pills in a collapsed iteration use the ${dark ? 'dark' : 'light'} project color in both orientations`, async ({ page, request }) => {
    // A past iteration renders collapsed.
    const state = {
      title: 'Collapsed pills',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'pr1', name: 'Alpha', color: '#fecaca' }],
      iterations: [{ id: 'i1', startDate: '2020-01-06' }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pr1' }],
    };
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    for (const transposed of [false, true]) {
      const { slug } = await (await request.post('/api/plans', { data: { name: 'Collapsed pills', state } })).json();
      await page.goto(`/${slug}`);
      if (transposed) {
        await page.getByRole('button', { name: 'More options' }).click();
        await page.getByRole('button', { name: 'Weeks as rows' }).click();
      }
      const pill = page.locator('[data-collapsed-pill="pr1"]');
      await expect(pill).toHaveCount(1);
      await expect(pill).toHaveCSS('background-color', dark ? 'rgb(127, 29, 29)' : 'rgb(254, 202, 202)');
    }
  });
}

test('the extend preview of first responder work uses the dark mode amber', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'FR extend dark',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: '__fr__' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'FR extend dark', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));

  await page.goto(`/${slug}`);
  const first = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]');
  const next = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:1"]');
  const handle = first.getByTitle('Drag right to extend across more weeks');
  await first.hover();
  const from = await handle.boundingBox();
  const to = await next.boundingBox();
  if (!from || !to) throw new Error('missing cell geometry');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });

  const preview = next.locator('span.border-dashed');
  await expect(preview).toHaveCount(1);
  await expect(preview).toHaveText('⚡ FR');
  await expect(preview).toHaveCSS('background-color', 'rgb(59, 50, 34)');
  await page.mouse.up();
});

for (const transposed of [false, true]) {
  test(`the extend preview of a project uses the dark mode chip tint${transposed ? ' in the weeks-as-rows chart' : ''}`, async ({ page, request }) => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    const state = {
      title: 'Project extend dark',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: 'Atlas', color: '#bfdbfe' }],
      iterations: [{ id: 'i1', startDate }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Project extend dark', state } })).json();
    await page.addInitScript((t) => {
      localStorage.setItem('gantt-maker-dark-v1', '1');
      if (t) localStorage.setItem('gantt-maker-transposed-v1', '1');
    }, transposed);

    await page.goto(`/${slug}`);
    const first = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]');
    const next = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:1"]');
    const handle = first.getByTitle(transposed ? 'Drag down to extend across more weeks' : 'Drag right to extend across more weeks');
    await first.hover();
    const from = await handle.boundingBox();
    const to = await next.boundingBox();
    if (!from || !to) throw new Error('missing cell geometry');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });

    const preview = next.locator('span.border-dashed');
    await expect(preview).toHaveCount(1);
    await expect(preview).toHaveCSS('background-color', 'rgb(30, 64, 175)');
    await expect(preview).toHaveCSS('color', 'rgb(241, 245, 249)');
    await expect(preview).toHaveCSS('border-style', 'dashed');
    await page.mouse.up();
  });
}

test('in the weeks-as-rows chart the extend handle says drag down and extends downward', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Vertical extend',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Grace' }],
    projects: [{ id: 'x', name: 'Atlas', color: '#3b82f6', milestones: [{ id: 'm1', name: 'Beta' }] }],
    iterations: [{ id: 'i1', startDate }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' },
      { id: 'a2', personId: 'p2', weekId: 'i1:0', projectId: 'x' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Vertical extend', state } })).json();
  await page.addInitScript(() => localStorage.setItem('gantt-maker-transposed-v1', '1'));

  await page.goto(`/${slug}`);
  const first = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:0"]');
  const below = page.locator('td[data-cell][data-pid="p1"][data-wid="i1:1"]');
  await expect(first.getByTitle('Drag right to extend across more weeks')).toHaveCount(0);
  const handle = first.getByTitle('Drag down to extend across more weeks');
  await expect(handle).toHaveCSS('cursor', 'row-resize');
  await first.hover();
  const from = await handle.boundingBox();
  const to = await below.boundingBox();
  if (!from || !to) throw new Error('missing cell geometry');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(below.getByText('Atlas')).toHaveCount(1);

  // Pressing low on × must remove the chip, not grab the extend handle.
  const single = page.locator('td[data-cell][data-pid="p2"][data-wid="i1:0"]');
  const remove = single.getByRole('button', { name: /^Remove/ });
  await single.hover();
  const box = await remove.boundingBox();
  if (!box) throw new Error('missing remove button');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 1);
  await expect(single.getByText('Atlas')).toHaveCount(0);
});

for (const transposed of [false, true]) {
  test(`extending a chip across several weeks is one undo step${transposed ? ' in the weeks-as-rows chart' : ''}`, async ({ page, request }) => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const later = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 14);
    const state = {
      title: 'Extend undo',
      people: [{ id: 'p1', name: 'Ada' }],
      projects: [{ id: 'x', name: 'Atlas', color: '#3b82f6' }],
      iterations: [{ id: 'i1', startDate: day(monday) }, { id: 'i2', startDate: day(later) }],
      assignments: [{ id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' }],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Extend undo', state } })).json();
    if (transposed) await page.addInitScript(() => localStorage.setItem('gantt-maker-transposed-v1', '1'));

    await page.goto(`/${slug}`);
    const cell = (wid: string) => page.locator(`td[data-cell][data-pid="p1"][data-wid="${wid}"]`);
    const first = cell('i1:0');
    const handle = first.getByTitle(transposed ? 'Drag down to extend across more weeks' : 'Drag right to extend across more weeks');
    await first.hover();
    const from = await handle.boundingBox();
    const to = await cell('i2:1').boundingBox();
    if (!from || !to) throw new Error('missing cell geometry');
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await page.mouse.up();
    const weeks = ['i1:0', 'i1:1', 'i2:0', 'i2:1'];
    for (const wid of weeks) await expect(cell(wid).getByText('Atlas')).toHaveCount(1);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(first.getByText('Atlas')).toHaveCount(1);
    for (const wid of weeks.slice(1)) await expect(cell(wid).getByText('Atlas')).toHaveCount(0);

    await page.getByRole('button', { name: 'Redo' }).click();
    for (const wid of weeks) await expect(cell(wid).getByText('Atlas')).toHaveCount(1);
  });
}

for (const transposed of [false, true]) {
  test(`a chip's extend handle is visible on touch screens and extends by touch and pen${transposed ? ' in the weeks-as-rows chart' : ''}`, async ({ request, browser, baseURL }) => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
    const state = {
      title: 'Touch extend',
      people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Grace' }],
      projects: [{ id: 'x', name: 'Atlas', color: '#3b82f6' }],
      iterations: [{ id: 'i1', startDate }],
      assignments: [
        { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x' },
        { id: 'a2', personId: 'p2', weekId: 'i1:0', projectId: 'x' },
      ],
    };
    const { slug } = await (await request.post('/api/plans', { data: { name: 'Touch extend', state } })).json();
    const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 768 } });
    const page = await touch.newPage();
    if (transposed) await page.addInitScript(() => localStorage.setItem('gantt-maker-transposed-v1', '1'));
    await page.goto(new URL(`/${slug}`, baseURL).toString());

    const cell = (pid: string, wid: string) => page.locator(`td[data-cell][data-pid="${pid}"][data-wid="${wid}"]`);
    const title = transposed ? 'Drag down to extend across more weeks' : 'Drag right to extend across more weeks';
    const handle = cell('p1', 'i1:0').getByTitle(title);
    await expect(handle).toHaveCSS('opacity', '1');

    const from = (await handle.boundingBox())!;
    const to = (await cell('p1', 'i1:1').boundingBox())!;
    const x = Math.round(from.x + from.width / 2);
    const y = Math.round(from.y + from.height / 2);
    const tx = Math.round(to.x + to.width / 2);
    const ty = Math.round(to.y + to.height / 2);
    const cdp = await touch.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (const t of [0.25, 0.5, 0.75, 1]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(x + (tx - x) * t), y: Math.round(y + (ty - y) * t) }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(cell('p1', 'i1:1').getByText('Atlas')).toHaveCount(1);
    await expect(page.locator('td[data-cell] [data-remove-assignment]')).toHaveCount(3);

    // A pen extends too.
    const penHandle = cell('p2', 'i1:0').getByTitle(title);
    const pen = (await penHandle.boundingBox())!;
    const penTo = (await cell('p2', 'i1:1').boundingBox())!;
    const px = pen.x + pen.width / 2;
    const py = pen.y + pen.height / 2;
    await penHandle.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'pen', isPrimary: true, button: 0, clientX: px, clientY: py, bubbles: true });
    await page.evaluate(({ x, y }) => {
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, pointerType: 'pen', clientX: x, clientY: y }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'pen', clientX: x, clientY: y }));
    }, { x: penTo.x + penTo.width / 2, y: penTo.y + penTo.height / 2 });
    await expect(cell('p2', 'i1:1').getByText('Atlas')).toHaveCount(1);
    await touch.close();
  });
}

test('the projects panel resizes from the keyboard and its toggle reports whether it is open', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Panel' } })).json();

  await page.goto(`/${slug}`);
  const toggle = page.getByRole('button', { name: 'Toggle projects panel' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  const grabber = page.getByRole('separator', { name: 'Resize projects panel' });
  await expect(grabber).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(grabber).toHaveAttribute('aria-valuemin', '160');
  const start = Number(await grabber.getAttribute('aria-valuenow'));

  await grabber.focus();
  await page.keyboard.press('ArrowUp');
  await expect(grabber).toHaveAttribute('aria-valuenow', String(start + 24));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(grabber).toHaveAttribute('aria-valuenow', String(start - 24));
  await page.keyboard.press('Home');
  await expect(grabber).toHaveAttribute('aria-valuenow', '160');
  await page.keyboard.press('ArrowDown');
  await expect(grabber).toHaveAttribute('aria-valuenow', '160');
  await page.keyboard.press('End');
  const max = await grabber.getAttribute('aria-valuemax');
  await expect(grabber).toHaveAttribute('aria-valuenow', max!);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(grabber).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // In a short window the panel renders, announces and steps from the same clamped height.
  await page.keyboard.press('End');
  await page.setViewportSize({ width: 1280, height: 500 });
  await expect(grabber).toHaveAttribute('aria-valuemax', '280');
  await expect(grabber).toHaveAttribute('aria-valuenow', '280');
  const panelBox = page.locator('[role="separator"][aria-label="Resize projects panel"] + div');
  await expect.poll(async () => Math.round((await panelBox.boundingBox())!.height)).toBe(280);
  await grabber.focus();
  await page.keyboard.press('ArrowDown');
  await expect(grabber).toHaveAttribute('aria-valuenow', '256');
});

test('the projects panel resizes by mouse, touch and pen drags on a touch-sized grabber', async ({ page, request, browser }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Panel drag' } })).json();
  const savedHeight = (p: typeof page) => p.evaluate(() => JSON.parse(localStorage.getItem('gantt-maker-panel-v1') ?? 'null')?.height ?? null);

  await page.goto(`/${slug}`);
  const grabber = page.getByRole('separator', { name: 'Resize projects panel' });
  const start = Number(await grabber.getAttribute('aria-valuenow'));
  let box = (await grabber.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 40, { steps: 4 });
  await page.mouse.up();
  await expect(grabber).toHaveAttribute('aria-valuenow', String(start + 40));
  await expect.poll(() => savedHeight(page)).toBe(start + 40);

  const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 768 } });
  const touchPage = await touch.newPage();
  await touchPage.goto(new URL(`/${slug}`, page.url()).toString());
  const touchGrabber = touchPage.getByRole('separator', { name: 'Resize projects panel' });
  const before = Number(await touchGrabber.getAttribute('aria-valuenow'));
  box = (await touchGrabber.boundingBox())!;
  // The visible bar is 8px; a touch 10px above its center still lands in the hit area.
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2 - 10);
  const cdp = await touch.newCDPSession(touchPage);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (const dy of [10, 20, 30]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - dy }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(touchGrabber).toHaveAttribute('aria-valuenow', String(before + 30));
  await expect.poll(() => savedHeight(touchPage)).toBe(before + 30);

  // A pen drags it down too.
  await touchGrabber.dispatchEvent('pointerdown', { pointerId: 7, pointerType: 'pen', isPrimary: true, clientX: x, clientY: y, bubbles: true });
  await touchPage.evaluate(({ x, y }) => {
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, pointerType: 'pen', clientX: x, clientY: y + 50 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'pen', clientX: x, clientY: y + 50 }));
  }, { x, y });
  await expect(touchGrabber).toHaveAttribute('aria-valuenow', String(before - 20));
  await expect.poll(() => savedHeight(touchPage)).toBe(before - 20);
  await touch.close();
});

test('a whitespace-only person name reads "Unnamed person" in both orientations', async ({ page, request }) => {
  // A past iteration renders collapsed; the current one stays open.
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Blank name',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: '  ' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
    iterations: [{ id: 'i0', startDate: '2020-01-06' }, { id: 'i1', startDate }],
    assignments: [{ id: 'a1', personId: 'p2', weekId: 'i0:0', projectId: 'x' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Blank name', state } })).json();

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    const [back, forward] = orientation === 'people' ? ['up', 'down'] : ['left', 'right'];
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(page.getByRole('textbox', { name: 'Person name' }).nth(1)).toHaveValue('  ');
    await expect(page.getByRole('textbox', { name: 'Person name' })).toHaveCount(2);
    for (const input of await page.getByRole('textbox', { name: 'Person name' }).all()) {
      await expect(input).toHaveAttribute('placeholder', 'Unnamed person');
      // A name or placeholder too long for the cell ends in "…", not a cut letter.
      expect(await input.evaluate(el => getComputedStyle(el).textOverflow)).toBe('ellipsis');
    }
    await expect(page.getByRole('textbox', { name: 'Person name' }).nth(0)).toHaveAttribute('title', 'Ada');
    await expect(page.getByRole('textbox', { name: 'Person name' }).nth(1)).toHaveAttribute('title', 'Unnamed person');
    await expect(page.getByRole('button', { name: 'Remove Unnamed person', exact: true })).toBeAttached();
    await expect(page.locator(`button[aria-label="Move Unnamed person ${back}"]`)).toHaveCount(1);
    await expect(page.locator(`button[aria-label="Move Unnamed person ${forward}"]`)).toHaveCount(1);
    await expect(page.locator('button[aria-label^="Move   "]')).toHaveCount(0);
    await expect(page.locator('[aria-label^="Add a project for Unnamed person, week of "]').first()).toBeAttached();
    await expect(page.locator('[aria-label^="Add a project for  "]')).toHaveCount(0);
    await expect(page.locator('td[title^="Unnamed person: Exports · 1 wk"]')).toHaveCount(1);
  }
  await page.getByRole('button', { name: 'Remove Unnamed person', exact: true }).click();
  await expect(page.getByTestId('undo-toast')).toContainText('Removed Unnamed person');
  await expect(page.getByTestId('notice-status')).toHaveText('Removed Unnamed person. Undo available.');
});

test('a collapsed iteration tooltip names a blank project "Untitled project" in both orientations', async ({ page, request }) => {
  // A past iteration renders collapsed.
  const state = {
    title: 'Blank project',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: ' ', color: 'blue' }],
    iterations: [{ id: 'i0', startDate: '2020-01-06' }],
    assignments: [{ id: 'a1', personId: 'p1', weekId: 'i0:0', projectId: 'x' }],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Blank project', state } })).json();

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(page.locator('td[title^="Ada: Untitled project · 1 wk"]')).toHaveCount(1);
  }
});

test('a collapsed iteration cell tells screen readers whose it is and which projects it hides, in both orientations', async ({ page, request }) => {
  // A past iteration renders collapsed.
  const state = {
    title: 'Collapsed screen reader',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Bo' }, { id: 'p3', name: 'Cy' }, { id: 'p4', name: 'Di' }],
    projects: [{ id: 'b', name: 'Billing', color: 'blue', milestones: [{ id: 'm1', name: 'M1' }] }],
    iterations: [{ id: 'i0', startDate: '2020-01-06' }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i0:0', projectId: 'b', milestoneId: 'm1' },
      { id: 'a2', personId: 'p1', weekId: 'i0:1', projectId: 'b', milestoneId: 'm1' },
      { id: 'a3', personId: 'p1', weekId: 'i0:1', projectId: '__pto__' },
      { id: 'a4', personId: 'p2', weekId: 'i0:0', projectId: '__fr__' },
      { id: 'a5', personId: 'p4', weekId: 'i0:0', projectId: '__unavailable__' },
      { id: 'a6', personId: 'p4', weekId: 'i0:1', projectId: '__unavailable__' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Collapsed screen reader', state } })).json();

  await page.goto(`/${slug}`);
  for (const orientation of ['people', 'weeks']) {
    if (orientation === 'weeks') {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await expect(page.locator('td[title^="Ada: "]')).toHaveText('Ada: iteration collapsed with Billing (M1), 2 weeks; PTO, 1 week');
    await expect(page.locator('td[title^="Bo: "]')).toHaveText('Bo: iteration collapsed with First responder duty, 1 week');
    await expect(page.locator('td[title^="Bo: "]')).toHaveAttribute('title', /^Bo: First responder duty · 1 wk/);
    await expect(page.locator('td[title^="Di: "]')).toHaveText('Di: iteration collapsed with Not available, 2 weeks');
    await expect(page.locator('td[title^="Di: "]')).toHaveAttribute('title', /^Di: Not available · 2 wks/);
    await expect(page.locator('td[title^="Cy: "]')).toHaveText('Cy: iteration collapsed, no assignments');
    await expect(page.locator('td[title^="Cy: "]')).toHaveAttribute('title', 'Cy: iteration is collapsed. Click to expand.');
  }
});

test('the current iteration’s Now badge has readable contrast in both orientations and themes', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Now badge' } })).json();
  const badge = page.getByTitle('Today is in this iteration');
  const contrast = () =>
    badge.first().evaluate((el) => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      const lum = (color: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(el);
      const [hi, lo] = [lum(style.color), lum(style.backgroundColor)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    });

  await page.goto(`/${slug}`);
  for (const dark of [false, true]) {
    await page.evaluate((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    await page.reload();
    await expect(badge).toHaveCount(1);
    expect(await contrast()).toBeGreaterThanOrEqual(4.5);

    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'Weeks as rows' }).click();
    await expect(badge).toHaveCount(1);
    expect(await contrast()).toBeGreaterThanOrEqual(4.5);

    const badgeCell = page.locator('td', { has: badge });
    await badgeCell.getByRole('button', { name: /^Collapse iteration \d+$/ }).click();
    await expect(badgeCell.getByRole('button', { name: /^Expand iteration \d+$/ })).toHaveCount(1);
    await expect(badge).toHaveCount(1);
    expect(await contrast()).toBeGreaterThanOrEqual(4.5);
    await badgeCell.getByRole('button', { name: /^Expand iteration \d+$/ }).click();
    await expect(badgeCell.getByRole('button', { name: /^Collapse iteration \d+$/ })).toHaveCount(1);

    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('button', { name: 'People as rows' }).click();
  }
});

test('the project editor’s Notes and custom EM placeholders have readable contrast in both themes', async ({ page, request }) => {
  const state = {
    title: 'Placeholders',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Placeholders', state } })).json();
  const placeholderContrast = (el: Element) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const lum = (color: string) => {
      const [r, g, b] = rgba(color).slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    let bgEl: Element | null = el;
    while (bgEl && rgba(getComputedStyle(bgEl).backgroundColor)[3] === 0) bgEl = bgEl.parentElement;
    const bg = bgEl ? getComputedStyle(bgEl).backgroundColor : 'white';
    const [hi, lo] = [lum(getComputedStyle(el, '::placeholder').color), lum(bg)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  for (const dark of [false, true]) {
    // Init scripts run in the order added, so the latest one sets the mode.
    await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
    await page.goto(`/${slug}/p/x`);
    const notes = page.getByPlaceholder('Scope, dependencies, risks, links to docs…');
    const custom = page.getByRole('spinbutton', { name: 'Custom estimate in EM' });
    await expect(notes).toBeVisible();
    for (const field of [notes, custom]) {
      expect(await field.evaluate(placeholderContrast)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('the current week moves to the next week at midnight while the tab stays open', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Midnight' } })).json();
  const { state } = await (await request.get(`/api/plans/${slug}`)).json();
  const [y, m, d] = (state.iterations[0].startDate as string).split('-').map(Number);
  // 23:00 local on the Sunday that ends the first iteration's first week.
  await page.clock.install({ time: new Date(y, m - 1, d + 6, 23, 0) });

  await page.goto(`/${slug}`);
  const current = page.locator('thead [aria-current="date"]');
  await expect(current).toHaveCount(1);
  const firstWeek = await current.textContent();

  await page.clock.fastForward('02:00:00');
  await expect(current).not.toHaveText(firstWeek ?? '');
  await expect(current).toHaveCount(1);
});

test('modal backdrops dim the page in dark mode', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Dark backdrop' } })).json();

  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Set password' }).click();

  const dialog = page.getByRole('dialog', { name: 'Set a password' });
  await expect(dialog).toBeVisible();
  const [r, g, b] = await dialog.evaluate(el => {
    const probe = document.createElement('div');
    probe.style.color = getComputedStyle(el.parentElement!).backgroundColor;
    document.body.append(probe);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = getComputedStyle(probe).color;
    probe.remove();
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  });
  expect(Math.max(r, g, b)).toBeLessThan(64);
  // The dialog shadow stays dark (low lightness) instead of becoming a light glow.
  expect(await dialog.evaluate(el => getComputedStyle(el).boxShadow)).toMatch(/oklab\(0\.[0-3]\d* [^)]*\/ 0\.3\)/);
});

test('the saved dark mode applies on every screen from the first paint', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Dark everywhere' } })).json();
  const html = page.locator('html');

  await page.addInitScript(() => localStorage.setItem('gantt-maker-dark-v1', '1'));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Orcanize');
  await expect(html).toHaveClass(/\bdark\b/);

  // While the plan is still loading it is already dark, so it can't flash light.
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/plans/${slug}`, async route => { await held; await route.continue(); });
  await page.goto(`/${slug}`);
  await expect(html).toHaveClass(/\bdark\b/);
  release();
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.unrouteAll();

  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Orcanize');
  await expect(html).toHaveClass(/\bdark\b/);
});

test('with dark mode off, Home stays light after leaving a plan', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Light everywhere' } })).json();
  const html = page.locator('html');

  await page.goto('/');
  await expect(html).not.toHaveClass(/\bdark\b/);
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await expect(html).not.toHaveClass(/\bdark\b/);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Orcanize');
  await expect(html).not.toHaveClass(/\bdark\b/);
});

test('capacity bar totals and the descoped total keep two decimals', async ({ page, request }) => {
  const state = {
    title: 'Fractions',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'a', name: 'Alpha', color: 'blue', driId: null, estimateEM: 0.25, priority: 1 },
      { id: 'd', name: 'Delta', color: 'green', driId: null, estimateEM: 1.25, priority: 2, descoped: true },
    ],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [{ id: 'as1', personId: 'p1', weekId: 'i1:0', projectId: 'a' }],
    quarter: { engineers: 2, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Fractions', state } })).json();

  await page.goto(`/${slug}`);
  await expect(page.getByRole('button', { name: /^Estimate: 0\.25 EM of [\d.]+ EM capacity\. Edit the quarter$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Actual: 0\.25 EM of [\d.]+ EM capacity\. Edit the quarter$/ })).toBeVisible();
  await expect(page.locator('[data-descoped-drawer] > button')).toContainText('≈ 1.25 EM cut');
});

test('capacity bars open Quarter setup from the keyboard and name every segment', async ({ page, request }) => {
  const state = {
    title: 'Bars',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'big', name: 'Big', color: 'blue', driId: null, estimateEM: 5 },
      { id: 'tiny', name: 'Tiny', color: 'green', driId: null, estimateEM: 0.1 },
    ],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
    quarter: { engineers: 2, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Bars', state } })).json();

  await page.goto(`/${slug}`);
  const estimate = page.getByRole('button', { name: /^Estimate: 5\.1 EM of [\d.]+ EM capacity\. Edit the quarter$/ });
  await expect(estimate).toHaveAccessibleDescription('Big: 5 EM; Tiny: 0.1 EM');
  await expect(page.getByRole('button', { name: /^Actual: 0 EM/ })).toHaveAccessibleDescription(/Nothing planned yet\. Click a chart cell above/);

  await estimate.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(estimate).toBeFocused();

  await page.keyboard.press(' ');
  await expect(dialog).toBeVisible();
});

test('Estimate bar segment numbers show two decimals like the projects table', async ({ page, request }) => {
  const state = {
    title: 'Decimals',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'a', name: 'Alpha', color: 'blue', driId: null, priority: 1, estimateEM: 12.75 }],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
    quarter: { engineers: 8, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Decimals', state } })).json();

  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/${slug}`);
  const segment = page.getByRole('button', { name: /^Estimate:/ }).locator('> div', { hasText: 'Alpha' });
  await expect(segment.getByText('12.75', { exact: true })).toBeVisible();
  await expect(segment.getByText('12.8', { exact: true })).toHaveCount(0);
});

test('Show what fits names the projects past the capacity line as over capacity', async ({ page, request }) => {
  const state = {
    title: 'Fits',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'a', name: 'Alpha', color: 'blue', driId: null, priority: 1, estimateEM: 0.5 },
      { id: 'b', name: 'Beta', color: 'green', driId: null, priority: 2, estimateEM: 1 },
      { id: 'c', name: 'Gamma', color: 'red', driId: null, priority: 3, estimateEM: 1 },
    ],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
    quarter: { engineers: 1, weeksInQuarter: 4, firstResponderWeeks: 0, weeksPerEM: 4, buffers: [] },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Fits', state } })).json();

  await page.goto(`/${slug}`);
  const fits = page.getByRole('checkbox', { name: 'Show what fits' });
  await expect(fits).toBeChecked();
  await expect(page.getByRole('button', { name: 'Alpha', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Beta, over capacity', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gamma, over capacity', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /over capacity/ })).toHaveCount(2);

  await fits.uncheck();
  await expect(page.getByRole('button', { name: /over capacity/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Beta', exact: true })).toBeVisible();
});

test('a text selection drag that ends on the backdrop keeps Quarter setup open', async ({ page, request }) => {
  const state = {
    title: 'Drag',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'big', name: 'Big', color: 'blue', driId: null, estimateEM: 2 }],
    iterations: [{ id: 'i1', startDate: '2026-09-14' }],
    assignments: [],
    quarter: {
      engineers: 2, weeksInQuarter: 13, firstResponderWeeks: 0, weeksPerEM: 4,
      buffers: [{ id: 'b1', label: 'Support rotation and interviews', pct: 10 }],
    },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Drag', state } })).json();

  await page.goto(`/${slug}`);
  const dialog = page.getByRole('dialog', { name: 'Quarter' });
  const openQuarter = async () => {
    await page.getByRole('button', { name: /^Estimate: / }).click();
    await expect(dialog).toBeVisible();
  };
  await openQuarter();

  const label = dialog.getByRole('textbox', { name: 'Label for buffer 1' });
  const box = (await label.boundingBox())!;
  const panel = (await dialog.boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(panel.x - 10, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();

  await page.mouse.click(panel.x - 10, panel.y + 10);
  await expect(dialog).toBeHidden();

  await openQuarter();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('an Enter that confirms an IME composition keeps the project editor open', async ({ page, request }) => {
  const state = {
    title: 'IME',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Alpha', color: '#bfdbfe' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'IME', state } })).json();
  const dialog = page.getByRole('dialog');

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: /Alpha/ }).and(page.getByTitle('Alpha — click to edit')).click();
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('開発');
  await name.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
  await name.dispatchEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true });
  await expect(dialog).toHaveCount(1);

  await name.press('Enter');
  await expect(dialog).toHaveCount(0);
});

test('an Escape that cancels an IME composition keeps the project editor open', async ({ page, request }) => {
  const state = {
    title: 'IME Escape',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Alpha', color: '#bfdbfe' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'IME Escape', state } })).json();
  const dialog = page.getByRole('dialog');

  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: /Alpha/ }).and(page.getByTitle('Alpha — click to edit')).click();
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('かいはつ');
  await name.dispatchEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
  await name.dispatchEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true });
  await expect(dialog).toHaveCount(1);

  await name.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('an empty week note’s Notes… hint and editor placeholder have readable contrast in both themes and orientations', async ({ page, request }) => {
  const state = {
    title: 'Week note hint',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '2099-01-05' }],
    assignments: [],
  };
  const placeholderContrast = (el: Element) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const lum = (color: string) => {
      const [r, g, b] = rgba(color).slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    let bgEl: Element | null = el;
    while (bgEl && rgba(getComputedStyle(bgEl).backgroundColor)[3] === 0) bgEl = bgEl.parentElement;
    const bg = bgEl ? getComputedStyle(bgEl).backgroundColor : 'white';
    const [hi, lo] = [lum(getComputedStyle(el, '::placeholder').color), lum(bg)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  for (const dark of [false, true]) {
    for (const transposed of [false, true]) {
      const { slug } = await (await request.post('/api/plans', { data: { name: 'Week note hint', state } })).json();
      // Init scripts run in the order added, so the latest one sets the mode.
      await page.addInitScript((on) => localStorage.setItem('gantt-maker-dark-v1', on ? '1' : '0'), dark);
      await page.goto(`/${slug}`);
      if (transposed) {
        await page.getByRole('button', { name: 'More options' }).click();
        await page.getByRole('button', { name: 'Weeks as rows' }).click();
      }
      const note = page.getByRole('button', { name: /^Note for week of / }).first();
      await note.hover();
      const hint = note.locator('..').getByText('Notes…', { exact: true });
      await expect(hint).toBeVisible();
      const ratio = await hint.evaluate(contrast);
      expect(ratio.ratio, `${ratio.label} (dark ${dark}, transposed ${transposed})`).toBeGreaterThan(4.5);

      await note.click();
      const editor = page.getByPlaceholder('Notes… (supports markdown)');
      await expect(editor).toBeFocused();
      expect(await editor.evaluate(placeholderContrast)).toBeGreaterThanOrEqual(4.5);
      await page.keyboard.press('Escape');
      if (transposed) {
        await page.getByRole('button', { name: 'More options' }).click();
        await page.getByRole('button', { name: 'People as rows' }).click();
      }
    }
  }
});

test('the scope panel shows why it could not load scope as text', async ({ page, request }) => {
  await page.route('**/api/config', route => route.fulfill({ json: { scope: { enabled: true, repos: [] } } }));
  let fail: 'unauthorized' | 'network' = 'unauthorized';
  await page.route('**/api/plans/*/scope**', route =>
    fail === 'network' ? route.abort() : route.fulfill({ status: 401, json: { error: 'unauthorized' } }));
  const state = {
    title: 'Scope error',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', url: 'https://github.com/acme/app/issues/9' }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Scope error', state } })).json();

  await page.goto(`/${slug}/p/x`);
  const scope = page.getByRole('dialog', { name: 'Exports' }).getByRole('region', { name: 'Scope' });
  await expect(scope.getByText("Couldn't load scope: Unlock this plan to see scope.")).toBeVisible();
  await expect(scope.getByRole('button', { name: 'Try again' })).toHaveCount(0);

  fail = 'network';
  await page.reload();
  await expect(scope.getByText("Couldn't load scope: Couldn't reach the planner's server.")).toBeVisible();
  await expect(scope.getByRole('button', { name: 'Try again' })).toBeVisible();
});

async function openScopeFocusPlan(page: Page, request: APIRequestContext) {
  await page.route('**/api/config', route => route.fulfill({ json: { scope: { enabled: true, repos: [] } } }));
  const url = 'https://github.com/acme/app/issues/9';
  const at = '2026-01-05T00:00:00Z';
  const ready = {
    status: 'ready',
    checkedAt: new Date().toISOString(),
    refreshError: null,
    refreshing: false,
    history: {
      fetchedAt: at,
      root: { id: 'R', number: 9 },
      contextId: 'R',
      unreadable: 0,
      issues: [
        { id: 'R', number: 9, title: 'Exports', url, createdAt: at, state: 'open', children: ['A'], events: [{ t: 'add', at, id: 'A' }] },
        { id: 'A', number: 10, title: 'Task', url: 'https://github.com/acme/app/issues/10', createdAt: at, state: 'open', children: [], events: [] },
      ],
    },
  };
  let mode: 'fail' | 'ok' = 'fail';
  let release: () => void = () => {};
  await page.route('**/api/plans/*/scope**', async route => {
    if (mode === 'fail') return route.abort();
    await new Promise<void>(resolve => (release = resolve));
    return route.fulfill({ json: ready });
  });
  const state = {
    title: 'Scope focus',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', url }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Scope focus', state } })).json();

  await page.goto(`/${slug}/p/x`);
  const scope = page.getByRole('dialog', { name: 'Exports' }).getByRole('region', { name: 'Scope' });
  const tryAgain = scope.getByRole('button', { name: /^(Try again|Trying again…)$/ });
  await expect(tryAgain).toHaveText('Try again');
  return {
    scope,
    tryAgain,
    succeed: () => { mode = 'ok'; },
    release: () => release(),
  };
}

test('the scope panel keeps keyboard focus on Refresh and moves it from Try again to Refresh', async ({ page, request }) => {
  const { scope, tryAgain, succeed, release } = await openScopeFocusPlan(page, request);

  // A retry that fails again leaves focus on Try again.
  await tryAgain.focus();
  await page.keyboard.press('Enter');
  await expect(tryAgain).toHaveText('Try again');
  await expect(tryAgain).toBeFocused();

  // A retry that succeeds moves focus to the Refresh button replacing it.
  succeed();
  await page.keyboard.press('Enter');
  await expect(tryAgain).toHaveText('Trying again…');
  await expect(tryAgain).toBeFocused();
  release();
  const refresh = scope.getByRole('button', { name: 'Refresh scope from GitHub' });
  await expect(refresh).toBeFocused();
  await expect(refresh).toContainText('Updated');

  // Refreshing keeps focus on the button while it runs and after it ends.
  await page.keyboard.press('Enter');
  await expect(refresh).toContainText('Refreshing…');
  await expect(refresh).toHaveAttribute('aria-disabled', 'true');
  await expect(refresh).toBeFocused();
  release();
  await expect(refresh).toContainText('Updated');
  await expect(refresh).not.toHaveAttribute('aria-disabled');
  await expect(refresh).toBeFocused();
});

test('a successful scope Try again leaves focus where the user moved it meanwhile', async ({ page, request }) => {
  const { scope, tryAgain, succeed, release } = await openScopeFocusPlan(page, request);
  succeed();
  await tryAgain.focus();
  await page.keyboard.press('Enter');
  await expect(tryAgain).toHaveText('Trying again…');
  const notes = page.getByRole('dialog', { name: 'Exports' }).getByRole('textbox', { name: 'Notes' });
  await notes.focus();
  release();
  await expect(scope.getByRole('button', { name: 'Refresh scope from GitHub' })).toContainText('Updated');
  await expect(notes).toBeFocused();
});

test('the scope milestone table keeps milestone names readable on narrow screens', async ({ page, request }) => {
  await page.route('**/api/config', route => route.fulfill({ json: { scope: { enabled: true, repos: [] } } }));
  const url = 'https://github.com/acme/app/issues/9';
  const at = '2026-01-05T00:00:00Z';
  const batch = (id: string, number: number, title: string, task: string) => [
    { id, number, title, url: `https://github.com/acme/app/issues/${number}`, issueType: 'Batch', createdAt: at, state: 'open', children: [task], events: [{ t: 'add', at, id: task }] },
    { id: task, number: number + 100, title: 'Task', url: `https://github.com/acme/app/issues/${number + 100}`, createdAt: at, state: 'open', children: [], events: [] },
  ];
  await page.route('**/api/plans/*/scope**', route => route.fulfill({ json: {
    status: 'ready',
    checkedAt: new Date().toISOString(),
    refreshError: null,
    refreshing: false,
    history: {
      fetchedAt: at,
      root: { id: 'R', number: 9 },
      contextId: 'R',
      unreadable: 0,
      issues: [
        { id: 'R', number: 9, title: 'Exports', url, createdAt: at, state: 'open', children: ['M1', 'M2'], events: [{ t: 'add', at, id: 'M1' }, { t: 'add', at, id: 'M2' }] },
        ...batch('M1', 10, 'Invoice export backend pipeline', 'T1'),
        ...batch('M2', 11, 'Invoice export settings screen', 'T2'),
      ],
    },
  } }));
  const state = {
    title: 'Scope table',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [{ id: 'x', name: 'Exports', color: 'blue', url }],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Scope table', state } })).json();

  for (const width of [375, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/${slug}/p/x`);
    const table = page.getByRole('dialog', { name: 'Exports' }).getByRole('table');
    const name = table.getByRole('button', { name: /backend pipeline/ });
    await expect(name).toBeVisible();
    expect((await name.boundingBox())!.width, `name width at ${width}px`).toBeGreaterThanOrEqual(100);
    await expect(name).toHaveAttribute('title', /Invoice export backend pipeline/);

    // The header cells don't overlap.
    const headers = await table.getByRole('columnheader').evaluateAll(ths =>
      ths.map(th => {
        const r = th.getBoundingClientRect();
        return { left: r.left, right: r.right, overflows: th.scrollWidth > th.clientWidth };
      }));
    expect(headers[0].overflows, `Milestone header at ${width}px`).toBe(false);
    for (let i = 1; i < headers.length; i++) expect(headers[i].left).toBeGreaterThanOrEqual(headers[i - 1].right - 0.5);

    // The Status column is visible or scrolls into view.
    const status = table.getByRole('columnheader', { name: 'Status' });
    await status.scrollIntoViewIfNeeded();
    const wrapper = table.locator('xpath=..');
    const box = (await status.boundingBox())!;
    const wrap = (await wrapper.boundingBox())!;
    expect(box.x + box.width, `Status at ${width}px`).toBeLessThanOrEqual(wrap.x + wrap.width + 0.5);
  }
});

test('a plan whose current iteration id contains a quote still renders', async ({ page, request }) => {
  const today = new Date();
  const startDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Quoted iteration',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'it"1\\', startDate }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Quoted iteration', state } })).json();
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await expect(page.locator('[data-iter-id="it\\"1\\\\"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('quarter setup warns when buffers top 100% or first-responder weeks exceed team weeks', async ({ page, request }) => {
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Quarter overflow' } })).json();

  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Person 1"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });

  await dialog.getByRole('spinbutton', { name: 'Engineers', exact: true }).fill('3');
  await dialog.getByRole('spinbutton', { name: 'Weeks in quarter', exact: true }).fill('13');
  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add buffer', exact: true }).click();
  const pcts = dialog.getByRole('spinbutton', { name: /^Percent for/ });
  await expect(pcts).toHaveCount(2);
  const bufferWarning = dialog.getByText('Buffers add up to more than 100%, so capacity is 0');

  await pcts.nth(0).fill('60');
  await pcts.nth(1).fill('40');
  await expect(dialog.getByText('100% subtracted')).toBeVisible();
  await expect(bufferWarning).toHaveCount(0);
  await pcts.nth(0).fill('33.33');
  await pcts.nth(1).fill('12.5');
  await expect(dialog.getByText('45.83% subtracted')).toBeVisible();
  await expect(dialog.getByRole('cell', { name: '54.17%', exact: true })).toBeVisible();
  await expect(dialog.locator('span', { hasText: /^54\.17%$/ })).toBeVisible();
  await pcts.nth(0).fill('60');
  await pcts.nth(1).fill('90');
  await expect(bufferWarning).toBeVisible();
  await pcts.nth(1).fill('10');
  await expect(bufferWarning).toHaveCount(0);

  const frWeeks = dialog.getByRole('spinbutton', { name: 'First responder weeks', exact: true });
  const frWarning = "More than the team's 39 person-weeks, so capacity is 0";
  await frWeeks.fill('39');
  await expect(frWeeks).not.toHaveAccessibleDescription(new RegExp(frWarning));
  await frWeeks.fill('50');
  await expect(frWeeks).toHaveAccessibleDescription(frWarning);
  await frWeeks.fill('5');
  await expect(frWeeks).toHaveAccessibleDescription('Total person-weeks reserved for on-call rotation');
});

test('the More options menu draws above the chart on a phone-width screen, in both orientations', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone menu' } })).json();
  await page.goto(`/${slug}`);
  await expect(page.getByRole('textbox', { name: 'Person name' }).first()).toBeVisible();

  for (const transposed of [false, true]) {
    if (transposed) {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('button', { name: 'Weeks as rows' }).click();
    }
    await page.getByRole('button', { name: 'More options' }).click();
    const first = page.getByRole('button', { name: 'Past iteration' });
    await expect(first).toBeVisible();
    const covered = await first.evaluate((item) => {
      const menu = item.parentElement!;
      const misses: string[] = [];
      for (const el of [menu, ...Array.from(menu.children)]) {
        const r = el.getBoundingClientRect();
        if (r.height === 0 || r.bottom > window.innerHeight) continue;
        for (const x of [r.left + 4, r.right - 4]) {
          const hit = document.elementFromPoint(x, r.top + r.height / 2);
          if (!hit || !menu.contains(hit)) misses.push(`${(el.textContent ?? '').trim() || 'menu'} @${Math.round(x)}`);
        }
      }
      return misses;
    });
    expect(covered).toEqual([]);

    const people = page.getByRole('textbox', { name: 'Person name' });
    const count = await people.count();
    const box = (await first.boundingBox())!;
    await page.mouse.click(box.x + 12, box.y + box.height / 2);
    await expect(page.getByRole('button', { name: 'Past iteration' })).toBeHidden();
    await expect(people).toHaveCount(count);
  }
});

test('the Projects panel header keeps Show what fits on one line and Add project in view on a 390 px wide screen', async ({ request, browser, baseURL }) => {
  const state = {
    title: 'Phone panel',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'pr1', name: 'Alpha', color: '#fde68a' },
      { id: 'pr2', name: 'Beta', color: '#bfdbfe', descoped: true },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone panel', state } })).json();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const phone = await context.newPage();
  await phone.goto(`${baseURL}/${slug}`);
  const fits = phone.getByRole('checkbox', { name: 'Show what fits' });
  await expect(fits).toBeVisible();
  const label = phone.locator('label', { has: fits });
  const lineHeight = await label.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  const textHeight = await label.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().height;
  });
  expect(textHeight).toBeLessThan(lineHeight * 1.5);
  const add = phone.getByRole('button', { name: 'Add project' });
  const box = await add.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  const header = add.locator('xpath=ancestor::div[contains(@class, "border-b")][1]');
  expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await phone.screenshot({ path: test.info().outputPath('projects-panel-390.png') });
  await context.close();
});

test('capacity bar segments on a phone draw whole labels or none, and keep them on a wide screen', async ({ page, request }) => {
  const state = {
    title: 'Narrow bars',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [
      { id: 'pr1', name: 'Invoices', color: '#fde68a', estimateEM: 2, priority: 1 },
      { id: 'pr2', name: 'Search', color: '#bfdbfe', estimateEM: 1, priority: 2 },
      { id: 'pr3', name: 'Exports', color: '#bbf7d0', estimateEM: 0.5, priority: 3 },
    ],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'pr3' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'pr3' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Narrow bars', state } })).json();
  const bars = page.locator('[aria-label^="Estimate:"], [aria-label^="Actual:"]');
  const labels = () => bars.evaluateAll(els => els.flatMap(bar =>
    Array.from(bar.children).filter(seg => seg.textContent).map(seg => {
      const s = seg.getBoundingClientRect();
      const spans = Array.from(seg.querySelectorAll('span span')) as HTMLElement[];
      return {
        text: seg.textContent,
        // Every number is whole and inside its segment; a name shows a few characters at least.
        whole: spans.every(span => {
          const r = span.getBoundingClientRect();
          const inside = r.left >= s.left - 0.5 && r.right <= s.right + 0.5;
          return span.classList.contains('truncate') ? inside && span.clientWidth >= 12 : inside && span.scrollWidth <= span.clientWidth;
        }),
      };
    })));

  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`/${slug}`);
  await expect(bars).toHaveCount(2);
  const phone = await labels();
  expect(phone.filter(l => !l.whole)).toEqual([]);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await labels()).map(l => l.text)).toEqual(['Invoices2', 'Search1', 'Exports0.5', 'Exports0.5']);
  expect((await labels()).every(l => l.whole)).toBe(true);
});

test('weeks-as-rows week labels on a 375 px screen keep each date whole and break only after a cross-month dash', async ({ browser, request, baseURL }) => {
  const iterations = Array.from({ length: 26 }, (_, i) => {
    const d = new Date(2026, 11, 14 + i * 14);
    return { id: `i${i}`, startDate: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` };
  });
  const state = { title: 'Phone weeks', people: [{ id: 'p1', name: 'Ada' }], projects: [], iterations, assignments: [] };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone weeks', state } })).json();
  const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00'));
  await page.goto(`${baseURL}/${slug}`);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();
  const labels = page.locator('td [data-week-label]');
  await expect(labels).toHaveCount(52);
  await expect(page.locator('td[aria-current="date"] [data-week-label]')).toHaveText('Dec 14–18');

  const layout = await labels.evaluateAll(els => els.map(el => {
    const cell = el.closest('td')!;
    const style = getComputedStyle(cell);
    const content = cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const parts = el.querySelector('wbr') ? [...el.querySelectorAll(':scope > span')] : [el];
    return {
      text: el.textContent,
      cellWidth: cell.getBoundingClientRect().width,
      lines: new Set(parts.map(p => Math.round(p.getBoundingClientRect().top))).size,
      partLines: parts.map(p => p.getClientRects().length),
      fits: parts.every(p => p.getBoundingClientRect().width <= content + 0.5),
    };
  }));
  for (const l of layout) {
    expect(l.partLines.every(n => n === 1), l.text!).toBe(true);
    expect(l.fits, l.text!).toBe(true);
    expect(l.cellWidth, l.text!).toBeLessThan(90);
    if (!l.text!.slice(l.text!.indexOf('–') + 1).includes(' ')) expect(l.lines, l.text!).toBe(1);
  }
  expect(layout.find(l => l.text === 'Dec 28–Jan 1')).toBeTruthy();
  await context.close();
});

test('on a phone the people-as-rows iteration header starts on screen and stays readable while scrolling sideways', async ({ page, request }) => {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const state = {
    title: 'Phone header',
    people: [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Grace' }],
    projects: [{ id: 'x1', name: 'Invoice exports for enterprise customers', color: 'blue' }],
    iterations: [{ id: 'i1', startDate: iso(monday) }, { id: 'i2', startDate: iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 14)) }],
    assignments: [
      { id: 'a1', personId: 'p1', weekId: 'i1:0', projectId: 'x1' },
      { id: 'a2', personId: 'p1', weekId: 'i1:1', projectId: 'x1' },
    ],
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone header', state } })).json();

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/${slug}`);
  const collapse = page.getByRole('button', { name: 'Collapse iteration 1', exact: true });
  await expect(collapse).toBeInViewport({ ratio: 1 });
  const corner = await page.locator('th[data-chart-corner]').boundingBox();
  expect((await collapse.boundingBox())!.x).toBeGreaterThanOrEqual(corner!.x + corner!.width);

  // Scrolled halfway through the first iteration, its label is still beside the Person column.
  const header = page.locator('th[data-iter-id="i1"]');
  const width = (await header.boundingBox())!.width;
  await page.locator('th[data-chart-corner]').evaluate((el, dx) => {
    let pane = el.parentElement;
    while (pane && getComputedStyle(pane).overflowX !== 'auto') pane = pane.parentElement;
    pane!.scrollLeft = dx;
  }, width / 2);
  await expect(collapse).toBeInViewport({ ratio: 1 });
  const after = await page.locator('th[data-chart-corner]').boundingBox();
  expect((await collapse.boundingBox())!.x).toBeGreaterThanOrEqual(after!.x + after!.width);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('th[data-chart-corner]').evaluate(el => {
    let pane = el.parentElement;
    while (pane && getComputedStyle(pane).overflowX !== 'auto') pane = pane.parentElement;
    pane!.scrollLeft = 0;
  });
  // Desktop keeps the label centered over the iteration.
  const box = (await header.boundingBox())!;
  const label = (await collapse.locator('..').boundingBox())!;
  expect(Math.abs(label.x + label.width / 2 - (box.x + box.width / 2))).toBeLessThan(4);
});

test('quarter setup buffers stay readable on a phone, with ellipsis and tooltips', async ({ page, request }) => {
  const state = {
    title: 'Phone buffers',
    people: [{ id: 'p1', name: 'Ada' }],
    projects: [],
    iterations: [{ id: 'i1', startDate: '2026-01-05' }],
    assignments: [],
    quarter: {
      engineers: 5,
      weeksInQuarter: 13,
      firstResponderWeeks: 0,
      weeksPerEM: 4,
      buffers: [
        { id: 'b1', label: 'Meetings', pct: 12.5 },
        { id: 'b2', label: 'Hiring & onboarding buffer', pct: 5, note: 'Interrupts from two open reqs this quarter' },
      ],
    },
  };
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone buffers', state } })).json();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/${slug}`);
  await expect(page.locator('input[value="Ada"]')).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: /set up quarter|quarter setup/i }).click();
  const dialog = page.getByRole('dialog', { name: 'Quarter setup' });

  const label1 = dialog.getByLabel('Label for buffer 1');
  const label2 = dialog.getByLabel('Label for buffer 2');
  const note1 = dialog.getByLabel('Note for Meetings');
  const note2 = dialog.getByLabel('Note for Hiring & onboarding buffer');
  const fits = (el: HTMLInputElement) => {
    const style = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const text = el.value || el.placeholder;
    const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return ctx.measureText(text).width <= room;
  };

  // A short label and the note placeholder fit whole.
  expect(await label1.evaluate(fits)).toBe(true);
  expect(await note1.evaluate(fits)).toBe(true);
  await expect(label1).toHaveAttribute('title', 'Meetings');
  await expect(note1).not.toHaveAttribute('title');

  // Text too long for the cell ends in "…" and shows the full text as a tooltip.
  await expect(label2).toHaveAttribute('title', 'Hiring & onboarding buffer');
  await expect(note2).toHaveAttribute('title', 'Interrupts from two open reqs this quarter');
  for (const input of [label2, note2]) {
    expect(await input.evaluate(el => getComputedStyle(el).textOverflow)).toBe('ellipsis');
  }

  // The table fits the dialog instead of scrolling sideways.
  expect(await dialog.locator('table').evaluate(t => t.scrollWidth <= t.parentElement!.clientWidth)).toBe(true);
});

test('weeks as rows keeps the current iteration label on one line next to NOW on a phone', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const { slug } = await (await request.post('/api/plans', { data: { name: 'Phone label' } })).json();
  await page.goto(`/${slug}`);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Weeks as rows' }).click();

  const label = page.getByText('Iter 1', { exact: true });
  const oneLine = async () => {
    await expect(label).toBeVisible();
    await expect(label.locator('xpath=..').getByText('Now', { exact: true })).toBeVisible();
    const lineHeight = await label.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
    expect((await label.boundingBox())!.height).toBeLessThan(lineHeight * 1.5);
  };
  await oneLine();
  await page.getByRole('button', { name: 'Collapse iteration 1', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Expand iteration 1', exact: true })).toBeVisible();
  await oneLine();
});
