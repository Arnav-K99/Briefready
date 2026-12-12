import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE8_BROWSER !== '1', 'Run against the Phase 7 backend harness.');

for (const width of [390, 1440]) {
  test(`generates and exports the approved SRS at ${width}px`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/sign-up');
    await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Password', { exact: true }).fill('Local-test-password1');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Saved projects', exact: true })).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Project workflow' });
    const srsLink = nav.getByRole('link', { name: 'SRS', exact: true });
    await nav.getByRole('link', { name: 'New project' }).click();
    await page.getByRole('textbox', { name: 'Client’s project request' }).fill(
      'Build a vendor directory. Deliver an accessible vendor listing. Include a contact page. Build a vendor profile with a Photo gallery. Vendor profile depends on Vendor directory.',
    );
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByLabel('Project name').fill('Market SRS');
    await page.getByRole('button', { name: 'Save project' }).click();
    await expect(page.getByRole('heading', { name: 'Market SRS', exact: true })).toBeVisible();
    const url = page.url();
    await page.goto(`${url}?view=srs`);
    await expect(page.getByText('Approve the current Project Brief to unlock its SRS.')).toBeVisible();
    await expect(srsLink).toHaveCount(0);
    await nav.getByRole('link', { name: 'Specification', exact: true }).click();
    await page.getByRole('checkbox', { name: /Send the client/ }).check();
    await page.getByRole('button', { name: 'Start analysis' }).click();
    await expect(page.getByRole('heading', { name: 'Project specification' })).toBeVisible();
    await nav.getByRole('link', { name: 'Project brief', exact: true }).click();
    await page.getByRole('button', { name: 'Generate project brief' }).click();
    await page.getByRole('button', { name: 'Approve project brief' }).click();
    await expect(srsLink).toBeVisible();
    await srsLink.click();
    await page.getByRole('button', { name: 'Generate SRS' }).click();
    const article = page.getByRole('article', { name: 'Software Requirements Specification' });
    await expect(article.getByRole('heading', { level: 3 })).toHaveCount(9);
    await expect(article.getByText('Photo gallery', { exact: true }).first()).toBeVisible();
    await expect(article.locator('code').filter({ hasText: /^FR-/ }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.reload();
    await expect(article.getByText(/Approved Project Brief version 1/)).toBeVisible();
    await page.getByRole('button', { name: 'Copy SRS' }).click();
    await expect(article.getByRole('status')).toHaveText('SRS copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('9. Unresolved Decisions');
    await page.evaluate(() => { window.print = () => { document.body.dataset.printInvoked = 'true'; }; });
    await page.getByRole('button', { name: 'Print / Save as PDF' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-print-invoked', 'true');
    if (width === 1440) await page.pdf({ path: test.info().outputPath('srs.pdf'), format: 'A4' });
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('button', { name: 'Copy SRS' })).toBeHidden();
    await expect(article.getByRole('heading', { name: '9. Unresolved Decisions' })).toBeVisible();
    await page.emulateMedia({ media: 'screen' });
    await nav.getByRole('link', { name: 'Project brief', exact: true }).click();
    await page.getByRole('button', { name: 'Return for clarification' }).click();
    await page.getByRole('textbox', { name: 'New information from the client' }).fill('The launch deadline is 2027-05-01.');
    await page.getByRole('checkbox', { name: /Send the request and client update/ }).check();
    await page.getByRole('button', { name: 'Submit client update' }).click();
    await expect(page).not.toHaveURL(/view=brief/);
    await expect(srsLink).toHaveCount(0);
    await page.goto(`${url}?view=srs`);
    await expect(page.getByText('Approve the current Project Brief to unlock its SRS.')).toBeVisible();
  });
}
