const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key)

function isPlainObject (value) {
  if (!value || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

// Diff fragments can overlap. Merge objects without changing the source payload.
function merge (before, after) {
  if (!isPlainObject(before) || !isPlainObject(after)) return after
  const result = { ...before }
  Object.keys(after).forEach(key => {
    Object.defineProperty(result, key, {
      value: hasOwn(before, key) ? merge(before[key], after[key]) : after[key],
      enumerable: true,
      configurable: true,
      writable: true
    })
  })
  return result
}

export function buildHistoryDetails (data) {
  if (!isPlainObject(data)) return []
  const fragment = key => isPlainObject(data[key]) ? data[key] : {}
  const before = merge(fragment('old'), fragment('deleted'))
  const after = merge(fragment('added'), fragment('changed'))
  const rows = []

  function walk (section, path, hasBefore, hasAfter, beforeValue, afterValue) {
    if (!hasBefore) beforeValue = undefined
    if (!hasAfter) afterValue = undefined
    if ((!hasBefore || isPlainObject(beforeValue)) && (!hasAfter || isPlainObject(afterValue))) {
      const beforeKeys = hasBefore ? Object.keys(beforeValue) : []
      const afterKeys = hasAfter ? Object.keys(afterValue) : []
      Array.from(new Set([...beforeKeys, ...afterKeys])).forEach(key => {
        walk(section, [...path, key], hasBefore && hasOwn(beforeValue, key), hasAfter && hasOwn(afterValue, key),
          hasBefore && hasOwn(beforeValue, key) ? beforeValue[key] : undefined,
          hasAfter && hasOwn(afterValue, key) ? afterValue[key] : undefined)
      })
    } else {
      rows.push({ section, path, hasBefore, hasAfter, before: beforeValue, after: afterValue })
    }
  }

  Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))
    .filter(key => key !== 'values' && key !== 'channels')
    .forEach(key => walk('fields', [key], hasOwn(before, key), hasOwn(after, key), before[key], after[key]))
  ;[['values', 'attributes'], ['channels', 'channels']].forEach(([key, section]) => {
    if (hasOwn(before, key) || hasOwn(after, key)) {
      walk(section, [], hasOwn(before, key), hasOwn(after, key), before[key], after[key])
    }
  })
  return rows
}

export function parseHistoryDate (value) {
  let date
  if (value instanceof Date) {
    date = new Date(value.getTime())
  } else {
    if (typeof value !== 'number' && typeof value !== 'string') return null
    if (typeof value === 'string') {
      value = value.trim()
      if (!value) return null
      if (/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)) value = Number(value)
    }
    // Modern Unix seconds are smaller than 1e11; Date.now() uses milliseconds.
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null
      value = Math.abs(value) < 1e11 ? value * 1000 : value
    }
    date = new Date(value)
  }
  return Number.isNaN(date.getTime()) ? null : date
}
