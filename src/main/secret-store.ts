import { z } from 'zod'

import type { ServiceLogger, ServiceSecrets } from '@shared/define-service'

import { createQueue, quarantineFile, readJsonFile, writeJsonFileAtomic } from './json-file'

/** The part of Electron `safeStorage` the store needs; injectable for tests. */
export interface Encryption {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Buffer
  decryptString(encrypted: Buffer): string
  /** Linux only (absent elsewhere): the keyring Electron picked, `basic_text` without one. */
  getSelectedStorageBackend?(): string
}

const fileSchema = z.record(z.string(), z.record(z.string(), z.string()))
type SecretsFile = z.output<typeof fileSchema>

/**
 * `userData/secrets.json`: per service, key -> base64 of the `safeStorage` ciphertext.
 * Kept apart from `settings.json`, so settings can be shared or inspected without secrets.
 */
export class SecretStore {
  private data: SecretsFile
  private readonly enqueue = createQueue()

  constructor(
    readonly path: string,
    private readonly encryption: Encryption,
    private readonly log: ServiceLogger,
  ) {
    const read = readJsonFile(path)
    const parsed = read.kind === 'ok' ? fileSchema.safeParse(read.data) : undefined
    this.data = parsed?.success ? parsed.data : {}
    if (read.kind === 'corrupt' || (parsed && !parsed.success)) {
      log.warn('secrets file is unreadable, starting empty')
      try {
        quarantineFile(path)
      } catch (error) {
        log.error('cannot move unreadable secrets file aside', error)
      }
    }
  }

  /** The secrets of one service, as handed to its `ServiceContext`. */
  forService(id: string): ServiceSecrets {
    return {
      available: () => this.secure(),
      get: async (key) => {
        const stored = this.data[id]?.[key]
        if (stored === undefined) return undefined
        try {
          return this.encryption.decryptString(Buffer.from(stored, 'base64'))
        } catch (error) {
          this.log.error(`cannot decrypt secret ${id}/${key}`, error)
          return undefined
        }
      },
      set: async (key, value) => {
        const section = { ...this.data[id] }
        if (value === undefined) {
          delete section[key]
        } else {
          if (!this.secure()) {
            throw new Error('secure storage is not available on this system')
          }
          section[key] = this.encryption.encryptString(value).toString('base64')
        }
        this.data = { ...this.data, [id]: section }
        const snapshot = this.data
        await this.enqueue(() => writeJsonFileAtomic(this.path, snapshot))
      },
    }
  }

  /**
   * Secrets of the app itself (the login), in their own section `@app`: the `@` keeps it apart
   * from every service id.
   */
  forApp(): ServiceSecrets {
    return this.forService('@app')
  }

  /**
   * Linux without a keyring: Electron falls back to `basic_text`, a fixed key built into
   * Chromium, which is as good as plain text. That counts as no secure storage. Electron 45
   * already reports `isEncryptionAvailable() === false` there (checked in debian:bookworm);
   * the backend check keeps it that way should a later Electron change it.
   */
  private secure(): boolean {
    if (!this.encryption.isEncryptionAvailable()) return false
    return this.encryption.getSelectedStorageBackend?.() !== 'basic_text'
  }

  flush(): Promise<void> {
    return this.enqueue(() => Promise.resolve())
  }
}
