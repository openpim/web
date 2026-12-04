<template>
  <div class="history-details">
    <v-progress-linear v-if="loading" indeterminate height="2" :aria-label="$t('HistoryTable.LoadingLabels')" />
    <v-simple-table v-if="groups.length" dense class="history-details__table">
      <template v-slot:default>
        <thead>
          <tr>
            <th scope="col">{{ $t('HistoryTable.Name') }}</th>
            <th scope="col" class="history-details__value">{{ $t('HistoryTable.Before') }}</th>
            <th scope="col" class="history-details__value">{{ $t('HistoryTable.After') }}</th>
          </tr>
        </thead>
        <tbody v-for="group in groups" :key="group.key">
          <tr class="history-details__group">
            <th colspan="3" scope="rowgroup">
              <v-icon small class="mr-2" aria-hidden="true">{{ group.icon }}</v-icon>
              <span :title="group.identifier">{{ group.title }}</span>
            </th>
          </tr>
          <tr v-for="row in group.rows" :key="row.key">
            <th scope="row" class="history-details__field" :title="row.identifier">{{ row.title }}</th>
            <td class="history-details__text" :class="{ 'text--secondary': !row.before.color }">
              <v-chip v-if="row.before.color" small label :color="row.before.color" text-color="white">
                {{ row.before.text }}
              </v-chip>
              <span v-else>{{ row.before.text }}</span>
            </td>
            <td class="history-details__text">
              <v-chip v-if="row.after.color" small label :color="row.after.color" text-color="white">
                {{ row.after.text }}
              </v-chip>
              <span v-else>{{ row.after.text }}</span>
            </td>
          </tr>
        </tbody>
      </template>
    </v-simple-table>
    <div v-else class="px-4 py-3 text--secondary">{{ $t('HistoryTable.NoDetails') }}</div>
  </div>
</template>

<script>
import { computed, onUnmounted, ref, watch } from '@vue/composition-api'
import AttributeType from '../constants/attributeTypes'
import i18n from '../i18n'
import * as attrStore from '../store/attributes'
import * as channelStore from '../store/channels'
import * as langStore from '../store/languages'
import * as lovStore from '../store/lovs'
import { resolveHistoryValues } from './historyValueLookup'

const channelFields = new Map([
  ['submittedAt', 'HistoryTable.SubmittedAt'],
  ['syncedAt', 'HistoryTable.SyncedAt'],
  ['submittedBy', 'HistoryTable.SubmittedBy'],
  ['status', 'ItemView.Channels.Status'],
  ['message', 'ItemView.Channels.Message'],
  ['url', 'HistoryTable.ChannelLink'],
  ['is_deleted', 'HistoryTable.ChannelRemoved'],
  ['dnsNeedsResubmission', 'ItemView.Channels.DnsActionRequired']
])
const channelStatuses = new Map([
  [1, ['ItemView.Channels.Submitted', 'grey darken-2']],
  [2, ['HistoryTable.ChannelSynced', 'success']],
  [3, ['ItemView.Channels.Error', 'error']],
  [4, ['ItemView.Channels.Waiting', 'primary']]
])

function readableKey (key) {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ')
}

function titleForField (key) {
  if (!key) return i18n.t('HistoryTable.Name')
  if (key === 'name') return i18n.t('HistoryTable.ObjName')
  const translation = 'HistoryTable.' + key
  return i18n.te(translation) ? i18n.t(translation) : readableKey(key)
}

function formatValue (value, names) {
  if (value == null) return i18n.t('HistoryTable.NoValue')
  if (value === '') return i18n.t('HistoryTable.EmptyValue')
  if (typeof value === 'boolean') return i18n.t(value ? 'ImportConfig.Yes' : 'ImportConfig.No')
  if (Array.isArray(value)) {
    return value.length ? value.map(entry => formatValue(entry, names)).join(', ') : i18n.t('HistoryTable.NoValue')
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value)
    return entries.length
      ? entries.map(([key, entry]) => readableKey(key) + ' · ' + formatValue(entry, names)).join('\n')
      : i18n.t('HistoryTable.NoValue')
  }
  return names?.get(String(value)) || String(value)
}

