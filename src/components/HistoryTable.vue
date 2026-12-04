<template>
<div>
  <v-data-table @update:options="optionsUpdate"
      :options.sync="optionsRef"
      :expanded.sync="expandedRef"
      :server-items-length="totalItemsRef"
      :loading="loadingRef"
      :headers="headersRef"
      :items="itemsRef"
      :no-data-text="showAttributesName ? $t('HistoryTable.NoEvents') : undefined"
      show-expand
      :footer-props="{'items-per-page-options': [10, 20, 30, 40, 50] }"
      class="history-table">
    <template v-slot:item.operation="{ item }">
      <v-chip small label :color="operationColor(item.operation)" text-color="white">
        {{ $t(operationTitle(item.operation)) }}
      </v-chip>
    </template>
    <template v-slot:item.changedAt="{ item }">
      <span class="history-table__date">{{ formatDate(item.changedAt) }}</span>
    </template>
    <template v-slot:item.summary="{ item }">
      <span>{{ summariesRef.get(item.id) }}</span>
    </template>
    <template v-slot:item.data-table-expand="{ expand, isExpanded }">
      <v-btn icon small :aria-expanded="String(isExpanded)"
          :aria-label="$t(isExpanded ? 'HistoryTable.HideDetails' : 'HistoryTable.ShowDetails')"
          @click.stop="expand(!isExpanded)">
        <v-icon>{{ isExpanded ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
      </v-btn>
    </template>
    <template v-slot:expanded-item="{ headers, item }">
      <td v-if="showAttributesName" :colspan="headers.length" class="history-table__details">
        <HistoryEventDetails :key="item.id" :details="detailsRef.get(item.id)"
            :attributes-by-key="attributesByKey" :format-date="formatDate" />
      </td>
      <td v-else :colspan="headers.length" class="history-table__details">
        <div class="history-raw">
          <template v-for="group in rawGroups">
            <section v-if="!isObjectEmpty(item.data[group.key])" :key="group.key" class="history-raw__section">
              <h4 class="history-raw__heading">
                <span :class="group.color" class="history-raw__marker" aria-hidden="true"></span>
                {{ $t(group.title) }}
              </h4>
              <v-simple-table dense class="history-raw__table">
                <template v-slot:default>
                  <thead>
                    <tr>
                      <th scope="col" class="history-raw__name">{{ $t('HistoryTable.Name') }}</th>
                      <th scope="col">{{ $t('HistoryTable.Value') }}</th>
                      <th v-if="group.key === 'changed'" scope="col">{{ $t('HistoryTable.OldValue') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <template v-for="(value, name) in item.data[group.key]">
                      <tr v-if="name !== 'values'" :key="'field-' + name">
                        <th scope="row" class="history-raw__field">{{ getTitle(name) }}</th>
                        <td class="history-raw__cell"><pre class="history-raw__value">{{ value }}</pre></td>
                        <td v-if="group.key === 'changed'" class="history-raw__cell">
                          <pre class="history-raw__value">{{ (item.data.old || {})[name] }}</pre>
                        </td>
                      </tr>
                    </template>
                    <tr v-for="(value, name) in item.data[group.key].values" :key="'attribute-' + name">
                      <th scope="row" class="history-raw__field">{{ getTitle(name) }}</th>
                      <td class="history-raw__cell"><pre class="history-raw__value">{{ value }}</pre></td>
                      <td v-if="group.key === 'changed'" class="history-raw__cell">
                        <pre class="history-raw__value">{{ item.data.old && item.data.old.values && item.data.old.values[name] }}</pre>
                      </td>
                    </tr>
                  </tbody>
                </template>
              </v-simple-table>
            </section>
          </template>
        </div>
      </td>
    </template>
  </v-data-table>

</div>
</template>
<script>
import * as errorStore from '../store/error'
import * as auditStore from '../store/audit'
import * as attrStore from '../store/attributes'
import dateFormat from 'dateformat'
import i18n from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from '@vue/composition-api'
import HistoryEventDetails from './HistoryEventDetails.vue'
import { buildHistoryDetails, parseHistoryDate } from './historyDetails'

const showAttributesName = process.env.VUE_APP_AUDIT_SHOW_ATTR_NAME === 'true'
const datePattern = process.env.VUE_APP_DATE_FORMAT || 'dd/mm/yyyy HH:MM:ss'
const operationLabels = ['Unknown', 'Add', 'Change', 'Delete']
const operationColors = ['grey darken-2', 'success', 'primary', 'error']
const rawGroups = [
  { key: 'added', title: 'HistoryTable.Added', color: 'success' },
  { key: 'changed', title: 'HistoryTable.Changed', color: 'primary' },
  { key: 'deleted', title: 'HistoryTable.Deleted', color: 'error' }
]

function formatDate (value) {
  const date = parseHistoryDate(value)
  return date ? dateFormat(date, datePattern) : '—'
}

function operationTitle (operation) {
  const label = operationLabels[Number(operation)] || operationLabels[0]
  return 'HistoryTable.Operation.' + label
}

function operationColor (operation) {
  return operationColors[Number(operation)] || operationColors[0]
}

function summarize (details) {
  const fields = new Set()
  const attributes = new Set()
  const channels = new Set()
  for (const { section, path } of details) {
    if (section === 'fields') fields.add(path[0])
    if (section === 'attributes') attributes.add(path[0])
    if (section === 'channels') channels.add(path[0])
  }
  return [
    fields.size && i18n.t('HistoryTable.FieldsCount', { count: fields.size }),
    attributes.size && i18n.t('HistoryTable.AttributesCount', { count: attributes.size }),
    channels.size && i18n.t('HistoryTable.ChannelsCount', { count: channels.size })
  ].filter(Boolean).join(' · ') || '—'
}

export default {
  components: { HistoryEventDetails },
  props: {
    item: {
      required: true
    },
    componentType: { // item or itemRelation
      required: true
    }
  },
  setup (props) {
    const { loadItemHistory, loadItemRelationHistory } = auditStore.useStore()
    const { showError } = errorStore.useStore()
    const { groups } = attrStore.useStore()
    const itemsRef = ref([])
    const totalItemsRef = ref(0)
    const optionsRef = ref({ page: 1, itemsPerPage: 10, sortBy: ['changedAt'], sortDesc: [true] })
    const loadingRef = ref(false)
    const expandedRef = ref([])
    const headersRef = computed(() => {
      const operation = { text: i18n.t('HistoryTable.Operation'), value: 'operation' }
      const user = { text: i18n.t('HistoryTable.User'), value: 'user', sortable: false }
      const date = { text: i18n.t('HistoryTable.ChangedAt'), value: 'changedAt' }
      const expand = { text: '', value: 'data-table-expand' }
      const summary = { text: i18n.t('HistoryTable.Summary'), value: 'summary', sortable: false }
      return showAttributesName ? [date, user, operation, summary, expand] : [operation, user, date, expand]
    })
    const detailsRef = computed(() => new Map(itemsRef.value.map(item => [item.id, buildHistoryDetails(item.data)])))
    const summariesRef = computed(() => new Map([...detailsRef.value].map(([id, details]) => [id, summarize(details)])))
    const attributesByKey = computed(() => {
      const byKey = new Map()
      for (const group of groups) {
        for (const attribute of group.attributes) {
          if (!byKey.has(attribute.identifier)) byKey.set(attribute.identifier, attribute)
        }
      }
      return byKey
    })
    const objectId = computed(() => props.item && (props.componentType === 'item' ? props.item.internalId : props.item.id))
    const targetKey = computed(() => JSON.stringify([props.componentType, objectId.value]))
    let activeRequest = 0
    let requestKey = null

    watch([() => props.item, targetKey], ([item, target], [previousItem, previousTarget]) => {
      if (item === previousItem && target === previousTarget) return
      requestKey = null
      optionsRef.value = { ...optionsRef.value, page: 1 }
      if (target !== previousTarget) {
        totalItemsRef.value = 0
        itemsRef.value = []
        expandedRef.value = []
      }
      optionsUpdate(optionsRef.value)
    }, { lazy: true })

    async function optionsUpdate (options) {
      if (objectId.value == null) {
        activeRequest++
        requestKey = null
        loadingRef.value = false
        return
      }
      const target = targetKey.value
      const key = JSON.stringify([target, options.page, options.itemsPerPage, options.sortBy, options.sortDesc])
      if (key === requestKey) return
      requestKey = key
      const request = ++activeRequest
      loadingRef.value = true
      try {
        const loadHistory = props.componentType === 'item' ? loadItemHistory : loadItemRelationHistory
        const data = await loadHistory(objectId.value, options)
        if (request !== activeRequest || target !== targetKey.value) return
        if (!data) return
        itemsRef.value = data.rows.map(row => ({ ...row, data: row.data || {} }))
        totalItemsRef.value = data.count
      } catch (error) {
        if (request !== activeRequest || target !== targetKey.value) return
        showError(error)
      } finally {
        if (request === activeRequest) {
          requestKey = null
          loadingRef.value = false
        }
      }
    }

    function isObjectEmpty (obj) {
      return !obj || Object.keys(obj).length === 0
    }

    function getTitle (name) {
      if (name === 'name') return i18n.t('HistoryTable.ObjName')
      if (name === 'values') return i18n.t('HistoryTable.Values')
      const key = 'HistoryTable.' + name
      return i18n.te(key) ? i18n.t(key) : name
    }

    onMounted(() => optionsUpdate(optionsRef.value))
    onUnmounted(() => { activeRequest++ })

    return {
      itemsRef,
      totalItemsRef,
      headersRef,
      optionsUpdate,
      optionsRef,
      expandedRef,
      loadingRef,
      isObjectEmpty,
      getTitle,
      rawGroups,
      showAttributesName,
      detailsRef,
      summariesRef,
      attributesByKey,
      formatDate,
      operationTitle,
      operationColor
    }
  }
}
</script>

<style scoped>
.history-table {
  border: thin solid rgba(127, 127, 127, 0.26);
}

.history-table__date {
  font-variant-numeric: tabular-nums;
}

.history-table .history-table__details {
  padding: 0;
}

.history-table ::v-deep .v-data-table__expanded__content {
  box-shadow: none;
}

.history-raw {
  display: grid;
  gap: 12px;
  padding: 8px 16px 16px;
}

.history-raw__section {
  min-width: 0;
  border: thin solid rgba(127, 127, 127, 0.26);
  border-radius: 4px;
}

.history-raw__heading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  background-color: rgba(127, 127, 127, 0.09);
  border-bottom: thin solid rgba(127, 127, 127, 0.19);
  font-size: 0.875rem;
  font-weight: 600;
}

.history-raw__marker {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.history-raw__table ::v-deep table {
  table-layout: fixed;
}

.history-raw__name {
  width: 28%;
}

.history-raw__table ::v-deep .history-raw__field,
.history-raw__table ::v-deep .history-raw__cell {
  height: auto;
  padding-block: 8px;
  vertical-align: top;
}

.history-raw__field {
  text-align: start;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.history-raw__value {
  margin: 0;
  font: inherit;
  tab-size: 2;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (max-width: 600px) {
  .history-raw {
    padding: 4px 8px 12px;
  }

  .history-raw__table ::v-deep .history-raw__field,
  .history-raw__table ::v-deep .history-raw__cell {
    padding-inline: 8px;
  }
}
</style>
