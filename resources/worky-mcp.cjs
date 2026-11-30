#!/usr/bin/env node
/*
 * Worky MCP server (stdio transport).
 *
 * Agent CLIs (Claude Code, Codex, OpenCode) launch this script as an MCP server. It is run by
 * the Worky executable itself with ELECTRON_RUN_AS_NODE=1, so users need no separate Node.js.
 * Every tool call is forwarded to the running Worky app over an authenticated loopback bridge.
 */
'use strict'

const http = require('node:http')
const readline = require('node:readline')

const BRIDGE = process.env.WORKY_BRIDGE_URL || ''
const TOKEN = process.env.WORKY_BRIDGE_TOKEN || ''
const RUN = process.env.WORKY_RUN_ID || ''

const INSTRUCTIONS =
  'Worky browser tools control the live browser panel the user is watching. ' +
  'Call browser_snapshot to get numbered element ids, then use them with browser_click and browser_type. ' +
  'When a page needs a sign-in, a captcha or the user\'s own details, call browser_ask_user and wait for them.'

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n')
}

/**
 * Calls the Worky app. Uses node:http rather than fetch: an approval waits for a person, and
 * fetch gives up after five minutes without response headers.
 */
function bridge(path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined
    const req = http.request(
      BRIDGE + path,
      {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', 'x-worky-token': TOKEN, 'x-worky-run': RUN }
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (text += c))
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error('Worky app responded ' + res.statusCode))
          try {
            resolve(JSON.parse(text))
          } catch (err) {
            reject(err)
          }
        })
      }
    )
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

async function handle(msg) {
  const reply = (result) => send({ jsonrpc: '2.0', id: msg.id, result })
  const fail = (code, message) => send({ jsonrpc: '2.0', id: msg.id, error: { code, message } })
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'worky', title: 'Worky Browser', version: '1.0.0' },
        instructions: INSTRUCTIONS
      })
    case 'ping':
      return reply({})
    case 'tools/list': {
      try {
        const { tools } = await bridge('/tools')
        return reply({ tools })
      } catch (err) {
        return reply({ tools: [] })
      }
    }
    case 'tools/call': {
      const params = msg.params || {}
      try {
        const result = await bridge('/call', { name: params.name, arguments: params.arguments || {} })
        return reply(result)
      } catch (err) {
        return reply({ content: [{ type: 'text', text: 'Worky is not reachable: ' + (err && err.message) }], isError: true })
      }
    }
    case 'resources/list':
      return reply({ resources: [] })
    case 'prompts/list':
      return reply({ prompts: [] })
    default:
      return fail(-32601, 'Method not found: ' + msg.method)
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false })
rl.on('line', (line) => {
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  if (!msg || msg.id === undefined || msg.id === null) return // notifications need no reply
  handle(msg).catch((err) => send({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(err) } }))
})
rl.on('close', () => process.exit(0))
