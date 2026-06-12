const EXT_ID = 'boltar'

window.app = Vue.createApp({
  el: '#vue',
  mixins: [window.windowMixin],
  data() {
    return {
      loading: false,
      saving: false,
      readings: [],
      settings: {
        wallet_id: null,
        price_one: 21,
        price_three: 63,
        price_celtic: 210,
        reversed_enabled: true,
        ai_enabled: true
      },
      readingColumns: [
        {name: 'id', label: 'Seed', field: 'payment_hash', align: 'left'},
        {name: 'spread', label: 'Spread', field: 'spread', align: 'left'},
        {name: 'share', label: 'Share', field: 'id', align: 'right'}
      ]
    }
  },
  computed: {
    walletKey() {
      const wallets = this.g?.user?.wallets || []
      return wallets[0]?.inkey || null
    },
    walletOptions() {
      const wallets = this.g?.user?.wallets || []
      return wallets.map(w => ({label: w.name, value: w.id, inkey: w.inkey}))
    },
    publicUrl() {
      return `${window.location.origin}/${EXT_ID}/public/new`
    },
    canSave() {
      return (
        this.walletKey &&
        this.settings.wallet_id &&
        Number(this.settings.price_one) > 0 &&
        Number(this.settings.price_three) > 0 &&
        Number(this.settings.price_celtic) > 0
      )
    }
  },
  methods: {
    parseJsonValue(value, fallback) {
      if (value === null || value === undefined || value === '') return fallback
      try {
        return JSON.parse(value)
      } catch {
        return fallback
      }
    },
    async kvGet(key) {
      const {data} = await LNbits.api.request(
        'GET',
        `/${EXT_ID}/api/v1/kv/${key}`,
        this.walletKey
      )
      return data?.value ?? null
    },
    async kvSet(key, value) {
      await LNbits.api.request(
        'POST',
        `/${EXT_ID}/api/v1/kv/${key}`,
        this.walletKey,
        {value}
      )
    },
    async secretSet(key, value) {
      await LNbits.api.request(
        'POST',
        `/${EXT_ID}/api/v1/secret/${key}`,
        this.walletKey,
        {value}
      )
    },
    async loadSettings() {
      const raw = await this.kvGet('settings')
      const loaded = this.parseJsonValue(raw, null)
      if (loaded) {
        this.settings = {
          wallet_id: loaded.wallet_id || null,
          price_one: Number(loaded.price_one || 21),
          price_three: Number(loaded.price_three || 63),
          price_celtic: Number(loaded.price_celtic || 210),
          reversed_enabled: loaded.reversed_enabled !== false,
          ai_enabled: loaded.ai_enabled !== false
        }
      } else if (this.walletOptions.length) {
        this.settings.wallet_id = this.walletOptions[0].value
      }
    },
    async loadReadings() {
      const raw = await this.kvGet('public_readings')
      const readings = this.parseJsonValue(raw, [])
      this.readings = Array.isArray(readings) ? readings.slice().reverse() : []
    },
    async saveSettings() {
      if (!this.canSave) return
      this.saving = true
      try {
        const wallet = this.walletOptions.find(
          item => item.value === this.settings.wallet_id
        )
        if (!wallet || !wallet.inkey) {
          throw new Error('Wallet not found')
        }
        const normalized = {
          wallet_id: this.settings.wallet_id,
          price_one: Number(this.settings.price_one),
          price_three: Number(this.settings.price_three),
          price_celtic: Number(this.settings.price_celtic),
          reversed_enabled: Boolean(this.settings.reversed_enabled),
          ai_enabled: Boolean(this.settings.ai_enabled)
        }
        const publicSettings = {
          price_one: normalized.price_one,
          price_three: normalized.price_three,
          price_celtic: normalized.price_celtic,
          reversed_enabled: normalized.reversed_enabled,
          ai_enabled: normalized.ai_enabled
        }
        await Promise.all([
          this.kvSet('settings', JSON.stringify(normalized)),
          this.kvSet('public_settings', JSON.stringify(publicSettings)),
          this.kvSet('price_one', String(normalized.price_one)),
          this.kvSet('price_three', String(normalized.price_three)),
          this.kvSet('price_celtic', String(normalized.price_celtic)),
          this.kvSet('reversed_enabled', String(normalized.reversed_enabled)),
          this.kvSet('ai_enabled', String(normalized.ai_enabled)),
          this.secretSet('wallet_inkey', wallet.inkey)
        ])
        this.settings = normalized
        Quasar.Notify.create({
          type: 'positive',
          message: 'Boltar settings saved'
        })
      } catch (err) {
        LNbits.utils.notifyApiError(err)
      } finally {
        this.saving = false
      }
    },
    async loadAll() {
      if (!this.walletKey) return
      this.loading = true
      try {
        await this.loadSettings()
        await this.loadReadings()
      } catch (err) {
        LNbits.utils.notifyApiError(err)
      } finally {
        this.loading = false
      }
    },
    spreadLabel(spread) {
      if (spread === 'one') return 'One card'
      if (spread === 'three') return 'Three cards'
      if (spread === 'celtic') return 'Celtic cross'
      return spread || 'Reading'
    },
    readingUrl(reading) {
      return `${window.location.origin}/${EXT_ID}/public/${reading.payment_hash || reading.id}`
    }
  },
  created() {
    this.loadAll()
  }
})
