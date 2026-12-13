import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE4_BROWSER !== '1', 'Run against the Phase 4 backend harness.');

for (const width of [390, 1440]) {
  test(`keeps conflicting scope blocked until the client decides at ${width}px`, async ({ page }) => {
    const original = 'Build a vendor directory. Deliver an accessible vendor listing. Never build a vendor directory.';
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/sign-up');
    await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Password', { exact: true }).fill('Local-test-password1');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Saved projects', exact: true })).toBeVisible();
    await page.getByRole('navigation', { name: 'Project workflow' }).getByRole('link', { name: 'New project' }).click();
    await page.getByRole('textbox', { name: 'Client’s project request' }).fill(original);
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByLabel('Project name').fill('Market scope');
    await page.getByRole('button', { name: 'Save project' }).click();
    await expect(page.getByRole('main', { name: 'Market scope' })).toBeVisible();

    await page.getByRole('checkbox', { name: /Send the client/ }).check();
    await page.getByRole('button', { name: 'Start analysis' }).click();
    await expect(page.getByRole('heading', { name: 'Clarification required' })).toBeVisible();
    await expect(page.getByText('Build a vendor directory', { exact: true })).toBeVisible();
    await expect(page.getByText('Never build a vendor directory', { exact: true })).toBeVisible();
    await expect(page.getByText('Vendor listing', { exact: true })).toBeVisible();
    await expect(page.getByText(original, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Client’s project request' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: test.info().outputPath('blocked.png'), fullPage: true, animations: 'disabled' });

    await page.getByRole('textbox', { name: 'Client’s clarification' }).fill('We’re not sure yet.');
    await page.getByRole('button', { name: 'Recheck saved clarifications' }).click();
    await expect(page.getByRole('heading', { name: 'Contradictions still need clarification' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Client’s clarification' })).toHaveValue('');
    await expect(page.locator('.conflict-evidence figure').nth(0)).toContainText('Never build a vendor directory');
    await expect(page.locator('.conflict-evidence figure').nth(1)).toContainText('We’re not sure yet.');
    await expect(page.getByText('Why it’s still open', { exact: true })).toBeVisible();
    await expect(page.getByText('First statement', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Contradictions still need clarification' })).toBeVisible();
    await expect(page.getByText(original, { exact: true })).toHaveCount(0);
    await expect(page.locator('.conflict-evidence figure').nth(1)).toContainText('We’re not sure yet.');

    await page.getByRole('textbox', { name: 'Client’s clarification' }).fill('Remove the vendor directory from scope.');
    await page.getByRole('button', { name: 'Recheck saved clarifications' }).click();
    await expect(page.getByRole('heading', { name: 'Specification', exact: true })).toBeVisible();
    await page.getByText('Original client material', { exact: true }).click();
    await expect(page.getByText(original, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recheck saved clarifications' })).toHaveCount(0);
  });
}
