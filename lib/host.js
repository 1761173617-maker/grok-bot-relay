import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { getJob, openJob, showJob } from './inbox.js'
import { loadLocalSession } from './session.js'

const API = 'https://api2.cursor.sh/aiserver.v1.GrokBotService'
const DEFAULT_VERSION = '0.78.1'
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const MAX_READ_BYTES = 50 * 1024 * 1024
const CHUNK_SIZE = 512 * 1024
const PRESIGN_CACHE_TTL_MS = 5 * 60 * 1000
const presignUrlCache = new Map()

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  pdf: 'application/pdf',
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  ts: 'text/plain; charset=utf-8',
  css: 'text/css; charset=utf-8',
  zip: 'application/zip',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

export function guessMimeFromName(nameOrPath) {
  const clean = String(nameOrPath || '').split('?')[0].split('#')[0]
  const dot = clean.lastIndexOf('.')
  if (dot < 0) return 'application/octet-stream'
  const ext = clean.slice(dot + 1).toLowerCase()
  return MIME_BY_EXT[ext] || 'application/octet-stream'
}

export function normalizeAttachmentPath(raw) {
  let s = String(raw || '').trim()
  if (!s) throw new Error('附件路径不能为空。')
  if (s.startsWith('file://')) {
    s = s.slice('file://'.length)
    try { s = decodeURIComponent(s) } catch {}
  }
  if (/[\0\r\n]/.test(s)) throw new Error('非法的附件路径。')
  const parts = s.split('/')
  if (parts.includes('..') || !s.startsWith('/home/box/agent-data/')) {
    throw new Error('不支持的附件路径（仅允许 /home/box/agent-data/ 目录）。')
  }
  return s
}

function tryNormalizePath(raw) {
  try {
    return normalizeAttachmentPath(raw)
  } catch {
    return ''
  }
}

function classifyAttachment({ url = '', fileName = '', sourcePath = '', alt = '', width = 0, height = 0 }) {
  const path = tryNormalizePath(url)
  const name = String(fileName || '').trim() || basename(String(sourcePath || path || url || 'attachment'))
  const mime = guessMimeFromName(name || path)
  const isSvg = mime === 'image/svg+xml'
  return {
    path,
    url: String(url || ''),
    fileName: name,
    ...(sourcePath ? { sourcePath: String(sourcePath) } : {}),
    ...(alt ? { alt: String(alt) } : {}),
    ...(Number(width) > 0 ? { width: Number(width) } : {}),
    ...(Number(height) > 0 ? { height: Number(height) } : {}),
    mime,
    isImage: mime.startsWith('image/') && !isSvg,
    isVideo: mime.startsWith('video/'),
    isAudio: mime.startsWith('audio/'),
  }
}

function sessionFileCandidates() {
  const home = homedir()
  const dshHome = process.env.DSH_HOME || join(home, '.dsh')
  return [
    process.env.GROK_BOT_SESSION || '',
    join(dshHome, 'grok-bot.json'),
    join(home, '.grok-bot', 'session.json'),
    join(home, '.config', 'grok-bot', 'session.json'),
  ].filter(Boolean)
}

function readStoredSessionFile() {
  for (const file of sessionFileCandidates()) {
    if (!existsSync(file)) continue
    try {
      const stored = JSON.parse(readFileSync(file, 'utf8'))
      if (stored?.accessToken && stored?.machineId) {
        return {
          accessToken: stored.accessToken,
          machineId: stored.machineId,
          clientVersion: stored.clientVersion || process.env.GROK_BOT_CLIENT_VERSION || DEFAULT_VERSION,
          file,
        }
      }
    } catch {
      // 忽略损坏的凭据文件，继续尝试下一个候选路径
    }
  }
  return null
}

function resolveAuth() {
  const envToken = process.env.GROK_BOT_ACCESS_TOKEN || ''
  const envMachine = process.env.GROK_BOT_MACHINE_ID || ''
  if (envToken && envMachine) {
    return {
      source: 'env',
      auth: {
        accessToken: envToken,
        machineId: envMachine,
        clientVersion: process.env.GROK_BOT_CLIENT_VERSION || DEFAULT_VERSION,
      },
    }
  }
  const local = loadLocalSession()
  if (local) {
    return { source: 'local-app', auth: local }
  }
  const stored = readStoredSessionFile()
  if (stored) {
    return {
      source: 'session-file',
      auth: {
        accessToken: stored.accessToken,
        machineId: stored.machineId,
        clientVersion: stored.clientVersion,
      },
    }
  }
  return { source: 'none', auth: null }
}

