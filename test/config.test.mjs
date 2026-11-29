import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { deepMerge, loadConfig, validateConfig, redactedApiUrl } from '../lib/config.js'

test('deepMerge 递归合并并保留默认值', () => {
  const merged = deepMerge({ a: { b: 1, c: 2 }, d: [1] }, { a: { c: 3 }, d: [2] })
  assert.deepEqual(merged, { a: { b: 1, c: 3 }, d: [2] })
})

test('loadConfig 首次运行会生成默认配置', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-config-'))
  const { config, file, created } = loadConfig({ cwd, env: {} })
  assert.equal(created, true)
  assert.equal(fs.existsSync(file), true)
  assert.equal(config.api.url, 'https://verify.yzai.top/')
  assert.equal(config.api.challengeMode, 'refresh')
  assert.equal(config.adapters.genshinMiao.enabled, true)
  assert.equal(config.adapters.xiaoyao.login, true)
})

test('loadConfig 合并用户配置', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-config-'))
  const dir = path.join(cwd, 'data', 'MAVerify-Plugin')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ api: { key: 'abc' }, adapters: { xiaoyao: { enabled: false } } }))
  const { config } = loadConfig({ cwd, env: {} })
  assert.equal(config.api.key, 'abc')
  assert.equal(config.api.timeoutMs, 130000)
  assert.equal(config.adapters.xiaoyao.enabled, false)
  assert.equal(config.adapters.xiaoyao.fallbackManual, true)
  assert.equal(config.adapters.xiaoyao.bbs, true)
  assert.equal(config.adapters.genshinMiao.enabled, true)
})

test('旧版 adapters.mys 会迁移到 adapters.genshinMiao', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-config-'))
  const dir = path.join(cwd, 'data', 'MAVerify-Plugin')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ adapters: { mys: false } }))
  const { config } = loadConfig({ cwd, env: {} })
  assert.equal(config.adapters.genshinMiao.enabled, false)
  assert.equal('mys' in config.adapters, false)
})

test('非法 URL / 超时 / 并发会被拒绝', () => {
  const base = loadConfig({ cwd: fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-config-')), env: {} }).config
  assert.throws(() => validateConfig({ ...base, api: { ...base.api, url: 'ftp://x' } }), /http/)
  assert.throws(() => validateConfig({ ...base, api: { ...base.api, challengeMode: 'bad' } }), /challengeMode/)
  assert.throws(() => validateConfig({ ...base, api: { ...base.api, timeoutMs: 100 } }), /timeoutMs/)
  assert.throws(() => validateConfig({ ...base, api: { ...base.api, maxConcurrent: 20 } }), /maxConcurrent/)
})

test('日志 URL 会隐藏 key', () => {
  const config = {
    api: { url: 'http://127.0.0.1:9645/pass_uni?foo=1', key: 'secret' }
  }
  assert.match(redactedApiUrl(config), /key=\*\*\*/)
  assert.doesNotMatch(redactedApiUrl(config), /secret/)
})
