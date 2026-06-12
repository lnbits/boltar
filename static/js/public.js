const EXT_ID = 'boltar'
const pageKey = window.BOLTAR_PAGE_KEY || 'new'
const BOLTAR_WEBLLM_MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'
const BOLTAR_WEBLLM_VERSION = '0.2.84'
const BOLTAR_AI_PROMPT_VERSION = 'v10'
const BOLTAR_WEBLLM_CDN = `https://esm.run/@mlc-ai/web-llm@${BOLTAR_WEBLLM_VERSION}`

function cardInfo(index) {
  return window.BoltarDeck.card(index)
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
        reversed_enabled: true,
        ai_enabled: true
      },
      readings: [],
      reading: null,
      aiReading: '',
      aiStatus: 'idle',
      aiProgress: '',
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
    newReadingUrl() {
      return `${window.location.origin}/${EXT_ID}/public/new`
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
    },
    deterministicReadings() {
      return this.readingCards.map(card => ({
        position: card.position,
        card: this.cardName(card),
        meaning: this.cardMeaning(card)
      }))
    },
    aiParagraphs() {
      return this.aiReading
        .split(/\n+/)
        .map(text => text.trim())
        .filter(Boolean)
    },
    showDeterministicReading() {
      return (
        !this.settings.ai_enabled ||
        this.aiStatus === 'unavailable' ||
        this.aiStatus === 'idle'
      )
    },
    aiLoadingText() {
      return (
        this.aiProgress || 'Boltar is consulting the local browser oracle...'
      )
    },
    aiBadge() {
      if (!this.settings.ai_enabled) return 'Deterministic'
      if (this.aiStatus === 'ready') return 'WebLLM'
      if (this.aiStatus === 'loading') return 'WebLLM loading'
      if (this.aiStatus === 'unavailable') return 'Deterministic'
      return 'Deterministic'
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
          reversed_enabled: settings.reversed_enabled !== false,
          ai_enabled: settings.ai_enabled !== false
        }
      }
      const readings = this.parseJsonValue(readingsValue, [])
      this.readings = Array.isArray(readings) ? readings : []
      if (this.mode === 'view') {
        this.reading =
          this.readings.find(
            r => r.payment_hash === pageKey || r.id === pageKey
          ) || null
        this.prepareInterpretation()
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
      this.prepareInterpretation()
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
      const name = cardInfo(Number(card.index)).name || '?'
      return name.slice(0, 1)
    },
    cardImage(card) {
      return cardInfo(Number(card.index)).imageUrl
    },
    aiCacheKey() {
      if (!this.reading) return null
      const signature = this.readingCards
        .map(card => `${card.position}:${card.index}:${card.reversed}`)
        .join('|')
      return [
        'boltar:ai',
        BOLTAR_WEBLLM_MODEL,
        BOLTAR_AI_PROMPT_VERSION,
        this.reading.payment_hash || this.reading.id,
        signature
      ].join(':')
    },
    getAiCache(cacheKey) {
      try {
        return cacheKey ? window.localStorage.getItem(cacheKey) : null
      } catch {
        return null
      }
    },
    setAiCache(cacheKey, value) {
      try {
        if (cacheKey && value) window.localStorage.setItem(cacheKey, value)
      } catch {}
    },
    async prepareInterpretation() {
      this.aiReading = ''
      this.aiStatus = 'idle'
      this.aiProgress = ''
      if (!this.reading || !this.settings.ai_enabled) return
      this.aiStatus = 'loading'
      this.aiProgress = 'Preparing browser reader...'
      const cacheKey = this.aiCacheKey()
      if (cacheKey) {
        const cached = this.getAiCache(cacheKey)
        if (cached) {
          this.aiReading = cached
          this.aiStatus = 'ready'
          return
        }
      }
      await this.generateAiReading(cacheKey)
    },
    async webLlmAvailable() {
      if (
        !window.isSecureContext ||
        !('gpu' in navigator) ||
        typeof WebAssembly === 'undefined'
      ) {
        return false
      }
      try {
        return Boolean(await navigator.gpu.requestAdapter())
      } catch {
        return false
      }
    },
    async webLlmEngine() {
      if (!this._webLlmEnginePromise) {
        this._webLlmEnginePromise = import(BOLTAR_WEBLLM_CDN).then(webllm => {
          const appConfig = {
            ...webllm.prebuiltAppConfig,
            cacheBackend: 'indexeddb'
          }
          return webllm.CreateMLCEngine(BOLTAR_WEBLLM_MODEL, {
            appConfig,
            initProgressCallback: report => {
              this.aiProgress = report?.text || ''
            }
          })
        })
      }
      return this._webLlmEnginePromise
    },
    aiSeedIndex(count, salt = '') {
      const seed = String(this.reading?.payment_hash || this.reading?.id || '')
      let hash = 0
      for (const char of `${seed}:${salt}`) {
        hash = (hash * 31 + char.charCodeAt(0)) >>> 0
      }
      return count ? hash % count : 0
    },
    aiOpeningLine() {
      const lines = [
        "Let's see what the cards are whispering.",
        'Boltar turns the cards and checks the signal.',
        'The spread is open; the oracle is listening.',
        'The cards are dealt, and the path begins to glow.'
      ]
      return lines[this.aiSeedIndex(lines.length, 'open')]
    },
    aiClosingLine() {
      const lines = [
        'That is the shape of the spread; take the signal lightly and carry it gently.',
        'The reading settles there: a little mystery, a little signal, and one wink from the chain.',
        'So says Boltar: not a command, just a small candle in the mempool fog.',
        'The cards have spoken softly; let the useful part confirm in its own time.'
      ]
      return lines[this.aiSeedIndex(lines.length, 'close')]
    },
    buildCardPrompt(card, index, total) {
      return [
        `Card ${index + 1} of ${total}. Position: ${card.position}.`,
        `Card: ${this.cardName(card)}.`,
        `Meaning: ${this.cardMeaning(card)}.`
      ].join('\n')
    },
    aiStyleSnippet() {
      const seed = String(this.reading?.payment_hash || this.reading?.id || '')
      const snippets = [
        'Style hint: warm, sly, and a little mystical.',
        'Style hint: playful oracle, grounded in the card meaning.',
        'Style hint: gentle fortune-teller with one Bitcoin wink.',
        'Style hint: vivid tarot first, Lightning metaphor second.'
      ]
      return snippets[this.aiSeedIndex(snippets.length, 'style')]
    },
    aiMaxTokensPerCard() {
      return 45
    },
    cleanAiCardText(text) {
      const cleaned = text
        .replace(/^[\s"'*-]*(card\s+\d+[^:]*:|past:|present:|future:)/i, '')
        .replace(/\bI'm\b/gi, 'you are')
        .replace(/\bI've\b/gi, 'you have')
        .replace(/\bmy\b/gi, 'your')
        .replace(/\bmine\b/gi, 'yours')
        .replace(/\b(me|I)\b/gi, 'you')
        .replace(
          /\b(investments?|investment strategy|financial future|market strategy|cryptocurrency market)\b/gi,
          'path'
        )
        .replace(/\s+/g, ' ')
        .trim()
      const sentences = cleaned
        .split(/(?<=[.!?])\s+/)
        .map(sentence => sentence.trim())
        .filter(Boolean)
      const unique = []
      for (const sentence of sentences) {
        const key = sentence.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
        if (!unique.some(item => item.key === key)) {
          unique.push({key, sentence})
        }
        if (unique.length >= 2) break
      }
      return unique.map(item => item.sentence).join(' ')
    },
    async generateAiReading(cacheKey) {
      if (!(await this.webLlmAvailable())) {
        this.aiStatus = 'unavailable'
        return
      }
      this.aiStatus = 'loading'
      try {
        const engine = await this.webLlmEngine()
        const systemMsg = {
          role: 'system',
          content: [
            'You are Boltar, a playful tarot reader for a Bitcoin Lightning app.',
            'Interpret the tarot card meaning first. The reading must make sense as tarot.',
            'Write to the visitor as "you"; never write as "I", "me", or "my".',
            'Do not mention investments, trading, markets, financial future, or portfolio strategy.',
            'Add at most one subtle Bitcoin or Lightning image if it fits naturally.',
            'Avoid forced jargon. Do not overuse sats, mempools, channels, or hodling.',
            'Write exactly one short sentence for the current card.',
            'Do not quote the card meaning directly.',
            'No headings, bullets, or meta-commentary.',
            this.aiStyleSnippet(),
            'Be witty and entertaining, but clear.',
            'Each card is a small piece of the story; the full reading is the whole picture, not just the sum of the parts.',
            'Use paragraph breaks if the reading is more than one sentence long, but do not break up single sentences with paragraph breaks.'
          ].join(' ')
        }
        let fullText = this.aiOpeningLine()
        this.aiReading = fullText

        for (let i = 0; i < this.readingCards.length; i++) {
          this.aiProgress = `Reading card ${i + 1} of ${this.readingCards.length}...`
          const card = this.readingCards[i]
          const chunks = await engine.chat.completions.create({
            messages: [
              systemMsg,
              {
                role: 'user',
                content: this.buildCardPrompt(card, i, this.readingCards.length)
              }
            ],
            temperature: 0.55,
            max_tokens: this.aiMaxTokensPerCard(),
            stream: true
          })
          let cardText = ''
          for await (const chunk of chunks) {
            const delta = chunk.choices?.[0]?.delta?.content || ''
            cardText += delta
          }
          cardText = this.cleanAiCardText(cardText)
          fullText = `${fullText} ${cardText}`.trim()
          this.aiReading = fullText
        }

        this.aiReading = `${fullText} ${this.aiClosingLine()}`.trim()
        this.aiProgress = ''
        this.aiStatus = this.aiReading ? 'ready' : 'unavailable'
        this.setAiCache(cacheKey, this.aiReading)
      } catch {
        this.aiReading = ''
        this.aiProgress = ''
        this.aiStatus = 'unavailable'
        this._webLlmEnginePromise = null
      }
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
    loadCardImage(src) {
      return new Promise(resolve => {
        const image = new Image()
        image.onload = () => resolve(image)
        image.onerror = () => resolve(null)
        image.src = src
      })
    },
    pngReadingText() {
      if (this.aiReading) return `${this.aiReading}\n\nFor entertainment only.`
      const lines = this.deterministicReadings.map(item => {
        return `${item.position} - ${item.card}: ${item.meaning}`
      })
      lines.push('For entertainment only.')
      return lines.join('\n')
    },
    wrapCanvasText(ctx, text, maxWidth) {
      const lines = []
      text.split('\n').forEach(paragraph => {
        const words = paragraph.split(/\s+/).filter(Boolean)
        if (!words.length) {
          lines.push('')
          return
        }
        let line = ''
        words.forEach(word => {
          const testLine = line ? `${line} ${word}` : word
          if (ctx.measureText(testLine).width > maxWidth && line) {
            lines.push(line)
            line = word
          } else {
            line = testLine
          }
        })
        if (line) lines.push(line)
      })
      return lines
    },
    async downloadPng() {
      if (!this.reading) return
      const cards = this.readingCards.slice(0, 10)
      const canvas = document.createElement('canvas')
      canvas.width = 1200
      const ctx = canvas.getContext('2d')
      const readingText = this.pngReadingText()
      ctx.font = '23px sans-serif'
      const readingLines = this.wrapCanvasText(ctx, readingText, 1090)
      const cardRows = Math.ceil(cards.length / 5)
      const cardTop = 160
      const cardRowHeight = 215
      const readingTop = cardTop + cardRows * cardRowHeight + 42
      const readingLineHeight = 31
      canvas.height = Math.max(
        760,
        readingTop + 54 + readingLines.length * readingLineHeight + 58
      )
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
      const images = await Promise.all(
        cards.map(card => this.loadCardImage(this.cardImage(card)))
      )
      cards.forEach((card, i) => {
        const x = 48 + (i % 5) * 220
        const y = 160 + Math.floor(i / 5) * 215
        ctx.fillStyle = '#21172f'
        ctx.fillRect(x, y, 170, 180)
        ctx.strokeStyle = '#d7aa45'
        ctx.lineWidth = 4
        ctx.strokeRect(x, y, 170, 180)
        const image = images[i]
        if (image) {
          ctx.save()
          if (card.reversed) {
            ctx.translate(x + 85, y + 95)
            ctx.rotate(Math.PI)
            ctx.drawImage(image, -45, -65, 90, 130)
          } else {
            ctx.drawImage(image, x + 40, y + 30, 90, 130)
          }
          ctx.restore()
        }
        ctx.fillStyle = '#f2c14e'
        ctx.font = '14px sans-serif'
        ctx.fillText(card.position, x + 14, y + 24)
        ctx.fillStyle = '#f7ead0'
        ctx.font = 'bold 17px sans-serif'
        const name = this.cardName(card)
        ctx.fillText(name.slice(0, 18), x + 14, y + 172)
      })
      ctx.fillStyle = '#f2c14e'
      ctx.font = 'bold 30px sans-serif'
      ctx.fillText('Interpretation', 48, readingTop)
      ctx.fillStyle = '#f7ead0'
      ctx.font = '23px sans-serif'
      readingLines.forEach((line, index) => {
        ctx.fillText(line, 48, readingTop + 46 + index * readingLineHeight)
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
