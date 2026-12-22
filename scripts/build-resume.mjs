/*
 * 이력서 PDF 만들기: public/resume.html 을 A4 PDF로 인쇄해 public/resume.pdf 로 저장
 *
 *   npm run dev            (다른 창에서 로컬 서버 실행 중일 때)
 *   npm run build:resume
 *
 * 이력서 내용을 고치면 resume.html 만 고치고 이 명령을 다시 돌리면 PDF도 같이 바뀐다.
 */
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:8787';
const browser = await chromium.launch({ channel: process.env.BROWSER || 'msedge', headless: true });
const page = await browser.newPage();
await page.goto(`${BASE}/resume`, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: 'public/resume.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
const pages = await page.evaluate(() => Math.ceil(document.querySelector('.paper').scrollHeight / (297 * 96 / 25.4)));
console.log(`✔ public/resume.pdf (약 ${pages}쪽)`);
await browser.close();
