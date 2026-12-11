import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(!process.env.VITE_FIREBASE_AUTH_EMULATOR_URL, 'Run with the local Firebase Emulator configuration.');

test('registers, saves a guest draft, reopens it after sign-in and isolates another account', async ({ page }) => {
  const email = `${randomUUID()}@example.test`;
  const password = 'Local-test-password1';
  const title = 'Neighbourhood projects';
  const request = 'Build a directory where visitors can browse and contact market vendors.';

  await page.goto('/');
  await page.getByRole('textbox', { name: 'Client’s project request' }).fill(request);
  await page.locator('input[type=file]').setInputFiles({
    name: 'vendor-notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('The client will supply vendor photos.'),
  });
  await expect(page.getByText('vendor-notes.txt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review request' }).click();
  await page.getByRole('link', { name: 'Sign in to save' }).click();
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page).toHaveURL('/review');
  await expect(page.getByText(request)).toBeVisible();

  await page.getByRole('textbox', { name: 'Project name' }).fill(title);
  await page.getByRole('button', { name: 'Save project' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const savedUrl = page.url();
  await expect(page.getByText(request)).toBeVisible();
  await page.locator('summary').filter({ hasText: 'vendor-notes.txt' }).click();
  await expect(page.getByText('The client will supply vendor photos.')).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.goto(savedUrl);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(request)).toHaveCount(0);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Check your email and password');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(savedUrl);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await page.reload();
  await expect(page.getByText(request)).toBeVisible();

  await page.getByRole('navigation', { name: 'Project workflow' }).getByRole('link', { name: 'Saved projects' }).click();
  await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.goto(savedUrl);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page).toHaveURL(savedUrl);
  await expect(page.getByRole('alert')).toContainText('This project could not be found.');
  await expect(page.getByText(request)).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Project workflow' }).getByRole('link', { name: 'Saved projects' }).click();
  await expect(page.getByRole('heading', { name: 'No saved projects yet' })).toBeVisible();
});

test('keeps guest demo local and sign-in controls usable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('link', { name: 'Continue as guest' }).click();
  await page.getByRole('button', { name: 'Neighbourhood Market' }).click();
  await page.getByRole('button', { name: 'Review request' }).click();
  await expect(page.getByText('Demo Data stays in this tab.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save project' })).toHaveCount(0);
});
