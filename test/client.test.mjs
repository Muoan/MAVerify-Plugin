import test from 'node:test'
import assert from 'node:assert/strict'
import { MAVerifyClient } from '../lib/maClient.js'
import { MAVerifyError } from '../lib/errors.js'

function config (overrides = {}) {
  return {
    enabled: true,
    api: {
      url: 'http://127.0.0.1:9645/pass_uni',
      key: 'k1',
      timeoutMs: 5000,
      accountParam: true,
      maxConcurrent: 2,
      ...overrides
    }
  }
}

function response (body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

test('solve 构造正确参数并解析 validate', async () => {
  let called
  const client = new MAVerifyClient(config(), {
    fetch: async (url, options) => {
      called = { url: String(url), options }
      return response({ code: 0, data: { result: 'success', challenge: 'ch1', validate: 'v1', type: 'slide' } })
    }
  })
  const solved = await client.solve({ gt: 'gt1', challenge: 'ch1', uid: '128814012', type: 'mys:character' })
  assert.equal(solved.validate, 'v1')
  assert.equal(solved.challenge, 'ch1')
  assert.equal(solved.type, 'slide')
  const url = new URL(called.url)
  assert.equal(url.pathname, '/pass_uni')
  assert.equal(url.searchParams.get('gt'), 'gt1')
  assert.equal(url.searchParams.get('challenge'), 'ch1')
  assert.equal(url.searchParams.get('key'), 'k1')
  assert.equal(url.searchParams.get('account'), '128814012')
  assert.match(called.options.headers['user-agent'], /MAVerify/)
})

test('非数字 uid 不会发送 account', async () => {
  let called
  const client = new MAVerifyClient(config(), {
    fetch: async url => {
      called = String(url)
      return response({ code: 0, data: { validate: 'v', challenge: 'c' } })
    }
  })
  await client.solve({ gt: 'g', challenge: 'c', uid: 'abcde' })
  assert.equal(new URL(called).searchParams.has('account'), false)
})

test('code != 0 抛 API 错误', async () => {
  const client = new MAVerifyClient(config(), {
    fetch: async () => response({ code: 1, message: '极验风控' }, 502)
  })
  await assert.rejects(
    () => client.solve({ gt: 'g', challenge: 'c' }),
    error => error instanceof MAVerifyError && error.code === 'API' && /极验风控/.test(error.message)
  )
})

test('缺少 validate 抛 INVALID_RESPONSE', async () => {
  const client = new MAVerifyClient(config(), {
    fetch: async () => response({ code: 0, data: { result: 'success' } })
  })
  await assert.rejects(
    () => client.solve({ gt: 'g', challenge: 'c' }),
    error => error instanceof MAVerifyError && error.code === 'INVALID_RESPONSE'
  )
})

test('health 将 pass_uni 替换为 health', async () => {
  let called
  const client = new MAVerifyClient(config(), {
    fetch: async url => {
      called = String(url)
      return response({ name: 'MA', status: 'running', version: '2.5.1' })
    }
  })
  const health = await client.health()
  assert.equal(health.status, 'running')
  assert.equal(new URL(called).pathname, '/health')
  assert.equal(new URL(called).search, '')
})

function v2Config (overrides = {}) {
  return config({
    url: 'https://verify.yzai.top/',
    challengeMode: 'single',
    ...overrides
  })
}

test('v2 使用 POST /MA/v2、X-API-Key 和 JSON body', async () => {
  let called
  const client = new MAVerifyClient(v2Config(), {
    fetch: async (url, options) => {
      called = { url: String(url), options }
      return response({ code: 0, data: { result: 'success', challenge: 'ch1', validate: 'v1', type: 'slide', mode: 'single', attempts: 1 } })
    }
  })
  const solved = await client.solve({ gt: 'gt1', challenge: 'ch1', uid: '128814012', mode: 'single' })
  assert.equal(solved.mode, 'single')
  assert.equal(solved.attempts, 1)
  assert.equal(called.options.method, 'POST')
  assert.equal(new URL(called.url).pathname, '/MA/v2')
  assert.equal(called.options.headers['x-api-key'], 'k1')
  assert.deepEqual(JSON.parse(called.options.body), {
    mode: 'single',
    gt: 'gt1',
    challenge: 'ch1',
    account: { uid: '128814012' }
  })
})

test('v2 refresh 携带 account 上下文，single 不携带 Cookie', async () => {
  let called
  const client = new MAVerifyClient(v2Config({ challengeMode: 'refresh' }), {
    fetch: async (url, options) => {
      called = { url: String(url), options }
      return response({ code: 0, data: { result: 'success', challenge: 'new-ch', validate: 'v1', mode: 'refresh', attempts: 2, refreshed: true } })
    }
  })
  const account = {
    uid: '128814012',
    game: 'gs',
    region: 'cn',
    kind: 'verification',
    cookie: `ltuid_v2=1; ltoken_v2=${'x'.repeat(40)}`,
    deviceId: 'device-1',
    deviceFp: 'fp-1',
    headers: { 'user-agent': 'UA' }
  }
  const solved = await client.solve({ gt: 'gt1', challenge: 'ch1', mode: 'refresh', account })
  assert.equal(solved.mode, 'refresh')
  assert.equal(solved.attempts, 2)
  assert.equal(solved.refreshed, true)
  const body = JSON.parse(called.options.body)
  assert.equal(body.mode, 'refresh')
  assert.equal(body.account.cookie, account.cookie)
  assert.equal(body.account.game, 'gs')

  let singleBody
  const singleClient = new MAVerifyClient(v2Config({ challengeMode: 'single' }), {
    fetch: async (url, options) => {
      singleBody = JSON.parse(options.body)
      return response({ code: 0, data: { validate: 'v', challenge: 'c' } })
    }
  })
  await singleClient.solve({ gt: 'g', challenge: 'c', mode: 'single', account })
  assert.equal(singleBody.account.cookie, undefined)
  assert.equal(singleBody.account.uid, '128814012')
})

test('v2 refresh 缺少 account.cookie 时拒绝，不发送请求', async () => {
  let called = false
  const client = new MAVerifyClient(v2Config({ challengeMode: 'refresh' }), {
    fetch: async () => {
      called = true
      return response({ code: 0, data: { validate: 'v', challenge: 'c' } })
    }
  })
  await assert.rejects(
    () => client.solve({ gt: 'g', challenge: 'c', mode: 'refresh' }),
    error => error instanceof MAVerifyError && error.code === 'CONFIG'
  )
  assert.equal(called, false)
})

test('并发超过上限时排队而不是同时发出', async () => {
  let active = 0
  let maxActive = 0
  const client = new MAVerifyClient(config({ maxConcurrent: 1 }), {
    fetch: async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise(resolve => setTimeout(resolve, 20))
      active -= 1
      return response({ code: 0, data: { validate: 'v', challenge: 'c' } })
    }
  })
  await Promise.all([
    client.solve({ gt: 'g1', challenge: 'c1' }),
    client.solve({ gt: 'g2', challenge: 'c2' })
  ])
  assert.equal(maxActive, 1)
})
