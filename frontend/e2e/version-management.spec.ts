import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE9_BROWSER !== '1', 'Run against the Firebase browser harness.');

for (const width of [390, 1440]) {
  test(`compares two historical versions and restores a new draft at ${width}px`, async ({ page }) => {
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
    await page.getByLabel('Project name').fill('Project history');
    await page.getByRole('button', { name: 'Save project' }).click();
    await page.getByRole('checkbox', { name: /Send the client/ }).check();
    await page.getByRole('button', { name: 'Start analysis' }).click();
    await expect(page.getByRole('heading', { name: 'Specification', exact: true })).toBeVisible();
    await nav.getByRole('link', { name: 'Project brief', exact: true }).click();
    await page.getByRole('button', { name: 'Generate project brief' }).click();

    for (const [version, note] of [[2, 'Earlier requirements note.'], [3, 'Latest requirements note.']] as const) {
      await page.getByRole('button', { name: 'Edit project brief' }).click();
      const editor = page.getByRole('textbox', { name: 'Project brief text' });
      await editor.locator('p').last().click();
      await editor.press('End');
      await editor.press('Enter');
      await page.keyboard.insertText(note);
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(`Project Brief · Version ${version} · Draft`)).toBeVisible();
      if (version === 2) {
        await page.getByRole('button', { name: 'Approve project brief' }).click();
        await expect(page.getByText('Project Brief · Version 2 · Approved')).toBeVisible();
      }
    }
    await page.getByRole('button', { name: 'Previous versions' }).click();
    const history = page.getByRole('dialog', { name: 'Previous versions' });
    await expect(history.getByText(/Last approved/)).toBeVisible();
    await history.getByRole('button', { name: /^Version 1/ }).click();
    await history.getByRole('button', { name: 'Compare with current' }).click();
    await history.getByRole('combobox', { name: 'Compare with' }).selectOption('2');
    const compare = history.getByRole('region', { name: 'Version comparison' });
    await expect(compare.getByRole('heading', { name: 'Changes from version 1 to version 2' })).toBeVisible();
    await expect(compare.getByText(/Earlier requirements note/)).toBeVisible();
    await expect(compare.getByText(/Latest requirements note/)).toHaveCount(0);
    await compare.getByRole('checkbox', { name: 'Show unchanged blocks' }).check();
    await expect(compare.getByText('Unchanged', { exact: true }).first()).toBeVisible();
    await compare.getByRole('checkbox', { name: 'Show unchanged blocks' }).uncheck();
    await page.screenshot({ path: test.info().outputPath('version-comparison.png'), fullPage: false });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await history.getByRole('button', { name: 'Restore as new version' }).click();
    await expect(history).toHaveCount(0);
    await expect(page.getByText('Project Brief · Version 4 · Draft')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Project Brief · Version 4 · Draft')).toBeVisible();
    await page.getByRole('button', { name: 'Previous versions' }).click();
    await expect(history.getByText(/Latest requirements note/)).toBeVisible();
    await expect(history.getByRole('button', { name: /^Version 2/ }).getByText('Previously approved')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(history).toHaveCount(0);
  });
}
