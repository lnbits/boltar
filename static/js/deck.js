const BOLTAR_CARD_BASE = '/boltar/static/image/cards/'

const BOLTAR_MAJOR = [
  ['The Fool', '00-TheFool.jpg'],
  ['The Magician', '01-TheMagician.jpg'],
  ['The High Priestess', '02-TheHighPriestess.jpg'],
  ['The Empress', '03-TheEmpress.jpg'],
  ['The Emperor', '04-TheEmperor.jpg'],
  ['The Hierophant', '05-TheHierophant.jpg'],
  ['The Lovers', '06-TheLovers.jpg'],
  ['The Chariot', '07-TheChariot.jpg'],
  ['Strength', '08-Strength.jpg'],
  ['The Hermit', '09-TheHermit.jpg'],
  ['Wheel of Fortune', '10-WheelOfFortune.jpg'],
  ['Justice', '11-Justice.jpg'],
  ['The Hanged Man', '12-TheHangedMan.jpg'],
  ['Death', '13-Death.jpg'],
  ['Temperance', '14-Temperance.jpg'],
  ['The Devil', '15-TheDevil.jpg'],
  ['The Tower', '16-TheTower.jpg'],
  ['The Star', '17-TheStar.jpg'],
  ['The Moon', '18-TheMoon.jpg'],
  ['The Sun', '19-TheSun.jpg'],
  ['Judgement', '20-Judgement.jpg'],
  ['The World', '21-TheWorld.jpg']
]

const BOLTAR_MAJOR_MEANINGS = [
  [
    'A clean beginning, open curiosity, and a first step into unknown signal.',
    'Restless risk, weak backups, or a jump before the address is checked.',
    'Start small, but keep your keys close.'
  ],
  [
    'Skill, focus, and the tools to turn intent into signed action.',
    'Scattered effort, performative magic, or tools used without discipline.',
    'You already have the tools; sign with intent.'
  ],
  [
    'Inner knowing, hidden context, and quiet verification.',
    'Ignored intuition, unclear data, or secrets that need daylight.',
    'Trust the quiet signal beneath the noise.'
  ],
  [
    'Growth, generosity, and resources that compound through care.',
    'Overextension, creative blockage, or abundance spent before it settles.',
    'Abundance grows where patience compounds.'
  ],
  [
    'Structure, boundaries, and authority that protects the treasury.',
    'Rigidity, control without care, or rules that no longer serve.',
    'Set policy before volatility sets it for you.'
  ],
  [
    'Tradition, teaching, and proven custody rituals.',
    'Stale doctrine, borrowed conviction, or ceremony without verification.',
    'Old wisdom still verifies on-chain.'
  ],
  [
    'Choice, alignment, and commitment to a path you can actually hold.',
    'Misalignment, temptation, or a fork chosen for the wrong reason.',
    'Choose the path you can hold through fees.'
  ],
  [
    'Momentum, willpower, and disciplined routing through noise.',
    'Force without direction, impatience, or losing control of the reins.',
    'Momentum favors disciplined routing.'
  ],
  [
    'Patient courage, calm hands, and quiet resilience.',
    'Doubt, raw force, or pressure that needs gentler handling.',
    'Soft hands, strong custody.'
  ],
  [
    'Solitude, audit, and the wisdom to step away from the feed.',
    'Isolation, overthinking, or hiding from a necessary check.',
    'Step back and verify the address.'
  ],
  [
    'Cycles, luck, and the turning of a market you do not control.',
    'Resistance to change, bad timing, or mistaking volatility for fate.',
    'Cycles turn; stack through them.'
  ],
  [
    'Fairness, accountability, and proofs that balance the ledger.',
    'Bias, imbalance, or a promise that fails under scrutiny.',
    'Balance every promise against proof.'
  ],
  [
    'Pause, surrender, and a new angle before broadcasting.',
    'Stalling, needless sacrifice, or refusing to see the obvious.',
    'Pause before broadcasting.'
  ],
  [
    'Closure, transformation, and the courage to let old state expire.',
    'Clinging, fear of endings, or a channel kept open past usefulness.',
    'One channel closes; another opens.'
  ],
  [
    'Moderation, integration, and a clean rebalance before stress arrives.',
    'Excess, poor mixing, or impatience that creates friction.',
    'Rebalance before force becomes panic.'
  ],
  [
    'Attachment, temptation, and the fine print behind easy yield.',
    'Release, clarity, or breaking a dependency that looked permanent.',
    'Beware yield with hidden trust.'
  ],
  [
    'Shock, revelation, and weak structures meeting reality.',
    'Avoided collapse, delayed repair, or denial after the warning signs.',
    'Leverage falls faster than it rises.'
  ],
  [
    'Hope, renewal, and patient work under a wide sky.',
    'Discouragement, dim signal, or forgetting the backup plan.',
    'Hope is good; backups are better.'
  ],
  [
    'Dreams, uncertainty, and shadows that ask for careful reading.',
    'Confusion clearing, fear named, or illusions losing power.',
    'Not every shadow is a threat.'
  ],
  [
    'Clarity, warmth, success, and a confirmed block of confidence.',
    'Temporary clouds, delayed joy, or success that needs humility.',
    'Clarity arrives like a confirmed block.'
  ],
  [
    'Review, reckoning, and a call to reconcile old choices.',
    'Avoided accountability, stale state, or a lesson deferred.',
    'Reckoning brings cleaner state.'
  ],
  [
    'Completion, integration, and the whole network coming into view.',
    'Loose ends, partial closure, or a victory that still needs settlement.',
    'Integration: many paths, one settlement.'
  ]
]

