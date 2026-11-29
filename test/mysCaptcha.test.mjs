import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createMysChallenge,
  verifyMysChallenge,
  handleMysCaptcha,
  isCnMys,
  challengeGameHeader
} from '../lib/mysCaptcha.js'

function json (body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function fakeApi (overrides = {}) {
  return {
    uid: '128814012',
    game: 'gs',
    server: 'cn_gf01',
    cookie: 'ltuid_v2=1; ltoken_v2=x',
    device: 'device-1',
    _device_fp: { data: { device_fp: 'fp-1' } },
    getHeaders (query, body) {
      return { DS: `ds:${query}:${body}`, 'x-rpc-app_version': '2.40.1' }
    },
    async getData (type, data) {
      return { retcode: 0, data: { type, headers: data.headers } }
    },
    ...overrides
  }
}

test('国服判断与 challenge_game 头', () => {
  assert.equal(isCnMys({ server: 'cn_gf01' }), true)
  assert.equal(isCnMys({ server: 'prod_gf_cn' }), true)
  assert.equal(isCnMys({ server: 'os_asia' }), false)
  assert.equal(isCnMys({ server: 'prod_official_asia' }), false)
  assert.equal(challengeGameHeader('gs'), '2')
  assert.equal(challengeGameHeader('sr'), '6')
  assert.equal(challengeGameHeader('zzz'), '8')
})

test('createMysChallenge 复用宿主签名并带 Cookie/设备头', async () => {
  let called
  const body = await createMysChallenge(fakeApi(), {
    fetchImpl: async (url, options) => {
      called = { url: String(url), options }
      return json({ retcode: 0, data: { gt: 'gt1', challenge: 'ch1' } })
    }
  })
  assert.deepEqual(body, { gt: 'gt1', challenge: 'ch1', raw: { gt: 'gt1', challenge: 'ch1' } })
  const url = new URL(called.url)
  assert.equal(url.host, 'api-takumi-record.mihoyo.com')
  assert.equal(url.pathname, '/game_record/app/card/wapi/createVerification')
  assert.equal(url.search, '?is_high=true')
  assert.equal(called.options.headers.Cookie, 'ltuid_v2=1; ltoken_v2=x')
  assert.equal(called.options.headers['x-rpc-device_id'], 'device-1')
  assert.equal(called.options.headers['x-rpc-device_fp'], 'fp-1')
  assert.equal(called.options.headers['x-rpc-challenge_game'], '2')
  assert.match(called.options.headers.DS, /^ds:is_high=true:/)
})

test('verifyMysChallenge POST 极验三件套并返回新 challenge', async () => {
  let called
  const verified = await verifyMysChallenge(fakeApi(), {
    challenge: 'ch1',
    validate: 'v1',
    fetchImpl: async (url, options) => {
      called = { url: String(url), options }
      return json({ retcode: 0, data: { challenge: 'verified-ch' } })
    }
  })
  assert.equal(verified, 'verified-ch')
  assert.equal(called.options.method, 'POST')
  assert.deepEqual(JSON.parse(called.options.body), {
    geetest_challenge: 'ch1',
    geetest_validate: 'v1',
    geetest_seccode: 'v1|jordan'
  })
  assert.equal(called.options.headers['x-rpc-challenge_game'], '2')
})

test('handleMysCaptcha 完整链路：创建 → 游戏验证 → 校验 → 重试', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('createVerification')) {
      return json({ retcode: 0, data: { gt: 'gt1', challenge: 'ch1' } })
    }
    return json({ retcode: 0, data: { challenge: 'verified-ch' } })
  }
  try {
    const stats = { record: event => calls.push({ stats: event }) }
    const client = {
      async solve (input) {
        assert.deepEqual(input, { gt: 'gt1', challenge: 'ch1', uid: '128814012', type: 'mys:character', mode: 'single', account: null })
        return { validate: 'v1', challenge: 'ch1' }
      }
    }
    const runtime = {
      config: { enabled: true, adapters: { genshinMiao: { enabled: true } }, behavior: { isHigh: true, replyOnFailure: false } },
      client,
      stats
    }
    const res = { retcode: 1034, message: 'captcha' }
    const api = fakeApi()
    const retried = await handleMysCaptcha({
      e: { uid: '128814012' },
      args: { mysApi: api, type: 'character', res, data: {}, mysInfo: {} },
      runtime
    })
    assert.equal(retried.retcode, 0)
    assert.equal(retried.data.headers['x-rpc-challenge'], 'verified-ch')
    assert.equal(retried.data.headers['x-rpc-challenge_game'], '2')
    assert.equal(res._maVerifyRetried, true)
    assert.ok(calls.some(item => item.stats?.ok === true && item.stats?.type === 'mys:character'))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('handleMysCaptcha 的 refresh 模式携带账号上下文让 MA 重新挑战', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async url => {
    if (String(url).includes('createVerification')) {
      return json({ retcode: 0, data: { gt: 'gt1', challenge: 'ch1' } })
    }
    return json({ retcode: 0, data: { challenge: 'verified-ch' } })
  }
  try {
    let captured
    const client = {
      async solve (input) {
        captured = input
        return { validate: 'v1', challenge: 'new-ch', mode: 'refresh', attempts: 2, refreshed: true }
      }
    }
    const runtime = {
      config: { enabled: true, api: { challengeMode: 'refresh' }, adapters: { genshinMiao: { enabled: true } }, behavior: { isHigh: true } },
      client,
      stats: { record: () => {} }
    }
    const api = fakeApi({
      cookie: `ltuid_v2=1; ltoken_v2=${'x'.repeat(40)}; account_id_v2=1`,
      device: 'device-1'
    })
    const retried = await handleMysCaptcha({
      e: { uid: '128814012' },
      args: { mysApi: api, type: 'character', res: { retcode: 1034 }, data: {}, mysInfo: {} },
      runtime
    })
    assert.equal(retried.retcode, 0)
    assert.equal(captured.mode, 'refresh')
    assert.equal(captured.account.uid, '128814012')
    assert.equal(captured.account.game, 'gs')
    assert.equal(captured.account.region, 'cn')
    assert.equal(captured.account.kind, 'verification')
    assert.match(captured.account.cookie, /^ltuid_v2=/)
    assert.equal(captured.account.deviceId, 'device-1')
    assert.equal(captured.account.deviceFp, 'fp-1')
    assert.equal(captured.account.headers['x-rpc-challenge_game'], '2')
    assert.equal(retried.data.headers['x-rpc-challenge'], 'verified-ch')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('handleMysCaptcha 不处理非验证码 retcode', async () => {
  let called = false
  const runtime = {
    config: { enabled: true, adapters: { genshinMiao: { enabled: true } }, behavior: { isHigh: true } },
    client: { solve: async () => { called = true } },
    stats: { record: () => {} }
  }
  const out = await handleMysCaptcha({
    e: {},
    args: { mysApi: fakeApi(), type: 'character', res: { retcode: 0 }, data: {} },
    runtime
  })
  assert.equal(out, false)
  assert.equal(called, false)
})

test('handleMysCaptcha 遇到国际服返回 false 并记录失败', async () => {
  const errors = []
  const runtime = {
    config: { enabled: true, adapters: { genshinMiao: { enabled: true } }, behavior: { isHigh: true } },
    client: { solve: async () => ({ validate: 'v', challenge: 'c' }) },
    stats: { record: event => errors.push(event) }
  }
  const out = await handleMysCaptcha({
    e: {},
    args: { mysApi: fakeApi({ server: 'os_asia' }), type: 'character', res: { retcode: 1034 }, data: {} },
    runtime
  })
  assert.equal(out, false)
  assert.equal(errors.length, 1)
  assert.match(errors[0].error, /国际服/)
})