export function getAuthStatus() {
  const { source, auth } = resolveAuth()
  if (auth) {
    return { ok: true, source, clientVersion: auth.clientVersion }
  }
  return {
    ok: false,
    source: 'none',
    clientVersion: process.env.GROK_BOT_CLIENT_VERSION || DEFAULT_VERSION,
    reason: '还没有读到本机的 Grok Bot 登录。先打开 Grok Bot 并保持登录，然后重试。',
  }
}

export function loadAuth() {
  const { auth } = resolveAuth()
  if (auth) return auth
  throw new Error('还没有读到本机的 Grok Bot 登录。先打开 Grok Bot 并保持登录，然后重试。')
}

function checksum(machineId) {
  const tick = Math.floor(Date.now() / 1_000_000)
  const buf = [
    (tick / 2 ** 40) & 255,
    (tick / 2 ** 32) & 255,
    (tick / 2 ** 24) & 255,
    (tick / 2 ** 16) & 255,
    (tick / 2 ** 8) & 255,
    tick & 255,
  ]
  let mixer = 165
  for (let i = 0; i < buf.length; i++) {
    mixer = ((buf[i] ^ mixer) + (i % 256)) & 255
    buf[i] = mixer
  }
  const prefix = Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return prefix + machineId
}

export async function rpc(auth, method, payload, timeoutMs = 40000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${API}/${method}`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        'connect-protocol-version': '1',
        authorization: `Bearer ${auth.accessToken}`,
        'x-cursor-checksum': checksum(auth.machineId),
        'x-cursor-client-type': 'sand',
        'x-cursor-client-version': auth.clientVersion,
        'x-cursor-client-os': 'linux',
        'x-cursor-client-source': 'sand-desktop',
        'x-ghost-mode': 'true',
        'user-agent': `Sand/${auth.clientVersion}`,
      },
      body: JSON.stringify(payload),
    })
    const text = await res.text()
    let doc = null
    try { doc = text ? JSON.parse(text) : null } catch { doc = { error: text } }
    if (!res.ok) {
      const error = new Error(doc?.message || doc?.error || `Grok Bot 接口返回 ${res.status}`)
      error.status = res.status
      throw error
    }
    return doc
  } finally {
    clearTimeout(timer)
  }
}

function decodeEntry(entry) {
  const body = entry.body || ''
  const padded = body + '='.repeat((4 - (body.length % 4)) % 4)
  const decoded = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'))
  decoded._seq = Number(entry.seq || 0)
  return decoded
}

export function entryText(entry) {
  if (entry.kind === 'send-message') {
    const content = entry.message?.content
    return typeof content === 'string' ? content : ''
  }
  if (entry.kind === 'message' && entry.role === 'user') return entry.content || ''
  return ''
}

function isProgress(text) {
  const trimmed = text.trim()
  return trimmed.length < 40 && (trimmed.includes('正在汇总') || trimmed.includes('正在拉取') || trimmed.includes('正在处理'))
}

export async function listBots(auth) {
  const doc = await rpc(auth, 'ListGrokBotAgents', {})
  return (doc?.agents || [])
    .map((agent) => {
      const kind = agent.kind || ''
      return {
        id: agent.agentId || agent.id,
        shortId: String(agent.id || ''),
        name: agent.name || agent.title || '未命名',
        kind: String(kind).endsWith('ROOM') ? 'team' : 'bot',
        description: String(agent.description || '').trim(),
        avatarShape: String(agent.avatarShape || ''),
        avatarColor: String(agent.avatarColor || ''),
        memberAgentIds: Array.isArray(agent.memberAgentIds) ? agent.memberAgentIds.map(String) : [],
        updatedAtMs: Number(agent.updatedAtMs || 0),
        createdAtMs: Number(agent.createdAtMs || 0),
        sharedWithOthers: Boolean(agent.sharedWithOthers),
      }
    })
    .filter((bot) => bot.id)
    .sort((left, right) => {
      if (right.updatedAtMs !== left.updatedAtMs) return right.updatedAtMs - left.updatedAtMs
      return left.name.localeCompare(right.name, 'zh-CN')
    })
}

export function resolveBot(bots, name) {
  const wanted = String(name || '').trim()
  if (!wanted) throw new Error('要指定 Bot 的名字或 id。')
  const exact = bots.find((bot) =>
    bot.id === wanted || (bot.shortId && bot.shortId === wanted) || bot.name === wanted,
  )
  if (exact) return exact
  const lower = wanted.toLowerCase()
  const fold = bots.find((bot) => String(bot.name || '').toLowerCase() === lower)
  if (!fold) throw new Error(`没有找到「${wanted}」。先调用 grok_bot_list 看现有名字。`)
  return fold
}

export async function listTranscript(auth, agentId, limit = 80) {
  const transcript = await rpc(auth, 'ListGrokBotTranscriptEntries', { agentId, limit })
  return (transcript?.entries || []).map(decodeEntry).sort((left, right) => left._seq - right._seq)
}

function clipText(text, maxChars) {
  if (!maxChars || text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}…`
}

