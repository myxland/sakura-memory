#!/usr/bin/env node
/** v48 无障碍审计（真实页面，只读）。 */
import { chromium } from 'playwright-core'

const b = await chromium.connectOverCDP('http://127.0.0.1:9222')
const p = b.contexts()[0].pages()[0]
try { await p.getByText('人物卡管理', { exact: false }).first().click({ timeout: 3000 }) } catch {}
await p.waitForTimeout(800)
const report = await p.evaluate(() => {
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim()
  const buttons = [...document.querySelectorAll('button')].filter((x) => x.offsetParent !== null)
  const inputs = [...document.querySelectorAll('input,textarea,select')].filter((x) => x.offsetParent !== null)
  return {
    skip: !!document.querySelector('a.dsh-mind-skip[href]'),
    skipTarget: !!document.querySelector('#dsh-mind-main'),
    unlabeledButtons: buttons.filter((x) => !name(x)).length,
    unlabeledInputs: inputs.filter((x) => !(x.getAttribute('aria-label') || x.labels?.length || x.placeholder || x.name)).length,
    imagesWithoutAlt: [...document.querySelectorAll('img')].filter((x) => !x.hasAttribute('alt')).length,
    liveRegions: document.querySelectorAll('[aria-live]').length,
    dialogs: document.querySelectorAll('[role=dialog]').length,
    fieldsets: document.querySelectorAll('fieldset').length,
  }
})
console.log(JSON.stringify(report, null, 2))
const bad = report.unlabeledButtons + report.unlabeledInputs + report.imagesWithoutAlt + (report.skip ? 0 : 1)
await b.close()
process.exit(bad ? 1 : 0)