export default {
  props: {
    details: { type: Array, required: true },
    attributesByKey: { type: Map, required: true },
    formatDate: { type: Function, required: true }
  },
  setup (props) {
    const { getAvailableItemsForRelationAttr } = attrStore.useStore()
    const { getAvailableChannels } = channelStore.useStore()
    const { getLOVData } = lovStore.useStore()
    const { languages, currentLanguage, defaultLanguageIdentifier } = langStore.useStore()
    const language = computed(() => currentLanguage.value.identifier)
    const channelsByKey = computed(() => new Map(getAvailableChannels(false).map(channel => [channel.identifier, channel])))
    const resolved = ref(new Map())
    const loading = ref(false)
    let activeLookup = 0

    function localName (names) {
      if (typeof names === 'string') return names
      if (!names) return undefined
      return names[language.value] || names[defaultLanguageIdentifier.value] || Object.values(names).find(Boolean)
    }

    watch([() => props.details, () => props.attributesByKey, language, defaultLanguageIdentifier],
      async ([details, attributes, language, defaultLanguage]) => {
        const request = ++activeLookup
        resolved.value = new Map()
        if (!details.some(detail => {
          if (detail.section !== 'attributes') return false
          const type = attributes.get(detail.path[0])?.type
          return type === AttributeType.LOV || type === AttributeType.Relation
        })) {
          loading.value = false
          return
        }
        loading.value = true
        try {
          const names = await resolveHistoryValues(details, attributes, {
            attributeTypes: AttributeType,
            getLOVData,
            getAvailableItemsForRelationAttr,
            language,
            defaultLanguage
          })
          if (request === activeLookup) resolved.value = names
        } finally {
          if (request === activeLookup) loading.value = false
        }
      })
    onUnmounted(() => { activeLookup++ })

    function fieldName ({ section, path }) {
      const [key, field, ...rest] = path
      if (section === 'channels') {
        const translation = field ? channelFields.get(field) : 'HistoryTable.Channel'
        const title = translation ? i18n.t(translation) : readableKey(field)
        return [title, ...rest.map(readableKey)].join(' · ')
      }
      const attribute = props.attributesByKey.get(key)
      const title = section === 'attributes'
        ? localName(attribute?.name) || key || i18n.t('HistoryTable.Attributes')
        : titleForField(key)
      const suffix = path.slice(1).map(part => localName(languages.find(entry => entry.identifier === part)?.name) || readableKey(part))
      return [title, ...suffix].join(' · ')
    }

    function cell (detail, side, dnsAction) {
      const present = side === 'before' ? detail.hasBefore : detail.hasAfter
      if (!present) return { text: '—' }
      const value = detail[side]
      if (detail.section === 'channels' && detail.path.length === 2) {
        const field = detail.path[1]
        if (field === 'submittedAt' || field === 'syncedAt') {
          const date = props.formatDate(value)
          return { text: date === '—' ? i18n.t('HistoryTable.NoRecordedTime') : date }
        }
        if (field === 'status' && value != null && value !== '') {
          if (Number(value) === 4 && dnsAction) return { text: i18n.t('ItemView.Channels.DnsActionRequired'), color: 'primary' }
          const status = channelStatuses.get(Number(value))
          return status ? { text: i18n.t(status[0]), color: status[1] } : { text: i18n.t('HistoryTable.UnknownStatus') }
        }
      }
      const names = detail.section === 'attributes' ? resolved.value.get(detail.path[0]) : undefined
      return { text: formatValue(value, names) }
    }

    const groups = computed(() => {
      const grouped = new Map()
      const dnsActionByChannel = new Map(props.details
        .filter(detail => detail.section === 'channels' && detail.path[1] === 'dnsNeedsResubmission')
        .map(detail => [detail.path[0], detail]))
      const channelsWithSubmittedAt = new Set(props.details
        .filter(detail => detail.section === 'channels' && detail.path[1] === 'submittedAt')
        .map(detail => detail.path[0]))
      for (const detail of props.details) {
        const { section, path } = detail
        const identifier = section === 'channels' ? path[0] : undefined
        const key = JSON.stringify([section, identifier])
        if (!grouped.has(key)) {
          let title = i18n.t('HistoryTable.Fields')
          let icon = 'mdi-file-document-outline'
          if (section === 'attributes') {
            title = i18n.t('HistoryTable.Attributes')
            icon = 'mdi-format-list-bulleted'
          } else if (section === 'channels') {
            const name = localName(channelsByKey.value.get(identifier)?.name) || identifier
            title = name ? i18n.t('HistoryTable.ChannelName', { name }) : i18n.t('HistoryTable.Channel')
            icon = 'mdi-swap-horizontal'
          }
          grouped.set(key, { key, title, icon, identifier, rows: [] })
        }
        const dnsAction = dnsActionByChannel.get(identifier)
        const { rows } = grouped.get(key)
        rows.push({
          key: JSON.stringify(path),
          title: fieldName(detail),
          identifier: section === 'attributes' ? path[0] : undefined,
          before: cell(detail, 'before', dnsAction?.before === true),
          after: cell(detail, 'after', dnsAction?.after === true)
        })
        if (section === 'channels' && path.length === 2 && path[1] === 'status' &&
            detail.hasAfter && Number(detail.after) === 1 && !channelsWithSubmittedAt.has(identifier)) {
          rows.push({
            key: JSON.stringify([identifier, 'submittedAt']),
            title: i18n.t('HistoryTable.SubmittedAt'),
            before: { text: '—' },
            after: { text: i18n.t('HistoryTable.NoRecordedTime') }
          })
        }
      }
      return [...grouped.values()]
    })

    return { groups, loading }
  }
}
</script>

<style scoped>
.history-details {
  padding: 8px 16px 16px;
}

.history-details__table {
  border: thin solid rgba(127, 127, 127, 0.26);
}

.history-details__value {
  width: 35%;
}

.history-details__group {
  background-color: rgba(127, 127, 127, 0.09);
}

.history-details__field {
  text-align: start;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.history-details__text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (max-width: 600px) {
  .history-details {
    padding: 4px 8px 12px;
  }
}
</style>
