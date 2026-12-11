import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE5_BROWSER !== '1', 'Run against the Phase 5 backend harness.');

for (const width of [390, 1440]) {
  test(`reviews a specification and re-analyses client answers at ${width}px`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/sign-up');
    await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Password', { exact: true }).fill('Local-test-password1');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Saved projects', exact: true })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Project workflow' });
    await nav.getByRole('link', { name: 'New project' }).click();
    await page.getByRole('textbox', { name: 'Client’s project request' }).fill(
      'Build a vendor directory. Deliver an accessible vendor listing. Include a contact page.',
    );
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByLabel('Project name').fill('Vendor project');
    await page.getByRole('button', { name: 'Save project' }).click();
    await page.getByRole('checkbox', { name: /Send the client/ }).check();
    await page.getByRole('button', { name: 'Start analysis' }).click();
    await expect(page.getByRole('heading', { name: 'Project specification' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const grid = page.locator('.spec-grid');
    const columns = await grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').map(parseFloat));
    if (width === 1440) expect(columns[0] / columns[1]).toBeCloseTo(3, 1);
    else expect(columns).toHaveLength(1);

    await page.locator('summary').filter({ hasText: 'Vendor listing' }).click();
    await expect(page.getByRole('heading', { name: 'Keyboard accessibility review' })).toBeVisible();
    await page.getByRole('button', { name: 'Consider', exact: true }).click();
    await expect(page.getByText('considered', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Modify' }).click();
    await page.getByRole('textbox', { name: 'Proposed change' }).fill('Check keyboard access on checkout.');
    await page.getByRole('button', { name: 'Save modification' }).click();
    await expect(page.getByText('Check keyboard access on checkout.')).toBeVisible();
    await page.getByRole('button', { name: 'Copy recommendation' }).click();
    await expect(page.getByRole('status')).toContainText('Recommendation copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Trade-offs');
    const checkbox = page.getByRole('checkbox', { name: 'Vendor listing' });
    await checkbox.click();
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeEnabled();
    await expect(page.getByRole('heading', { name: 'To be confirmed' })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('specification.png'), fullPage: true, animations: 'disabled' });
    await page.reload();
    await expect(checkbox).toBeChecked();

    await nav.getByRole('link', { name: 'Client questions' }).click();
    await expect(page.getByRole('heading', { name: 'Client questions' })).toBeVisible();
    await page.getByRole('button', { name: 'Copy all questions' }).click();
    await expect(page.getByRole('status')).toContainText('Client questions copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('What criteria define an accessible listing?');
    await page.getByRole('link', { name: 'Record response' }).click();
    const answer = page.getByRole('textbox', { name: 'What criteria define an accessible listing?' });
    await expect(answer).toBeFocused();
    await answer.fill('We still need to decide.');
    await page.getByRole('button', { name: 'Save responses' }).click();
    await expect(page.getByText('Answer saved', { exact: true })).toBeVisible();
    await page.reload();
    await expect(answer).toHaveValue('We still need to decide.');

    await page.getByRole('button', { name: 'Remove response' }).click();
    await page.getByRole('button', { name: 'Save responses' }).click();
    await expect(page.getByText('Awaiting answer', { exact: true })).toBeVisible();
    await answer.fill('Use WCAG AA as the accessibility acceptance criterion.');
    await page.getByRole('checkbox', { name: /Send the request/ }).check();
    await page.getByRole('button', { name: 'Re-analyse responses' }).click();
    await expect(page.getByText('Previous question', { exact: true })).toBeVisible();
    await nav.getByRole('link', { name: 'Specification', exact: true }).click();
    await expect(page.getByText('Accessibility acceptance criterion', { exact: true })).toBeVisible();

    await nav.getByRole('link', { name: 'Client responses' }).click();
    await answer.fill('Never build a vendor directory.');
    await page.getByRole('checkbox', { name: /Send the request/ }).check();
    await page.getByRole('button', { name: 'Re-analyse responses' }).click();
    await expect(page.getByRole('heading', { name: 'Clarification required' })).toBeVisible();
    await expect(page.getByText('Never build a vendor directory.', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Project specification' })).toHaveCount(0);
  });
}
