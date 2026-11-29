import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { patchXiaoyaoClass, patchXiaoyao } from '../lib/adapters/xiaoyao.js'

function config () {
  return {
    adapters: {
      xiaoyao: { enabled: true, login: true, bbs: true, sign: true, fallbackManual: true }
    }
  }
}

test('xiaoyao 登录验证码被替换为游戏验证结果，并可恢复', async () => {
  class FakeLogin {
    async crack_geetest () {
      return { data: { geetest_seccode: 'manual|jordan' } }
    }
  }
  const instance = new FakeLogin()
  instance.e = { uid: '128814012' }
  instance.aigis_captcha_data = { gt: 'gt1', challenge: 'ch1' }
  const events = []
  const client = {
    async solve (input) {
      assert.deepEqual(input, { gt: 'gt1', challenge: 'ch1', uid: '128814012', type: 'xiaoyao:login', mode: 'single' })
      return { validate: 'v1', challenge: 'ch1' }
    }
  }
  const result = patchXiaoyaoClass(FakeLogin, client, { stats: { record: e => events.push(e) } })
  assert.equal(result.patched, true)
  const out = await instance.crack_geetest()
  assert.deepEqual(out, {
    data: {
      geetest_challenge: 'ch1',
      geetest_validate: 'v1',
      geetest_seccode: 'v1|jordan'
    }
  })
  assert.equal(events[0].ok, true)
  result.unpatch()
  const restored = await instance.crack_geetest()
  assert.equal(restored.data.geetest_seccode, 'manual|jordan')
})

test('xiaoyao 失败时按配置回退人工流程', async () => {
  class FakeLogin {
    async crack_geetest () {
      return { manual: true }
    }
  }
  const instance = new FakeLogin()
  instance.aigis_captcha_data = { gt: 'gt1', challenge: 'ch1' }
  const client = { solve: async () => { throw new Error('MA 502') } }
  patchXiaoyaoClass(FakeLogin, client, { fallbackManual: true })
  assert.deepEqual(await instance.crack_geetest(), { manual: true })
})

test('xiaoyao 社区签到验证码走 bbsGetCaptcha → 游戏验证 → bbsCaptchaVerify', async () => {
  class FakeCommunity {
    async bbsGeetest () {
      return 'manual-challenge'
    }

    async getData (type, data, isck) {
      if (type === 'bbsGetCaptcha') return { retcode: 0, data: { gt: 'gt1', challenge: 'ch1' } }
      if (type === 'bbsCaptchaVerify') {
        assert.equal(data.validate, 'v1')
        assert.equal(data.challenge, 'ch1')
        assert.equal(isck, false)
        return { retcode: 0, data: { challenge: 'verified-ch' } }
      }
      throw new Error(`unexpected getData ${type}`)
    }
  }
  const instance = new FakeCommunity()
  instance.e = { uid: '128814012' }
  const events = []
  const client = {
    async solve (input) {
      assert.deepEqual(input, { gt: 'gt1', challenge: 'ch1', uid: '128814012', type: 'xiaoyao:bbs', mode: 'single' })
      return { validate: 'v1', challenge: 'ch1' }
    }
  }
  const result = patchXiaoyaoClass(FakeCommunity, client, { stats: { record: e => events.push(e) } })
  assert.equal(result.patched, true)
  assert.deepEqual(result.methods, ['bbsGeetest'])
  assert.equal(await instance.bbsGeetest(), 'verified-ch')
  assert.equal(events.length, 1)
  assert.equal(events[0].ok, true)
  result.unpatch()
  assert.equal(await instance.bbsGeetest(), 'manual-challenge')
})

test('xiaoyao 社区校验失败时回退原 bbsGeetest', async () => {
  class FakeCommunity {
    async bbsGeetest () {
      return 'manual-challenge'
    }

    async getData (type) {
      if (type === 'bbsGetCaptcha') return { retcode: 0, data: { gt: 'gt1', challenge: 'ch1' } }
      return { retcode: 1, data: {} }
    }
  }
  const instance = new FakeCommunity()
  instance.e = { uid: '128814012' }
  const events = []
  const client = { solve: async () => ({ validate: 'v1', challenge: 'ch1' }) }
  patchXiaoyaoClass(FakeCommunity, client, { stats: { record: e => events.push(e) } })
  assert.equal(await instance.bbsGeetest(), 'manual-challenge')
  assert.equal(events.length, 1)
  assert.equal(events[0].ok, false)
})

test('xiaoyao 游戏签到验证码走 geetest 并返回 validate', async () => {
  class FakeSign {
    async geetest () {
      return 'manual-validate'
    }
  }
  const instance = new FakeSign()
  instance.e = { uid: '128814012' }
  const client = {
    async solve (input) {
      assert.deepEqual(input, { gt: 'gt1', challenge: 'ch1', uid: '128814012', type: 'xiaoyao:sign', mode: 'single' })
      return { validate: 'v1', challenge: 'ch1' }
    }
  }
  patchXiaoyaoClass(FakeSign, client)
  assert.equal(await instance.geetest({ gt: 'gt1', challenge: 'ch1' }), 'v1')
})

test('可以只关闭 xiaoyao 登录入口，保留社区/游戏签到', async () => {
  class Fake {
    async crack_geetest () { return 'manual-login' }
    async bbsGeetest () { return 'manual-bbs' }
    async geetest () { return 'manual-sign' }
  }
  const result = patchXiaoyaoClass(Fake, {}, {
    features: { login: false, bbs: true, sign: true }
  })
  assert.equal(result.patched, true)
  assert.deepEqual(new Set(result.methods), new Set(['bbsGeetest', 'geetest']))
  result.unpatch()
})

test('xiaoyao 未安装时跳过', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-xy-'))
  const result = await patchXiaoyao({ cwd, client: {}, config: config(), stats: {} })
  assert.equal(result.patched, false)
  assert.equal(result.reason, 'not-installed')
})

test('patchXiaoyao 同时接管登录类与 user 类', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'maverify-xy-'))
  const dir = path.join(cwd, 'plugins', 'xiaoyao-cvs-plugin', 'model')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'mhyTopUpLogin.js'), `
    export default class Login {
      async crack_geetest () { return { data: { geetest_seccode: 'manual|jordan' } } }
    }
  `)
  fs.writeFileSync(path.join(dir, 'user.js'), `
    export default class User {
      async bbsGeetest () { return 'manual-bbs' }
      async geetest () { return 'manual-sign' }
      async getData (type) {
        if (type === 'bbsGetCaptcha') return { retcode: 0, data: { gt: 'g', challenge: 'c' } }
        return { retcode: 0, data: { challenge: 'verified' } }
      }
    }
  `)

  const client = { solve: async () => ({ validate: 'v', challenge: 'c' }) }
  const result = await patchXiaoyao({ cwd, client, config: config(), stats: {} })
  assert.equal(result.patched, true)
  assert.deepEqual(new Set(result.methods), new Set(['crack_geetest', 'bbsGeetest', 'geetest']))
  assert.equal(result.results.length, 2)
  result.unpatch()
})

