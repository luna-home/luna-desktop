import type { VueWrapper } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

import {
  installBridge,
  mountApp,
  serviceInfos,
  settle,
  status,
  type Handler,
} from '@renderer/__tests__/helpers'

import type { Card } from '../../contract'
import { fromLocalInput, groupByLane, isOverdue, toLocalInput } from '../board'

let n = 0
function card(over: Partial<Card> = {}): Card {
  n++
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    kind: 'task',
    title: `Karte ${n}`,
    note: null,
    column: 'new',
    readAt: null,
    color: 'cream',
    label: null,
    url: null,
    dueAt: null,
    position: n,
    archivedAt: null,
    createdAt: '2026-12-03T08:00:00.000Z',
    updatedAt: '2026-12-03T08:00:00.000Z',
    version: 1,
    ...over,
  }
}

const listOf = (cards: Card[], stale = false) => ({
  cards,
  stale,
  fetchedAt: '2026-12-03T09:00:00.000Z',
})

function bridge(cards: Card[], handlers: Record<string, Handler> = {}, services = serviceInfos()) {
  return installBridge({
    services,
    handlers: {
      'notes.list': () => listOf(cards),
      'notes.labels': () => ['luna', 'kompas'],
      'notes.archived': () => [],
      'notes.account': () => ({
        serverUrl: 'https://notes.example.org',
        serverSource: 'settings',
      }),
      ...handlers,
    },
  })
}

function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find((item) => item.text() === text)
  if (!found) throw new Error(`no button "${text}"`)
  return found
}

function calls(mock: ReturnType<typeof installBridge>, method: string) {
  return mock.invoke.mock.calls
    .filter(([service, name]) => service === 'notes' && name === method)
    .map(([, , args]) => args)
}

const lane = (wrapper: VueWrapper, name: string) =>
  wrapper
    .find(`[data-lane="${name}"]`)
    .findAll('.note-card')
    .map((c) => c.find('.note-card__title').text())

describe('TAFEL', () => {
  it('shows the cards in their columns, infos in their own list, sorted by position', async () => {
    bridge([
      card({ title: 'Zweite', position: 2 }),
      card({ title: 'Erste', position: 1 }),
      card({ title: 'Läuft', column: 'doing' }),
      card({ title: 'Hängt', column: 'blocked' }),
      card({ title: 'Lesen', kind: 'info', column: null, url: 'https://example.org' }),
    ])
    const { wrapper } = await mountApp('/notes')

    expect(wrapper.find('.page-head').text()).toContain('Tafel')
    expect(wrapper.find('.page-head').text()).toContain('005')
    expect(lane(wrapper, 'new')).toEqual(['Erste', 'Zweite'])
    expect(lane(wrapper, 'doing')).toEqual(['Läuft'])
    expect(lane(wrapper, 'blocked')).toEqual(['Hängt'])
    expect(lane(wrapper, 'done')).toEqual([])
    expect(lane(wrapper, 'info')).toEqual(['Lesen'])
    expect(wrapper.find('[data-lane="info"] .note-card').text()).toContain('Link')
    const heads = wrapper.findAll('.note-lane__head').map((h) => h.text())
    expect(heads).toEqual(['Neu02', 'Bearbeitung01', 'Blocked01', 'Fertig00', 'Info01'])
  })

  it('marks overdue cards and leaves finished ones alone', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-03T12:00:00Z'), toFake: ['Date'] })
    try {
      bridge([
        card({ title: 'Zu spät', dueAt: '2026-12-03T09:00:00+01:00' }),
        card({ title: 'Erledigt', column: 'done', dueAt: '2026-12-03T09:00:00+01:00' }),
        card({ title: 'Morgen', dueAt: '2026-12-04T09:00:00+01:00' }),
      ])
      const { wrapper } = await mountApp('/notes')
      const overdue = wrapper.findAll('.note-card__due--overdue')
      expect(overdue).toHaveLength(1)
      expect(overdue[0]!.text()).toContain('Überfällig')
      expect(overdue[0]!.text()).toContain('09:00')
    } finally {
      vi.useRealTimers()
    }
  })

  it('filters by label and keeps the filter in the URL', async () => {
    bridge([card({ title: 'A', label: 'luna' }), card({ title: 'B', label: 'kompas' })])
    const { wrapper, router } = await mountApp('/notes')
    await button(wrapper, 'luna').trigger('click')
    await settle()
    expect(router.currentRoute.value.query).toEqual({ label: 'luna' })
    expect(lane(wrapper, 'new')).toEqual(['A'])
  })

  it('opens a card, the new-card and new-info forms and the archive', async () => {
    const first = card({ title: 'A' })
    bridge([first])
    const { wrapper, router } = await mountApp('/notes')
    await wrapper.find('.note-card').trigger('click')
    await settle()
    expect(router.currentRoute.value.params).toEqual({ id: first.id })

    await router.push('/notes')
    await settle()
    await button(wrapper, 'Neue Info').trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('notes.new')
    expect(router.currentRoute.value.query).toEqual({ kind: 'info' })
    expect(wrapper.find('.page-head').text()).toContain('Neue Info')

    await router.push('/notes')
    await settle()
    await button(wrapper, 'Archiv').trigger('click')
    await settle()
    expect(router.currentRoute.value.name).toBe('notes.archive')
  })

  it('refreshes when the service reports a change', async () => {
    let cards = [card({ title: 'alt' })]
    const mock = bridge([], { 'notes.list': () => listOf(cards) })
    const { wrapper } = await mountApp('/notes')
    cards = [card({ title: 'neu vom Handy' })]
    mock.emit('notes', 'changed')
    await settle()
    expect(lane(wrapper, 'new')).toEqual(['neu vom Handy'])
  })
})

