/* Run with Node and Playwright installed: node tests/exon-i18n.cjs
   CHROMIUM_PATH can point to an existing Chromium. No live API calls are made. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../docs');
const ports = { site: 0 };
const normalize = str => str.replace(/\s+/g, ' ').trim();

async function main() {
  const bundle = { window: {} };
  vm.runInNewContext(await fs.readFile(path.join(root, 'assets/js/content-locales.js'), 'utf8'), bundle);
  const localize = bundle.window.EXON_CONTENT_LOCALES;
  const posts = require('../docs/data/posts.json').posts;
  const cases = require('../docs/data/cases.json').cases;
  for (const p of posts) {
    for (const text of [p.tag, p.title, p.desc, ...p.desc.trim().split(/\n\s*\n/)]) {
      assert(localize[normalize(text)]?.every(Boolean), 'Missing post ' + p.id);
    }
  }
  for (const c of cases) {
    for (const text of [c.tag, c.title, c.desc, c.metric1.label, c.metric2.label].filter(Boolean)) {
      assert(localize[normalize(text)]?.every(Boolean), 'Missing case ' + c.id);
    }
  }

  const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      assert(!url.pathname.includes('..'));
      const file = path.join(root, url.pathname, url.pathname.endsWith('/') ? 'index.html' : '');
      res.setHeader('content-type', mime[path.extname(file)] || 'application/octet-stream');
      res.end(await fs.readFile(file));
    } catch { res.statusCode = 404; res.end('Not found'); }
  });
  await new Promise(resolve => server.listen(ports.site, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin === origin) return route.continue();
      if (u.origin === 'http://localhost:3000' && u.pathname.startsWith('/api/')) {
        const fixture = u.pathname.slice(5);
        let json = { success: true };
        if (fixture === 'pricing/visibility') json.visible = true;
        else if (/^(posts|cases|partners|stats|social|testimonials)$/.test(fixture)) {
          json = require('../docs/data/' + fixture + '.json');
        }
        return route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } });
      }
      return route.abort();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const switchTo = async (from, to) => {
      await page.getByRole('button', { name: from, exact: true }).click();
      await page.getByRole('menuitemradio', { name: to, exact: true }).click();
      await page.locator('html[lang="' + to.toLowerCase() + '"]').waitFor({ state: 'attached' });
    };
    await page.goto(origin);
    await switchTo('UZ', 'EN');
    await page.getByRole('heading', { name: 'Book sales', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Product variants and SKUs', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/en/');
    await page.getByRole('link', { name: 'Blog', exact: true }).first().click();
    await page.getByText('📅 2 September', { exact: true }).waitFor();
    assert.equal(await page.locator('.article-card').count(), 15);
    await page.getByRole('heading', { name: 'Product variants and SKUs', exact: true }).click();
    await page.getByRole('link', { name: '← Back to blog', exact: true }).waitFor();
    await page.getByText(/Combining SKUs for different colors/).waitFor();
    assert.equal(await page.title(), 'Product variants and SKUs — EXON');
    await switchTo('EN', 'RU');
    await page.getByRole('link', { name: '← Вернуться в блог', exact: true }).waitFor();
    await page.getByText('📅 2 сентября', { exact: true }).waitFor();
    await page.getByText('◷ 2 мин', { exact: true }).waitFor();
    assert.equal(await page.title(), 'О товарных вариантах (SKU) — EXON');
    assert.equal(new URL(page.url()).search, '?id=21');
    await switchTo('RU', 'UZ');
    await page.getByRole('link', { name: '← Blogga qaytish', exact: true }).waitFor();
    assert.equal(await page.title(), 'SKU lar haqida — EXON');
    await page.goto(origin + '/keyslar.html');
    await switchTo('UZ', 'RU');
    await page.getByRole('heading', { name: 'Продажи книг', exact: true }).waitFor();
    assert.equal(await page.locator('.key-card').count(), 6);
    await page.getByRole('link', { name: 'EXON — главная страница', exact: true }).first().waitFor();
    await page.goto(origin + '/maqola.html');
    await page.getByRole('heading', { name: 'Статья не найдена', exact: true }).waitFor();
    await page.getByRole('link', { name: '← Вернуться в блог', exact: true }).waitFor();
    await page.goto(origin + '/ru/konsultatsiya.html');
    await page.locator('select').selectOption({ label: 'Перепродавец' });
    assert.equal(await page.getByRole('button', { name: 'Отправить заявку', exact: true }).isDisabled(), true);
    await switchTo('RU', 'EN');
    await page.getByRole('button', { name: 'Submit application', exact: true }).waitFor();
    await page.goto(origin + '/audit.html');
    assert.equal(await page.locator('#nextBtn').innerText(), 'Next');
    for (const i of [1, 2, 3]) await page.locator('input[name="q' + i + '"]').first().check();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    for (const i of [4, 5, 6]) await page.locator('input[name="q' + i + '"]').first().check();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Submit report', exact: true }).waitFor();
    await switchTo('EN', 'RU');
    await page.getByRole('button', { name: 'Отправить отчёт', exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
    await page.getByRole('link', { name: 'Блог', exact: true }).first().waitFor();
    await page.goto(origin + '/admin.html');
    await page.evaluate(() => {
      window.openCaseForm();
      document.querySelector('#caseTitle').value = 'Yangi keys';
      document.querySelector('#caseTag').value = 'Test';
      document.querySelector('#caseDesc').value = 'Tavsif';
      document.querySelector('#case-ru-title').value = 'Новый кейс';
      document.querySelector('#case-ru-metric1Label').value = 'Рост дохода';
      document.querySelector('#case-en-title').value = 'New case';
    });
    const request = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/cases'));
    await page.evaluate(() => document.querySelector('#caseForm').requestSubmit());
    const body = (await request).postDataJSON();
    assert.deepEqual(body.translations, {
      ru: { title: 'Новый кейс', metric1Label: 'Рост дохода' },
      en: { title: 'New case' }
    });
    cases[0].translations = body.translations;
    await page.waitForFunction(() => document.querySelector('#caseModal:not(.is-active)'));
    await page.evaluate(id => window.openCaseForm(id), cases[0].id);
    assert.equal(await page.inputValue('#case-en-title'), 'New case');
    await page.evaluate(() => window.openCaseForm());
    assert.equal(await page.inputValue('#case-en-title'), '');
    await page.goto(origin + '/ru/');
    await page.getByText('Новый кейс', { exact: true }).waitFor();
    await page.getByText('Рост дохода', { exact: true }).waitFor();
    await page.goto(origin + '/keyslar.html');
    await page.getByText('Новый кейс', { exact: true }).waitFor();
    await switchTo('RU', 'EN');
    await page.getByText('New case', { exact: true }).waitFor();
    await switchTo('EN', 'UZ');
    await page.getByText(cases[0].title, { exact: true }).waitFor();
    posts[0].translations = {
      ru: { title: 'Новая статья', desc: 'Первый абзац.\n\nВторой абзац.' },
      en: { title: 'New article', desc: 'English paragraph.' }
    };
    await page.goto(origin + '/maqola.html?id=' + posts[0].id);
    await switchTo('UZ', 'RU');
    await page.getByText('Второй абзац.', { exact: true }).waitFor();
    await switchTo('RU', 'EN');
    await page.getByText('English paragraph.', { exact: true }).waitFor();
    assert.equal(await page.title(), 'New article — EXON');
    await page.goto(origin);
    assert.equal(normalize(await page.locator('.consultation-btn').innerText()), 'Sign up');
    assert.deepEqual(errors, []);
    console.log('Passed: admin translations, CTA, 15 posts, 6 cases, UZ ⇄ RU ⇄ EN, article routes and errors, consultation, audit and mobile navigation.');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
