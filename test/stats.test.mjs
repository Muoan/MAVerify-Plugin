import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Stats } from '../lib/stats.js'

test('Stats 记录成功/失败、按类型统计并持久化', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-stats-'))
  const file = path.join(dir, 'stats.json')
  const stats = new Stats({ file, keep: 20, enabled: true })
  stats.record({ ok: true, type: 'mys:character', uid: '128814012', ms: 1200, source: 'test' })
  stats.record({ ok: false, type: 'mys:character', uid: '128814012', ms: 3000, error: 'boom', source: 'test' })
  stats.record({ ok: true, type: 'xiaoyao:login', ms: 800 })

  const snapshot = stats.snapshot()
  assert.equal(snapshot.totals.total, 3)
  assert.equal(snapshot.totals.ok, 2)
  assert.equal(snapshot.totals.fail, 1)
  assert.equal(snapshot.rate, 66.7)
  assert.equal(snapshot.byType['mys:character'].total, 2)
  assert.equal(snapshot.today.total, 3)
  assert.equal(snapshot.recent[0].type, 'xiaoyao:login')
  assert.equal(fs.existsSync(file), true)

  const reloaded = new Stats({ file, keep: 20, enabled: true })
  assert.equal(reloaded.snapshot().totals.total, 3)
})

test('Stats 保留上限生效', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-stats-'))
  const stats = new Stats({ file: path.join(dir, 'stats.json'), keep: 20, enabled: true })
  for (let i = 0; i < 25; i++) stats.record({ ok: true, type: 't' })
  assert.equal(stats.snapshot().recent.length, 10)
  assert.equal(stats.data.recent.length, 20)
})
