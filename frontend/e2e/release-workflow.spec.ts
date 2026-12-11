import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE9_BROWSER !== '1', 'Run with the Firebase browser harness.');

test('carries a guest draft through clarification, approval, export and version restore', async ({ page }) => {
  const request = 'Build a vendor directory. Deliver an accessible vendor listing. Never build a vendor directory.';
  const answer = 'Use WCAG AA as the accessibility acceptance criterion.';
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Client’s project request' }).fill(request);
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByRole('link', { name: 'Sign in to save' }).click();
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill('Local-test-password1');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByText(request, { exact: true })).toBeVisible();
  await page.getByLabel('Project name').fill('Market release walkthrough');
  await page.getByRole('button', { name: 'Save project' }).click();

  const nav = page.getByRole('navigation', { name: 'Project workflow' });
  const graph = nav.getByRole('link', { name: 'Dependency Graph', exact: true });
  const srs = nav.getByRole('link', { name: 'SRS', exact: true });
  await page.getByRole('checkbox', { name: /Send the client/ }).check();
  await page.getByRole('button', { name: 'Start analysis' }).click();
  await expect(page.getByRole('heading', { name: 'Clarification required' })).toBeVisible();
  await expect(graph).toHaveCount(0);
  await expect(srs).toHaveCount(0);

  const clarification = page.getByRole('textbox', { name: 'Client’s clarification' });
  await clarification.fill('We’re not sure yet.');
  await page.getByRole('button', { name: 'Submit clarification' }).click();
  await expect(page.getByRole('heading', { name: 'Contradictions still need clarification' })).toBeVisible();
  await clarification.fill('Remove the vendor directory from scope.');
  await page.getByRole('button', { name: 'Submit clarification' }).click();
  await expect(page.getByRole('heading', { name: 'Project specification' })).toBeVisible();

  await nav.getByRole('link', { name: 'Client questions' }).click();
  await page.getByRole('link', { name: 'Record response' }).click();
  await page.getByRole('textbox', { name: 'What criteria define an accessible listing?' }).fill(answer);
  await page.getByRole('checkbox', { name: /Send the request/ }).check();
  const reanalysis = page.waitForResponse((response) => response.request().method() === 'POST' &&
    response.url().endsWith('/client-responses/reanalyze'));
  await page.getByRole('button', { name: 'Re-analyse responses' }).click();
  expect((await reanalysis).status()).toBe(202);
  await expect(page.getByText('Answer saved', { exact: true })).toBeVisible();
  await nav.getByRole('link', { name: 'Specification', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Project specification' })).toBeVisible();

  const briefLink = nav.getByRole('link', { name: 'Project brief', exact: true });
  await briefLink.click();
  await page.getByRole('button', { name: 'Generate project brief' }).click();
  await expect(page.getByText('Project Brief · Version 1 · Draft')).toBeVisible();
  await expect(srs).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve project brief' }).click();
  await graph.click();
  await page.getByRole('button', { name: 'Generate dependency graph' }).click();
  await expect(page.getByRole('region', { name: 'Interactive dependency graph' })).toBeVisible();
  await srs.click();
  await page.getByRole('button', { name: 'Generate SRS' }).click();
  const document = page.getByRole('article', { name: 'Software Requirements Specification' });
  await expect(document.getByRole('heading', { name: '9. Unresolved Decisions' })).toBeVisible();
  const pdf = await page.pdf({ path: test.info().outputPath('release-srs.pdf'), format: 'A4' });
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

  await briefLink.click();
  await page.getByRole('button', { name: 'Edit project brief' }).click();
  const editor = page.getByRole('textbox', { name: 'Project brief text' });
  await editor.locator('p').last().click();
  await editor.press('End');
  await editor.press('Enter');
  await page.keyboard.insertText('Review copy before release.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Project Brief · Version 2 · Draft')).toBeVisible();
  await expect(graph).toHaveCount(0);
  await expect(srs).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous versions' }).click();
  const history = page.getByRole('dialog', { name: 'Previous versions' });
  await history.getByRole('button', { name: /^Version 1/ }).click();
  await history.getByRole('button', { name: 'Compare with current' }).click();
  await expect(history.getByText('Review copy before release.', { exact: true })).toBeVisible();
  await history.getByRole('button', { name: 'Restore as new version' }).click();
  await page.reload();
  await expect(page.getByText('Project Brief · Version 3 · Draft')).toBeVisible();
  await page.getByRole('button', { name: 'Previous versions' }).click();
  await expect(history.getByRole('button', { name: /^Version 2/ })).toBeVisible();
});
