import fs from 'node:fs'
import path from 'node:path'
import { log } from './log.js'

function todayKey () {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
}

function emptyData () {
  return {
    version: 1,
    since: new Date().toISOString(),
    totals: { total: 0, ok: 0, fail: 0 },
    byType: {},
    today: { date: todayKey(), total: 0, ok: 0, fail: 0 },
    recent: []
  }
}

function normalizeData (raw) {
  const base = emptyData()
  if (!raw || typeof raw !== 'object') return base
  return {
    ...base,
    ...raw,
    totals: { ...base.totals, ...(raw.totals || {}) },
    byType: raw.byType && typeof raw.byType === 'object' ? raw.byType : {},
    today: { ...base.today, ...(raw.today || {}) },
    recent: Array.isArray(raw.recent) ? raw.recent : []
  }
}

export class Stats {
  constructor ({ file, keep = 200, enabled = true } = {}) {
    this.file = file
    this.keep = keep
    this.enabled = enabled
    this.data = emptyData()
    this._warned = false
    this.load()
  }

  load () {
    if (!this.file || !fs.existsSync(this.file)) return this.data
    try {
      this.data = normalizeData(JSON.parse(fs.readFileSync(this.file, 'utf8')))
    } catch (error) {
      log.warn(`统计文件读取失败，已从空统计开始：${error.message}`)
      this.data = emptyData()
    }
    this.rollDay()
    return this.data
  }

  rollDay () {
    const date = todayKey()
    if (this.data.today.date !== date) {
      this.data.today = { date, total: 0, ok: 0, fail: 0 }
    }
  }

  record (event = {}) {
    this.rollDay()
    const ok = event.ok === true
    const type = String(event.type || 'unknown')
    const current = {
      at: new Date().toISOString(),
      ok,
      type,
      uid: event.uid ? String(event.uid) : '',
      ms: Number.isFinite(Number(event.ms)) ? Math.max(0, Math.round(Number(event.ms))) : 0,
      retcode: event.retcode === undefined ? '' : String(event.retcode),
      error: event.error ? String(event.error).slice(0, 240) : '',
      source: event.source ? String(event.source) : ''
    }

    this.data.totals.total += 1
    this.data.totals[ok ? 'ok' : 'fail'] += 1
    this.data.today.total += 1
    this.data.today[ok ? 'ok' : 'fail'] += 1

    if (!this.data.byType[type]) this.data.byType[type] = { total: 0, ok: 0, fail: 0 }
    this.data.byType[type].total += 1
    this.data.byType[type][ok ? 'ok' : 'fail'] += 1

    this.data.recent.unshift(current)
    if (this.data.recent.length > this.keep) this.data.recent.length = this.keep

    this.save()
    return current
  }

  save () {
    if (!this.enabled || !this.file) return
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      const tmp = `${this.file}.${process.pid}.tmp`
      fs.writeFileSync(tmp, `${JSON.stringify(this.data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(tmp, this.file)
      this._warned = false
    } catch (error) {
      if (!this._warned) {
        this._warned = true
        log.warn(`统计写入失败：${error.message}`)
      }
    }
  }

  snapshot () {
    this.rollDay()
    const { totals, today, byType, recent, since } = this.data
    const rate = totals.total ? Math.round((totals.ok / totals.total) * 1000) / 10 : 0
    return {
      since,
      totals: { ...totals },
      today: { ...today },
      byType: JSON.parse(JSON.stringify(byType)),
      rate,
      recent: recent.slice(0, 10).map(item => ({ ...item }))
    }
  }
}
