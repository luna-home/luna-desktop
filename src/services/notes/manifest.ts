import { defineManifest } from '@shared/registry'

export const manifest = defineManifest({
  id: 'notes',
  nameKey: 'services.notes.name',
  color: 'peach',
  kind: 'remote',
  order: 30,
})
