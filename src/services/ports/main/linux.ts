/**
 * Linux: `ss -H -lntup` lists listening TCP sockets and bound UDP sockets. Without root it names
 * the process only for the user's own sockets; the others keep `pid` and `process` empty.
 * `ps` adds the user, `/proc/<pid>/exe` the full path.
 */
import { readlink } from 'node:fs/promises'

import { type RawSocket, splitHostPort } from './socket'

// netid, state, recv-q, send-q, local, peer, then optionally users:(("name",pid=1,fd=3),...).
const LINE = /^(tcp|udp)\s+(\S+)\s+\d+\s+\d+\s+(\S+)\s+\S+(?:\s+users:\((.*)\))?\s*$/
// The name is quoted; ss escapes nothing, so it ends at the `",pid=` that follows.
const USER = /\("(.*?)",pid=(\d+),fd=\d+\)/g

/** Listening TCP sockets (`LISTEN`) and bound UDP sockets (`UNCONN`) with a port. */
export function parseSs(text: string): RawSocket[] {
  const sockets: RawSocket[] = []
  for (const line of text.split('\n')) {
    const match = LINE.exec(line)
    if (!match) continue
    const [, protocol, state, local, users] = match as unknown as (string | undefined)[]
    if (state !== (protocol === 'tcp' ? 'LISTEN' : 'UNCONN')) continue
    const endpoint = splitHostPort(local!, ':')
    if (!endpoint) continue
    const owners = processesOf(users)
    for (const address of addressesOf(endpoint.host)) {
      for (const owner of owners) {
        sockets.push({
          protocol: protocol as RawSocket['protocol'],
          address,
          port: endpoint.port,
          ...owner,
        })
      }
    }
  }
  return sockets
}

/** One entry per process (a socket shared by several fds of one process counts once). */
function processesOf(users: string | undefined): Pick<RawSocket, 'pid' | 'process'>[] {
  const owners = new Map<number, string>()
  for (const [, name, pid] of (users ?? '').matchAll(USER)) owners.set(Number(pid), name!)
  if (!owners.size) return [{ pid: null, process: null }]
  return [...owners].map(([pid, process]) => ({ pid, process }))
}

/**
 * `*` is a dual-stack IPv6 socket (both families); IPv6 comes in brackets (`[::1]`). An
 * interface binding stays as a suffix (`0.0.0.0%lo`, `fe80::1%eth0`): such a socket is not open
 * on every interface.
 */
function addressesOf(host: string): string[] {
  if (host === '*') return ['0.0.0.0', '::']
  return [host.replace(/^\[(.*)\]/, '$1')]
}

/** Full path of a process's executable; `null` for other users' processes or when it is gone. */
export async function readExe(pid: number): Promise<string | null> {
  try {
    return (await readlink(`/proc/${pid}/exe`)).replace(/ \(deleted\)$/, '')
  } catch {
    return null
  }
}