const BOLTAR_SUITS = [
  ['Wands', 'Wands', 'energy, initiative, and creative proof of work'],
  ['Cups', 'Cups', 'trust, emotion, and liquidity between people'],
  ['Swords', 'Swords', 'clarity, tradeoffs, and sharp verification'],
  ['Pentacles', 'Pentacles', 'resources, custody, and patient accumulation']
]

const BOLTAR_RANKS = [
  ['Ace', '01', 'a fresh seed of potential'],
  ['Two', '02', 'a choice between viable paths'],
  ['Three', '03', 'early expansion and visible progress'],
  ['Four', '04', 'stability, rest, and structure'],
  ['Five', '05', 'friction, conflict, and useful stress'],
  ['Six', '06', 'support, recognition, and restored flow'],
  ['Seven', '07', 'defense, evaluation, and persistence'],
  ['Eight', '08', 'movement, practice, and acceleration'],
  ['Nine', '09', 'resilience, attainment, and pressure near the edge'],
  ['Ten', '10', 'completion, weight, and the cost of success'],
  ['Page', '11', 'study, messages, and beginner signal'],
  ['Knight', '12', 'action, pursuit, and directed momentum'],
  ['Queen', '13', 'mature care, stewardship, and quiet command'],
  ['King', '14', 'mastery, policy, and accountable leadership']
]

function boltarMinorCard(suit, rank) {
  const name = `${rank[0]} of ${suit[0]}`
  return {
    name,
    image: `${suit[1]}${rank[1]}.jpg`,
    upright: `${name} brings ${rank[2]} through ${suit[2]}.`,
    reversed: `${name} asks you to slow down, reduce exposure, and verify the ${suit[0].toLowerCase()} signal before you commit.`,
    flavor: `${suit[0]} points toward steady sats, cleaner tradeoffs, and fewer trusted shortcuts.`
  }
}

const BOLTAR_DECK = [
  ...BOLTAR_MAJOR.map((card, index) => ({
    name: card[0],
    image: card[1],
    upright: BOLTAR_MAJOR_MEANINGS[index][0],
    reversed: BOLTAR_MAJOR_MEANINGS[index][1],
    flavor: BOLTAR_MAJOR_MEANINGS[index][2]
  })),
  ...BOLTAR_SUITS.flatMap(suit =>
    BOLTAR_RANKS.map(rank => boltarMinorCard(suit, rank))
  )
].map((card, index) => ({
  ...card,
  index,
  imageUrl: `${BOLTAR_CARD_BASE}${card.image}`
}))

window.BoltarDeck = {
  cards: BOLTAR_DECK,
  cardBackUrl: `${BOLTAR_CARD_BASE}CardBacks.jpg`,
  card(index) {
    return (
      BOLTAR_DECK[Number(index)] || {
        index: Number(index),
        name: 'Unknown Card',
        imageUrl: `${BOLTAR_CARD_BASE}CardBacks.jpg`,
        upright: 'The signal is unclear.',
        reversed: 'The signal is unclear.',
        flavor: 'Verify before you commit.'
      }
    )
  }
}