function extractEntryMedia(entry) {
  const images = []
  const attachments = []
  if (entry.kind === 'send-message') {
    const msg = entry.message || {}
    if (msg.type === 'text' && Array.isArray(msg.images)) {
      for (const img of msg.images) {
        if (!img?.url) continue
        images.push(classifyAttachment({
          url: img.url,
          fileName: img.file_name || img.fileName,
          alt: img.alt,
          width: img.width,
          height: img.height,
        }))
      }
    } else if (msg.type === 'attachment' && msg.url) {
      attachments.push(classifyAttachment({
        url: msg.url,
        fileName: msg.file_name || msg.fileName,
        sourcePath: msg.source_path,
        alt: msg.alt,
      }))
    }
  } else if (entry.kind === 'user-attachment' && (entry.file_path || entry.url)) {
    attachments.push(classifyAttachment({
      url: entry.file_path || entry.url,
      fileName: entry.file_name || entry.fileName,
      width: entry.width,
      height: entry.height,
    }))
  } else if (entry.kind === 'message' && entry.role === 'user' && Array.isArray(entry.images)) {
    for (const img of entry.images) {
      if (!img?.url) continue
      images.push(classifyAttachment({
        url: img.url,
        fileName: img.file_name || img.fileName,
        alt: img.alt,
        width: img.width,
        height: img.height,
      }))
    }
  }
  return { images, attachments }
}

export async function listSessionMessages(auth, agentId, { limit = 50, afterSeq = 0, maxChars = 0 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100)
  const fetchLimit = Math.min(Math.max(safeLimit * 2, 60), 100)
  const minSeq = Number(afterSeq) || 0
  const entries = await listTranscript(auth, agentId, fetchLimit)
  const messages = []
  for (const entry of entries) {
    const role = entry.kind === 'send-message'
      ? 'bot'
      : (entry.kind === 'user-attachment' || entry.role === 'user' || entry.kind === 'message')
        ? 'user'
        : ''
    if (!role) continue
    const raw = entryText(entry).trim()
    const { images, attachments } = extractEntryMedia(entry)
    if (!raw && !images.length && !attachments.length) continue
    if (minSeq > 0 && entry._seq <= minSeq) continue
    messages.push({
      seq: entry._seq,
      id: entry.id || String(entry._seq),
      role,
      text: clipText(raw, maxChars),
      timestampMs: Number(entry.timestampMs || 0),
      clientNonce: entry.clientNonce || '',
      isProgress: role === 'bot' && Boolean(raw) && !images.length && !attachments.length && isProgress(raw),
      ...(images.length ? { images } : {}),
      ...(attachments.length ? { attachments } : {}),
    })
  }
  return messages.slice(-safeLimit)
}

export function turnResult(bot, replies, ready, media = {}) {
  const list = (replies || []).map((item) => String(item || '').trim()).filter((item) => item && !isProgress(item))
  const picked = (ready ? list.findLast((item) => ready(item)) : list.at(-1)) || ''
  const images = Array.isArray(media.images) ? media.images : []
  const attachments = Array.isArray(media.attachments) ? media.attachments : []
  if (!picked && !images.length && !attachments.length) return null
  return {
    id: bot.id,
    name: bot.name,
    kind: bot.kind,
    reply: ready ? picked : list.join('\n\n'),
    replies: list,
    ...(images.length ? { images } : {}),
    ...(attachments.length ? { attachments } : {}),
  }
}

