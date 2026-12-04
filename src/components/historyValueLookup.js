function referenceId (value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  if (typeof value === 'string' && !value.trim()) return null
  return Number.isFinite(Number(value)) ? String(value) : null
}

function collectIds (value, ids) {
  if (Array.isArray(value)) {
    value.forEach(entry => collectIds(entry, ids))
  } else {
    const id = referenceId(value)
    if (id !== null && !ids.has(id)) ids.set(id, value)
  }
}

function localizedName (names, language, defaultLanguage) {
  if (!names || typeof names !== 'object') return undefined
  return [names[language], names[defaultLanguage], ...Object.values(names)]
    .find(name => typeof name === 'string' && name.length > 0)
}

function addNames (target, entries, ids, nameKey, language, defaultLanguage) {
  if (!Array.isArray(entries)) return
  entries.forEach(entry => {
    if (!entry) return
    const id = referenceId(entry.id)
    if (id === null || !ids.has(id)) return
    const name = localizedName(entry[nameKey], language, defaultLanguage)
    if (name !== undefined) target.set(id, name)
  })
}

export async function resolveHistoryValues (details, attributesByKey, {
  attributeTypes, getLOVData, getAvailableItemsForRelationAttr, language, defaultLanguage
}) {
  const references = new Map()
  details.forEach(detail => {
    if (detail.section !== 'attributes' || !detail.path.length) return
    const key = detail.path[0]
    const attr = attributesByKey.get(key)
    if (!attr || (attr.type !== attributeTypes.Relation &&
      !(attr.type === attributeTypes.LOV && attr.lov !== undefined && attr.lov !== null && attr.lov !== ''))) return
    const reference = references.get(key) || { attr, ids: new Map() }
    if (detail.hasBefore) collectIds(detail.before, reference.ids)
    if (detail.hasAfter) collectIds(detail.after, reference.ids)
    if (reference.ids.size) references.set(key, reference)
  })

  const result = new Map()
  const lovRequests = new Map()
  for (const [key, { attr, ids }] of references) {
    const names = new Map()
    result.set(key, names)
    if (attr.type === attributeTypes.LOV) {
      const lovId = String(attr.lov)
      if (!lovRequests.has(lovId)) {
        // Cache failures too: one request per LOV within this resolution.
        lovRequests.set(lovId, Promise.resolve().then(() => getLOVData(attr.lov)).catch(() => undefined))
      }
      addNames(names, await lovRequests.get(lovId), ids, 'value', language, defaultLanguage)
    } else {
      const values = [...ids.values()]
      for (let offset = 0; offset < values.length; offset += 100) {
        const chunk = values.slice(offset, offset + 100)
        try {
          const data = await getAvailableItemsForRelationAttr(attr, chunk, '', language || defaultLanguage, 100, 0, 'ASC')
          const requested = new Set(chunk.map(String))
          addNames(names, data && data.getItemsForRelationAttribute, requested, 'name', language, defaultLanguage)
        } catch (error) {
          // Other attributes and chunks can still resolve; missing IDs stay raw.
        }
      }
    }
  }
  return result
}
