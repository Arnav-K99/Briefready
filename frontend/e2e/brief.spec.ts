import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE6_BROWSER !== '1', 'Run against the Phase 6 backend harness.');

for (const width of [390, 1440]) {
  test(`edits, approves, restores and refines a brief at ${width}px`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/sign-up');
    await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Password', { exact: true }).fill('Local-test-password1');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Saved projects', exact: true })).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Project workflow' });
    const briefLink = nav.getByRole('link', { name: 'Project brief', exact: true });
    await nav.getByRole('link', { name: 'New project' }).click();
    await page.getByRole('textbox', { name: 'Client’s project request' }).fill(
      'Build a vendor directory. Deliver an accessible vendor listing. Include a contact page.',
    );
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByLabel('Project name').fill('Vendor project brief');
    await page.getByRole('button', { name: 'Save project' }).click();
    await briefLink.click();
    await expect(page.getByText('Complete the project analysis before generating a brief.')).toBeVisible();
    await page.getByRole('link', { name: 'Open analysis', exact: true }).click();
    await page.getByRole('checkbox', { name: /Send the client/ }).check();
    await page.getByRole('button', { name: 'Start analysis' }).click();
    await expect(page.getByRole('heading', { name: 'Specification', exact: true })).toBeVisible();

    await briefLink.click();
    await page.getByRole('button', { name: 'Generate project brief' }).click();
    const doc = page.locator('.brief-document');
    await expect(doc.getByText('Project Brief · Version 1 · Draft')).toBeVisible();
    await expect(doc.getByRole('heading', { name: 'Project Overview' })).toBeVisible();
    await expect(doc.getByRole('heading', { name: 'Unresolved Decisions' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const editor = page.getByRole('textbox', { name: 'Project brief text' });
    await page.getByRole('button', { name: 'Edit project brief' }).click();
    await expect(editor).toBeVisible();
    await editor.locator('p').last().click();
    await page.keyboard.insertText('Discard this note.');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(doc.getByText(/Discard this note/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Edit project brief' }).click();
    await editor.locator('p').last().click();
    await editor.press('Enter');
    await page.getByRole('button', { name: 'Bold', exact: true }).click();
    await page.keyboard.insertText('Manual briefing note.');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(doc.getByText('Project Brief · Version 2 · Draft')).toBeVisible();
    await expect(doc.locator('strong').filter({ hasText: 'Manual briefing note.' })).toBeVisible();

    await page.getByRole('button', { name: 'Approve project brief' }).click();
    await expect(doc.getByText('Project Brief · Version 2 · Approved')).toBeVisible();
    await page.reload();
    await expect(doc.getByText('Project Brief · Version 2 · Approved')).toBeVisible();
    await page.getByRole('button', { name: 'Copy project brief' }).click();
    await expect(page.getByRole('status')).toContainText('Project brief copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Manual briefing note.');

    await page.evaluate(() => {
      window.print = () => { document.body.dataset.printInvoked = 'true'; };
    });
    await page.getByRole('button', { name: 'Print project brief' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-print-invoked', 'true');
    if (width === 1440) {
      await page.evaluate(() => document.fonts.ready);
      await page.pdf({ path: test.info().outputPath('project-brief.pdf'), format: 'A4', preferCSSPageSize: true });
    }

    await page.getByRole('button', { name: 'Previous versions' }).click();
    const history = page.getByRole('dialog', { name: 'Previous versions' });
    await expect(history.getByRole('heading', { name: 'Version 1', exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('version-history.png'), fullPage: false, animations: 'disabled' });
    await history.getByRole('button', { name: 'Compare with current' }).click();
    await expect(history.getByText(/Manual briefing note/)).toBeVisible();
    await history.getByRole('button', { name: 'Restore as new version' }).click();
    await expect(history).toHaveCount(0);
    await expect(doc.getByText('Project Brief · Version 3 · Draft')).toBeVisible();
    await expect(doc.getByText(/Manual briefing note/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Return for clarification' }).click();
    await expect(doc.getByText('Project Brief · Version 3 · Draft')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve project brief' })).toBeDisabled();
    await page.getByRole('button', { name: 'Cancel update' }).click();
    await expect(page.getByRole('button', { name: 'Approve project brief' })).toBeEnabled();
    await expect(page.getByRole('heading', { name: 'Client updates' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Return for clarification' }).click();
    await page.getByRole('textbox', { name: 'New information from the client' }).fill('The launch deadline is 2027-05-01.');
    await page.getByRole('checkbox', { name: /Send the request and client update/ }).check();
    await page.getByRole('button', { name: 'Submit client update' }).click();
    await expect(page.getByRole('heading', { name: 'Specification', exact: true })).toBeVisible();
    await briefLink.click();
    await expect(doc.getByText('Project Brief · Version 4 · Draft')).toBeVisible();
    await expect(doc.getByText('The launch deadline is 2027-05-01.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Approve project brief' }).click();
    await expect(doc.getByText('Project Brief · Version 4 · Approved')).toBeVisible();
  });
}
