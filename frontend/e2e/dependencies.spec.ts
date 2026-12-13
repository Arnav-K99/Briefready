import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test.skip(process.env.BRIEFREADY_PHASE7_BROWSER !== '1', 'Run against the Phase 7 backend harness.');

for (const width of [390, 1440]) {
  test(`unlocks an evidence-backed graph only after current approval at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/sign-up');
    await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Password', { exact: true }).fill('Local-test-password1');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await expect(page.getByRole('heading', { name: 'Saved projects', exact: true })).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Project workflow' });
    const dependencyLink = nav.getByRole('link', { name: 'Dependency Graph', exact: true });
    await nav.getByRole('link', { name: 'New project' }).click();
    await page.getByRole('textbox', { name: 'Client’s project request' }).fill(
      'Build a vendor directory. Deliver an accessible vendor listing. Include a contact page. Build a vendor profile with a Photo gallery. Vendor profile depends on Vendor directory.',
    );
    await page.getByRole('button', { name: 'Review request' }).click();
    await page.getByLabel('Project name').fill('Market dependencies');
    await page.getByRole('button', { name: 'Save project' }).click();
    await expect(page.getByRole('main', { name: 'Market dependencies' })).toBeVisible();
    const url = page.url();
    await page.goto(`${url}?view=dependencies`);
    await expect(page.getByText('Approve the current Project Brief to unlock its Dependency Graph.')).toBeVisible();
    await expect(dependencyLink).toHaveCount(0);
    await nav.getByRole('link', { name: 'Specification', exact: true }).click();
    await page.getByRole('checkbox', { name: /Send the client/ }).check();
    await page.getByRole('button', { name: 'Start analysis' }).click();
    await expect(page.getByRole('heading', { name: 'Specification', exact: true })).toBeVisible();
    await nav.getByRole('link', { name: 'Project brief', exact: true }).click();
    await page.getByRole('button', { name: 'Generate project brief' }).click();
    await expect(page.getByText('Project Brief · Version 1 · Draft')).toBeVisible();
    await expect(dependencyLink).toHaveCount(0);
    await page.getByRole('button', { name: 'Approve project brief' }).click();
    await expect(dependencyLink).toBeVisible();
    await dependencyLink.click();
    await page.getByRole('button', { name: 'Generate dependency graph' }).click();

    const canvas = page.getByRole('region', { name: 'Interactive dependency graph' });
    await expect(canvas.getByText('Vendor profile', { exact: true })).toBeVisible();
    await expect(canvas.getByText('Photo gallery', { exact: true })).toBeVisible();
    await expect(canvas.getByText('Contains', { exact: true })).toBeVisible();
    await expect(canvas.getByText('Required before', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await canvas.getByText('Vendor profile', { exact: true }).click();
    const details = page.getByRole('region', { name: 'Node details' });
    await expect(details.getByText('Vendor profile depends on Vendor directory', { exact: true })).toBeVisible();
    await expect(details.getByText('Depends on', { exact: true })).toBeVisible();
    const viewport = canvas.locator('.react-flow__viewport');
    const prior = await viewport.getAttribute('style');
    await canvas.getByRole('button', { name: /zoom in/i }).click();
    await expect.poll(() => viewport.getAttribute('style')).not.toBe(prior);

    if (width === 1440) {
      const pane = canvas.locator('.react-flow__pane');
      const box = await pane.boundingBox();
      const transform = await viewport.getAttribute('style');
      if (!box) throw new Error('Canvas pane could not be measured.');
      await page.mouse.move(box.x + box.width - 90, box.y + 35);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 140, box.y + 68, { steps: 5 });
      await page.mouse.up();
      await expect.poll(() => viewport.getAttribute('style')).not.toBe(transform);
    }

    await page.reload();
    await expect(canvas.getByText('Vendor directory', { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('dependency-graph.png'), fullPage: false, animations: 'disabled' });
    await page.emulateMedia({ media: 'print' });
    await expect(canvas).toBeHidden();
    await expect(page.getByRole('article', { name: 'Printable Dependency Graph' }).getByText(/Required before Vendor profile/i)).toBeVisible();
    if (width === 1440) await page.pdf({ path: test.info().outputPath('dependency-graph.pdf'), format: 'A4' });
    await page.emulateMedia({ media: 'screen' });

    await nav.getByRole('link', { name: 'Project brief', exact: true }).click();
    await page.getByRole('button', { name: 'Return for clarification' }).click();
    await page.getByRole('button', { name: 'Cancel update' }).click();
    await expect(dependencyLink).toBeVisible();
    await page.getByRole('button', { name: 'Return for clarification' }).click();
    await page.getByRole('textbox', { name: 'New information from the client' }).fill('The launch deadline is 2027-05-01.');
    await page.getByRole('checkbox', { name: /Send the request and client update/ }).check();
    await page.getByRole('button', { name: 'Submit client update' }).click();
    await expect(page).not.toHaveURL(/view=brief/);
    await expect(dependencyLink).toHaveCount(0);
    await page.goto(`${url}?view=dependencies`);
    await expect(page.getByText('Approve the current Project Brief to unlock its Dependency Graph.')).toBeVisible();
    await expect(canvas).toHaveCount(0);
  });
}
