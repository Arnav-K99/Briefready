import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE5_BROWSER !== '1', 'Run against the Phase 5 backend harness.');

for (const width of [375, 1440]) {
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
    await expect(page.locator('.topbar-title')).toHaveText('Vendor project');
    await expect(page.getByRole('heading', { name: 'Vendor project', exact: true })).toHaveCount(1);
    await expect(page.locator('.topbar time')).toHaveText(/^Saved /);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const grid = page.locator('.spec-grid');
    const columns = await grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').map(parseFloat));
    if (width === 1440) expect(columns[0] / columns[1]).toBeCloseTo(3, 1);
    else expect(columns).toHaveLength(1);

    const filters = page.getByRole('group', { name: 'Filter requirements by status' });
    const missing = filters.getByRole('button', { name: /^Missing/ });
    await missing.click();
    await expect(missing).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#requirements-list [data-status="missing"]')).toHaveCount(1);
    await expect(page.locator('#requirements-list [data-status="confirmed"]')).toHaveCount(0);
    const missingCard = page.locator('#requirements-list details[data-status="missing"]');
    await expect(missingCard.locator('summary')).toContainText('View suggestion');
    await missingCard.locator('summary').click();
    await expect(missingCard.getByRole('heading', { name: 'Use WCAG AA for the listing' })).toBeVisible();
    await missingCard.getByRole('button', { name: 'Accept recommendation' }).click();
    await expect(missingCard).toHaveCount(0);
    await page.getByRole('button', { name: 'Show all statuses' }).click();
    const acceptedGap = page.locator('details[data-status="confirmed"]').filter({ hasText: 'Acceptance criteria' });
    await acceptedGap.locator('summary').click();
    await expect(acceptedGap.getByText('Accepted recommendation', { exact: true })).toBeVisible();
    await acceptedGap.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(missingCard).toHaveCount(1);
    await expect(page.locator('#requirements-list [data-status="confirmed"]')).not.toHaveCount(0);

    await page.locator('summary').filter({ hasText: 'Vendor listing' }).click();
    await expect(page.getByRole('heading', { name: 'Keyboard accessibility review' })).toBeVisible();
    await page.getByRole('button', { name: 'Accept recommendation', exact: true }).click();
    const confirmedListing = page.locator('details[data-status="confirmed"]').filter({ hasText: 'Vendor listing' });
    await confirmedListing.locator('summary').click();
    await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
    await expect(missingCard).toHaveCount(1);
    const reanalysis = page.waitForResponse((response) =>
      response.url().endsWith('/client-responses/reanalyze') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Re-analyse specification' }).click();
    expect((await reanalysis).status()).toBe(202);
    await expect(page.getByRole('heading', { name: 'Keyboard accessibility review' })).toBeHidden();
    await page.locator('summary').filter({ hasText: 'Vendor listing' }).click();
    await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Modify' }).click();
    await page.getByRole('textbox', { name: 'Proposed change' }).fill('Check keyboard access on checkout.');
    await page.getByRole('button', { name: 'Save modification' }).click();
    await page.locator('details[data-status="unclear"]').filter({ hasText: 'Vendor listing' }).locator('summary').click();
    await expect(page.getByText('Check keyboard access on checkout.')).toBeVisible();
    await page.getByRole('button', { name: 'Copy recommendation' }).click();
    await expect(page.getByRole('status')).toContainText('Recommendation copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Trade-offs');
    const checkbox = page.getByRole('checkbox', { name: 'Vendor listing' });
    await checkbox.click();
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeEnabled();
    const checklist = page.getByRole('region', { name: 'Deliverables checklist' });
    await expect(checklist.locator('small, blockquote')).toHaveCount(0);
    await checklist.getByRole('button', { name: 'Copy checklist' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('[x] Vendor listing');
    await expect(page.getByRole('heading', { name: 'To be confirmed' })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('specification.png'), fullPage: true, animations: 'disabled' });
    await page.reload();
    await expect(checkbox).toBeChecked();

    await nav.getByRole('link', { name: 'Client questions' }).click();
    await expect(page.getByRole('heading', { name: 'Client questions' })).toBeVisible();
    await expect(page.locator('.topbar-title')).toHaveText('Vendor project');
    await page.getByRole('button', { name: 'Copy all questions' }).click();
    await expect(page.getByRole('status')).toContainText('Client questions copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('What criteria define an accessible listing?');
    await page.getByRole('link', { name: 'Record response' }).click();
    const answer = page.getByRole('textbox', { name: 'What criteria define an accessible listing?' });
    await expect(answer).toBeFocused();
    await answer.fill('Use WCAG AA as the accessibility acceptance criterion.');
    await page.getByRole('button', { name: 'Save responses' }).click();
    await expect(page.getByText('All current questions have saved answers.')).toBeVisible();
    await expect(answer).toHaveCount(0);
    await page.reload();
    await expect(answer).toHaveCount(0);
    await nav.getByRole('link', { name: 'Specification', exact: true }).click();
    const recorded = page.getByRole('region', { name: 'Answers recorded' });
    await expect(recorded.getByText('Acceptance criteria', { exact: true })).toBeVisible();
    await expect(page.locator('#requirements-list [data-status="missing"]')).toHaveCount(0);
    await nav.getByRole('link', { name: 'Client responses', exact: true }).click();
    await expect(answer).toHaveCount(0);
    await page.getByRole('button', { name: 'Re-analyse responses' }).click();
    await expect(page.getByRole('heading', { name: 'Project specification' })).toBeVisible();
    await expect(page).not.toHaveURL(/view=responses|#answer|#GAP-/);
    await expect(page.getByText('Accessibility acceptance criterion', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Continue to Project Brief' })).toBeVisible();

    await nav.getByRole('link', { name: 'Client responses' }).click();
    await expect(page.getByText('There are no open questions in this analysis.')).toBeVisible();
    await expect(answer).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Re-analyse responses' })).toHaveCount(0);
    await nav.getByRole('link', { name: 'Client questions' }).click();
    await expect(page.getByText('There are no open questions in this analysis.')).toBeVisible();
    await expect(page.getByText('What criteria define an accessible listing?')).toHaveCount(0);
  });
}