async function dispatchMessage(auth, bot, text, attachments = []) {
  const nonce = randomUUID()
  const cleanAtts = (Array.isArray(attachments) ? attachments : []).filter((a) => a && a.path)
  const doc = await rpc(auth, 'SendGrokBotUserMessage', {
    agentId: bot.id,
    messageId: nonce,
    text: String(text || ''),
    sentAtMs: String(Date.now()),
    source: 'GROK_BOT_CLIENT_SURFACE_DESKTOP',
    initiator: 'GROK_BOT_USER_MESSAGE_INITIATOR_USER',
    sendSource: 'GROK_BOT_SEND_SOURCE_CHAT',
    isFork: false,
    ...(cleanAtts.length
      ? {
          attachmentPaths: cleanAtts.map((a) => String(a.path)),
          attachmentNames: cleanAtts.map((a) => String(a.name || a.fileName || basename(String(a.path)))),
        }
      : {}),
  })
  const delivery = doc?.delivery || ''
  if (String(delivery).includes('REFUSED') || doc?.dispatched === false) {
    throw new Error(doc?.refusal || 'Bot 拒绝了这条消息。')
  }
  return nonce
}

export async function collectReplies({ listEntries, nonce, bot, ready, settleMs = 3000, timeoutSec, onUpdate, sleep, now }) {
  const clock = now || Date.now
  const pause = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const deadline = clock() + Math.min(Math.max(timeoutSec || 120, 15), 180) * 1000
  let last = ''
  let stableSince = 0
  let seen = null
  while (clock() < deadline) {
    const entries = await listEntries()
    const user = entries.find((entry) => entry.clientNonce === nonce)
    if (user) {
      const botEntries = entries.filter((entry) => entry.kind === 'send-message' && entry._seq > user._seq)
      const replies = botEntries.map(entryText)
      const images = []
      const attachments = []
      for (const entry of botEntries) {
        const m = extractEntryMedia(entry)
        images.push(...m.images)
        attachments.push(...m.attachments)
      }
      const turn = turnResult(bot, replies, ready, { images, attachments })
      if (turn) {
        seen = turn
        onUpdate?.(turn)
        const newest = `${ready ? turn.reply : (turn.replies.at(-1) || '')}|${images.length}|${attachments.length}`
        if (settleMs <= 0) return { ...turn, settled: true }
        if (newest === last) {
          if (clock() - stableSince >= settleMs) return { ...turn, settled: true }
        } else {
          last = newest
          stableSince = clock()
        }
      }
    }
    const left = deadline - clock()
    if (left <= 0) break
    await pause(Math.min(2000, left))
  }
  if (seen) return { ...seen, settled: false }
  throw new Error(`「${bot.name}」在时限内没有回复。可以打开 Grok Bot 看这条对话。`)
}

function publish(job, turn, settled, note) {
  job.reply = turn.reply
  job.replies = turn.replies
  job.images = turn.images || []
  job.attachments = turn.attachments || []
  job.settled = settled
  job.note = note
  job.updatedAt = Date.now()
}

export async function enqueue(auth, bot, text, timeoutSec, ready, settleMs = 3000, finish, options = {}) {
  const nonce = await dispatchMessage(auth, bot, text, options.attachments)
  const job = openJob(bot)
  void collectReplies({
    listEntries: () => listTranscript(auth, bot.id, 100),
    nonce,
    bot,
    ready,
    settleMs,
    timeoutSec,
    onUpdate(turn) {
      publish(job, turn, false, '已经收到一部分。后台还在等这一轮说完，先做别的事。')
    },
  }).then((turn) => {
    publish(job, turn, turn.settled, turn.settled ? '' : '等到时限，下面是已经收到的消息。')
    if (!finish) {
      job.status = 'done'
      return
    }
    try {
      job.extra = finish(turn) || {}
      job.status = 'done'
    } catch (err) {
      job.status = 'error'
      job.error = err.message
      job.note = err.message
    }
  }).catch((err) => {
    job.status = 'error'
    job.error = err.message
    job.note = err.message
    job.updatedAt = Date.now()
  })
  return showJob(job)
}

