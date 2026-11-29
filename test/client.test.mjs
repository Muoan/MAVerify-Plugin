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
