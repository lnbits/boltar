const {test, expect} = require('@playwright/test')

const baseURL = process.env.BOLTAR_BASE_URL || 'http://127.0.0.1:5000'

test.describe('Boltar public UI', () => {
  const invoiceCall = response =>
    response.url().includes('/boltar/api/v1/public/call/public_create_invoice')

  test('public reader renders spread choices', async ({page}) => {
    const response = await page.goto(`${baseURL}/boltar/public/new`, {
      waitUntil: 'domcontentloaded'
    })
    expect(response && response.ok()).toBeTruthy()

    await expect(page.getByText('Boltar').first()).toBeVisible()
    await expect(page.getByText('One Card')).toBeVisible()
    await expect(page.getByText('Three Cards')).toBeVisible()
    await expect(page.getByText('Celtic Cross')).toBeVisible()
    await expect(
      page.getByRole('button', {name: /Draw/i}).first()
    ).toBeVisible()
  })

  test('public reader has no uncaught browser errors on load', async ({
    page
  }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() === 'error') {
        const text = message.text()
        if (!text.includes('Failed to load resource')) {
          errors.push(text)
        }
      }
    })

    await page.goto(`${baseURL}/boltar/public/new`, {
      waitUntil: 'networkidle'
    })

    expect(errors).toEqual([])
  })

  test('public reader creates an invoice from the one-card draw button', async ({
    page
  }) => {
    await page.goto(`${baseURL}/boltar/public/new`, {
      waitUntil: 'networkidle'
    })

    const oneCard = page.getByTestId('spread-one')
    await expect(oneCard.getByText('21 sats')).toBeVisible()

    const [response] = await Promise.all([
      page.waitForResponse(invoiceCall),
      oneCard.getByRole('button', {name: /Draw/i}).click()
    ])
    expect(response.ok()).toBeTruthy()

    let data = await response.json()
    if (data && data.raw) data = JSON.parse(data.raw)
    expect(data.error).toBeFalsy()
    expect(data.payment_request).toBeTruthy()
    expect(data.payment_hash || data.checking_id).toBeTruthy()

    await expect(
      page.getByText('Waiting for payment confirmation')
    ).toBeVisible()
    await page.getByRole('button', {name: 'Close'}).click()
    await expect(
      page.getByText('Waiting for payment confirmation')
    ).toBeHidden()
  })
})