export async function waitForJob(waitId, timeoutSec = 120) {
  const id = String(waitId || '').trim()
  if (!id) throw new Error('要指定 waitId。')
  const deadline = Date.now() + Math.min(Math.max(Number(timeoutSec) || 120, 5), 180) * 1000
  while (Date.now() < deadline) {
    const job = getJob(id)
    if (!job) throw new Error('没有这个等待。先用 grok_bot_wait 不带参数看最近的 waitId。')
    if (job.status !== 'pending') return showJob(job)
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  const job = getJob(id)
  if (!job) throw new Error('没有这个等待。先用 grok_bot_wait 不带参数看最近的 waitId。')
  return showJob(job)
}

export async function resolveAttachmentUrl(auth, { agentId, path }) {
  const cleanPath = normalizeAttachmentPath(path)
  const cacheKey = `${agentId || ''}|${cleanPath}`
  const hit = presignUrlCache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) return hit.url

  const res = await rpc(auth, 'ResolveGrokBotAttachmentReads', {
    agentId: String(agentId || ''),
    paths: [cleanPath],
  })
  const entry = Array.isArray(res?.reads) ? res.reads[0] : null
  const outcome = String(entry?.outcome || '')
  if ((outcome === 'GROK_BOT_ATTACHMENT_READ_OUTCOME_STORE' || outcome === 'STORE' || entry?.outcome === 1) && entry?.url) {
    if (presignUrlCache.size > 200) {
      const oldestKey = presignUrlCache.keys().next().value
      if (oldestKey) presignUrlCache.delete(oldestKey)
    }
    presignUrlCache.set(cacheKey, { url: entry.url, expiresAt: Date.now() + PRESIGN_CACHE_TTL_MS })
    return entry.url
  }
  return ''
}

export async function readAttachmentBytes(auth, { agentId, path, maxBytes = MAX_READ_BYTES } = {}) {
  const cleanPath = normalizeAttachmentPath(path)
  const fallbackMime = guessMimeFromName(cleanPath)

  try {
    const url = await resolveAttachmentUrl(auth, { agentId, path: cleanPath })
    if (url) {
      const res = await fetch(url)
      if (res.ok) {
        const len = Number(res.headers.get('content-length') || 0)
        if (len > maxBytes) throw new Error(`附件过大（${len} 字节），超过限制。`)
        const arr = await res.arrayBuffer()
        const buffer = Buffer.from(arr)
        if (buffer.length > maxBytes) throw new Error(`附件过大（${buffer.length} 字节），超过限制。`)
        const headerMime = res.headers.get('content-type') || ''
        const mime = headerMime && !headerMime.startsWith('application/octet-stream')
          ? headerMime
          : fallbackMime
        return { buffer, mime, totalSize: buffer.length, path: cleanPath }
      }
    }
  } catch (err) {
    if (err.message?.includes('附件过大')) throw err
  }

  const chunks = []
  let offset = 0
  let totalSize = 0
  for (;;) {
    const res = await rpc(auth, 'ReadGrokBotAgentAttachmentChunk', {
      path: cleanPath,
      offset: String(offset),
      length: CHUNK_SIZE,
    })
    const part = Buffer.from(String(res?.data || ''), 'base64')
    totalSize = Number(res?.totalSize || 0)
    if (totalSize > maxBytes) throw new Error(`附件过大（${totalSize} 字节），超过限制。`)
    if (!part.length) break
    chunks.push(part)
    offset += part.length
    if (offset >= totalSize) break
  }
  const buffer = Buffer.concat(chunks)
  return { buffer, mime: fallbackMime, totalSize: buffer.length, path: cleanPath }
}

function matchUploadMode(mode) {
  if (mode === 1 || String(mode).endsWith('USE_BOX')) return 'USE_BOX'
  if (mode === 2 || String(mode).endsWith('SINGLE_PUT')) return 'SINGLE_PUT'
  if (mode === 3 || String(mode).endsWith('MULTIPART')) return 'MULTIPART'
  if (mode === 4 || String(mode).endsWith('REFUSED')) return 'REFUSED'
  if (mode === 5 || String(mode).endsWith('SERVER_WRITE')) return 'SERVER_WRITE'
  return ''
}

function buildPutHeaders(rawHeaders, byteLength) {
  const headers = new Headers()
  for (const [k, v] of Object.entries(rawHeaders || {})) {
    if (k.toLowerCase() === 'content-length') continue
    headers.set(k, String(v))
  }
  headers.set('content-length', String(byteLength))
  return headers
}

