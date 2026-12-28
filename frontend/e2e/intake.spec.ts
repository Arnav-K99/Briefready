import { expect, test } from '@playwright/test';

const requestLabel = 'Client’s project request';
const reviewLink = 'Review request';

test('validates, reviews and edits the exact client wording', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  await page.getByRole('button', { name: reviewLink }).click();
  const request = page.getByRole('textbox', { name: requestLabel });
  await expect(request).toBeFocused();
  await expect(request).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('alert')).toContainText('Enter the client’s request');

  const source = '  Build a site for our vendors.\nInclude a directory.';
  await request.fill(source);
  await expect(request).toHaveAttribute('aria-invalid', 'false');
  await page.getByRole('button', { name: reviewLink }).click();
  await expect(page).toHaveURL('/review');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page.locator('.source-text')).toHaveJSProperty('textContent', source);

  await page.getByRole('link', { name: 'Edit request' }).click();
  await expect(request).toHaveValue(source);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Review your request' })).toBeVisible();
});

test('imports plain text, rejects unsupported or oversized files, and removes documents', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: requestLabel }).fill('Build a site for vendors.');
  const files = page.locator('input[type=file]');
  await files.setInputFiles([
    { name: 'details.txt', mimeType: 'text/plain', buffer: Buffer.from('Please use our supplied logo.') },
    { name: 'mockup.pdf', mimeType: 'application/pdf', buffer: Buffer.from('PDF') },
    { name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(65 * 1024, 'a') },
    { name: 'broken.txt', mimeType: 'text/plain', buffer: Buffer.from([255, 254]) },
  ]);
  await expect(page.getByRole('status')).toHaveText('1 document added.');
  await expect(page.getByRole('alert')).toContainText('mockup.pdf needs to be a .txt file');
  await expect(page.getByRole('alert')).toContainText('large.txt needs to be a .txt file');
  await expect(page.getByRole('alert')).toContainText('Save broken.txt as UTF-8');

  await page.getByRole('button', { name: reviewLink }).click();
  await page.locator('summary').filter({ hasText: 'details.txt' }).click();
  await expect(page.getByText('Please use our supplied logo.')).toBeVisible();
  await page.getByRole('link', { name: 'Edit request' }).click();
  await page.getByRole('button', { name: 'Remove details.txt' }).click();
  await expect(page.getByRole('list', { name: 'Attached documents' })).toHaveCount(0);
});

test('labels samples and protects a draft from replacement or clearing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Neighbourhood Market' }).click();
  const request = page.getByRole('textbox', { name: requestLabel });
  await expect(request).toHaveValue(/welcoming website/);
  await expect(page.getByText('Demo Data', { exact: true })).toBeVisible();

  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Vendor directory', exact: true }).click();
  await expect(request).toHaveValue(/welcoming website/);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Vendor directory', exact: true }).click();
  await expect(request).toHaveValue(/must never appear/);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear draft' }).click();
  await expect(request).toHaveValue('');
  await expect(page.getByText('Local workspace', { exact: true })).toHaveCount(0);
});

test('handles a direct review link and unknown paths', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByRole('link', { name: 'Open project intake' })).toBeVisible();
  await page.goto('/unknown');
  await expect(page.getByRole('heading', { name: 'Page unavailable' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to new project' }).click();
  await expect(page).toHaveURL('/');
});

for (const width of [320, 390, 760, 1024, 1440]) {
  test(`intake and review fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 920 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole('button', { name: reviewLink })).toBeVisible();

    await page.getByRole('textbox', { name: requestLabel }).fill('word'.repeat(1000));
    await page.getByRole('button', { name: reviewLink }).click();
    await expect(page).toHaveURL('/review');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('accepts dropped text and bounds the attachment list', async ({ page }) => {
  await page.goto('/');
  const dataTransfer = await page.evaluateHandle(() => {
    const dropped = new DataTransfer();
    for (const number of [1, 2, 3, 4]) {
      dropped.items.add(new File(['Market notes'], `notes-${number}.txt`, { type: 'text/plain' }));
    }
    return dropped;
  });
  await page.locator('.dropzone').dispatchEvent('drop', { dataTransfer });
  await expect(page.getByRole('list', { name: 'Attached documents' }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('alert')).toContainText('Attach up to 3 documents at a time.');
});