describe('KARTE', () => {
  it('validates with the contract and creates a task in the chosen column', async () => {
    const mock = bridge([], { 'notes.create': (args) => card(args as Partial<Card>) })
    const { wrapper, router } = await mountApp('/notes/neu')

    await button(wrapper, 'Speichern').trigger('click')
    await settle()
    expect(wrapper.text()).toContain('Titel fehlt')
    expect(calls(mock, 'create')).toEqual([])

    await wrapper.find('input[name="title"]').setValue('Zahnarzt anrufen')
    await wrapper.find('input[name="url"]').setValue('javascript:alert(1)')
    await button(wrapper, 'Speichern').trigger('click')
    await settle()
    expect(wrapper.text()).toContain('Nur http- oder https-Links')

    await wrapper.find('input[name="url"]').setValue('')
    await wrapper.find('textarea[name="note"]').setValue('- Termin\n- Rezept')
    await wrapper.find('input[name="due"]').setValue('2026-12-04T09:30')
    await button(wrapper, 'Pfirsich').trigger('click')
    await button(wrapper, 'Blocked').trigger('click')
    await button(wrapper, 'Speichern').trigger('click')
    await settle()

    const [created] = calls(mock, 'create') as Record<string, unknown>[]
    expect(created).toMatchObject({
      kind: 'task',
      title: 'Zahnarzt anrufen',
      note: '- Termin\n- Rezept',
      color: 'peach',
      column: 'blocked',
      url: '',
    })
    expect(created!.dueAt).toMatch(/^2026-12-04T09:30:00[+-]\d\d:\d\d$/)
    expect(router.currentRoute.value.name).toBe('notes')
  })

  it('edits a card and reloads it on a conflict', async () => {
    const existing = card({ title: 'Alt', label: 'luna', version: 3 })
    const mock = bridge([existing], {
      'notes.update': () => ({
        status: 'conflict',
        card: { ...existing, title: 'Vom PC', version: 4 },
      }),
    })
    const { wrapper, router } = await mountApp(`/notes/karte/${existing.id}`)
    const title = wrapper.find<HTMLInputElement>('input[name="title"]')
    expect(title.element.value).toBe('Alt')
    await title.setValue('Neu')
    await button(wrapper, 'Speichern').trigger('click')
    await settle()

    expect(calls(mock, 'update')).toEqual([
      expect.objectContaining({ id: existing.id, version: 3, title: 'Neu', label: 'luna' }),
    ])
    expect(wrapper.find<HTMLInputElement>('input[name="title"]').element.value).toBe('Vom PC')
    expect(wrapper.text()).toContain('Karte wurde woanders geändert')
    expect(router.currentRoute.value.name).toBe('notes.card')
  })

  it('moves a task by command, to the top of the column', async () => {
    const existing = card({ title: 'A' })
    const mock = bridge([existing], {
      'notes.move': () => ({ status: 'saved', card: { ...existing, column: 'done', version: 2 } }),
    })
    const { wrapper } = await mountApp(`/notes/karte/${existing.id}`)
    await button(wrapper, 'Fertig').trigger('click')
    await settle()
    expect(calls(mock, 'move')).toEqual([
      { id: existing.id, version: 1, column: 'done', afterId: null },
    ])
    expect(wrapper.text()).toContain('Nach Fertig verschoben')
  })

  it('marks an info card as read', async () => {
    const info = card({ title: 'Artikel', kind: 'info', column: null })
    const mock = bridge([info], {
      'notes.update': () => ({ status: 'saved', card: { ...info, readAt: 'x', version: 2 } }),
    })
    const { wrapper } = await mountApp(`/notes/karte/${info.id}`)
    expect(wrapper.text()).not.toContain('Verschieben')
    await button(wrapper, 'Gelesen').trigger('click')
    await settle()
    expect(calls(mock, 'update')).toEqual([{ id: info.id, version: 1, read: true }])
  })

  it('deletes with two taps: armed, then confirmed', async () => {
    const existing = card({ title: 'Weg damit' })
    const mock = bridge([existing], { 'notes.remove': () => undefined })
    const { wrapper, router } = await mountApp(`/notes/karte/${existing.id}`)
    const tile = () => wrapper.findAll('.lc-tile').find((t) => t.text().includes('02-DEL'))!
    await tile().trigger('click')
    await settle()
    expect(tile().attributes('data-armed')).toBe('true')
    expect(tile().text()).toContain('Löschen bestätigen')
    expect(calls(mock, 'remove')).toEqual([])
    await tile().trigger('click')
    await settle()
    expect(calls(mock, 'remove')).toEqual([{ id: existing.id }])
    expect(router.currentRoute.value.name).toBe('notes')
  })

  it('archives and goes back to the board', async () => {
    const existing = card({ title: 'Fertig', column: 'done' })
    const mock = bridge([existing], {
      'notes.archive': () => ({ status: 'saved', card: { ...existing, archivedAt: 'x' } }),
    })
    const { wrapper, router } = await mountApp(`/notes/karte/${existing.id}`)
    await wrapper
      .findAll('.lc-tile')
      .find((t) => t.text().includes('01-ARC'))!
      .trigger('click')
    await settle()
    expect(calls(mock, 'archive')).toEqual([{ id: existing.id, version: 1 }])
    expect(router.currentRoute.value.name).toBe('notes')
  })
})