export async function uploadAttachmentBuffer(auth, { agentId, fileName, buffer }) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || [])
  if (!buf.length) throw new Error('不能上传空文件。')
  if (buf.length > MAX_UPLOAD_BYTES) {
    throw new Error(`文件过大（${(buf.length / 1024 / 1024).toFixed(1)} MiB），单文件上限为 25 MiB。`)
  }
  const cleanName = basename(String(fileName || 'upload.bin').trim()) || 'upload.bin'
  const sha256Hex = createHash('sha256').update(buf).digest('hex')

  const begin = await rpc(auth, 'BeginGrokBotAttachmentUpload', {
    agentId: String(agentId || ''),
    fileName: cleanName,
    sizeBytes: String(buf.length),
    supportsStoreAttachmentRefs: true,
    supportsMultipart: true,
    supportsServerWrite: true,
    sha256Hex,
  })

  const mode = matchUploadMode(begin?.mode)
  if (mode === 'REFUSED') {
    throw new Error(`上传被服务端拒绝：${begin?.refusal || '未知原因'}`)
  }

  let cloudPath = ''
  if (mode === 'SINGLE_PUT' && begin?.put?.url) {
    const putRes = await fetch(begin.put.url, {
      method: 'PUT',
      headers: buildPutHeaders(begin.put.headers, buf.length),
      body: buf,
    })
    if (!putRes.ok) throw new Error(`上传文件分片失败（HTTP ${putRes.status}）`)
    const done = await rpc(auth, 'CompleteGrokBotAttachmentUpload', { uploadToken: begin.uploadToken })
    cloudPath = done?.alias || ''
  } else if (mode === 'MULTIPART' && begin?.uploadToken) {
    const partSize = Number(begin.partSizeBytes || 5 * 1024 * 1024)
    const partCount = Number(begin.partCount || Math.ceil(buf.length / partSize))
    const partDefs = []
    const slices = []
    for (let i = 0; i < partCount; i++) {
      const slice = buf.subarray(i * partSize, Math.min((i + 1) * partSize, buf.length))
      slices.push(slice)
      partDefs.push({
        partNumber: i + 1,
        checksumSha256: createHash('sha256').update(slice).digest('base64'),
      })
    }
    const presign = await rpc(auth, 'PresignGrokBotAttachmentUploadParts', {
      uploadToken: begin.uploadToken,
      parts: partDefs,
    })
    const targets = presign?.parts || presign?.targets || []
    for (let i = 0; i < slices.length; i++) {
      const target = targets.find((t) => Number(t.partNumber) === i + 1) || targets[i]
      const putTarget = target?.put || target
      if (!putTarget?.url) throw new Error(`缺少第 ${i + 1} 片上传地址`)
      const putRes = await fetch(putTarget.url, {
        method: 'PUT',
        headers: buildPutHeaders(putTarget.headers, slices[i].length),
        body: slices[i],
      })
      if (!putRes.ok) throw new Error(`第 ${i + 1} 片上传失败（HTTP ${putRes.status}）`)
    }
    const done = await rpc(auth, 'CompleteGrokBotAttachmentUpload', { uploadToken: begin.uploadToken })
    cloudPath = done?.alias || ''
  } else {
    const uploadId = randomUUID()
    for (let offset = 0; offset < buf.length; offset += CHUNK_SIZE) {
      const slice = buf.subarray(offset, Math.min(offset + CHUNK_SIZE, buf.length))
      const res = await rpc(auth, 'UploadGrokBotAgentAttachmentChunk', {
        agentId: String(agentId || ''),
        uploadId,
        fileName: cleanName,
        offset: String(offset),
        totalSize: String(buf.length),
        data: slice.toString('base64'),
        sha256Hex,
      }, 120000)
      if (res?.path) cloudPath = res.path
    }
  }

  if (!cloudPath) throw new Error('上传成功但未返回云端附件路径。')
  return {
    path: cloudPath,
    name: cleanName,
    size: buf.length,
    mime: guessMimeFromName(cleanName),
  }
}

export async function uploadLocalFile(auth, { agentId, filePath }) {
  const abs = String(filePath || '').trim()
  if (!abs || !existsSync(abs)) throw new Error(`本机文件不存在：${abs}`)
  const st = statSync(abs)
  if (!st.isFile()) throw new Error(`路径不是普通文件：${abs}`)
  if (st.size > MAX_UPLOAD_BYTES) {
    throw new Error(`文件过大（${(st.size / 1024 / 1024).toFixed(1)} MiB），单文件上限为 25 MiB。`)
  }
  const buffer = readFileSync(abs)
  return uploadAttachmentBuffer(auth, {
    agentId,
    fileName: basename(abs),
    buffer,
  })
}
