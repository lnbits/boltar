const EXT_ID = 'boltar'
const pageKey = window.BOLTAR_PAGE_KEY || 'new'

const CARD_NAMES = [
  'The Fool',
  'The Magician',
  'The High Priestess',
  'The Empress',
  'The Emperor',
  'The Hierophant',
  'The Lovers',
  'The Chariot',
  'Strength',
  'The Hermit',
  'Wheel of Fortune',
  'Justice',
  'The Hanged Man',
  'Death',
  'Temperance',
  'The Devil',
  'The Tower',
  'The Star',
  'The Moon',
  'The Sun',
  'Judgement',
  'The World',
  'Ace of Wands',
  'Two of Wands',
  'Three of Wands',
  'Four of Wands',
  'Five of Wands',
  'Six of Wands',
  'Seven of Wands',
  'Eight of Wands',
  'Nine of Wands',
  'Ten of Wands',
  'Page of Wands',
  'Knight of Wands',
  'Queen of Wands',
  'King of Wands',
  'Ace of Cups',
  'Two of Cups',
  'Three of Cups',
  'Four of Cups',
  'Five of Cups',
  'Six of Cups',
  'Seven of Cups',
  'Eight of Cups',
  'Nine of Cups',
  'Ten of Cups',
  'Page of Cups',
  'Knight of Cups',
  'Queen of Cups',
  'King of Cups',
  'Ace of Swords',
  'Two of Swords',
  'Three of Swords',
  'Four of Swords',
  'Five of Swords',
  'Six of Swords',
  'Seven of Swords',
  'Eight of Swords',
  'Nine of Swords',
  'Ten of Swords',
  'Page of Swords',
  'Knight of Swords',
  'Queen of Swords',
  'King of Swords',
  'Ace of Pentacles',
  'Two of Pentacles',
  'Three of Pentacles',
  'Four of Pentacles',
  'Five of Pentacles',
  'Six of Pentacles',
  'Seven of Pentacles',
  'Eight of Pentacles',
  'Nine of Pentacles',
  'Ten of Pentacles',
  'Page of Pentacles',
  'Knight of Pentacles',
  'Queen of Pentacles',
  'King of Pentacles'
]

const MAJOR_FLAVOR = [
  'Start small, but keep your keys close.',
  'You already have the tools; sign with intent.',
  'Trust the quiet signal beneath the noise.',
  'Abundance grows where patience compounds.',
  'Set policy before volatility sets it for you.',
  'Old wisdom still verifies on-chain.',
  'Choose the path you can hold through fees.',
  'Momentum favors disciplined routing.',
  'Soft hands, strong custody.',
  'Step back and verify the address.',
  'Cycles turn; stack through them.',
  'Balance every promise against proof.',
  'Pause before broadcasting.',
  'One channel closes; another opens.',
  'Rebalance before force becomes panic.',
  'Beware yield with hidden trust.',
  'Leverage falls faster than it rises.',
  'Hope is good; backups are better.',
  'Not every shadow is a threat.',
  'Clarity arrives like a confirmed block.',
  'Reckoning brings cleaner state.',
  'Integration: many paths, one settlement.'
]

function cardInfo(index) {
  const name = CARD_NAMES[index] || 'Unknown Card'
  if (index < 22) {
    return {
      name,
      upright: MAJOR_FLAVOR[index],
      reversed: `The signal is delayed: ${MAJOR_FLAVOR[index].toLowerCase()}`
    }
  }
  const suit = name.split(' of ')[1] || 'Arcana'
  return {
    name,
    upright: `${suit} points toward steady sats, cleaner tradeoffs, and fewer trusted shortcuts.`,
    reversed: `${suit} asks you to slow down, reduce exposure, and verify before you commit.`
  }
}