describe('ARCHIV', () => {
  it('restores, and deletes only on the second tap', async () => {
    const old = card({ title: 'Alt', archivedAt: '2026-12-01T10:00:00.000Z', version: 2 })
    const mock = bridge([], {
      'notes.archived': () => [old],
      'notes.restore': () => ({ status: 'saved', card: old }),
      'notes.remove': () => undefined,
    })
    const { wrapper } = await mountApp('/notes/archiv')
    expect(wrapper.find('.note-card').text()).toContain('Alt')
    await button(wrapper, 'Wiederherstellen').trigger('click')
    await settle()
    expect(calls(mock, 'restore')).toEqual([{ id: old.id, version: 2 }])

    await button(wrapper, 'Löschen').trigger('click')
    await settle()
    expect(calls(mock, 'remove')).toEqual([])
    await button(wrapper, 'Löschen bestätigen').trigger('click')
    await settle()
    expect(calls(mock, 'remove')).toEqual([{ id: old.id }])
  })
})

describe('alerts', () => {
  it('yellow alert when notes-api rejects the app login: server and answer, no own login', async () => {
    const services = serviceInfos().map((s) =>
      s.id === 'notes'
        ? {
            ...s,
            status: status('notes', 'unconfigured', {
              code: 'tokenRejected',
              detail: 'notes.example.org: HTTP 401 unauthorized: bad audience',
            }),
          }
        : s,
    )
    bridge([], {}, services)
    const { wrapper } = await mountApp('/notes')
    expect(wrapper.find('.lc-panel').classes()).toContain('lc-yellow-alert')
    expect(wrapper.text()).toContain('Notizen: Anmeldung abgelehnt')
    expect(wrapper.text()).toContain('https://notes.example.org')
    expect(wrapper.text()).toContain('HTTP 401 unauthorized: bad audience')
    expect(wrapper.findAll('button').some((b) => b.text() === 'Anmelden')).toBe(false)
    // The avatar stays usable for signing out.
    expect(wrapper.find('.account__avatar').exists()).toBe(true)
  })

  it('the board has no logout of its own', async () => {
    bridge([])
    const { wrapper } = await mountApp('/notes')
    expect(wrapper.findAll('button').some((b) => b.text() === 'Abmelden')).toBe(false)
  })

  it('yellow alert without server: saves the address in the service settings', async () => {
    const services = serviceInfos().map((s) =>
      s.id === 'notes'
        ? { ...s, status: status('notes', 'unconfigured', { code: 'serverMissing' }) }
        : s,
    )
    const mock = bridge(
      [],
      {
        'notes.account': () => ({
          serverUrl: null,
          serverSource: null,
        }),
      },
      services,
    )
    const { wrapper } = await mountApp('/notes')
    expect(wrapper.text()).toContain('Notizen: Server fehlt')
    await wrapper.find('input[name="server"]').setValue('https://notes.example.org')
    await button(wrapper, 'Speichern').trigger('click')
    await settle()
    expect(mock.settingsSet).toHaveBeenCalledWith('notes', {
      serverUrl: 'https://notes.example.org',
    })
  })

  it('red alert while offline: cause and fix, the last board read-only', async () => {
    const services = serviceInfos().map((s) =>
      s.id === 'notes'
        ? {
            ...s,
            status: status('notes', 'offline', {
              code: 'unreachable',
              detail: 'notes.example.org: fetch failed',
            }),
          }
        : s,
    )
    bridge([], { 'notes.list': () => listOf([card({ title: 'Bleibt da' })], true) }, services)
    const { wrapper } = await mountApp('/notes')
    expect(wrapper.find('.lc-panel').classes()).toContain('lc-red-alert')
    expect(wrapper.text()).toContain('Notizen offline')
    expect(wrapper.text()).toContain('Server nicht erreichbar')
    expect(wrapper.text()).toContain('notes.example.org: fetch failed')
    expect(wrapper.text()).toContain('Nur lesen')
    const shown = wrapper.find('.note-card')
    expect(shown.text()).toContain('Bleibt da')
    expect(shown.element.tagName).toBe('DIV') // no link: nothing can be opened or changed
  })
})

