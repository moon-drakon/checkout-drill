import { isShopName, run } from '../../../lib/run'

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  const shop = body && typeof body === 'object' && 'shop' in body ? body.shop : null
  if (!isShopName(shop)) return Response.json({ error: 'Send {"shop":"naive"} or {"shop":"safe"}' }, { status: 400 })
  const report = run(shop)
  if (!report) return Response.json({ error: 'Too many runs. Wait one minute.' }, { status: 429, headers: { 'retry-after': '60' } })
  return Response.json(await report)
}
