import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE4_BROWSER !== '1', 'Requires the Firebase emulator and backend.');

test('saves and reopens a project without an account and isolates another browser', async ({ page, browser }) => {
  await page.goto('/sign-in');
  await expect(page).toHaveURL('/');
  const text = 'Build a vendor directory for our market.';
  await page.getByRole('textbox', { name: 'Client’s project request' }).fill(text);
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByLabel('Project name').fill('Market workspace');
  await page.getByRole('button', { name: 'Save project' }).click();
  await expect(page.getByRole('heading', { name: 'Analyse this request' })).toBeVisible();
  const projectUrl = page.url();
  await page.goto('/projects');
  await page.reload();
  await page.getByRole('link', { name: /Market workspace/ }).click();
  await expect(page).toHaveURL(projectUrl);
  await expect(page.getByText(text, { exact: true })).toBeVisible();

  const other = await browser.newPage();
  try {
    await other.goto(new URL('/projects', projectUrl).href);
    await expect(other.getByRole('heading', { name: 'No saved projects yet' })).toBeVisible();
    await other.goto(projectUrl);
    await expect(other.getByRole('alert')).toBeVisible();
  } finally {
    await other.close();
  }
});