describe('board helpers', () => {
  it('converts due times between the input and the stored format', () => {
    expect(toLocalInput('2026-12-03T09:15:00+01:00')).toBe('2026-12-03T09:15')
    expect(toLocalInput(null)).toBe('')
    expect(fromLocalInput('')).toBeNull()
    const iso = fromLocalInput('2026-07-01T09:15')!
    expect(iso).toMatch(/^2026-07-01T09:15:00[+-]\d\d:\d\d$/)
    expect(new Date(iso).getTime()).toBe(new Date('2026-07-01T09:15').getTime())
  })

  it('groups by lane and knows when a card is overdue', () => {
    const lanes = groupByLane([
      card({ column: 'done', position: 2 }),
      card({ column: 'done', position: 1, title: 'first' }),
      card({ kind: 'info', column: null }),
    ])
    expect(lanes.done.map((c) => c.title)[0]).toBe('first')
    expect(lanes.info).toHaveLength(1)
    const now = Date.parse('2026-12-03T12:00:00Z')
    expect(isOverdue(card({ dueAt: '2026-12-03T12:00:00+00:00' }), now)).toBe(true)
    expect(
      isOverdue(
        card({ kind: 'info', column: null, dueAt: '2026-12-03T10:00:00Z', readAt: 'x' }),
        now,
      ),
    ).toBe(false)
  })
})