window.app = Vue.createApp({
  el: '#vue',
  mixins: [windowMixin],
  data() {
    return {
      mode: pageKey === 'new' ? 'new' : 'view',
      settings: {
        price_one: 21,
        price_three: 63,
        price_celtic: 210,
        reversed_enabled: true
      },
      readings: [],
      reading: null,
      showInvoice: false,
      invoice: null,
      invoiceWs: null,
      activeSpread: null,
      activeClientId: null,
      creatingInvoice: false,
      spreads: [
        {id: 'one', label: 'One Card', caption: 'A quick signal for the day.'},
        {
          id: 'three',
          label: 'Three Cards',
          caption: 'Past, present, and future.'
        },
        {
          id: 'celtic',
          label: 'Celtic Cross',
          caption: 'Ten cards for the deep mempool.'
        }
      ]
    }
  },
  computed: {
    shareUrl() {
      if (!this.reading) return window.location.href
      return `${window.location.origin}/${EXT_ID}/public/${this.reading.payment_hash}`
    },
    readingTitle() {
      if (!this.reading) return 'Boltar reading'
      const spread = this.spreads.find(s => s.id === this.reading.spread)
      return `${spread ? spread.label : 'Tarot'} reading`
    },
    readingCards() {
      return this.reading && Array.isArray(this.reading.cards)
        ? this.reading.cards
        : []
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
    async fetchPublic(key) {
      const res = await fetch(`/${EXT_ID}/api/v1/public/kv/${key}`)
      if (!res.ok) return null
      const data = await res.json()
      return data?.value ?? null
    },
    async loadData() {
      const [settingsValue, readingsValue] = await Promise.all([
        this.fetchPublic('public_settings'),
        this.fetchPublic('public_readings')
      ])
      const settings = this.parseJsonValue(settingsValue, null)
      if (settings) {
        this.settings = {
          price_one: Number(settings.price_one || 21),
          price_three: Number(settings.price_three || 63),
          price_celtic: Number(settings.price_celtic || 210),
          reversed_enabled: settings.reversed_enabled !== false
        }
      }
      const readings = this.parseJsonValue(readingsValue, [])
      this.readings = Array.isArray(readings) ? readings : []
      if (this.mode === 'view') {
        this.reading =
          this.readings.find(
            r => r.payment_hash === pageKey || r.id === pageKey
          ) || null
      }
    },
    priceFor(spread) {
      if (spread === 'one') return this.settings.price_one
      if (spread === 'three') return this.settings.price_three
      return this.settings.price_celtic
    },
    makeClientId() {
      if (window.crypto && window.crypto.randomUUID) {
        return window.crypto.randomUUID()
      }
      return `bt_${Date.now()}_${Math.floor(Math.random() * 1e9)}`
    },
    async createInvoice(spread) {
      this.activeSpread = spread
      this.activeClientId = this.makeClientId()
      this.creatingInvoice = true
      this.showInvoice = true
      this.invoice = null
      try {
        const res = await fetch(
          `/${EXT_ID}/api/v1/public/call/public_create_invoice`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              raw: `${spread}|${this.activeClientId}`,
              watch: {
                store_key: `reading_paid:${this.activeClientId}`,
                tag: 'boltar',
                handler: 'noop'
              }
            })
          }
        )
        if (!res.ok) throw new Error('Failed to create invoice')
        let data = await res.json()
        if (data && data.raw) {
          data = this.parseJsonValue(data.raw, {
            error: 'Invalid invoice response'
          })
        }
        if (data && data.error) throw new Error(data.error)
        this.invoice = data
        const paymentHash = data.payment_hash || data.checking_id
        if (paymentHash) this.listenForPayment(paymentHash)
      } catch (err) {
        Quasar.Notify.create({
          type: 'negative',
          message: err.message || 'Could not create invoice'
        })
        this.showInvoice = false
      } finally {
        this.creatingInvoice = false
      }
    },
    listenForPayment(paymentHash) {
      if (this.invoiceWs) {
        try {
          this.invoiceWs.close()
        } catch {}
      }
      const url = new URL(window.location)
      url.protocol = url.protocol === 'https:' ? 'wss' : 'ws'
      url.pathname = `/api/v1/ws/${paymentHash}`
      const ws = new WebSocket(url)
      this.invoiceWs = ws
      ws.addEventListener('message', async ({data}) => {
        const payment = JSON.parse(data)
        if (payment.pending === false) {
          ws.close()
          this.invoiceWs = null
          await this.drawReading(paymentHash)
        }
      })
      ws.addEventListener('error', () => {
        try {
          ws.close()
        } catch {}
      })
    },
    async drawReading(paymentHash) {
      const res = await fetch(
        `/${EXT_ID}/api/v1/public/call/public_draw_reading`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            raw: `${this.activeSpread}|${this.activeClientId}|${paymentHash}`
          })
        }
      )
      if (!res.ok) {
        Quasar.Notify.create({
          type: 'negative',
          message: 'Could not draw reading'
        })
        return
      }
      let data = await res.json()
      if (data && data.raw) {
        data = this.parseJsonValue(data.raw, {
          error: 'Invalid reading response'
        })
      }
      if (data && data.error) {
        Quasar.Notify.create({type: 'negative', message: data.error})
        return
      }
      this.reading = data
      this.mode = 'view'
      this.showInvoice = false
      window.history.replaceState({}, '', `/${EXT_ID}/public/${paymentHash}`)
      Quasar.Notify.create({
        type: 'positive',
        message: 'The cards are revealed'
      })
    },
    cardName(card) {
      const info = cardInfo(Number(card.index))
      return `${info.name}${card.reversed ? ' reversed' : ''}`
    },
    cardMeaning(card) {
      const info = cardInfo(Number(card.index))
      return card.reversed ? info.reversed : info.upright
    },
    cardMark(card) {
      const name = CARD_NAMES[Number(card.index)] || '?'
      return name.slice(0, 1)
    },
    async copyShare() {
      try {
        await navigator.clipboard.writeText(this.shareUrl)
        Quasar.Notify.create({type: 'positive', message: 'Share link copied'})
      } catch {
        Quasar.Notify.create({type: 'warning', message: this.shareUrl})
      }
    },
    async shareReading() {
      if (navigator.share) {
        await navigator.share({
          title: this.readingTitle,
          text: 'My Boltar Lightning tarot reading',
          url: this.shareUrl
        })
      } else {
        await this.copyShare()
      }
    },
    downloadPng() {
      if (!this.reading) return
      const canvas = document.createElement('canvas')
      canvas.width = 1200
      canvas.height = 630
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#111420'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#f2c14e'
      ctx.font = 'bold 42px sans-serif'
      ctx.fillText(this.readingTitle, 48, 70)
      ctx.fillStyle = '#f7ead0'
      ctx.font = '24px sans-serif'
      ctx.fillText(
        'Pay sats. Draw cards. Get a Bitcoin-flavored fortune.',
        48,
        112
      )
      const cards = this.readingCards.slice(0, 10)
      cards.forEach((card, i) => {
        const x = 48 + (i % 5) * 220
        const y = 160 + Math.floor(i / 5) * 215
        ctx.fillStyle = '#21172f'
        ctx.fillRect(x, y, 170, 180)
        ctx.strokeStyle = '#d7aa45'
        ctx.lineWidth = 4
        ctx.strokeRect(x, y, 170, 180)
        ctx.fillStyle = '#f2c14e'
        ctx.font = '16px sans-serif'
        ctx.fillText(card.position, x + 14, y + 32)
        ctx.fillStyle = '#f7ead0'
        ctx.font = 'bold 19px sans-serif'
        const name = this.cardName(card)
        ctx.fillText(name.slice(0, 18), x + 14, y + 92)
      })
      const link = document.createElement('a')
      link.download = 'boltar-reading.png'
      link.href = canvas.toDataURL('image/png')
      link.click()
    }
  },
  mounted() {
    this.loadData()
  }
})
